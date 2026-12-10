// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title AgentAllowanceWallet — v3
/// @notice Single-owner treasury: the owner funds a token pool and grants
///         scoped, expiring spending allowances to automated agents.
/// @dev v3 = v2 + rolling 24h daily cap, multi-token allowances, emergency
///      stop, and batch ops (see V3-SPEC.md for the exact semantics).
///      Amounts are in the token's smallest unit. The pool is shared: the
///      sum of all caps may exceed the balance, and agents are then served
///      first-come-first-served (`spend` reverts with `InsufficientBalance`).
///
///      Security model — the rules that matter:
///      1. CAP IS A CUMULATIVE CEILING. `setAllowance` never resets `spent`,
///         so re-granting keeps everything already spent and a lowered cap
///         actually leaves less. Top up by raising the cap: new cap =
///         spent + new budget. There is intentionally no way to reset `spent`.
///      2. RECIPIENT ALLOWLIST, PER AGENT. `spend` only pays addresses the
///         owner allowed FOR THE CALLING AGENT. The wallet and the token
///         contract can never be recipients, so a compromised agent key can
///         only move funds to merchants the owner already trusted for that
///         agent — never to an attacker's address or another agent's merchant.
///      3. MAX EXPIRY. Grants last at most 365 days from the grant, so a
///         forgotten grant cannot stay live for a decade.
///      4. OWNERSHIP TIMELOCK. `acceptOwnership` only works 1 day after
///         nomination, guarded by `nonReentrant`, so ownership cannot change
///         mid-`spend` via a token hook. It does NOT protect a stolen owner
///         key — the real defense there is a hardware wallet / multisig owner.
///      5. DEPOSIT LEDGER. Only tokens that entered through `deposit()` are
///         spendable or withdrawable. Tokens sent straight to the wallet
///         bypass the ledger and are NOT in the pool; the owner can return
///         them with `rescueExcessWalletToken`, never to themself, so they
///         cannot pocket a stranger's mistaken transfer.
///      6. FEE-ON-TRANSFER ACCOUNTING. `deposit` credits — and `spend`
///         charges `spent` — only what actually arrived, measured by
///         balances before/after the transfer. Caveat: a malicious
///         recipient hook that moves its own balance mid-transfer could
///         distort the measured amount; recipients are owner-allowlisted
///         and `nonReentrant` blocks re-entry from such a hook.
///      7. DAILY CAP IS A SECOND, INDEPENDENT CEILING. A spend must pass
///         both the cumulative cap and the rolling 24h cap. A daily cap of
///         0 means "unset"; to stop an agent entirely use `revoke` or
///         `pause`. Checked on the requested amount, recorded on the
///         delivered amount.
///      8. PAUSE BLOCKS ONLY SPENDING. Grants, revokes, deposits,
///         withdrawals and rescues keep working, so the owner can always
///         pull funds out in an emergency. `remaining()` reads 0 while paused.
///      9. MANAGED TOKENS CANNOT BE RESCUED. `rescueToken` reverts for any
///         token with a deposit ledger, so a multi-token pool cannot be
///         drained through the rescue path.
///      10. BATCHES ARE ALL-OR-NOTHING. Any bad entry reverts the whole
///          batch; a batch can never half-apply.
///
///      Things no code can fix:
///      a. FRONT-RUNNING `revoke`. A `spend` mined before the owner's
///         `revoke` still succeeds in full. Mitigation: keep caps small
///         and expiries short; send `revoke` then `withdraw` immediately.
///         (`withdraw` and `revoke` are deliberately NOT timelocked.)
///      b. OWNER TRICKED INTO NOMINATING AN ATTACKER. No contract check
///         can tell a legitimate nominee from an attacker's address.
///         Verify every nominated address character-by-character, out of band.
///      c. OWNER KEY LOST OR STOLEN. No recovery: a lost key locks the
///         funds forever, a stolen key loses them. Hardware wallet, and
///         ideally a multisig owner.
contract AgentAllowanceWallet {
    using SafeERC20 for IERC20;

    // Errors
    error NotOwner();
    error NotPendingOwner();
    error ZeroAddress();
    error ZeroAmount();
    error InvalidCap();
    error InvalidExpiry(uint256 expiry, uint256 currentTime);
    error NoAllowance();
    error AllowanceRevoked();
    error AllowanceExpired();
    error ExceedsCap(uint256 remaining, uint256 requested);
    error InsufficientBalance(uint256 available, uint256 requested);
    error CannotRescueWalletToken();
    error CannotRescueToOwner();
    error Reentrancy();
    error RecipientNotAllowed(address recipient);
    error OwnershipTooEarly(uint256 earliestAcceptTime);
    // v3
    error ExceedsDailyCap(uint256 spentLast24h, uint256 dailyCap, uint256 requested);
    error ContractPaused();
    error AlreadyPaused();
    error NotPaused();
    error ArrayLengthMismatch();
    error EmptyBatch();

    // Events
    // Legacy (v2) events — emitted by the single-token wrappers so existing
    // integrations keep working. The v3 `*For` events carry the token address
    // and fire for every operation, including ones made through the legacy
    // wrappers. Batch functions emit only the `*For` events, one per item.
    event AllowanceSet(address indexed agent, uint256 cap, uint256 expiry);
    event Spent(address indexed agent, address indexed to, uint256 amount);
    event Revoked(address indexed agent);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event TokenRescued(address indexed token, address indexed to, uint256 amount);
    event ExcessWalletTokenRescued(address indexed to, uint256 amount);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event RecipientAllowed(address indexed agent, address indexed recipient, bool allowed);
    // v3 events (token-aware)
    event AllowanceSetFor(
        address indexed agent, address indexed token, uint256 cap, uint256 expiry
    );
    event SpentFor(
        address indexed agent, address indexed token, address indexed to, uint256 amount
    );
    event RevokedFor(address indexed agent, address indexed token);
    event DepositedFor(address indexed from, address indexed token, uint256 amount);
    event WithdrawnFor(address indexed to, address indexed token, uint256 amount);
    event RecipientAllowedFor(
        address indexed agent, address indexed token, address indexed recipient, bool allowed
    );
    event ExcessTokenRescued(address indexed token, address indexed to, uint256 amount);
    event DailyCapSet(address indexed agent, address indexed token, uint256 cap);
    event Paused(address indexed account);
    event Unpaused(address indexed account);

    // Constants
    /// @notice Maximum lifetime of a grant, measured from the `setAllowance` call.
    uint256 public constant MAX_EXPIRY_DURATION = 365 days;
    /// @notice Delay between nomination and `acceptOwnership`.
    uint256 public constant OWNERSHIP_DELAY = 1 days;
    /// @notice Length of the rolling daily-cap window.
    uint256 public constant DAILY_WINDOW = 1 days;
    /// @notice Contract version — the frontend reads this to tell v2 from v3.
    string public constant VERSION = "3.0.0";

    // Storage
    struct Allowance {
        uint256 cap; // cumulative ceiling: max total the agent may EVER spend
        uint256 spent; // amount already spent (never reset by setAllowance)
        uint256 expiry; // last timestamp (inclusive) at which spending is allowed
        bool revoked; // true once the owner revoked the grant
    }

    /// @notice One delivered spend inside the rolling daily-cap window.
    struct SpendRecord {
        uint256 timestamp; // block.timestamp of the spend
        uint256 amount; // DELIVERED amount (same accounting as `spent`)
    }

    /// @notice The default payment token (tUSD8) held by this wallet.
    IERC20 public immutable token;
    /// @notice Current owner. Changed only through the two-step, timelocked transfer below.
    address public owner;
    /// @notice Address that may call `acceptOwnership`, or zero if no transfer is pending.
    address public pendingOwner;
    /// @notice Timestamp of the pending nomination (0 if none). `acceptOwnership`
    ///         only works at `ownershipTransferAt + OWNERSHIP_DELAY` or later.
    uint256 public ownershipTransferAt;
    /// @notice Emergency stop. While true, `spend`/`spendToken`/`batchSpend` revert.
    bool public paused;

    /// @notice Allowances, per agent per token.
    mapping(address => mapping(address => Allowance)) private _allowances;
    /// @notice Deposit ledger, per token: what entered through `deposit()` /
    ///         `depositToken()` minus what left via withdraw / spend.
    mapping(address => uint256) private _deposited;
    /// @notice Recipients an agent may be paid at, for the WALLET token
    ///         (v2 layout, kept for the public getter). Other tokens use
    ///         `_allowedRecipientsFor`.
    mapping(address => mapping(address => bool)) public allowedRecipients;
    /// @notice Recipients an agent may be paid at, per agent per NON-wallet token.
    mapping(address => mapping(address => mapping(address => bool))) private _allowedRecipientsFor;
    /// @notice Tokens with a deposit ledger. Managed tokens cannot be
    ///         rescued with `rescueToken`.
    mapping(address => bool) private _managed;
    /// @notice Rolling daily cap, per agent per token. 0 = unset (the
    ///         cumulative allowance cap is then the only ceiling).
    mapping(address => mapping(address => uint256)) private _dailyCaps;
    /// @notice Delivered spends inside the daily-cap window, per agent per token.
    ///         Records are appended on every spend while a daily cap is set and
    ///         never deleted; `_spendHistoryHead` advances past expired ones.
    mapping(address => mapping(address => SpendRecord[])) private _spendHistory;
    /// @notice Index of the first unexpired record in `_spendHistory`.
    mapping(address => mapping(address => uint256)) private _spendHistoryHead;

    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;
    uint256 private _status = _NOT_ENTERED;

    // Modifiers
    modifier nonReentrant() {
        if (_status == _ENTERED) revert Reentrancy();
        _status = _ENTERED;
        _;
        _status = _NOT_ENTERED;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address _token) {
        if (_token == address(0)) revert ZeroAddress();
        token = IERC20(_token);
        owner = msg.sender;
        _managed[_token] = true;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    // Internal core (v3)
    // These do the state changes; they emit NO events and carry NO access
    // modifiers. Public functions add the modifiers and emit the events, so
    // legacy wrappers and multi-token functions share one implementation.

    function _deposit(IERC20 token_, uint256 amount) internal returns (uint256 received) {
        if (amount == 0) revert ZeroAmount();
        uint256 before = token_.balanceOf(address(this));
        token_.safeTransferFrom(msg.sender, address(this), amount);
        // Underflows — and reverts the whole deposit — if a broken token
        // somehow leaves the vault with less than before. The owner loses nothing.
        received = token_.balanceOf(address(this)) - before;
        _deposited[address(token_)] += received;
        _managed[address(token_)] = true;
    }

    function _withdraw(IERC20 token_, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();
        uint256 pool = _deposited[address(token_)];
        if (amount > pool) revert InsufficientBalance(pool, amount);
        _deposited[address(token_)] -= amount;
        token_.safeTransfer(owner, amount);
    }

    function _setAllowance(address agent, IERC20 token_, uint256 cap, uint256 expiry) internal {
        if (agent == address(0)) revert ZeroAddress();
        if (cap == 0) revert InvalidCap();
        if (expiry <= block.timestamp) revert InvalidExpiry(expiry, block.timestamp);
        if (expiry > block.timestamp + MAX_EXPIRY_DURATION) {
            revert InvalidExpiry(expiry, block.timestamp);
        }

        Allowance storage a = _allowances[agent][address(token_)];
        a.cap = cap;
        // a.spent is intentionally left untouched (cumulative ceiling).
        a.expiry = expiry;
        a.revoked = false;
    }

    function _revoke(address agent, IERC20 token_) internal {
        Allowance storage a = _allowances[agent][address(token_)];
        if (a.cap == 0) revert NoAllowance();
        a.revoked = true;
    }

    function _setRecipientAllowed(
        address agent,
        IERC20 token_,
        address recipient,
        bool allowed
    ) internal {
        if (agent == address(0)) revert ZeroAddress();
        if (recipient == address(0)) revert ZeroAddress();
        if (recipient == address(this) || recipient == address(token_)) {
            revert RecipientNotAllowed(recipient);
        }
        if (address(token_) == address(token)) {
            allowedRecipients[agent][recipient] = allowed;
        } else {
            _allowedRecipientsFor[agent][address(token_)][recipient] = allowed;
        }
    }

    function _isRecipientAllowed(address agent, IERC20 token_, address recipient)
        internal
        view
        returns (bool)
    {
        if (address(token_) == address(token)) {
            return allowedRecipients[agent][recipient];
        }
        return _allowedRecipientsFor[agent][address(token_)][recipient];
    }

    /// @notice Delivered spends in the last 24h for (agent, token). Expired
    ///         records are pruned by advancing the head pointer; a spend
    ///         counts for exactly 24h after it lands.
    function _pruneAndSum(address agent, IERC20 token_) internal returns (uint256 sum) {
        SpendRecord[] storage records = _spendHistory[agent][address(token_)];
        uint256 head = _spendHistoryHead[agent][address(token_)];
        while (head < records.length && records[head].timestamp + DAILY_WINDOW <= block.timestamp) {
            head++;
        }
        _spendHistoryHead[agent][address(token_)] = head;
        for (uint256 i = head; i < records.length; i++) {
            sum += records[i].amount;
        }
    }

    /// @notice Pay `amount` of `token_` to `to` for `agent`; returns what
    ///         actually arrived. Shared by `spend`, `spendToken` and
    ///         `batchSpend`, so every spend path enforces the same rules.
    function _spend(IERC20 token_, address agent, address to, uint256 amount)
        internal
        returns (uint256 delivered)
    {
        if (amount == 0) revert ZeroAmount();
        if (to == address(0)) revert ZeroAddress();
        if (to == address(this) || to == address(token_)) revert RecipientNotAllowed(to);
        if (paused) revert ContractPaused();
        if (!_isRecipientAllowed(agent, token_, to)) revert RecipientNotAllowed(to);

        Allowance storage a = _allowances[agent][address(token_)];

        if (a.cap == 0) revert NoAllowance();
        if (a.revoked) revert AllowanceRevoked();
        if (block.timestamp > a.expiry) revert AllowanceExpired();

        // Saturating: a cap lowered below what was already spent leaves 0.
        uint256 rem = a.cap > a.spent ? a.cap - a.spent : 0;
        if (amount > rem) revert ExceedsCap(rem, amount);

        // Ledger-bound: only deposited funds are spendable, never tokens sent
        // straight to the wallet address.
        uint256 pool = _deposited[address(token_)];
        if (amount > pool) revert InsufficientBalance(pool, amount);

        // Rolling 24h daily cap, when the owner set one. Checked on the
        // REQUESTED amount; the window records the DELIVERED amount.
        uint256 dailyCap = _dailyCaps[agent][address(token_)];
        uint256 spent24h;
        if (dailyCap > 0) {
            spent24h = _pruneAndSum(agent, token_);
            if (spent24h + amount > dailyCap) {
                revert ExceedsDailyCap(spent24h, dailyCap, amount);
            }
        }

        // Effects before interaction (see the `spend` docstring).
        uint256 recipientBefore = token_.balanceOf(to);
        a.spent += amount;
        _deposited[address(token_)] -= amount;
        token_.safeTransfer(to, amount);

        // Measure what actually arrived; refund the fee shortfall to `spent`.
        // Saturating: a recipient hook that moved its own balance mid-transfer
        // can only understate delivery, never panic here (see the
        // contract-level caveat on fee-on-transfer accounting).
        uint256 recipientAfter = token_.balanceOf(to);
        delivered = recipientAfter > recipientBefore ? recipientAfter - recipientBefore : 0;
        uint256 charged = delivered < amount ? delivered : amount;
        if (charged < amount) {
            a.spent -= (amount - charged);
        }

        // Record the DELIVERED amount, so a fee-on-transfer token doesn't
        // burn the agent's daily budget for value nobody received.
        if (dailyCap > 0) {
            _spendHistory[agent][address(token_)].push(
                SpendRecord({timestamp: block.timestamp, amount: charged})
            );
        }
    }

    function _rescueExcess(IERC20 token_, address to, uint256 amount) internal {
        if (to == address(0)) revert ZeroAddress();
        if (to == owner) revert CannotRescueToOwner();
        if (amount == 0) revert ZeroAmount();
        uint256 bal = token_.balanceOf(address(this));
        uint256 pool = _deposited[address(token_)];
        uint256 excess = bal > pool ? bal - pool : 0;
        if (amount > excess) revert InsufficientBalance(excess, amount);

        token_.safeTransfer(to, amount);
    }

    function _remaining(address agent, IERC20 token_) internal view returns (uint256) {
        if (paused) return 0;
        Allowance storage a = _allowances[agent][address(token_)];
        if (a.revoked || block.timestamp > a.expiry) return 0;
        uint256 capLeft = a.cap > a.spent ? a.cap - a.spent : 0;
        uint256 pool = _deposited[address(token_)];
        return capLeft < pool ? capLeft : pool;
    }

    // Owner: funds

    /// @notice Pull `amount` tokens from the owner into the wallet. Needs prior `approve`.
    /// @dev The ledger is credited — and the `Deposited` event reports — only
    ///      what actually arrived, so a fee-on-transfer token cannot inflate
    ///      the spendable pool.
    function deposit(uint256 amount) external onlyOwner nonReentrant {
        uint256 received = _deposit(token, amount);
        emit Deposited(msg.sender, received);
        emit DepositedFor(msg.sender, address(token), received);
    }

    /// @notice v3: deposit a token other than the wallet token. Marks it as
    ///         managed, so it can no longer be rescued with `rescueToken`.
    function depositToken(IERC20 token_, uint256 amount) external onlyOwner nonReentrant {
        if (address(token_) == address(0)) revert ZeroAddress();
        uint256 received = _deposit(token_, amount);
        emit DepositedFor(msg.sender, address(token_), received);
    }

    /// @notice Send `amount` tokens from the wallet back to the owner.
    /// @dev Deliberately NOT timelocked — in an emergency the owner must be
    ///      able to pull funds out immediately. Bounded by the deposit ledger,
    ///      not the raw balance: stray transfers cannot leave this way.
    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        _withdraw(token, amount);
        emit Withdrawn(owner, amount);
        emit WithdrawnFor(owner, address(token), amount);
    }

    /// @notice v3: withdraw a token other than the wallet token.
    function withdrawToken(IERC20 token_, uint256 amount) external onlyOwner nonReentrant {
        if (address(token_) == address(0)) revert ZeroAddress();
        _withdraw(token_, amount);
        emit WithdrawnFor(owner, address(token_), amount);
    }

    /// @notice Recover a *different* ERC20 sent to this wallet by mistake.
    /// @dev Reverts for ANY managed token, not just the wallet token — a
    ///      multi-token pool cannot be drained through the rescue path.
    function rescueToken(IERC20 other, address to, uint256 amount)
        external
        onlyOwner
        nonReentrant
    {
        if (_managed[address(other)]) revert CannotRescueWalletToken();
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();

        other.safeTransfer(to, amount);
        emit TokenRescued(address(other), to, amount);
    }

    /// @notice Return wallet-token funds that arrived WITHOUT `deposit()`
    ///         (a mistaken direct transfer) to a specified address.
    /// @dev Only the excess above the deposit ledger can leave this way.
    ///      `to` may not be the owner: this returns a stranger's mistaken
    ///      transfer, it is not a way for the owner to pocket it.
    function rescueExcessWalletToken(address to, uint256 amount)
        external
        onlyOwner
        nonReentrant
    {
        _rescueExcess(token, to, amount);
        emit ExcessWalletTokenRescued(to, amount);
        emit ExcessTokenRescued(address(token), to, amount);
    }

    /// @notice v3: same as `rescueExcessWalletToken`, for a non-wallet token.
    function rescueExcessToken(IERC20 token_, address to, uint256 amount)
        external
        onlyOwner
        nonReentrant
    {
        if (address(token_) == address(0)) revert ZeroAddress();
        _rescueExcess(token_, to, amount);
        emit ExcessTokenRescued(address(token_), to, amount);
    }

    // Owner: allowances

    /// @notice Create or adjust an agent's allowance.
    /// @dev `spent` is PRESERVED across calls: `cap` is a cumulative ceiling,
    ///      so lowering it actually lowers what is left (to zero if the new
    ///      cap is at or below what was already spent). Top up with
    ///      cap = spent + new budget. A re-grant clears a revocation, never `spent`.
    function setAllowance(address agent, uint256 cap, uint256 expiry) external onlyOwner {
        _setAllowance(agent, token, cap, expiry);
        emit AllowanceSet(agent, cap, expiry);
        emit AllowanceSetFor(agent, address(token), cap, expiry);
    }

    /// @notice v3: create or adjust an agent's allowance in a specific token.
    function setAllowanceFor(address agent, IERC20 token_, uint256 cap, uint256 expiry)
        external
        onlyOwner
    {
        if (address(token_) == address(0)) revert ZeroAddress();
        _setAllowance(agent, token_, cap, expiry);
        emit AllowanceSetFor(agent, address(token_), cap, expiry);
    }

    /// @notice Immediately stop an agent from spending. Reverts if it never had a grant.
    /// @dev Deliberately NOT timelocked — it takes effect as soon as it is
    ///      mined. (It still cannot undo a `spend` mined before it.)
    function revoke(address agent) external onlyOwner {
        _revoke(agent, token);
        emit Revoked(agent);
        emit RevokedFor(agent, address(token));
    }

    /// @notice v3: revoke an agent's allowance in a specific token.
    function revokeFor(address agent, IERC20 token_) external onlyOwner {
        if (address(token_) == address(0)) revert ZeroAddress();
        _revoke(agent, token_);
        emit RevokedFor(agent, address(token_));
    }

    /// @notice Allow or disallow a spend recipient FOR ONE AGENT. An entry for
    ///         another agent does not help. The wallet and the token contract
    ///         can never be allowed (hard-blocked in `spend`).
    function setRecipientAllowed(address agent, address recipient, bool allowed)
        external
        onlyOwner
    {
        _setRecipientAllowed(agent, token, recipient, allowed);
        emit RecipientAllowed(agent, recipient, allowed);
        emit RecipientAllowedFor(agent, address(token), recipient, allowed);
    }

    /// @notice v3: same as `setRecipientAllowed`, for a specific token.
    function setRecipientAllowedFor(address agent, IERC20 token_, address recipient, bool allowed)
        external
        onlyOwner
    {
        if (address(token_) == address(0)) revert ZeroAddress();
        _setRecipientAllowed(agent, token_, recipient, allowed);
        emit RecipientAllowedFor(agent, address(token_), recipient, allowed);
    }

    // Owner: daily cap (v3)

    /// @notice Set (or clear, with cap == 0) an agent's rolling 24h daily
    ///         spending limit for one token.
    /// @dev 0 means "unset": no separate daily limit. The daily cap never
    ///      raises what the cumulative cap allows; to stop an agent entirely,
    ///      use `revoke` or `pause`, not a zero daily cap.
    function setDailyCap(address agent, IERC20 token_, uint256 cap) external onlyOwner {
        if (agent == address(0)) revert ZeroAddress();
        if (address(token_) == address(0)) revert ZeroAddress();
        _dailyCaps[agent][address(token_)] = cap;
        emit DailyCapSet(agent, address(token_), cap);
    }

    // Owner: emergency stop (v3)

    /// @notice Stop ALL spending (every token, every agent) until `unpause`.
    /// @dev Only spending is blocked — admin and withdrawals keep working,
    ///      so the owner can still pull funds out in an emergency.
    function pause() external onlyOwner {
        if (paused) revert AlreadyPaused();
        paused = true;
        emit Paused(msg.sender);
    }

    /// @notice Resume spending after a pause.
    function unpause() external onlyOwner {
        if (!paused) revert NotPaused();
        paused = false;
        emit Unpaused(msg.sender);
    }

    // Owner: batch ops (v3)

    /// @notice Grant or adjust allowances for several agents in one call.
    /// @dev All-or-nothing: any bad entry reverts the whole batch. Emits
    ///      one `AllowanceSetFor` per agent.
    function batchSetAllowance(
        address[] calldata agents,
        IERC20 token_,
        uint256[] calldata caps,
        uint256[] calldata expiries
    ) external onlyOwner {
        if (agents.length == 0) revert EmptyBatch();
        if (agents.length != caps.length || agents.length != expiries.length) {
            revert ArrayLengthMismatch();
        }
        if (address(token_) == address(0)) revert ZeroAddress();
        for (uint256 i = 0; i < agents.length; i++) {
            _setAllowance(agents[i], token_, caps[i], expiries[i]);
            emit AllowanceSetFor(agents[i], address(token_), caps[i], expiries[i]);
        }
    }

    /// @notice Revoke several agents' allowances in one call. All-or-nothing:
    ///         an agent with no allowance reverts the whole batch.
    function batchRevoke(address[] calldata agents, IERC20 token_) external onlyOwner {
        if (agents.length == 0) revert EmptyBatch();
        if (address(token_) == address(0)) revert ZeroAddress();
        for (uint256 i = 0; i < agents.length; i++) {
            _revoke(agents[i], token_);
            emit RevokedFor(agents[i], address(token_));
        }
    }

    /// @notice Pay several recipients in one call, from the CALLER's allowance.
    /// @dev Each payment enforces the same rules as a single `spend`.
    ///      All-or-nothing. Emits one `SpentFor` per recipient, delivered amount.
    function batchSpend(IERC20 token_, address[] calldata recipients, uint256[] calldata amounts)
        external
        nonReentrant
    {
        if (recipients.length == 0) revert EmptyBatch();
        if (recipients.length != amounts.length) revert ArrayLengthMismatch();
        if (address(token_) == address(0)) revert ZeroAddress();
        for (uint256 i = 0; i < recipients.length; i++) {
            uint256 delivered = _spend(token_, msg.sender, recipients[i], amounts[i]);
            emit SpentFor(msg.sender, address(token_), recipients[i], delivered);
        }
    }

    // Agent

    /// @notice Pay `amount` tokens from the wallet to `to`, within the caller's allowance.
    /// @dev `to` must be allowlisted FOR THE CALLER. Cap and pool checks run
    ///      on the requested `amount`; the vault loses the full `amount`, but
    ///      `spent` is charged only what actually arrived at `to` (measured
    ///      by `to`'s balance before/after), so a fee-on-transfer token does
    ///      not burn the agent's budget for value nobody received. `spent` is
    ///      charged the full amount BEFORE the transfer (effects before
    ///      interaction) and the fee shortfall refunded after.
    function spend(address to, uint256 amount) external nonReentrant {
        uint256 delivered = _spend(token, msg.sender, to, amount);
        emit Spent(msg.sender, to, delivered);
        emit SpentFor(msg.sender, address(token), to, delivered);
    }

    /// @notice v3: same as `spend`, for a specific token.
    function spendToken(IERC20 token_, address to, uint256 amount) external nonReentrant {
        if (address(token_) == address(0)) revert ZeroAddress();
        uint256 delivered = _spend(token_, msg.sender, to, amount);
        emit SpentFor(msg.sender, address(token_), to, delivered);
    }

    // Two-step ownership

    /// @notice Nominate `newOwner`. They must call `acceptOwnership` to take
    ///         over, and only after `OWNERSHIP_DELAY` has passed. Calling
    ///         again replaces the nominee and restarts the delay.
    /// @dev The delay is a cooling-off window: if the owner was tricked into
    ///      nominating an attacker, they can re-nominate before the attacker
    ///      can accept. It does not help if the owner key itself is stolen.
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        pendingOwner = newOwner;
        ownershipTransferAt = block.timestamp;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    /// @notice Accept a pending ownership transfer, once the timelock has passed.
    /// @dev Guarded by `nonReentrant` so ownership cannot change mid-`spend`
    ///      via a token hook.
    function acceptOwnership() external nonReentrant {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        uint256 earliest = ownershipTransferAt + OWNERSHIP_DELAY;
        if (block.timestamp < earliest) revert OwnershipTooEarly(earliest);
        address previous = owner;
        owner = msg.sender;
        pendingOwner = address(0);
        ownershipTransferAt = 0;
        emit OwnershipTransferred(previous, msg.sender);
    }

    // Views

    function allowanceOf(address agent)
        external
        view
        returns (uint256 cap, uint256 spent, uint256 expiry, bool revoked)
    {
        Allowance storage a = _allowances[agent][address(token)];
        return (a.cap, a.spent, a.expiry, a.revoked);
    }

    /// @notice v3: an agent's allowance in a specific token.
    function allowanceOfFor(address agent, IERC20 token_)
        external
        view
        returns (uint256 cap, uint256 spent, uint256 expiry, bool revoked)
    {
        Allowance storage a = _allowances[agent][address(token_)];
        return (a.cap, a.spent, a.expiry, a.revoked);
    }

    /// @notice Amount the agent can still spend right now (0 if revoked, expired,
    ///         unknown, paused, or if the cap was lowered to/below what was spent).
    /// @dev The minimum of the unspent cap and the spendable pool.
    function remaining(address agent) external view returns (uint256) {
        return _remaining(agent, token);
    }

    /// @notice v3: amount the agent can still spend right now in a specific token.
    function remainingFor(address agent, IERC20 token_) external view returns (uint256) {
        return _remaining(agent, token_);
    }

    /// @notice Token balance currently held by the wallet (raw balance).
    /// @dev May be HIGHER than `spendableBalance()`: stray transfers are
    ///      held here but not spendable.
    function walletBalance() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    /// @notice v3: raw balance of a specific token held by the wallet.
    function walletBalanceOf(IERC20 token_) external view returns (uint256) {
        return token_.balanceOf(address(this));
    }

    /// @notice Tokens in the spendable pool: deposited via `deposit()` minus
    ///         what left via `withdraw()` / `spend()`. Only this can ever be
    ///         spent or withdrawn; stray transfers are excluded.
    function spendableBalance() external view returns (uint256) {
        return _deposited[address(token)];
    }

    /// @notice v3: spendable pool of a specific token.
    function spendableBalanceOf(IERC20 token_) external view returns (uint256) {
        return _deposited[address(token_)];
    }

    /// @notice v3: the agent's rolling daily cap for a token (0 = unset).
    function dailyCapOf(address agent, IERC20 token_) external view returns (uint256) {
        return _dailyCaps[agent][address(token_)];
    }

    /// @notice v3: amount the agent spent in the last 24h in a token
    ///         (delivered amounts only). 0 when no daily cap is set — the
    ///         window is only recorded while a daily cap exists.
    function dailySpentLast24h(address agent, IERC20 token_) external view returns (uint256 sum) {
        SpendRecord[] storage records = _spendHistory[agent][address(token_)];
        uint256 head = _spendHistoryHead[agent][address(token_)];
        for (uint256 i = head; i < records.length; i++) {
            if (records[i].timestamp + DAILY_WINDOW > block.timestamp) {
                sum += records[i].amount;
            }
        }
    }

    /// @notice v3: whether a token has a deposit ledger. Managed tokens
    ///         cannot be rescued with `rescueToken`.
    function isTokenManaged(IERC20 token_) external view returns (bool) {
        return _managed[address(token_)];
    }

    /// @notice v3: whether `recipient` is allowlisted for `agent` in `token_`.
    function isRecipientAllowed(address agent, IERC20 token_, address recipient)
        external
        view
        returns (bool)
    {
        return _isRecipientAllowed(agent, token_, recipient);
    }
}

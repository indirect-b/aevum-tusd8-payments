// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title AgentAllowanceWallet
/// @notice A single-owner treasury that lets the owner fund a pool of tUSD8 and grant
///         scoped, expiring spending allowances to automated agents.
/// @dev Amounts are in the token's smallest unit (decimals-agnostic). The pool is shared:
///      the sum of all agent caps may exceed the balance, in which case agents are served
///      first-come-first-served and `spend` reverts with `InsufficientBalance`.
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
    error Reentrancy();

    // Events
    event AllowanceSet(address indexed agent, uint256 cap, uint256 expiry);
    event Spent(address indexed agent, address indexed to, uint256 amount);
    event Revoked(address indexed agent);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event TokenRescued(address indexed token, address indexed to, uint256 amount);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    struct Allowance {
        uint256 cap; // max total amount the agent may spend in this grant
        uint256 spent;
        uint256 expiry; // last timestamp (inclusive) at which spending is allowed
        bool revoked;
    }

    /// @notice The payment token (tUSD8) held by this wallet.
    IERC20 public immutable token;
    /// @notice Current owner. Changed only through the two-step transfer below.
    address public owner;
    /// @notice Address that may call `acceptOwnership`, or zero if no transfer is pending.
    address public pendingOwner;

    mapping(address => Allowance) private _allowances;

    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;
    uint256 private _status = _NOT_ENTERED;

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
        emit OwnershipTransferred(address(0), msg.sender);
    }

    /// @notice Pull `amount` tokens from the owner into the wallet. Needs prior `approve`.
    /// @dev Owner-only so nobody can accidentally lock their tokens in a wallet they
    ///      cannot withdraw from.
    function deposit(uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    /// @notice Send `amount` tokens from the wallet back to the owner.
    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 bal = token.balanceOf(address(this));
        if (amount > bal) revert InsufficientBalance(bal, amount);

        token.safeTransfer(owner, amount);
        emit Withdrawn(owner, amount);
    }

    /// @notice Recover a different ERC20 that was sent to this wallet by mistake.
    function rescueToken(IERC20 other, address to, uint256 amount)
        external
        onlyOwner
        nonReentrant
    {
        if (address(other) == address(token)) revert CannotRescueWalletToken();
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();

        other.safeTransfer(to, amount);
        emit TokenRescued(address(other), to, amount);
    }

    /// @notice Create or replace an agent's allowance. Resets `spent` to 0 and clears
    ///         any previous revocation.
    function setAllowance(address agent, uint256 cap, uint256 expiry) external onlyOwner {
        if (agent == address(0)) revert ZeroAddress();
        if (cap == 0) revert InvalidCap();
        if (expiry <= block.timestamp) revert InvalidExpiry(expiry, block.timestamp);

        _allowances[agent] = Allowance({cap: cap, spent: 0, expiry: expiry, revoked: false});
        emit AllowanceSet(agent, cap, expiry);
    }

    /// @notice Immediately stop an agent from spending. Reverts if it never had a grant.
    function revoke(address agent) external onlyOwner {
        Allowance storage a = _allowances[agent];
        if (a.cap == 0) revert NoAllowance();
        a.revoked = true;
        emit Revoked(agent);
    }

    /// @notice Pay `amount` tokens from the wallet to `to`, within the caller's allowance.
    function spend(address to, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (to == address(0)) revert ZeroAddress();

        Allowance storage a = _allowances[msg.sender];

        if (a.cap == 0) revert NoAllowance();
        if (a.revoked) revert AllowanceRevoked();
        if (block.timestamp > a.expiry) revert AllowanceExpired();

        uint256 rem = a.cap - a.spent;
        if (amount > rem) revert ExceedsCap(rem, amount);

        uint256 bal = token.balanceOf(address(this));
        if (amount > bal) revert InsufficientBalance(bal, amount);

        a.spent += amount; // effects before interaction
        token.safeTransfer(to, amount);

        emit Spent(msg.sender, to, amount);
    }

    /// @notice Nominate `newOwner`. They must call `acceptOwnership` to take over;
    ///         calling again replaces the nominee.
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        address previous = owner;
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTransferred(previous, msg.sender);
    }

    function allowanceOf(address agent)
        external
        view
        returns (uint256 cap, uint256 spent, uint256 expiry, bool revoked)
    {
        Allowance storage a = _allowances[agent];
        return (a.cap, a.spent, a.expiry, a.revoked);
    }

    /// @notice Amount the agent can still spend right now (0 if revoked, expired or unknown).
    function remaining(address agent) external view returns (uint256) {
        Allowance storage a = _allowances[agent];
        if (a.revoked || block.timestamp > a.expiry) return 0;
        return a.cap - a.spent;
    }

    function walletBalance() external view returns (uint256) {
        return token.balanceOf(address(this));
    }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/AgentAllowanceWallet.sol";

/// @dev Minimal ERC-20 mock, self-contained so this file stands alone.
contract MockERC20Inv {
    string public name = "Test USD8";
    string public symbol = "tUSD8";
    uint8 public decimals = 8;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) public virtual returns (bool) {
        require(balanceOf[msg.sender] >= amount, "ERC20: insufficient balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "ERC20: insufficient balance");
        require(allowance[from][msg.sender] >= amount, "ERC20: insufficient allowance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// @dev Handler for the invariant suite: the wallet owner, holding the
///      minted tokens, driving every state-changing call the fuzzer can
///      pick. Expected reverts are caught with try/catch; ghost accounting
///      is only updated on success.
contract AllowanceHandler is Test {
    AgentAllowanceWallet public wallet;
    MockERC20Inv public token;

    address[3] public agents = [address(0xA1), address(0xA2), address(0xA3)];
    address[2] public receivers = [address(0xB1), address(0xB2)];

    // Ghost accounting (updated only when the real call succeeds)
    uint256 public totalDeposited;
    uint256 public totalWithdrawn;
    uint256 public totalSpent;
    mapping(address => uint256) public ghostCap;
    mapping(address => uint256) public ghostSpent;
    mapping(address => uint256) public ghostMaxCap; // max cap ever granted
    mapping(address => uint256) public ghostExpiry;
    mapping(address => bool) public ghostRevoked;
    mapping(address => bool) public ghostHasAllowance;

    constructor() {
        token = new MockERC20Inv();
        wallet = new AgentAllowanceWallet(address(token));
        // Handler is the wallet owner (it deployed the wallet).
        token.mint(address(this), 1_000_000e8);
        token.approve(address(wallet), type(uint256).max);
        // v2: spend only pays allowlisted recipients.
        // Per-agent allowlist (bug-fix round): allow both receivers for
        // every agent the handler may spend as.
        for (uint256 i = 0; i < 3; i++) {
            wallet.setRecipientAllowed(agents[i], receivers[0], true);
            wallet.setRecipientAllowed(agents[i], receivers[1], true);
        }
    }

    function deposit(uint256 amount) public {
        amount = bound(amount, 1, 1000e8);
        wallet.deposit(amount);
        totalDeposited += amount;
    }

    function setAllowance(uint8 agentSeed, uint256 cap, uint256 expiryDelta) public {
        address agent = agents[agentSeed % 3];
        cap = bound(cap, 0, 500e8);
        uint256 expiry = block.timestamp + bound(expiryDelta, 0, 30 days);
        wallet.setAllowance(agent, cap, expiry);
        // v2: setAllowance preserves `spent` (cumulative ceiling) and only
        // un-revokes. The cap may now be BELOW what was already spent.
        ghostCap[agent] = cap;
        if (cap > ghostMaxCap[agent]) ghostMaxCap[agent] = cap;
        // ghostSpent[agent] is intentionally NOT reset.
        ghostExpiry[agent] = expiry;
        ghostRevoked[agent] = false;
        ghostHasAllowance[agent] = true;
    }

    function spend(uint8 agentSeed, uint8 toSeed, uint256 amount) public {
        address agent = agents[agentSeed % 3];
        address to = receivers[toSeed % 2];
        amount = bound(amount, 1, 500e8);
        vm.prank(agent);
        try wallet.spend(to, amount) {
            ghostSpent[agent] += amount;
            totalSpent += amount;
        } catch {
            // Expected reverts (no allowance / over cap / revoked / expired /
            // insufficient balance) leave state unchanged — nothing to track.
        }
    }

    function revoke(uint8 agentSeed) public {
        address agent = agents[agentSeed % 3];
        wallet.revoke(agent);
        ghostRevoked[agent] = true;
    }

    function withdraw(uint256 amount) public {
        amount = bound(amount, 1, 1000e8);
        try wallet.withdraw(amount) {
            totalWithdrawn += amount;
        } catch {
            // Reverts when amount > vault balance — state unchanged.
        }
    }

    function warp(uint256 seconds_) public {
        vm.warp(block.timestamp + bound(seconds_, 0, 7 days));
    }
}

/// @notice Invariant + fuzz suite. Invariants run 100 runs x 100 depth
///         (see foundry.toml [invariant]); fuzz tests run 10,000 runs each.
contract AgentAllowanceWalletInvariants is Test {
    AgentAllowanceWallet public wallet;
    MockERC20Inv public token;
    AllowanceHandler public handler;

    address public nobody = address(0xC3);

    function setUp() public {
        handler = new AllowanceHandler();
        wallet = handler.wallet();
        token = handler.token();
        targetContract(address(handler));
    }

    // Invariants

    /// @notice Every token that ever entered the vault is accounted for:
    ///         vault balance == deposited - withdrawn - spent.
    function invariant_tokenConservation() public view {
        uint256 bal = token.balanceOf(address(wallet));
        assertEq(bal, handler.totalDeposited() - handler.totalWithdrawn() - handler.totalSpent());
    }

    /// @notice No agent ever spends more than the largest cap it was ever
    ///         granted (on-chain + ghost agree). Note: in v2 `spent` can exceed
    ///         the CURRENT cap (cap lowered below what was already spent), so
    ///         the bound is against the max cap ever granted, not the current one.
    function invariant_spentNeverExceedsCap() public view {
        for (uint256 i = 0; i < 3; i++) {
            address agent = handler.agents(i);
            (uint256 cap, uint256 spent,,) = wallet.allowanceOf(agent);
            assertLe(spent, handler.ghostMaxCap(agent));
            assertEq(spent, handler.ghostSpent(agent));
            assertEq(cap, handler.ghostCap(agent));
        }
    }

    /// @notice remaining() is min(cap-spent, spendable pool) while live
    ///         (saturating at 0 when the cap was lowered below spent), and 0
    ///         once revoked or expired.
    /// @dev EXPECTATION CHANGE (bug-fix round, BUG-1 + BUG-4): remaining()
    ///      used to be exactly cap-spent; it is now also capped by the
    ///      deposit ledger, so a drained pool reads 0 even with cap left.
    function invariant_remainingMatchesState() public view {
        for (uint256 i = 0; i < 3; i++) {
            address agent = handler.agents(i);
            (uint256 cap, uint256 spent, uint256 expiry, bool revoked) = wallet.allowanceOf(agent);
            uint256 expected;
            if (revoked || block.timestamp > expiry) {
                expected = 0;
            } else {
                uint256 capLeft = cap > spent ? cap - spent : 0;
                uint256 pool = wallet.spendableBalance();
                expected = capLeft < pool ? capLeft : pool;
            }
            assertEq(wallet.remaining(agent), expected);
        }
    }

    /// @notice Total spent can never exceed what was deposited (minus
    ///         what the owner withdrew).
    function invariant_totalSpentBounded() public view {
        assertLe(handler.totalSpent(), handler.totalDeposited() - handler.totalWithdrawn());
    }

    /// @notice An address that was never granted an allowance has no
    ///         allowance and nothing to spend.
    function invariant_noAllowanceWithoutGrant() public view {
        (uint256 cap, uint256 spent, uint256 expiry, bool revoked) = wallet.allowanceOf(nobody);
        assertEq(cap, 0);
        assertEq(spent, 0);
        assertEq(expiry, 0);
        assertEq(revoked, false);
        assertEq(wallet.remaining(nobody), 0);
    }

    // Fuzz tests

    /// @notice Spending any amount up to the cap succeeds and never
    ///         pushes spent past the cap; anything over the cap reverts.
    function testFuzz_spendNeverExceedsCap(uint256 cap, uint256 amount) public {
        // NOTE (sync 2026-11-30): the merged contract rejects a zero cap
        // (InvalidCap), so cap is bounded from 1 here. A zero cap is
        // covered by test_setAllowance_zeroCapReverts in the unit suite.
        cap = bound(cap, 1, 1000e8);
        amount = bound(amount, 0, 2000e8);
        address agent = address(0xA1);
        address receiver = address(0xB1);

        // Fresh wallet with a known deposit (10x the max cap, so the
        // vault balance can never be the binding constraint here).
        MockERC20Inv t = new MockERC20Inv();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(t));
        t.mint(address(this), 10_000e8);
        t.approve(address(w), 10_000e8);
        w.deposit(10_000e8);

        w.setRecipientAllowed(agent, receiver, true); // v2: spend needs an allowlisted recipient
        w.setAllowance(agent, cap, block.timestamp + 1 days);

        if (amount == 0) {
            vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
            vm.prank(agent);
            w.spend(receiver, 0);
            return;
        }
        if (amount > cap) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    AgentAllowanceWallet.ExceedsCap.selector,
                    cap,
                    amount
                )
            );
            vm.prank(agent);
            w.spend(receiver, amount);
            return;
        }
        vm.prank(agent);
        w.spend(receiver, amount);
        (, uint256 spent,,) = w.allowanceOf(agent);
        assertLe(spent, cap);
        assertEq(w.remaining(agent), cap - spent);
    }

    /// @notice Deposit then withdraw conserves tokens exactly.
    function testFuzz_depositWithdrawConservation(uint256 a, uint256 b) public {
        a = bound(a, 1, 10_000e8);
        b = bound(b, 1, a);
        MockERC20Inv t = new MockERC20Inv();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(t));
        t.mint(address(this), a);
        t.approve(address(w), a);
        w.deposit(a);
        w.withdraw(b);
        assertEq(t.balanceOf(address(w)), a - b);
        assertEq(t.balanceOf(address(this)), b);
    }

    /// @notice A revoked allowance can never be spent again.
    function testFuzz_revokeBlocksSpend(uint256 cap, uint256 amount) public {
        cap = bound(cap, 1, 500e8);
        amount = bound(amount, 1, cap);
        address agent = address(0xA1);
        address receiver = address(0xB1);

        MockERC20Inv t = new MockERC20Inv();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(t));
        t.mint(address(this), 1000e8);
        t.approve(address(w), 1000e8);
        w.deposit(1000e8);

        w.setRecipientAllowed(agent, receiver, true); // v2: spend needs an allowlisted recipient
        w.setAllowance(agent, cap, block.timestamp + 1 days);
        w.revoke(agent);

        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        vm.prank(agent);
        w.spend(receiver, amount);
    }
}

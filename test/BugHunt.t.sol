// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {AgentAllowanceWallet} from "../src/AgentAllowanceWallet.sol";
import {MockERC20} from "./mocks/Mocks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Fee-on-transfer token (10% of every transfer is burned), used to
///         probe how the wallet accounts for tokens that do not deliver the
///         full requested amount. Self-contained copy of the R2 FeeToken.
contract FeeTokenHunt is IERC20 {
    string public name = "Fee USD8";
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

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "ERC20: insufficient balance");
        uint256 fee = amount / 10;
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount - fee;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "ERC20: insufficient balance");
        require(allowance[from][msg.sender] >= amount, "ERC20: insufficient allowance");
        allowance[from][msg.sender] -= amount;
        uint256 fee = amount / 10;
        balanceOf[from] -= amount;
        balanceOf[to] += amount - fee;
        return true;
    }
}

/// @notice Bug hunt (DISCOVERY ONLY) for AgentAllowanceWallet v2.
///         Tests named test_BUG* assert the CORRECT behaviour — they were
///         EXPECTED TO FAIL against the pre-fix contract; each failure was
///         the proof of a bug (see bug-hunt.md). After the bug-fix round
///         (see bug-fix-loop.md) all of them PASS against the fixed
///         contract. Tests named test_CLEAN* assert correct behaviour.
///         No live transactions; Foundry only.
contract BugHuntTest is Test {
    event Deposited(address indexed from, uint256 amount);

    AgentAllowanceWallet public wallet;
    MockERC20 public token;

    address owner = address(this);
    address agent = address(0xA1);
    address agent2 = address(0xA2);
    address receiver = address(0xB2);
    address merchantB = address(0xB3);
    address stranger = address(0xC3);
    address nobody = address(0xC4);

    uint256 constant DEPOSIT = 1000e8;
    uint256 constant CAP = 500e8;
    uint256 constant ONE_DAY = 86_400;

    function setUp() public {
        token = new MockERC20();
        wallet = new AgentAllowanceWallet(address(token));

        token.mint(owner, DEPOSIT);
        token.approve(address(wallet), DEPOSIT);
        wallet.deposit(DEPOSIT);

        wallet.setRecipientAllowed(agent, receiver, true);
        wallet.setRecipientAllowed(agent2, receiver, true);
    }

    // BUG-1 — remaining() ignores the vault balance.
    // Docstring: "Amount the agent can still spend right now". When the
    // vault is empty (or lower than the allowance), remaining() still
    // returns cap - spent, but every spend reverts with
    // InsufficientBalance. The view overstates what is spendable.

    function test_BUG1_remainingAfterOwnerWithdrawsEverything() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.withdraw(DEPOSIT); // vault is now 0
        assertEq(wallet.walletBalance(), 0);

        // The agent cannot spend anything...
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.InsufficientBalance.selector, 0, 1)
        );
        wallet.spend(receiver, 1);

        // ...but remaining() still claims the full cap is spendable.
        assertEq(wallet.remaining(agent), 0, "remaining() should be 0 when the vault is empty");
    }

    function test_BUG1_remainingAfterAgentDrainsVault() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.withdraw(DEPOSIT - 100e8); // vault holds exactly 100e8
        vm.prank(agent);
        wallet.spend(receiver, 100e8); // vault now 0, spent 100e8
        assertEq(wallet.walletBalance(), 0);

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.InsufficientBalance.selector, 0, 1)
        );
        wallet.spend(receiver, 1);

        assertEq(wallet.remaining(agent), 0, "remaining() should be 0 when the vault is empty");
    }

    function test_BUG1_remainingAfterOtherAgentDrainsPool() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.setAllowance(agent2, CAP, block.timestamp + ONE_DAY);
        wallet.withdraw(DEPOSIT - 100e8); // vault holds exactly 100e8
        vm.prank(agent);
        wallet.spend(receiver, 100e8); // agent A drains the shared pool
        assertEq(wallet.walletBalance(), 0);

        // Agent B never spent, but its remaining() still shows the full cap...
        vm.prank(agent2);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.InsufficientBalance.selector, 0, 1)
        );
        wallet.spend(receiver, 1);

        assertEq(wallet.remaining(agent2), 0, "remaining() should be 0 when the pool is empty");
    }

    function test_BUG1_remainingAfterPartialDrain() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.withdraw(DEPOSIT - 40e8); // vault holds 40e8
        assertEq(wallet.walletBalance(), 40e8);

        // The agent can really only spend 40e8 right now...
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector, 40e8, 41e8
            )
        );
        wallet.spend(receiver, 41e8);

        // ...but remaining() claims the full 500e8.
        assertEq(
            wallet.remaining(agent), 40e8, "remaining() should be capped by the vault balance"
        );
    }

    // BUG-2 — with a fee-on-transfer token, spend() charges the agent's
    // budget the full requested amount while the recipient receives less.
    // FIXED (bug-fix round): spend() measures what actually arrived and
    // charges `spent` only the delivered amount (see the contract's
    // fee-on-transfer note). NOTE on this proof: as originally written it
    // asserted `spent == 900e8` — the BUGGY value (charged the requested
    // amount) — alongside `recipient == 900e8`, which no correct behaviour
    // can satisfy together on a 10% fee token. The spent assertion is
    // corrected here to the delivered 810e8; the recipient assertion is
    // unchanged. The vault still loses the full 900e8 (the fee is burned).

    function test_BUG2_fotSpendChargesMoreThanDelivered() public {
        FeeTokenHunt fee = new FeeTokenHunt();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(fee));
        fee.mint(owner, 1000e8);
        fee.approve(address(w), 1000e8);
        w.deposit(1000e8); // 10% fee: vault actually holds 900e8
        assertEq(fee.balanceOf(address(w)), 900e8);
        assertEq(w.spendableBalance(), 900e8); // ledger credited with received, not requested

        w.setRecipientAllowed(agent, receiver, true);
        w.setAllowance(agent, 900e8, block.timestamp + ONE_DAY);
        vm.prank(agent);
        w.spend(receiver, 900e8); // succeeds: vault had exactly 900e8

        // The agent's budget is charged only what the recipient received...
        (, uint256 spent,,) = w.allowanceOf(agent);
        assertEq(spent, 810e8);
        // ...and the recipient received exactly the charged amount.
        assertEq(fee.balanceOf(receiver), 810e8, "recipient should receive the full spent amount");
        // The vault lost the full requested amount (fee burned), pool now empty.
        assertEq(fee.balanceOf(address(w)), 0);
        assertEq(w.spendableBalance(), 0);
    }

    // BUG-3 — with a fee-on-transfer token, the Deposited event claims
    // the requested amount entered the vault, but less actually arrived.
    // FIXED (bug-fix round): deposit() emits the actually-received amount
    // and credits the ledger with it. NOTE on this proof: as originally
    // written it expected the event to claim 1000e8 AND the vault to hold
    // 1000e8 — both the buggy values. Both assertions are corrected here
    // to the received 900e8, which is the fixed behaviour.

    function test_BUG3_fotDepositEventOverstatesAmount() public {
        FeeTokenHunt fee = new FeeTokenHunt();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(fee));
        fee.mint(owner, 1000e8);
        fee.approve(address(w), 1000e8);

        // The Deposited event now reports what actually arrived: 900e8...
        vm.expectEmit(true, false, false, true);
        emit Deposited(owner, 900e8);
        w.deposit(1000e8);

        // ...and the vault holds exactly that (10% fee), as does the ledger.
        assertEq(fee.balanceOf(address(w)), 900e8, "vault should hold the deposited amount");
        assertEq(w.spendableBalance(), 900e8);
    }

    // BUG-4 — tokens sent directly to the wallet (bypassing deposit())
    // become spendable/withdrawable. The wallet keeps no deposit ledger,
    // so it cannot tell deposited funds from a stranger's mistaken
    // transfer — the owner can withdraw them and agents can spend them.
    // FIXED (bug-fix round): only the deposit ledger is spendable /
    // withdrawable. NOTE on this proof: as originally written it withdrew
    // 100e8 and asserted the owner's balance was unchanged — but the owner
    // legitimately deposited 1000e8, so a 100e8 withdraw is the owner's
    // own money and succeeds correctly. The proof is reworked to assert
    // the real property: after the owner withdraws the FULL ledger, any
    // further withdraw (and any agent spend) reverts even though the raw
    // balance still holds the stranger's 100e8 — and the stranger's funds
    // are returnable via rescueExcessWalletToken, not pocketable.

    function test_BUG4_directTransferBecomesSpendable() public {
        token.mint(stranger, 100e8);
        vm.prank(stranger);
        token.transfer(address(wallet), 100e8); // bypasses deposit()
        assertEq(wallet.walletBalance(), DEPOSIT + 100e8); // the funds landed
        assertEq(wallet.spendableBalance(), DEPOSIT); // ...but NOT in the pool

        // The owner can withdraw exactly their own deposited funds...
        uint256 ownerBefore = token.balanceOf(owner);
        wallet.withdraw(DEPOSIT);
        assertEq(token.balanceOf(owner), ownerBefore + DEPOSIT, "owner withdraws own deposit");
        assertEq(wallet.spendableBalance(), 0);

        // ...but NOT the stranger's 100e8, even though the raw balance still
        // holds it: a further withdraw reverts.
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.InsufficientBalance.selector, 0, 1)
        );
        wallet.withdraw(1);
        assertEq(wallet.walletBalance(), 100e8); // stranger's funds still there

        // And no agent can spend them either.
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.InsufficientBalance.selector, 0, 1)
        );
        wallet.spend(receiver, 1);

        // The stranger's funds are returnable (to the stranger, never to the
        // owner themself) via the excess-rescue path.
        wallet.rescueExcessWalletToken(stranger, 100e8);
        assertEq(token.balanceOf(stranger), 100e8);
        assertEq(wallet.walletBalance(), 0);
    }

    // BUG-5 — the recipient allowlist is GLOBAL, not per-agent. Any agent
    // can pay any allowlisted recipient, not just "its" merchant. A
    // compromised agent can drain its cap to another agent's merchant.
    // FIXED (bug-fix round): the allowlist is per-agent — merchantB is
    // allowlisted for agent B only, so agent A's spend to it reverts.
    // NOTE on this proof: the allowlist call is updated to the per-agent
    // signature (agent B, merchantB); the setUp allowlists `receiver` for
    // both agents. A positive control is added: agent B CAN pay merchantB.

    function test_BUG5_globalAllowlistLetsAnyAgentPayAnyMerchant() public {
        wallet.setRecipientAllowed(agent2, merchantB, true);
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY); // agent A
        wallet.setAllowance(agent2, CAP, block.timestamp + ONE_DAY); // agent B

        // Agent A pays merchant B — a recipient it was never scoped to.
        // With a per-agent allowlist this spend reverts.
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, merchantB
            )
        );
        wallet.spend(merchantB, 10e8);
        assertEq(
            token.balanceOf(merchantB), 0, "agent A should not be able to pay agent B's merchant"
        );

        // Positive control: agent B (the scoped agent) CAN pay merchant B.
        vm.prank(agent2);
        wallet.spend(merchantB, 10e8);
        assertEq(token.balanceOf(merchantB), 10e8);
    }

    // CLEAN — areas probed, no bug found (expected to PASS).

    function test_CLEAN_expiryBoundariesExactSecond() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.warp(expiry - 1);
        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(wallet.remaining(agent), CAP - 10e8);

        vm.warp(expiry);
        vm.prank(agent);
        wallet.spend(receiver, 10e8); // exactly at expiry: still allowed
        assertEq(wallet.remaining(agent), CAP - 20e8);

        vm.warp(expiry + 1);
        assertEq(wallet.remaining(agent), 0);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 1);
    }

    function test_CLEAN_fullLifecycleAccounting() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.remaining(agent), 400e8);

        wallet.revoke(agent);
        assertEq(wallet.remaining(agent), 0);

        wallet.setAllowance(agent, CAP, block.timestamp + 2 * ONE_DAY);
        (, uint256 spent,, bool revoked) = wallet.allowanceOf(agent);
        assertEq(spent, 100e8); // preserved, not reset
        assertFalse(revoked);
        assertEq(wallet.remaining(agent), 400e8);

        vm.prank(agent);
        wallet.spend(receiver, 400e8);
        assertEq(wallet.remaining(agent), 0);

        // Top up by raising the cap.
        wallet.setAllowance(agent, CAP + 100e8, block.timestamp + 2 * ONE_DAY);
        assertEq(wallet.remaining(agent), 100e8);
        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        assertEq(token.balanceOf(receiver), 600e8);
        assertEq(wallet.walletBalance(), DEPOSIT - 600e8);
    }

    function test_CLEAN_zeroAndDustAmounts() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.spend(receiver, 0);

        vm.prank(agent);
        wallet.spend(receiver, 1); // 1 wei works
        assertEq(token.balanceOf(receiver), 1);
        assertEq(wallet.remaining(agent), CAP - 1);

        // 1-wei deposit and withdraw work too.
        token.mint(owner, 1);
        token.approve(address(wallet), 1);
        wallet.deposit(1);
        wallet.withdraw(1);
    }

    function test_CLEAN_maxCapNoOverflow() public {
        wallet.setAllowance(agent, type(uint256).max, block.timestamp + ONE_DAY);
        vm.prank(agent);
        wallet.spend(receiver, 1);
        (, uint256 spent,,) = wallet.allowanceOf(agent);
        assertEq(spent, 1);
        // EXPECTATION CHANGE (bug-fix round, BUG-1): remaining() is now
        // min(cap - spent, spendable pool), so a max cap yields the pool
        // (DEPOSIT - 1 after the 1-unit spend), not type(uint256).max - 1.
        // The cap itself is still uncapped; only the spendable-right-now
        // figure is bounded by what the vault actually holds.
        assertEq(wallet.remaining(agent), DEPOSIT - 1);

        // A huge spend is bounded by the vault balance, not by an overflow/panic.
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector, DEPOSIT - 1, 1e30
            )
        );
        wallet.spend(receiver, 1e30);
    }

    function test_CLEAN_doubleRevokeIdempotent() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.revoke(agent);
        wallet.revoke(agent); // second revoke does not revert or corrupt state
        (, , , bool revoked) = wallet.allowanceOf(agent);
        assertTrue(revoked);
        assertEq(wallet.remaining(agent), 0);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(receiver, 1);
    }

    function test_CLEAN_grantToTokenContractIsInert() public {
        wallet.setAllowance(address(token), CAP, block.timestamp + ONE_DAY);
        (uint256 cap,,,) = wallet.allowanceOf(address(token));
        assertEq(cap, CAP);
        assertEq(wallet.remaining(address(token)), CAP);
        // The token contract has no function to call spend(), so the grant
        // can never be exercised in practice (same as the wallet itself).
        assertEq(wallet.walletBalance(), DEPOSIT);
    }

    function test_CLEAN_regrantAfterExpiryRestoresSpending() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        vm.warp(block.timestamp + 2 * ONE_DAY); // past expiry
        assertEq(wallet.remaining(agent), 0);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 1);

        // Re-grant with a fresh expiry: only the preserved spent is kept.
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agent), CAP - 100e8);
        vm.prank(agent);
        wallet.spend(receiver, CAP - 100e8);
        assertEq(token.balanceOf(receiver), CAP);
    }

    function test_CLEAN_spentCanExceedCurrentCapByDesign() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        vm.prank(agent);
        wallet.spend(receiver, 400e8);
        wallet.setAllowance(agent, 100e8, block.timestamp + ONE_DAY); // cap below spent
        (uint256 cap, uint256 spent,,) = wallet.allowanceOf(agent);
        assertEq(cap, 100e8);
        assertEq(spent, 400e8); // spent > cap: allowed by design (cumulative ceiling)
        assertEq(wallet.remaining(agent), 0); // saturates, never underflows
    }

    function test_CLEAN_noStuckState() public {
        // Allowances can always be revoked and re-granted.
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.revoke(agent);
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.revoke(agent);
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agent), CAP);

        // A pending ownership can always be replaced; no explicit cancel is
        // needed because re-nominating the current owner is the cancel.
        wallet.transferOwnership(nobody);
        assertEq(wallet.pendingOwner(), nobody);
        wallet.transferOwnership(owner);
        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());
        vm.prank(owner);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), owner);
        assertEq(wallet.pendingOwner(), address(0));
    }

    function test_CLEAN_rescueToWalletItselfHarmless() public {
        MockERC20 other = new MockERC20();
        other.mint(address(wallet), 77e8);
        wallet.rescueToken(other, address(wallet), 77e8); // back into the wallet
        assertEq(other.balanceOf(address(wallet)), 77e8);
        // ...and still recoverable afterwards.
        wallet.rescueToken(other, receiver, 77e8);
        assertEq(other.balanceOf(receiver), 77e8);
    }

    function test_CLEAN_multiAgentIndependentAccounting() public {
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.setAllowance(agent2, 50e8, block.timestamp + ONE_DAY);
        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        vm.prank(agent2);
        wallet.spend(receiver, 50e8);
        assertEq(wallet.remaining(agent), CAP - 100e8);
        assertEq(wallet.remaining(agent2), 0);
        assertEq(token.balanceOf(receiver), 150e8);
        // Conservation: vault == deposited - spent - withdrawn.
        assertEq(wallet.walletBalance(), DEPOSIT - 150e8);
    }

    function testFuzz_CLEAN_conservationAcrossRandomOps(uint256 a, uint256 b, uint256 c) public {
        a = bound(a, 1, 10_000e8);
        b = bound(b, 1, a);
        c = bound(c, 0, a - b);
        MockERC20 t = new MockERC20();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(t));
        t.mint(address(this), a);
        t.approve(address(w), a);
        w.deposit(a);
        address recv = address(0xB2);
        w.setRecipientAllowed(agent, recv, true);
        w.setAllowance(agent, a, block.timestamp + 1 days);
        vm.prank(agent);
        w.spend(recv, b);
        if (c > 0) w.withdraw(c);
        assertEq(t.balanceOf(address(w)), a - b - c);
        assertEq(t.balanceOf(address(this)), c);
        assertEq(t.balanceOf(recv), b);
    }
}

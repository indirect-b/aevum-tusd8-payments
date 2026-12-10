// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {AgentAllowanceWallet} from "../src/AgentAllowanceWallet.sol";
import {MockERC20, FalseReturnToken, HookToken, ReentrantAgent} from "./mocks/Mocks.sol";

contract AgentAllowanceWalletTest is Test {
    event AllowanceSet(address indexed agent, uint256 cap, uint256 expiry);
    event Spent(address indexed agent, address indexed to, uint256 amount);
    event Revoked(address indexed agent);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event TokenRescued(address indexed token, address indexed to, uint256 amount);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    AgentAllowanceWallet public wallet;
    MockERC20 public token;

    address owner = address(this);
    address agent = address(0xA1);
    address receiver = address(0xB2);
    address nobody = address(0xC3);

    uint256 constant DEPOSIT = 1000e8;
    uint256 constant CAP = 500e8;
    uint256 constant ONE_DAY = 86_400;

    function setUp() public {
        token = new MockERC20();
        wallet = new AgentAllowanceWallet(address(token));

        token.mint(owner, DEPOSIT);
        token.approve(address(wallet), DEPOSIT);
        wallet.deposit(DEPOSIT);

        // BEHAVIOUR CHANGE (v2): spend only pays allowlisted recipients.
        // The shared `receiver` used by most tests is allowlisted here.
        wallet.setRecipientAllowed(agent, receiver, true);
    }

    function _grant() internal returns (uint256 expiry) {
        expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);
    }

    // constructor

    function test_constructor_setsOwnerAndToken() public view {
        assertEq(wallet.owner(), owner);
        assertEq(address(wallet.token()), address(token));
        assertEq(wallet.pendingOwner(), address(0));
    }

    function test_constructor_zeroTokenReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        new AgentAllowanceWallet(address(0));
    }

    // setAllowance

    function test_setAllowance_byOwner() public {
        uint256 expiry = _grant();
        (uint256 cap, uint256 spent, uint256 exp, bool revoked) = wallet.allowanceOf(agent);
        assertEq(cap, CAP);
        assertEq(spent, 0);
        assertEq(exp, expiry);
        assertFalse(revoked);
    }

    function test_setAllowance_emitsEvent() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        vm.expectEmit(true, false, false, true);
        emit AllowanceSet(agent, CAP, expiry);
        wallet.setAllowance(agent, CAP, expiry);
    }

    function test_setAllowance_nonOwnerReverts() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
    }

    function test_setAllowance_zeroAgentReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.setAllowance(address(0), CAP, block.timestamp + ONE_DAY);
    }

    function test_setAllowance_zeroCapReverts() public {
        vm.expectRevert(AgentAllowanceWallet.InvalidCap.selector);
        wallet.setAllowance(agent, 0, block.timestamp + ONE_DAY);
    }

    function test_setAllowance_pastExpiryReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InvalidExpiry.selector, block.timestamp, block.timestamp
            )
        );
        wallet.setAllowance(agent, CAP, block.timestamp);
    }

    // BEHAVIOUR CHANGE (v2, attack 1-3 fix): setAllowance NO LONGER resets
    // `spent` — the cap is a cumulative ceiling, so a "reduced" cap is not
    // a fresh grant. The old test asserted spent == 0 after a re-grant;
    // that behaviour was the bug.
    function test_setAllowance_preservesSpent() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        (, uint256 spent,,) = wallet.allowanceOf(agent);
        assertEq(spent, 100e8);
        assertEq(wallet.remaining(agent), CAP - 100e8);
    }

    function test_setAllowance_capReductionBelowSpentLeavesZeroRemaining() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, 400e8);

        // "Reduce" the cap to 100e8 — below the 400e8 already spent.
        wallet.setAllowance(agent, 100e8, block.timestamp + ONE_DAY);
        (, uint256 spent,,) = wallet.allowanceOf(agent);
        assertEq(spent, 400e8);
        assertEq(wallet.remaining(agent), 0);

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 0, 1)
        );
        wallet.spend(receiver, 1);
    }

    function test_setAllowance_topUpByRaisingCap() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, CAP); // cap fully used

        // Top up with a fresh 200e8 budget: new cap = spent + new budget.
        wallet.setAllowance(agent, CAP + 200e8, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agent), 200e8);

        vm.prank(agent);
        wallet.spend(receiver, 200e8);
        assertEq(token.balanceOf(receiver), CAP + 200e8);
    }

    // spend

    function test_spend_withinCap() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        assertEq(token.balanceOf(receiver), 100e8);
        assertEq(wallet.remaining(agent), CAP - 100e8);
    }

    function test_spend_emitsSpent() public {
        _grant();
        vm.expectEmit(true, true, false, true);
        emit Spent(agent, receiver, 50e8);
        vm.prank(agent);
        wallet.spend(receiver, 50e8);
    }

    function test_spend_remainingDecreases() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, 200e8);
        assertEq(wallet.remaining(agent), CAP - 200e8);

        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.remaining(agent), CAP - 300e8);
    }

    function test_spend_exactCapSucceeds() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, CAP);
        assertEq(wallet.remaining(agent), 0);
    }

    function test_spend_overCapReverts() public {
        _grant();
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, CAP, CAP + 1)
        );
        wallet.spend(receiver, CAP + 1);
    }

    function test_spend_cumulativeOverCapReverts() public {
        _grant();
        vm.startPrank(agent);
        wallet.spend(receiver, CAP - 10e8);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 10e8, 10e8 + 1)
        );
        wallet.spend(receiver, 10e8 + 1);
        vm.stopPrank();
    }

    function test_spend_afterRevokeReverts() public {
        _grant();
        wallet.revoke(agent);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(receiver, 1);
    }

    function test_spend_afterExpiryReverts() public {
        uint256 expiry = _grant();
        vm.warp(expiry + 1);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 1);
    }

    function test_spend_atExactlyExpiry_succeeds_then_pastExpiry_reverts() public {
        uint256 expiry = _grant();

        vm.warp(expiry);
        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(token.balanceOf(receiver), 10e8);

        vm.warp(expiry + 1);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 10e8);
    }

    function test_spend_nonAgentReverts() public {
        // SETUP CHANGE (bug-fix round, BUG-5 per-agent allowlist): `nobody`
        // has no allowlist entry, so without this the spend would revert at
        // the allowlist gate instead of the allowance gate. Allowlisting the
        // receiver for `nobody` isolates the check under test: an address
        // with no grant still cannot spend.
        wallet.setRecipientAllowed(nobody, receiver, true);
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NoAllowance.selector);
        wallet.spend(receiver, 1);
    }

    function test_spend_exceedsContractBalanceReverts() public {
        wallet.setAllowance(agent, DEPOSIT * 10, block.timestamp + ONE_DAY);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector, DEPOSIT, DEPOSIT + 1
            )
        );
        wallet.spend(receiver, DEPOSIT + 1);
    }

    function test_spend_zeroAmountReverts() public {
        _grant();
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.spend(receiver, 0);
    }

    function test_spend_zeroRecipientReverts() public {
        _grant();
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.spend(address(0), 1);
    }

    function test_spend_twoAgentsAreIndependent() public {
        address agent2 = address(0xA2);
        _grant();
        wallet.setAllowance(agent2, 50e8, block.timestamp + ONE_DAY);
        wallet.setRecipientAllowed(agent2, receiver, true);

        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        assertEq(wallet.remaining(agent), CAP - 100e8);
        assertEq(wallet.remaining(agent2), 50e8);
    }

    // revoke

    function test_revoke_emitsEvent() public {
        _grant();
        vm.expectEmit(true, false, false, false);
        emit Revoked(agent);
        wallet.revoke(agent);
    }

    function test_revoke_nonOwnerReverts() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.revoke(agent);
    }

    function test_revoke_unknownAgentReverts() public {
        vm.expectRevert(AgentAllowanceWallet.NoAllowance.selector);
        wallet.revoke(nobody);
    }

    function test_remaining_zeroIfRevoked() public {
        _grant();
        wallet.revoke(agent);
        assertEq(wallet.remaining(agent), 0);
    }

    function test_remaining_zeroIfExpired() public {
        uint256 expiry = _grant();
        vm.warp(expiry + 1);
        assertEq(wallet.remaining(agent), 0);
    }

    function test_remaining_zeroForUnknownAgent() public view {
        assertEq(wallet.remaining(nobody), 0);
    }

    // BEHAVIOUR CHANGE (v2, attacks 4-1/4-2 fix): a re-grant after revoke
    // clears `revoked` but does NOT reset `spent` — the old test asserted a
    // full fresh CAP after re-granting, which was the cap-reset bug.
    function test_reGrantAfterRevoke() public {
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        wallet.revoke(agent);
        assertEq(wallet.remaining(agent), 0);

        uint256 newExpiry = block.timestamp + 2 * ONE_DAY;
        wallet.setAllowance(agent, CAP, newExpiry);

        (uint256 cap, uint256 spent, uint256 exp, bool revoked) = wallet.allowanceOf(agent);
        assertEq(cap, CAP);
        assertEq(spent, 100e8); // preserved, not reset
        assertEq(exp, newExpiry);
        assertFalse(revoked);

        // Only the unspent remainder is left; a full-CAP spend now reverts.
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsCap.selector, CAP - 100e8, CAP
            )
        );
        wallet.spend(receiver, CAP);

        // Top up to a fresh full budget by raising the cap.
        wallet.setAllowance(agent, CAP + 100e8, newExpiry);
        vm.prank(agent);
        wallet.spend(receiver, CAP);
        assertEq(token.balanceOf(receiver), 100e8 + CAP);
    }

    // deposit / withdraw

    function test_deposit_increasesBalance() public {
        token.mint(owner, 500e8);
        token.approve(address(wallet), 500e8);
        vm.expectEmit(true, false, false, true);
        emit Deposited(owner, 500e8);
        wallet.deposit(500e8);

        assertEq(wallet.walletBalance(), DEPOSIT + 500e8);
    }

    function test_deposit_nonOwnerReverts() public {
        token.mint(nobody, 100e8);
        vm.startPrank(nobody);
        token.approve(address(wallet), 100e8);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.deposit(100e8);
        vm.stopPrank();
    }

    function test_deposit_withoutApprovalReverts() public {
        token.mint(owner, 100e8);
        vm.expectRevert();
        wallet.deposit(100e8);
    }

    function test_deposit_zeroAmountReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.deposit(0);
    }

    function test_withdraw_byOwner() public {
        uint256 before = token.balanceOf(owner);
        vm.expectEmit(true, false, false, true);
        emit Withdrawn(owner, 100e8);
        wallet.withdraw(100e8);
        assertEq(token.balanceOf(owner), before + 100e8);
    }

    function test_withdraw_nonOwnerReverts() public {
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
    }

    function test_withdraw_agentCannotWithdraw() public {
        _grant();
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
    }

    function test_withdraw_moreThanBalanceReverts() public {
        uint256 bal = token.balanceOf(address(wallet));
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector, bal, bal + 1
            )
        );
        wallet.withdraw(bal + 1);
    }

    function test_withdraw_zeroAmountReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.withdraw(0);
    }

    function test_withdraw_blocksLaterSpend() public {
        _grant();
        wallet.withdraw(DEPOSIT);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.InsufficientBalance.selector, 0, 1)
        );
        wallet.spend(receiver, 1);
    }

    // rescueToken

    function test_rescueToken_recoversOtherToken() public {
        MockERC20 other = new MockERC20();
        other.mint(address(wallet), 77e8);

        vm.expectEmit(true, true, false, true);
        emit TokenRescued(address(other), receiver, 77e8);
        wallet.rescueToken(other, receiver, 77e8);
        assertEq(other.balanceOf(receiver), 77e8);
    }

    function test_rescueToken_walletTokenReverts() public {
        vm.expectRevert(AgentAllowanceWallet.CannotRescueWalletToken.selector);
        wallet.rescueToken(token, receiver, 1);
    }

    function test_rescueToken_nonOwnerReverts() public {
        MockERC20 other = new MockERC20();
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.rescueToken(other, receiver, 1);
    }

    function test_rescueToken_zeroChecks() public {
        MockERC20 other = new MockERC20();
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.rescueToken(other, address(0), 1);
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.rescueToken(other, receiver, 0);
    }

    // ownership

    // BEHAVIOUR CHANGE (v2, ownership timelock): acceptOwnership only works
    // OWNERSHIP_DELAY after nomination, so the test warps past the delay.
    function test_ownership_twoStepTransfer() public {
        vm.expectEmit(true, true, false, false);
        emit OwnershipTransferStarted(owner, nobody);
        wallet.transferOwnership(nobody);
        assertEq(wallet.owner(), owner); // not changed until accepted
        assertEq(wallet.pendingOwner(), nobody);

        // Immediate accept is blocked by the timelock.
        // NOTE: compute `earliest` BEFORE prank — vm.prank only covers the
        // next call, and the OWNERSHIP_DELAY() read would consume it.
        uint256 earliest = block.timestamp + wallet.OWNERSHIP_DELAY();
        vm.prank(nobody);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.OwnershipTooEarly.selector, earliest
            )
        );
        wallet.acceptOwnership();

        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());

        vm.expectEmit(true, true, false, false);
        emit OwnershipTransferred(owner, nobody);
        vm.prank(nobody);
        wallet.acceptOwnership();

        assertEq(wallet.owner(), nobody);
        assertEq(wallet.pendingOwner(), address(0));

        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1); // old owner lost its powers
    }

    function test_ownership_onlyPendingCanAccept() public {
        wallet.transferOwnership(nobody);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.NotPendingOwner.selector);
        wallet.acceptOwnership();
    }

    function test_ownership_zeroAddressReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.transferOwnership(address(0));
    }

    function test_ownership_nonOwnerCannotNominate() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.transferOwnership(nobody);
    }

    // recipient allowlist (v2)

    function test_allowlist_spendToNonAllowlistedReverts() public {
        _grant();
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, nobody
            )
        );
        wallet.spend(nobody, 1);
    }

    function test_allowlist_allowThenDisallow() public {
        _grant();
        assertFalse(wallet.allowedRecipients(agent, nobody));

        wallet.setRecipientAllowed(agent, nobody, true);
        assertTrue(wallet.allowedRecipients(agent, nobody));
        vm.prank(agent);
        wallet.spend(nobody, 10e8);
        assertEq(token.balanceOf(nobody), 10e8);

        wallet.setRecipientAllowed(agent, nobody, false);
        assertFalse(wallet.allowedRecipients(agent, nobody));
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, nobody
            )
        );
        wallet.spend(nobody, 1);
    }

    function test_allowlist_nonOwnerCannotManage() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setRecipientAllowed(agent, receiver, true);
    }

    function test_allowlist_walletAndTokenCanNeverBeAllowed() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, address(wallet)
            )
        );
        wallet.setRecipientAllowed(agent, address(wallet), true);

        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, address(token)
            )
        );
        wallet.setRecipientAllowed(agent, address(token), true);

        // ...and spending to them reverts even without the allowlist.
        _grant();
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, address(wallet)
            )
        );
        wallet.spend(address(wallet), 1);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, address(token)
            )
        );
        wallet.spend(address(token), 1);
    }

    // max expiry (v2)

    function test_setAllowance_farFutureExpiryReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InvalidExpiry.selector,
                block.timestamp + 3650 days,
                block.timestamp
            )
        );
        wallet.setAllowance(agent, CAP, block.timestamp + 3650 days);
    }

    function test_setAllowance_maxExpiryExactlyAllowed() public {
        wallet.setAllowance(agent, CAP, block.timestamp + 365 days);
        (,, uint256 expiry,) = wallet.allowanceOf(agent);
        assertEq(expiry, block.timestamp + 365 days);

        // One second past the max is rejected.
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InvalidExpiry.selector,
                block.timestamp + 365 days + 1,
                block.timestamp
            )
        );
        wallet.setAllowance(agent, CAP, block.timestamp + 365 days + 1);
    }

    // ownership timelock (v2)

    function test_ownership_renominationRestartsDelay() public {
        wallet.transferOwnership(nobody);
        vm.warp(block.timestamp + 12 hours); // halfway through the delay

        // Re-nominating someone else restarts the clock from now.
        wallet.transferOwnership(agent);
        uint256 earliest = block.timestamp + wallet.OWNERSHIP_DELAY();

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.OwnershipTooEarly.selector, earliest
            )
        );
        wallet.acceptOwnership();

        // The first nominee can no longer accept either.
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotPendingOwner.selector);
        wallet.acceptOwnership();

        vm.warp(earliest);
        vm.prank(agent);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), agent);
    }

    function test_ownership_acceptAtExactlyDelaySucceeds() public {
        wallet.transferOwnership(nobody);
        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());
        vm.prank(nobody);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), nobody);
    }

    // token edge cases

    function test_spend_tokenReturningFalseReverts_andRollsBack() public {
        FalseReturnToken bad = new FalseReturnToken();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(bad));
        // FUNDING CHANGE (bug-fix round, BUG-4 ledger): this test used to
        // mint straight to the wallet, bypassing deposit() — under the ledger
        // those tokens are not spendable, so the spend would revert with
        // InsufficientBalance before reaching the token transfer. Fund via
        // deposit() instead, so the revert under test still comes from the
        // spend's safeTransfer returning false.
        bad.mint(address(this), 100e8);
        bad.approve(address(w), 100e8);
        w.deposit(100e8);
        w.setRecipientAllowed(agent, receiver, true);
        w.setAllowance(agent, 50e8, block.timestamp + ONE_DAY);

        vm.prank(agent);
        vm.expectRevert(); // SafeERC20FailedOperation
        w.spend(receiver, 10e8);

        assertEq(w.remaining(agent), 50e8); // `spent` was rolled back
    }

    function test_spend_reentrancyBlocked() public {
        HookToken hook = new HookToken();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(hook));
        ReentrantAgent attacker = new ReentrantAgent(w);

        hook.mint(address(this), 100e8);
        hook.approve(address(w), 100e8);
        w.deposit(100e8);
        w.setRecipientAllowed(address(attacker), address(attacker), true);
        w.setAllowance(address(attacker), 50e8, block.timestamp + ONE_DAY);

        attacker.attack(10e8);

        assertTrue(attacker.reentered());
        assertEq(attacker.caught(), AgentAllowanceWallet.Reentrancy.selector);
        assertEq(w.remaining(address(attacker)), 40e8); // only the first spend counted
    }

    // fuzz

    function testFuzz_spend_withinCapAlwaysWorks(uint256 amount) public {
        amount = bound(amount, 1, CAP);
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, amount);
        assertEq(token.balanceOf(receiver), amount);
        assertEq(wallet.remaining(agent), CAP - amount);
    }

    function testFuzz_spend_overCapAlwaysReverts(uint256 amount) public {
        amount = bound(amount, CAP + 1, type(uint128).max);
        _grant();
        vm.prank(agent);
        vm.expectRevert();
        wallet.spend(receiver, amount);
    }

    function testFuzz_spend_totalNeverExceedsCap(uint256 a, uint256 b) public {
        a = bound(a, 1, CAP);
        b = bound(b, 1, CAP);
        _grant();

        vm.prank(agent);
        wallet.spend(receiver, a);

        vm.prank(agent);
        if (a + b > CAP) {
            vm.expectRevert();
            wallet.spend(receiver, b);
            assertEq(token.balanceOf(receiver), a);
        } else {
            wallet.spend(receiver, b);
            assertEq(token.balanceOf(receiver), a + b);
        }
    }

    function testFuzz_expiry_boundary(uint256 delta) public {
        delta = bound(delta, 1, 365 days);
        uint256 expiry = block.timestamp + delta;
        wallet.setAllowance(agent, CAP, expiry);

        vm.warp(expiry);
        assertEq(wallet.remaining(agent), CAP);

        vm.warp(expiry + 1);
        assertEq(wallet.remaining(agent), 0);
    }
}

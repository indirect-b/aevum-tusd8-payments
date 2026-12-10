// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/AgentAllowanceWallet.sol";
import "./mocks/Mocks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title Attack tests — AgentAllowanceWallet (v2, post-fix)
/// @notice Black-hat scenarios from attack-scenarios.md, run against the
///         FIXED contract. Tests that once proved an attack SUCCEEDED now
///         assert it is BLOCKED, with the change in each test's comment.
///         Attacks no code can fix (front-running revoke, owner tricked)
///         still assert the attack works, with the operational mitigation.
contract AttackTest is Test {
    AgentAllowanceWallet public wallet;
    MockERC20 public token;

    address owner = address(this); // test contract is deployer = owner
    address agentA = address(0xA1);
    address agentB = address(0xA2);
    address attacker = address(0xA77A);
    address receiver = address(0xB2);
    address nobody = address(0xC3);
    address dead = address(0x000000000000000000000000000000000000dEaD);

    uint256 constant DEPOSIT = 1000e8;
    uint256 constant CAP = 500e8;
    uint256 constant ONE_DAY = 86_400;

    function setUp() public {
        token = new MockERC20();
        wallet = new AgentAllowanceWallet(address(token));
        token.mint(owner, DEPOSIT);
        token.approve(address(wallet), DEPOSIT);
        wallet.deposit(DEPOSIT);
        // v2: spend only pays allowlisted recipients; the shared `receiver`
        // used by most tests is allowlisted here.
        wallet.setRecipientAllowed(agentA, receiver, true);
        wallet.setRecipientAllowed(agentB, receiver, true);
        wallet.setRecipientAllowed(owner, receiver, true);
    }

    //  Direction 1 — spend abuse

    /// 1-1 Pool race. A drains the shared pool; B's spend reverts.
    /// VERDICT: BLOCKED (no theft) — and DESIGN FIXED (bug-fix round,
    /// BUG-1): remaining() now reflects the shared pool, so B's remaining
    /// reads 0 once the pool is dry instead of showing a full cap that
    /// cannot be spent. The old assertion (remaining(B) == DEPOSIT) encoded
    /// the misleading view and is corrected here.
    function test_1_1_poolRace() public {
        wallet.setAllowance(agentA, DEPOSIT, block.timestamp + ONE_DAY);
        wallet.setAllowance(agentB, DEPOSIT, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        wallet.spend(receiver, DEPOSIT);
        assertEq(token.balanceOf(address(wallet)), 0);

        // B's remaining is now honestly 0: the pool is empty.
        assertEq(wallet.remaining(agentB), 0);
        // ...but the spend reverts: the pool is empty.
        vm.prank(agentB);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector,
                0,
                1
            )
        );
        wallet.spend(receiver, 1);
    }

    /// 1-2 Front-run revoke. A spend mined BEFORE the revoke goes through in
    /// full — there is no time-lock. (The mempool ordering itself is live-only;
    /// this test proves the underlying fact: spend-then-revoke succeeds.)
    /// VERDICT (unchanged in v2): ATTACK SUCCEEDED if the spend is mined
    /// first — no on-chain defense is possible; mitigation is operational
    /// (small cap + short expiry). The spend target here is the allowlisted
    /// `receiver` (an attacker address could not receive anything in v2).
    function test_1_2_frontrunRevoke() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        // Attacker sees the revoke in the mempool and gets the spend mined first.
        vm.prank(agentA);
        wallet.spend(receiver, CAP);
        assertEq(token.balanceOf(receiver), CAP);

        // Owner's revoke arrives too late — funds are already gone.
        wallet.revoke(agentA);
        vm.prank(agentA);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(receiver, 1);
    }

    /// 1-3 Front-run cap reduction. Spend mined before the reduction succeeds;
    /// VERDICT (v2 — FIXED): the spend mined before the reduction still goes
    /// through (front-running cannot be fixed on-chain), BUT setAllowance no
    /// longer resets `spent`: the reduced cap is NOT a fresh grant. Total out
    /// is capped at the original 500e8, not 600e8 as before.
    function test_1_3_frontrunCapReduction() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        wallet.spend(receiver, CAP); // 500e8 out before the reduction

        // Owner "reduces" the cap to 100e8 — spent is PRESERVED now.
        wallet.setAllowance(agentA, 100e8, block.timestamp + ONE_DAY);
        (uint256 cap, uint256 spent,,) = wallet.allowanceOf(agentA);
        assertEq(cap, 100e8);
        assertEq(spent, CAP); // was 0 before the fix
        assertEq(wallet.remaining(agentA), 0);

        // The agent cannot spend the "fresh" 100e8: remaining is 0.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 0, 100e8)
        );
        wallet.spend(receiver, 100e8);
        assertEq(token.balanceOf(receiver), CAP); // 500e8 total, not 600e8
    }

    /// 1-4 Expiry boundary + block-timestamp drift.
    /// VERDICT: BLOCKED — spend at exactly expiry succeeds, 1s later reverts,
    /// and even a 2s producer drift cannot help (still past expiry).
    function test_1_4_expiryBoundary() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agentA, CAP, expiry);

        vm.warp(expiry);
        vm.prank(agentA);
        wallet.spend(receiver, 10e8); // exactly at expiry: allowed

        vm.warp(expiry + 1);
        vm.prank(agentA);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 10e8);

        vm.warp(expiry + 2); // producer drift of 2s: still reverts
        vm.prank(agentA);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 10e8);
    }

    /// 1-5 Spend to dead addresses. `to` was only checked for zero.
    /// VERDICT (v2 — FIXED): the recipient allowlist blocks the token address,
    /// the burn address and the wallet itself. A dead address can only receive
    /// funds if the owner explicitly allowlisted it (an owner error, not an
    /// agent attack).
    function test_1_5_spendToDeadAddresses() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        // Zero address is still blocked (control).
        vm.prank(agentA);
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.spend(address(0), 1);

        // The token's own address: hard-blocked, cannot even be allowlisted.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, address(token)
            )
        );
        wallet.spend(address(token), 100e8);

        // The burn address: not allowlisted, blocked.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, dead
            )
        );
        wallet.spend(dead, 100e8);

        // Nothing moved and no cap was consumed.
        assertEq(token.balanceOf(address(token)), 0);
        assertEq(token.balanceOf(dead), 0);
        (, uint256 spent,,) = wallet.allowanceOf(agentA);
        assertEq(spent, 0);
    }

    /// 1-6 Spend to the wallet itself. Tokens came back, but the cap burned.
    /// VERDICT (v2 — FIXED): the wallet address is hard-blocked as a
    /// recipient; the griefing spend reverts and the cap is untouched.
    function test_1_6_spendToWalletItself() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, address(wallet)
            )
        );
        wallet.spend(address(wallet), CAP);

        assertEq(token.balanceOf(address(wallet)), DEPOSIT);
        assertEq(wallet.remaining(agentA), CAP); // cap intact
    }

    /// 1-7 Compromised agent key. The agent used to spend its full remaining
    /// cap to an arbitrary attacker address — `to` was fully attacker-controlled.
    /// VERDICT (v2 — MUCH REDUCED): the agent can no longer redirect payments
    /// to an attacker address at all — only allowlisted recipients can be paid.
    /// The worst a compromised agent can still do is spend its remaining cap
    /// to a recipient the owner already trusted (e.g. paying the real merchant
    /// for nothing), which is bounded by cap + expiry as before.
    function test_1_7_compromisedAgentStealsFullCap() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        // Redirecting to the attacker's address is now blocked.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, attacker
            )
        );
        wallet.spend(attacker, CAP);
        assertEq(token.balanceOf(attacker), 0);

        // The remaining worst case: spending the cap to an allowlisted
        // recipient (the owner-trusted merchant). Bounded, no redirection.
        vm.prank(agentA);
        wallet.spend(receiver, CAP);
        assertEq(token.balanceOf(receiver), CAP);
        assertEq(wallet.remaining(agentA), 0);
    }

    /// 1-8 Dust spends. No minimum amount.
    /// VERDICT: ATTACK SUCCEEDED as noise — 1-unit spends work; the only cost
    /// is the attacker's own gas.
    function test_1_8_dustSpends() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        for (uint256 i = 0; i < 10; i++) {
            vm.prank(agentA);
            wallet.spend(receiver, 1);
        }
        (, uint256 spent,,) = wallet.allowanceOf(agentA);
        assertEq(spent, 10);
        assertEq(token.balanceOf(receiver), 10);
    }

    /// 1-9 Giant amounts. type(uint256).max must not overflow cap - spent.
    /// VERDICT: BLOCKED — ExceedsCap fires first; Solidity 0.8 checked math
    /// holds (also covered by the existing fuzz suite).
    function test_1_9_giantAmounts() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsCap.selector,
                CAP,
                type(uint256).max
            )
        );
        wallet.spend(receiver, type(uint256).max);

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsCap.selector,
                CAP,
                CAP + 1
            )
        );
        wallet.spend(receiver, CAP + 1);
    }

    //  Direction 2 — access control

    /// 2-1 Non-owner calls every owner-only function.
    /// VERDICT: BLOCKED — all six revert with NotOwner.
    function test_2_1_nonOwnerAllOwnerFunctions() public {
        MockERC20 other = new MockERC20();
        uint256 expiry = block.timestamp + ONE_DAY;

        vm.startPrank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setAllowance(agentA, CAP, expiry);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.revoke(agentA);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.deposit(1);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.rescueToken(other, receiver, 1);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.transferOwnership(attacker);
        vm.stopPrank();
    }

    /// 2-2 Front-run acceptOwnership. Only the nominated pendingOwner can accept.
    /// VERDICT: BLOCKED — the attacker's early accept reverts; the real nominee
    /// can still accept afterwards (after the 1-day timelock in v2).
    function test_2_2_frontrunAcceptOwnership() public {
        wallet.transferOwnership(nobody);

        vm.prank(attacker);
        vm.expectRevert(AgentAllowanceWallet.NotPendingOwner.selector);
        wallet.acceptOwnership();

        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());
        vm.prank(nobody);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), nobody);
    }

    /// 2-3 / 5-4 Social engineering: owner is tricked into nominating the attacker.
    /// VERDICT (v2 — DELAYED, NOT FIXED): the attacker can no longer accept
    /// immediately — the 1-day timelock gives the owner a window to notice the
    /// mistake and re-nominate someone else. But if nobody notices, the
    /// attacker still accepts after the delay and drains the wallet. No code
    /// can tell a legitimate nominee from an attacker's address; the human is
    /// still the only check.
    function test_2_3_nominateAttackerConsequence() public {
        wallet.transferOwnership(attacker);

        // Immediate accept is blocked by the timelock — the cooling-off window.
        // NOTE: compute `earliest` BEFORE prank — vm.prank only covers the
        // next call, and the OWNERSHIP_DELAY() read would consume it.
        uint256 earliest = block.timestamp + wallet.OWNERSHIP_DELAY();
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.OwnershipTooEarly.selector, earliest
            )
        );
        wallet.acceptOwnership();
        assertEq(wallet.owner(), owner);

        // ...but if the owner does nothing for a day, the attack still works.
        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());
        vm.prank(attacker);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), attacker);

        vm.prank(attacker);
        wallet.withdraw(DEPOSIT);
        assertEq(token.balanceOf(attacker), DEPOSIT);
        assertEq(token.balanceOf(address(wallet)), 0);
    }

    /// 2-4 Nominate the wallet itself as new owner. The wallet can never call
    /// acceptOwnership, so the transfer stays pending — but it is recoverable.
    /// VERDICT: BLOCKED (no permanent lock) — the old owner can re-nominate.
    function test_2_4_nominateWalletItself() public {
        wallet.transferOwnership(address(wallet));
        assertEq(wallet.pendingOwner(), address(wallet));
        assertEq(wallet.owner(), owner); // old owner keeps full power

        wallet.transferOwnership(nobody); // re-nominate fixes it
        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY()); // v2: timelock
        vm.prank(nobody);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), nobody);
    }

    /// 2-5 rescueToken for a fake token that looks like tUSD8.
    /// VERDICT: ATTACK SUCCEEDED if the owner is tricked — the contract only
    /// blocks the exact wallet-token address; it cannot tell a valuable token
    /// from a worthless look-alike.
    function test_2_5_rescueFakeToken() public {
        MockERC20 fake = new MockERC20(); // same name/symbol as the real one
        fake.mint(address(wallet), 77e8);

        wallet.rescueToken(fake, attacker, 77e8);
        assertEq(fake.balanceOf(attacker), 77e8);
    }

    /// 2-6 rescueToken with an `other` that is not a token at all.
    /// VERDICT: BLOCKED — EOA target reverts (SafeERC20FailedOperation, OZ 5.4
    /// rejects empty returndata from a non-contract) and a bare contract with
    /// no fallback reverts too. Nothing moves, no state is corrupted.
    function test_2_6_rescueNonToken() public {
        // EOA as "token": reverts.
        vm.expectRevert();
        wallet.rescueToken(IERC20(nobody), receiver, 1);

        // Bare contract (no fallback) as "token": reverts.
        BareContract bare = new BareContract();
        vm.expectRevert();
        wallet.rescueToken(IERC20(address(bare)), receiver, 1);

        // Nothing moved and the wallet is untouched.
        assertEq(token.balanceOf(address(wallet)), DEPOSIT);
    }

    //  Direction 3 — reentrancy

    /// 3-1 Reentrancy on withdraw. The token hooks the transfer to the owner;
    /// the owner's hook tries to re-enter withdraw / spend / rescue / deposit.
    /// VERDICT: BLOCKED — every re-entry reverts with Reentrancy; the legit
    /// withdraw completes exactly once.
    function test_3_1_reentrancyWithdraw() public {
        MaliciousOwner mo = new MaliciousOwner();
        uint256 before = mo.token().balanceOf(address(mo));

        mo.doWithdraw(100e8);

        assertTrue(mo.hookFired(), "hook did not fire");
        assertEq(mo.withdrawReentry(), AgentAllowanceWallet.Reentrancy.selector);
        assertEq(mo.spendReentry(), AgentAllowanceWallet.Reentrancy.selector);
        assertEq(mo.rescueReentry(), AgentAllowanceWallet.Reentrancy.selector);
        assertEq(mo.depositReentry(), AgentAllowanceWallet.Reentrancy.selector);
        assertEq(mo.token().balanceOf(address(mo)), before + 100e8); // exactly once
    }

    /// 3-2 Reentrancy on deposit via a transferFrom hook. The hook fires while
    /// deposit() holds the guard; the re-entered spend must be blocked.
    /// VERDICT: BLOCKED — the re-entry reverts with Reentrancy and the deposit
    /// itself still completes.
    function test_3_2_reentrancyDeposit() public {
        MaliciousOwner mo = new MaliciousOwner();
        // Give the owner contract an allowance so the ONLY thing that can stop
        // the re-entered spend is the guard itself.
        mo.grantSelfAllowance(CAP, block.timestamp + ONE_DAY);

        uint256 walletBalBefore = mo.token().balanceOf(address(mo.wallet()));
        mo.doDeposit(50e8);

        assertTrue(mo.hookFired(), "hook did not fire");
        assertEq(mo.spendReentry(), AgentAllowanceWallet.Reentrancy.selector);
        assertEq(mo.token().balanceOf(address(mo.wallet())), walletBalBefore + 50e8);
    }

    /// 3-3 Reentrancy on rescueToken. The rescued token is a HookToken; its
    /// transfer hooks the receiver, which tries to re-enter spend / withdraw.
    /// VERDICT: BLOCKED — re-entries revert with Reentrancy; the rescue
    /// completes exactly once.
    function test_3_3_reentrancyRescueToken() public {
        HookToken other = new HookToken();
        other.mint(address(wallet), 77e8);
        ReentrantReceiver rr = new ReentrantReceiver(wallet);

        wallet.rescueToken(other, address(rr), 77e8);

        assertTrue(rr.hookFired(), "hook did not fire");
        assertEq(rr.spendReentry(), AgentAllowanceWallet.Reentrancy.selector);
        // withdraw is onlyOwner BEFORE nonReentrant, so the hook caller (not
        // the owner) is stopped by NotOwner — still blocked, different gate.
        assertEq(rr.withdrawReentry(), AgentAllowanceWallet.NotOwner.selector);
        assertEq(other.balanceOf(address(rr)), 77e8); // rescued exactly once
    }

    /// 3-4 Cross-function reentrancy into functions WITHOUT the guard
    /// (setAllowance / revoke / transferOwnership / acceptOwnership).
    /// VERDICT: BLOCKED — not by the guard but by onlyOwner: the hook caller
    /// is the token contract, never the owner. acceptOwnership fails with
    /// NotPendingOwner.
    function test_3_4_crossFunctionUnguarded() public {
        HookToken hookToken = new HookToken();
        AgentAllowanceWallet hookWallet = new AgentAllowanceWallet(address(hookToken));
        hookToken.mint(owner, DEPOSIT);
        hookToken.approve(address(hookWallet), DEPOSIT);
        hookWallet.deposit(DEPOSIT);
        hookWallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        ReentrantReceiver rr = new ReentrantReceiver(hookWallet);
        hookWallet.setRecipientAllowed(agentA, address(rr), true);
        vm.prank(agentA);
        hookWallet.spend(address(rr), 100e8);

        assertTrue(rr.hookFired(), "hook did not fire");
        assertEq(rr.spendReentry(), AgentAllowanceWallet.Reentrancy.selector);
        // withdraw is onlyOwner BEFORE nonReentrant, so the hook caller (not
        // the owner) is stopped by NotOwner — still blocked, different gate.
        assertEq(rr.withdrawReentry(), AgentAllowanceWallet.NotOwner.selector);
        assertEq(rr.setAllowanceReentry(), AgentAllowanceWallet.NotOwner.selector);
        assertEq(rr.revokeReentry(), AgentAllowanceWallet.NotOwner.selector);
        assertEq(rr.transferOwnershipReentry(), AgentAllowanceWallet.NotOwner.selector);
        // v2: acceptOwnership now carries nonReentrant, so the hook's attempt
        // hits the guard (Reentrancy) before even reaching NotPendingOwner.
        assertEq(rr.acceptOwnershipReentry(), AgentAllowanceWallet.Reentrancy.selector);
        // The legitimate spend still went through exactly once.
        assertEq(hookToken.balanceOf(address(rr)), 100e8);
    }

    /// 3-5 acceptOwnership from inside the hook. The owner nominated contract C
    /// as pendingOwner; an agent spends to C; C accepts mid-spend.
    /// VERDICT (v2 — FIXED): acceptOwnership now has `nonReentrant`, so the
    /// mid-spend accept reverts. The test warps past the timelock first, so
    /// the ONLY thing stopping the accept is the reentrancy guard itself
    /// (without it, the accept would succeed here — the timelock alone would
    /// not save this case, because the nomination is already a day old).
    function test_3_5_acceptOwnershipFromHook() public {
        HookToken hookToken = new HookToken();
        AgentAllowanceWallet hookWallet = new AgentAllowanceWallet(address(hookToken));
        hookToken.mint(owner, DEPOSIT);
        hookToken.approve(address(hookWallet), DEPOSIT);
        hookWallet.deposit(DEPOSIT);

        OwnershipHookReceiver c = new OwnershipHookReceiver(hookWallet);
        hookWallet.transferOwnership(address(c)); // owner nominates C
        hookWallet.setRecipientAllowed(agentA, address(c), true);
        vm.warp(block.timestamp + hookWallet.OWNERSHIP_DELAY() + 1);
        // Grant AFTER the warp: a 1-day grant made before it would be expired.
        hookWallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        hookWallet.spend(address(c), 100e8);

        assertTrue(c.hookFired(), "hook did not fire");
        assertFalse(c.becameOwner(), "acceptOwnership from hook must be blocked");
        assertEq(hookWallet.owner(), owner);
        assertEq(hookToken.balanceOf(address(c)), 100e8); // only the legit spend
    }

    /// 3-6 Read-only reentrancy. The hook reads remaining()/allowanceOf()
    /// mid-spend; effects-before-interactions must show UPDATED values.
    /// VERDICT: BLOCKED — the hook sees spent already incremented (no stale read).
    function test_3_6_readOnlyReentrancy() public {
        HookToken hookToken = new HookToken();
        AgentAllowanceWallet hookWallet = new AgentAllowanceWallet(address(hookToken));
        hookToken.mint(owner, DEPOSIT);
        hookToken.approve(address(hookWallet), DEPOSIT);
        hookWallet.deposit(DEPOSIT);
        hookWallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        ReadOnlyHookReceiver ro = new ReadOnlyHookReceiver(hookWallet);
        ro.setAgent(agentA);
        hookWallet.setRecipientAllowed(agentA, address(ro), true);
        vm.prank(agentA);
        hookWallet.spend(address(ro), 100e8);

        assertTrue(ro.hookFired(), "hook did not fire");
        assertEq(ro.remainingDuringHook(), CAP - 100e8);
        assertEq(ro.spentDuringHook(), 100e8);
        assertEq(ro.capDuringHook(), CAP);
    }

    //  Direction 4 — allowance logic

    /// 4-1 Cap-reset double-spend. Spend the full cap, get re-granted, spend
    /// the full cap again: 2x the original cap out of one "1-cap" grant.
    /// VERDICT (v2 — FIXED): a re-grant no longer resets `spent`, so the
    /// second grant leaves remaining == 0. Total out is exactly one cap.
    function test_4_1_capResetDoubleSpend() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        vm.prank(agentA);
        wallet.spend(receiver, CAP);

        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agentA), 0);

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 0, CAP)
        );
        wallet.spend(receiver, CAP);

        assertEq(token.balanceOf(receiver), CAP); // was 2 * CAP before the fix
    }

    /// 4-2 Revoke, then talk the owner into re-granting the same bad agent.
    /// VERDICT (v2 — FIXED): re-grant clears `revoked` but preserves `spent`,
    /// so the compromised agent only gets the unspent remainder (CAP - 100e8),
    /// never a full fresh cap. Total out is bounded by the cap.
    function test_4_2_revokeThenRegrant() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        vm.prank(agentA);
        wallet.spend(receiver, 100e8);

        wallet.revoke(agentA);
        assertEq(wallet.remaining(agentA), 0);

        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        (, uint256 spent,, bool revoked) = wallet.allowanceOf(agentA);
        assertEq(spent, 100e8); // was 0 before the fix
        assertFalse(revoked);
        assertEq(wallet.remaining(agentA), CAP - 100e8);

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsCap.selector, CAP - 100e8, CAP
            )
        );
        wallet.spend(receiver, CAP);

        vm.prank(agentA);
        wallet.spend(receiver, CAP - 100e8);
        assertEq(token.balanceOf(receiver), CAP); // was 100e8 + CAP before
    }

    /// 4-3 Grant an allowance to the owner itself.
    /// VERDICT: NO EXTRA POWER — the owner can already withdraw everything,
    /// so an allowance for the owner adds nothing.
    function test_4_3_grantToOwner() public {
        wallet.setAllowance(owner, CAP, block.timestamp + ONE_DAY);
        vm.prank(owner);
        wallet.spend(receiver, CAP);
        assertEq(token.balanceOf(receiver), CAP);
        // The owner could have done the same with one withdraw() call.
    }

    /// 4-4 Grant an allowance to the wallet contract itself.
    /// VERDICT: BLOCKED (no effect) — the wallet can never call spend(), so
    /// the grant is dead and no funds move.
    function test_4_4_grantToWallet() public {
        wallet.setAllowance(address(wallet), CAP, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(address(wallet)), CAP);
        // Nobody can spend as the wallet: the grant is inert.
        assertEq(token.balanceOf(address(wallet)), DEPOSIT);
    }

    /// 4-5 Giant cap (type(uint256).max). cap - spent must not overflow.
    /// VERDICT: BLOCKED — normal spends work; spending the max reverts with
    /// ExceedsCap (cap check fires before the balance check), and an amount
    /// within the cap but above the balance reverts with InsufficientBalance.
    /// No overflow anywhere.
    /// EXPECTATION CHANGE (bug-fix round, BUG-1): remaining() is now
    /// min(cap - spent, spendable pool), so after spending 100e8 the
    /// remaining reads the pool (DEPOSIT - 100e8), not
    /// type(uint256).max - 100e8. The ExceedsCap error below still reports
    /// the cap-based remainder (max - 100e8): the cap check itself is
    /// unchanged, only the view is pool-capped.
    function test_4_5_giantCap() public {
        wallet.setAllowance(agentA, type(uint256).max, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.remaining(agentA), DEPOSIT - 100e8);

        // Spending the full max exceeds the REMAINING cap (max - 100e8 spent):
        // the cap check fires before the balance check.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsCap.selector,
                type(uint256).max - 100e8,
                type(uint256).max
            )
        );
        wallet.spend(receiver, type(uint256).max);

        // An amount within the remaining cap but above the wallet balance
        // reaches the balance check instead — no overflow anywhere.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector,
                DEPOSIT - 100e8,
                DEPOSIT - 100e8 + 1
            )
        );
        wallet.spend(receiver, DEPOSIT - 100e8 + 1);
    }

    /// 4-6 Far-future expiry (10 years). No maximum-expiry policy existed.
    /// VERDICT (v2 — FIXED): expiry is capped at 365 days from the grant;
    /// a 10-year expiry reverts. A grant at exactly the max still works.
    function test_4_6_farFutureExpiry() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InvalidExpiry.selector,
                block.timestamp + 3650 days,
                block.timestamp
            )
        );
        wallet.setAllowance(agentA, CAP, block.timestamp + 3650 days);

        wallet.setAllowance(agentA, CAP, block.timestamp + 365 days);
        vm.warp(block.timestamp + 364 days); // almost a year later: still valid
        vm.prank(agentA);
        wallet.spend(receiver, CAP);
        assertEq(token.balanceOf(receiver), CAP);
    }

    /// 4-7 The cap is per-grant, not lifetime. Repeated grants stack.
    /// VERDICT (v2 — FIXED): the cap is now a LIFETIME cumulative ceiling.
    /// Repeated grants no longer stack: total spent can never exceed the cap.
    function test_4_7_perGrantNotLifetime() public {
        wallet.setAllowance(agentA, 100e8, block.timestamp + ONE_DAY);
        vm.prank(agentA);
        wallet.spend(receiver, 50e8);

        wallet.setAllowance(agentA, 100e8, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agentA), 50e8); // was 100e8 before the fix

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 50e8, 100e8)
        );
        wallet.spend(receiver, 100e8);

        vm.prank(agentA);
        wallet.spend(receiver, 50e8);
        assertEq(token.balanceOf(receiver), 100e8); // was 150e8 before the fix
    }

    //  Direction 5 — ownership (code-testable parts)

    /// 5-1 Owner key compromised. The attacker (as owner) drains everything.
    /// VERDICT (v2 — PARTLY MITIGATED, NOT FIXED): `withdraw` is deliberately
    /// immediate, so an attacker holding the owner key still drains the vault
    /// at once — the timelock cannot stop that. What the timelock DOES add:
    /// the attacker can no longer take OWNERSHIP instantly; the transfer takes
    /// a day, during which the real owner (if they still hold the key — e.g.
    /// the key was copied, not stolen) can re-nominate and lock the attacker
    /// out. The real defense remains a hardware wallet / multisig owner.
    function test_5_1_ownerKeyCompromised() public {
        // Attacker holds the owner key: withdraw still works immediately.
        wallet.withdraw(DEPOSIT);
        assertEq(token.balanceOf(owner), DEPOSIT);

        wallet.setAllowance(attacker, type(uint256).max, block.timestamp + 365 days);
        wallet.transferOwnership(attacker);

        // Ownership transfer is no longer instant.
        // NOTE: compute `earliest` BEFORE prank (see test_2_3).
        uint256 earliest = block.timestamp + wallet.OWNERSHIP_DELAY();
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.OwnershipTooEarly.selector, earliest
            )
        );
        wallet.acceptOwnership();
        assertEq(wallet.owner(), owner);

        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());
        vm.prank(attacker);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), attacker);
    }

    /// 5-3 New owner never accepts. The transfer stays pending forever.
    /// VERDICT: BLOCKED (no lock) — the old owner keeps full power and can
    /// re-nominate someone else at any time.
    function test_5_3_newOwnerNeverAccepts() public {
        wallet.transferOwnership(nobody);
        assertEq(wallet.pendingOwner(), nobody);
        assertEq(wallet.owner(), owner);

        // Old owner can still withdraw and re-nominate.
        wallet.withdraw(100e8);
        wallet.transferOwnership(attacker);
        assertEq(wallet.pendingOwner(), attacker);
    }
}

/// @dev Contract with no functions and no fallback — used as a fake token.
contract BareContract {}

/// @dev Token that hooks BOTH transfer (on `to`) and transferFrom (on `from`).
contract HookBothToken is IERC20 {
    string public name = "Hook USD8";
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
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        if (to.code.length > 0) IReceiverHook(to).onReceive();
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "ERC20: insufficient balance");
        require(allowance[from][msg.sender] >= amount, "ERC20: insufficient allowance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        if (from.code.length > 0) IReceiverHook(from).onReceive();
        return true;
    }
}

/// @dev Owner contract whose onReceive() tries to re-enter every guarded
/// function. Used for 3-1 (withdraw) and 3-2 (deposit).
contract MaliciousOwner {
    AgentAllowanceWallet public wallet;
    HookBothToken public token;

    bool public hookFired;
    bytes4 public withdrawReentry;
    bytes4 public spendReentry;
    bytes4 public rescueReentry;
    bytes4 public depositReentry;

    constructor() {
        token = new HookBothToken();
        wallet = new AgentAllowanceWallet(address(token));
        token.mint(address(this), 1000e8);
        token.approve(address(wallet), 1000e8);
        wallet.deposit(1000e8);
    }

    function grantSelfAllowance(uint256 cap, uint256 expiry) external {
        wallet.setAllowance(address(this), cap, expiry);
    }

    function doWithdraw(uint256 amount) external {
        wallet.withdraw(amount);
    }

    function doDeposit(uint256 amount) external {
        token.mint(address(this), amount);
        token.approve(address(wallet), amount);
        wallet.deposit(amount);
    }

    function onReceive() external {
        hookFired = true;
        try wallet.withdraw(1) {} catch (bytes memory r) {
            withdrawReentry = bytes4(r);
        }
        try wallet.spend(address(this), 1) {} catch (bytes memory r) {
            spendReentry = bytes4(r);
        }
        try wallet.rescueToken(token, address(this), 1) {} catch (bytes memory r) {
            rescueReentry = bytes4(r);
        }
        try wallet.deposit(1) {} catch (bytes memory r) {
            depositReentry = bytes4(r);
        }
    }
}

/// @dev Generic hook receiver: tries to re-enter every wallet function from
/// inside a token hook and records the revert selector of each attempt.
/// Used for 3-3 (rescueToken entry) and 3-4 (spend entry).
contract ReentrantReceiver {
    AgentAllowanceWallet public wallet;

    bool public hookFired;
    bytes4 public spendReentry;
    bytes4 public withdrawReentry;
    bytes4 public setAllowanceReentry;
    bytes4 public revokeReentry;
    bytes4 public transferOwnershipReentry;
    bytes4 public acceptOwnershipReentry;

    constructor(AgentAllowanceWallet _wallet) {
        wallet = _wallet;
    }

    function onReceive() external {
        hookFired = true;
        try wallet.spend(address(this), 1) {} catch (bytes memory r) {
            spendReentry = bytes4(r);
        }
        try wallet.withdraw(1) {} catch (bytes memory r) {
            withdrawReentry = bytes4(r);
        }
        try wallet.setAllowance(address(this), 1, block.timestamp + 1 days) {} catch (
            bytes memory r
        ) {
            setAllowanceReentry = bytes4(r);
        }
        try wallet.revoke(address(this)) {} catch (bytes memory r) {
            revokeReentry = bytes4(r);
        }
        try wallet.transferOwnership(address(this)) {} catch (bytes memory r) {
            transferOwnershipReentry = bytes4(r);
        }
        try wallet.acceptOwnership() {} catch (bytes memory r) {
            acceptOwnershipReentry = bytes4(r);
        }
    }
}

/// @dev Hook receiver that accepts a pending ownership transfer from inside
/// the token hook — used for 3-5.
contract OwnershipHookReceiver {
    AgentAllowanceWallet public wallet;
    bool public hookFired;
    bool public becameOwner;

    constructor(AgentAllowanceWallet _wallet) {
        wallet = _wallet;
    }

    function onReceive() external {
        hookFired = true;
        try wallet.acceptOwnership() {
            becameOwner = true;
        } catch {
            becameOwner = false;
        }
    }

    function drain() external {
        wallet.withdraw(wallet.walletBalance());
    }
}

/// @dev Hook receiver that only READS wallet state mid-spend — used for 3-6.
contract ReadOnlyHookReceiver {
    AgentAllowanceWallet public wallet;
    address public agent;

    bool public hookFired;
    uint256 public remainingDuringHook;
    uint256 public spentDuringHook;
    uint256 public capDuringHook;

    constructor(AgentAllowanceWallet _wallet) {
        wallet = _wallet;
    }

    function setAgent(address _agent) external {
        agent = _agent;
    }

    function onReceive() external {
        hookFired = true;
        remainingDuringHook = wallet.remaining(agent);
        (capDuringHook, spentDuringHook,,) = wallet.allowanceOf(agent);
    }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/AgentAllowanceWallet.sol";
import "./mocks/Mocks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title Attack round 2 — stronger tests against the FIXED (v2) contract
/// @notice Goes beyond the first 30 attack tests: multi-step attack chains,
///         invariant fuzzing over random operation sequences, gas-griefing /
///         block-gas-limit edges, and angles the first round missed.
///         Every test asserts the ATTACK IS BLOCKED (or the invariant holds);
///         a failing test here means round 2 found something new to fix.
contract AttackRound2Test is Test {
    AgentAllowanceWallet public wallet;
    MockERC20 public token;

    address owner = address(this);
    address agentA = address(0xA1);
    address agentB = address(0xA2);
    address attacker = address(0xA77A);
    address receiver = address(0xB2);
    address merchant = address(0xB3);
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
        wallet.setRecipientAllowed(agentA, receiver, true);
        wallet.setRecipientAllowed(agentB, receiver, true);
        wallet.setRecipientAllowed(agentA, merchant, true);
    }

    //  Multi-step attack chains

    /// R2-1 Hook → own → drain, with the owner fighting back. The owner
    /// nominates contract C; an agent spends to C; C's hook tries to accept
    /// mid-spend (blocked by the guard). The owner notices and re-nominates a
    /// safe address BEFORE the delay passes; C must never become owner, even
    /// after the delay expires.
    function test_R2_1_hookThenOwnThenDrain_ownerRenominates() public {
        HookToken hookToken = new HookToken();
        AgentAllowanceWallet hookWallet = new AgentAllowanceWallet(address(hookToken));
        hookToken.mint(owner, DEPOSIT);
        hookToken.approve(address(hookWallet), DEPOSIT);
        hookWallet.deposit(DEPOSIT);
        hookWallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        OwnershipHookReceiver2 c = new OwnershipHookReceiver2(hookWallet);
        hookWallet.transferOwnership(address(c));
        hookWallet.setRecipientAllowed(agentA, address(c), true);

        vm.prank(agentA);
        hookWallet.spend(address(c), 100e8);
        assertTrue(c.hookFired());
        assertFalse(c.becameOwner());
        assertEq(hookWallet.owner(), owner);

        // Owner notices the nomination and replaces C with a safe nominee.
        hookWallet.transferOwnership(nobody);

        // Even after the delay, C can never accept: it is no longer pending.
        vm.warp(block.timestamp + hookWallet.OWNERSHIP_DELAY() + 1);
        vm.prank(address(c));
        vm.expectRevert(AgentAllowanceWallet.NotPendingOwner.selector);
        hookWallet.acceptOwnership();
        assertEq(hookWallet.owner(), owner);

        // The safe nominee can still accept.
        vm.prank(nobody);
        hookWallet.acceptOwnership();
        assertEq(hookWallet.owner(), nobody);
    }

    /// R2-2 Compromised agent + revoke + re-grant chain. The agent drains its
    /// cap to an allowlisted merchant, the owner revokes, the agent retries
    /// (blocked), the owner re-grants the SAME cap (spent preserved → 0 left),
    /// the agent retries (blocked again). Only a deliberate cap RAISE gives the
    /// agent new budget — and only the top-up amount.
    function test_R2_2_compromisedAgent_revokeRegrantChain() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        wallet.spend(merchant, CAP);
        assertEq(token.balanceOf(merchant), CAP);

        wallet.revoke(agentA);
        vm.prank(agentA);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(merchant, 1);

        // Re-grant the same cap: NOT a fresh grant.
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agentA), 0);
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 0, 1)
        );
        wallet.spend(merchant, 1);

        // Deliberate top-up of 50e8: only 50e8 becomes spendable.
        wallet.setAllowance(agentA, CAP + 50e8, block.timestamp + ONE_DAY);
        vm.prank(agentA);
        wallet.spend(merchant, 50e8);
        assertEq(token.balanceOf(merchant), CAP + 50e8);

        // And nothing more.
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 0, 1)
        );
        wallet.spend(merchant, 1);
    }

    /// R2-3 Allowlist removal mid-flight. The owner disallows the merchant
    /// while the agent still has cap left; the agent's spend reverts; the
    /// owner re-allows and the SAME grant works again (no state corrupted).
    function test_R2_3_allowlistRemovedMidFlight() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        wallet.setRecipientAllowed(agentA, merchant, false);
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, merchant
            )
        );
        wallet.spend(merchant, 100e8);
        assertEq(wallet.remaining(agentA), CAP); // cap untouched

        wallet.setRecipientAllowed(agentA, merchant, true);
        vm.prank(agentA);
        wallet.spend(merchant, 100e8);
        assertEq(token.balanceOf(merchant), 100e8);
    }

    /// R2-4 Expiry + re-grant chain. Grant, spend partial, warp past expiry,
    /// spend reverts; re-grant with a fresh expiry but the SAME cap leaves only
    /// the unspent remainder — the expired period does not refund the budget.
    function test_R2_4_expiryThenRegrantChain() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agentA, CAP, expiry);
        vm.prank(agentA);
        wallet.spend(receiver, 200e8);

        vm.warp(expiry + 1);
        vm.prank(agentA);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 1);

        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agentA), CAP - 200e8);

        vm.prank(agentA);
        wallet.spend(receiver, CAP - 200e8);
        assertEq(token.balanceOf(receiver), CAP);
    }

    /// R2-5 Pending owner cannot do owner things. While nominated (and even
    /// after the delay), the pending owner has NO owner powers until they
    /// accept: they cannot nominate, grant, revoke, withdraw, or manage the
    /// allowlist — so a nominee cannot front-run the real owner.
    function test_R2_5_pendingOwnerHasNoPowers() public {
        wallet.transferOwnership(nobody);
        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY() + 1);

        vm.startPrank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.transferOwnership(attacker);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.revoke(agentA);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setRecipientAllowed(agentA, attacker, true);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.deposit(1);
        vm.stopPrank();

        // State untouched by all of it.
        assertEq(wallet.owner(), owner);
        assertEq(wallet.pendingOwner(), nobody);
        assertEq(token.balanceOf(address(wallet)), DEPOSIT);
    }

    /// R2-6 Pool race with a refill. A drains the pool, B's spend reverts;
    /// the owner deposits more and B can then spend — the pool accounting
    /// stays exact across the race + refill.
    function test_R2_6_poolRaceThenRefill() public {
        wallet.setAllowance(agentA, DEPOSIT, block.timestamp + ONE_DAY);
        wallet.setAllowance(agentB, DEPOSIT, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        wallet.spend(receiver, DEPOSIT);
        assertEq(token.balanceOf(address(wallet)), 0);

        vm.prank(agentB);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector, 0, 1
            )
        );
        wallet.spend(receiver, 1);

        // Owner refills; B's grant is still live and usable.
        token.mint(owner, 300e8);
        token.approve(address(wallet), 300e8);
        wallet.deposit(300e8);

        vm.prank(agentB);
        wallet.spend(receiver, 300e8);
        assertEq(token.balanceOf(address(wallet)), 0);
        // EXPECTATION CHANGE (bug-fix round, BUG-1): B spent the refilled
        // 300e8, so the pool is empty again and remaining() is 0 — not
        // DEPOSIT - 300e8, which was the old cap-only figure. The grant is
        // still live (cap-spent = 700e8); only the pool is dry.
        assertEq(wallet.remaining(agentB), 0);
    }

    /// R2-7 Ownership self-nomination is harmless. Nominating the current
    /// owner and accepting after the delay leaves the owner unchanged and
    /// breaks nothing.
    function test_R2_7_nominateCurrentOwner() public {
        wallet.transferOwnership(owner);
        vm.warp(block.timestamp + wallet.OWNERSHIP_DELAY());
        vm.prank(owner);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), owner);
        assertEq(wallet.pendingOwner(), address(0));
        assertEq(wallet.ownershipTransferAt(), 0);

        // A second accept reverts: nothing is pending anymore.
        vm.prank(owner);
        vm.expectRevert(AgentAllowanceWallet.NotPendingOwner.selector);
        wallet.acceptOwnership();
    }

    /// R2-8 Front-run allowlist removal. The owner disallows the merchant,
    /// but a spend mined BEFORE the removal still succeeds (same ordering
    /// limit as revoke — no on-chain fix). The spend AFTER the removal is
    /// blocked. Documents the residual risk, now limited to allowlisted
    /// recipients only.
    function test_R2_8_frontrunAllowlistRemoval() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        // Spend mined before the removal: goes through (ordering limit).
        vm.prank(agentA);
        wallet.spend(merchant, 100e8);

        wallet.setRecipientAllowed(agentA, merchant, false);
        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, merchant
            )
        );
        wallet.spend(merchant, 1);
        assertEq(token.balanceOf(merchant), 100e8);
    }

    //  Invariant fuzzing on the fixed contract

    /// R2-F1 Random cap/spend/revoke/re-grant sequences: an agent's total
    /// spent NEVER exceeds the largest cap it was ever granted.
    function testFuzz_R2_F1_totalSpentBoundedByMaxCapEver(
        uint256 seed,
        uint256 steps
    ) public {
        uint256 n = bound(steps, 1, 20);
        uint256 maxCapEver;
        uint256 spentTotal;
        uint256 cap = bound(seed % 1000, 1, CAP);

        wallet.setAllowance(agentA, cap, block.timestamp + 30 days);
        maxCapEver = cap;

        for (uint256 i = 0; i < n; i++) {
            uint256 op = uint256(keccak256(abi.encode(seed, i))) % 4;
            if (op == 0) {
                // Spend a random amount up to the remaining cap.
                uint256 rem = wallet.remaining(agentA);
                if (rem == 0) continue;
                uint256 amt = bound(
                    uint256(keccak256(abi.encode(seed, i, "amt"))), 1, rem
                );
                vm.prank(agentA);
                wallet.spend(receiver, amt);
                spentTotal += amt;
            } else if (op == 1) {
                // Re-grant with a random new cap (may be lower than spent).
                uint256 newCap = bound(
                    uint256(keccak256(abi.encode(seed, i, "cap"))), 1, 2 * CAP
                );
                wallet.setAllowance(agentA, newCap, block.timestamp + 30 days);
                if (newCap > maxCapEver) maxCapEver = newCap;
            } else if (op == 2) {
                wallet.revoke(agentA);
                wallet.setAllowance(agentA, cap, block.timestamp + 30 days);
            } else {
                // Warp forward within the grant's life, then spend 1 if live.
                vm.warp(block.timestamp + 1 hours);
                if (wallet.remaining(agentA) > 0) {
                    vm.prank(agentA);
                    wallet.spend(receiver, 1);
                    spentTotal += 1;
                }
            }
            assertLe(spentTotal, maxCapEver, "spent exceeded max cap ever granted");
            (, uint256 spent,,) = wallet.allowanceOf(agentA);
            assertEq(spent, spentTotal, "on-chain spent diverged from model");
        }
        assertEq(token.balanceOf(receiver), spentTotal);
    }

    /// R2-F2 Random expiry deltas: setAllowance accepts expiry up to exactly
    /// now + 365 days and rejects anything past it, for any fuzzed delta.
    function testFuzz_R2_F2_expiryBoundEnforced(uint256 deltaSeconds) public {
        deltaSeconds = bound(deltaSeconds, 1, 400 days);
        uint256 expiry = block.timestamp + deltaSeconds;
        if (deltaSeconds > 365 days) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    AgentAllowanceWallet.InvalidExpiry.selector,
                    expiry,
                    block.timestamp
                )
            );
            wallet.setAllowance(agentA, CAP, expiry);
        } else {
            wallet.setAllowance(agentA, CAP, expiry);
            (,, uint256 exp,) = wallet.allowanceOf(agentA);
            assertEq(exp, expiry);
        }
    }

    /// R2-F3 Random recipients: a spend succeeds ONLY for an allowlisted
    /// recipient (and within cap). Any other address — including the wallet,
    /// the token, the burn address and random EOAs — reverts.
    function testFuzz_R2_F3_spendOnlyToAllowlisted(uint256 addrSeed) public {
        address target = address(uint160(bound(addrSeed, 1, type(uint160).max)));
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        bool allowed = wallet.allowedRecipients(agentA, target);
        // The two pre-allowlisted recipients plus the hard-blocked ones are
        // special-cased below; every other address must behave by the flag.
        if (target == address(wallet) || target == address(token)) {
            vm.prank(agentA);
            vm.expectRevert(
                abi.encodeWithSelector(
                    AgentAllowanceWallet.RecipientNotAllowed.selector, target
                )
            );
            wallet.spend(target, 1);
            return;
        }
        if (target == receiver || target == merchant) {
            allowed = true;
        }
        if (allowed) {
            vm.prank(agentA);
            wallet.spend(target, 1);
            assertEq(token.balanceOf(target), 1);
        } else {
            vm.prank(agentA);
            vm.expectRevert(
                abi.encodeWithSelector(
                    AgentAllowanceWallet.RecipientNotAllowed.selector, target
                )
            );
            wallet.spend(target, 1);
        }
    }

    /// R2-F4 Random cap reductions: after ANY sequence of grants and spends,
    /// remaining() is exactly saturating(cap - spent) and never underflows.
    function testFuzz_R2_F4_remainingNeverUnderflows(uint256 seed) public {
        uint256 cap = bound(seed % 1000, 1, CAP);
        wallet.setAllowance(agentA, cap, block.timestamp + ONE_DAY);
        vm.prank(agentA);
        wallet.spend(receiver, cap); // spend it all

        // Reduce the cap to every smaller value: remaining stays 0, no panic.
        for (uint256 newCap = 1; newCap <= cap; newCap += cap / 5 + 1) {
            wallet.setAllowance(agentA, newCap, block.timestamp + ONE_DAY);
            assertEq(wallet.remaining(agentA), 0);
            (, uint256 spent,,) = wallet.allowanceOf(agentA);
            assertEq(spent, cap);
        }
        // Raise it again: remaining is exactly the top-up.
        wallet.setAllowance(agentA, cap + 77e8, block.timestamp + ONE_DAY);
        assertEq(wallet.remaining(agentA), 77e8);
    }

    //  Gas griefing / block-gas-limit edges

    /// R2-G1 Spend gas does not grow with the number of allowances or
    /// allowlisted recipients (no unbounded loops in the contract). A spend
    /// with 50 grants + 50 recipients costs ~the same as with 1.
    function test_R2_G1_spendGasFlatWithStateSize() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        // Warm-up spend: first access to the storage slots is cold (EIP-2929)
        // and would skew the "before" measurement, so measure warm-vs-warm.
        vm.prank(agentA);
        wallet.spend(receiver, 1);

        vm.prank(agentA);
        uint256 gasBefore = gasleft();
        wallet.spend(receiver, 1);
        uint256 gasOne = gasBefore - gasleft();

        // Bloat the state: 50 more allowances + 50 more recipients.
        for (uint256 i = 0; i < 50; i++) {
            address a = address(uint160(0x1000 + i));
            wallet.setAllowance(a, CAP, block.timestamp + ONE_DAY);
            wallet.setRecipientAllowed(agentA, address(uint160(0x2000 + i)), true);
        }

        vm.prank(agentA);
        gasBefore = gasleft();
        wallet.spend(receiver, 1);
        uint256 gasBloated = gasBefore - gasleft();

        assertLt(gasOne, 150_000, "spend gas unexpectedly high");
        assertLt(gasBloated, 150_000, "spend gas unexpectedly high after bloat");
        // Same storage layout => same gas within measurement noise.
        assertApproxEqAbs(gasBloated, gasOne, 2_000, "spend gas grew with state");
    }

    /// R2-G2 A malicious token hook that burns gas with 100 failed re-entries
    /// cannot break the outer spend or push it near the block gas limit: the
    /// guard reverts each attempt cheaply and the spend completes exactly once.
    function test_R2_G2_hookGasGriefingBounded() public {
        HookToken hookToken = new HookToken();
        AgentAllowanceWallet hookWallet = new AgentAllowanceWallet(address(hookToken));
        hookToken.mint(owner, DEPOSIT);
        hookToken.approve(address(hookWallet), DEPOSIT);
        hookWallet.deposit(DEPOSIT);
        hookWallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        GasGriefReceiver grief = new GasGriefReceiver(hookWallet);
        hookWallet.setRecipientAllowed(agentA, address(grief), true);

        uint256 gasBefore = gasleft();
        vm.prank(agentA);
        hookWallet.spend(address(grief), 100e8);
        uint256 gasUsed = gasBefore - gasleft();

        assertTrue(grief.hookFired());
        assertEq(grief.attempts(), 100); // all 100 re-entries were attempted...
        assertEq(grief.successes(), 0); // ...and all were blocked
        assertEq(hookToken.balanceOf(address(grief)), 100e8); // exactly once
        assertLt(gasUsed, 1_000_000, "hook griefing pushed spend gas too high");
    }

    /// R2-G3 Many dust spends stay cheap and exact: 100 × 1-unit spends cost
    /// bounded gas each and the accounting stays exact (no rounding/drift).
    function test_R2_G3_manyDustSpends() public {
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        uint256 totalGas;
        for (uint256 i = 0; i < 100; i++) {
            uint256 gasBefore = gasleft();
            vm.prank(agentA);
            wallet.spend(receiver, 1);
            totalGas += gasBefore - gasleft();
        }
        assertEq(token.balanceOf(receiver), 100);
        (, uint256 spent,,) = wallet.allowanceOf(agentA);
        assertEq(spent, 100);
        assertLt(totalGas / 100, 150_000, "avg dust-spend gas unexpectedly high");
    }

    //  New angles the first round missed

    /// R2-N1 A spend to a receiver whose hook REVERTS rolls back atomically:
    /// the transfer fails, `spent` is unchanged, the wallet balance is
    /// unchanged. No partial state is ever left behind.
    function test_R2_N1_revertingReceiverRollsBack() public {
        HookToken hookToken = new HookToken();
        AgentAllowanceWallet hookWallet = new AgentAllowanceWallet(address(hookToken));
        hookToken.mint(owner, DEPOSIT);
        hookToken.approve(address(hookWallet), DEPOSIT);
        hookWallet.deposit(DEPOSIT);
        hookWallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        RevertingReceiver bad = new RevertingReceiver();
        hookWallet.setRecipientAllowed(agentA, address(bad), true);

        vm.prank(agentA);
        vm.expectRevert("receiver always reverts");
        hookWallet.spend(address(bad), 100e8);

        (, uint256 spent,,) = hookWallet.allowanceOf(agentA);
        assertEq(spent, 0);
        assertEq(hookToken.balanceOf(address(hookWallet)), DEPOSIT);
        assertEq(hookWallet.remaining(agentA), CAP);
    }

    /// R2-N2 Fee-on-transfer token: the contract tracks the REAL balance, so
    /// a token that takes a fee on deposit cannot be overspent. Depositing 100
    /// with a 10% fee leaves 90 in the vault; spending 95 reverts even though
    /// "100 was deposited".
    function test_R2_N2_feeOnTransferToken() public {
        FeeToken fee = new FeeToken();
        AgentAllowanceWallet w = new AgentAllowanceWallet(address(fee));
        fee.mint(owner, DEPOSIT);
        fee.approve(address(w), DEPOSIT);
        w.deposit(DEPOSIT);
        assertEq(fee.balanceOf(address(w)), DEPOSIT - DEPOSIT / 10); // 10% fee

        w.setRecipientAllowed(agentA, receiver, true);
        w.setAllowance(agentA, DEPOSIT, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector,
                DEPOSIT - DEPOSIT / 10,
                DEPOSIT - DEPOSIT / 10 + 1
            )
        );
        w.spend(receiver, DEPOSIT - DEPOSIT / 10 + 1);

        // Spending exactly the real balance works.
        vm.prank(agentA);
        w.spend(receiver, DEPOSIT - DEPOSIT / 10);
        assertEq(fee.balanceOf(address(w)), 0);
    }

    /// R2-N3 The agent cannot grant itself anything, allowlist itself as a
    /// recipient, or touch ownership — every owner-only function reverts for
    /// the agent, including via a contract agent.
    function test_R2_N3_agentCannotSelfGrantOrAllowlist() public {
        vm.startPrank(agentA);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setRecipientAllowed(agentA, attacker, true);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.transferOwnership(agentA);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.revoke(agentB);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
        vm.stopPrank();
    }

    /// R2-N4 `rescueToken` cannot be abused to drain the wallet token, even
    /// by the owner making a mistake: the exact token address is rejected,
    /// and rescuing a DIFFERENT token never touches the wallet token balance.
    function test_R2_N4_rescueCannotTouchWalletToken() public {
        MockERC20 other = new MockERC20();
        other.mint(address(wallet), 77e8);

        vm.expectRevert(AgentAllowanceWallet.CannotRescueWalletToken.selector);
        wallet.rescueToken(token, attacker, 1);

        wallet.rescueToken(other, receiver, 77e8);
        assertEq(token.balanceOf(address(wallet)), DEPOSIT); // untouched
        assertEq(other.balanceOf(receiver), 77e8);
    }

    /// R2-N5 Owner allowlists the agent ITSELF as a recipient, then the agent
    /// pays itself: allowed (the owner explicitly trusted it), bounded by the
    /// cap, and the accounting stays exact. Self-payment is not a bypass.
    function test_R2_N5_agentPaysItselfIfAllowlisted() public {
        wallet.setRecipientAllowed(agentA, agentA, true);
        wallet.setAllowance(agentA, CAP, block.timestamp + ONE_DAY);

        vm.prank(agentA);
        wallet.spend(agentA, 100e8);
        assertEq(token.balanceOf(agentA), 100e8);
        assertEq(wallet.remaining(agentA), CAP - 100e8);
    }
}

/// @dev Second copy of the hook receiver that accepts ownership from a hook
/// (kept separate so round-1 helpers stay untouched).
contract OwnershipHookReceiver2 {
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
}

/// @dev Hook receiver that tries to re-enter `spend` 100 times from inside
/// the token hook, counting attempts and successes.
contract GasGriefReceiver {
    AgentAllowanceWallet public wallet;
    bool public hookFired;
    uint256 public attempts;
    uint256 public successes;

    constructor(AgentAllowanceWallet _wallet) {
        wallet = _wallet;
    }

    function onReceive() external {
        hookFired = true;
        for (uint256 i = 0; i < 100; i++) {
            attempts++;
            try wallet.spend(address(this), 1) {
                successes++;
            } catch {}
        }
    }
}

/// @dev Hook receiver whose hook always reverts.
contract RevertingReceiver {
    function onReceive() external pure {
        revert("receiver always reverts");
    }
}

/// @dev Standalone ERC20 that takes a 10% fee on every transfer /
///      transferFrom. (Written standalone because MockERC20.transferFrom is
///      not virtual, so it cannot be overridden.)
contract FeeToken is IERC20 {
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

    function transferFrom(address from, address to, uint256 amount)
        external
        returns (bool)
    {
        require(balanceOf[from] >= amount, "ERC20: insufficient balance");
        require(allowance[from][msg.sender] >= amount, "ERC20: insufficient allowance");
        allowance[from][msg.sender] -= amount;
        uint256 fee = amount / 10;
        balanceOf[from] -= amount;
        balanceOf[to] += amount - fee;
        return true;
    }
}

/// @title Round-2 invariant handler
/// @dev Drives random sequences of every state-changing call (including
///      allowlist toggling and ownership nomination) with ghost accounting.
///      Ghost state is updated only when the real call succeeds.
contract Round2Handler is Test {
    AgentAllowanceWallet public wallet;
    MockERC20 public token;

    address[3] public agents = [address(0xA1), address(0xA2), address(0xA3)];
    address[3] public recipients = [address(0xB1), address(0xB2), address(0xB3)];

    uint256 public totalDeposited;
    uint256 public totalWithdrawn;
    uint256 public totalSpent;
    mapping(address => uint256) public ghostCap;
    mapping(address => uint256) public ghostSpent;
    mapping(address => uint256) public ghostMaxCap;
    mapping(address => uint256) public ghostExpiry;
    mapping(address => bool) public ghostRevoked;
    mapping(address => bool) public ghostAllowed;

    constructor() {
        token = new MockERC20();
        wallet = new AgentAllowanceWallet(address(token));
        token.mint(address(this), 1_000_000e8);
        token.approve(address(wallet), type(uint256).max);
    }

    function deposit(uint256 amount) public {
        amount = bound(amount, 1, 1000e8);
        wallet.deposit(amount);
        totalDeposited += amount;
    }

    function withdraw(uint256 amount) public {
        amount = bound(amount, 1, 1000e8);
        try wallet.withdraw(amount) {
            totalWithdrawn += amount;
        } catch {}
    }

    function setAllowance(uint8 agentSeed, uint256 cap, uint256 expiryDelta) public {
        address agent = agents[agentSeed % 3];
        cap = bound(cap, 1, 500e8);
        // Expiry deltas stay inside the 365-day max so the call can succeed;
        // the max-expiry rejection itself is covered by R2-F2.
        uint256 expiry = block.timestamp + bound(expiryDelta, 1, 30 days);
        try wallet.setAllowance(agent, cap, expiry) {
            ghostCap[agent] = cap;
            if (cap > ghostMaxCap[agent]) ghostMaxCap[agent] = cap;
            // spent is NEVER reset (v2 cumulative ceiling).
            ghostExpiry[agent] = expiry;
            ghostRevoked[agent] = false;
        } catch {}
    }

    function revoke(uint8 agentSeed) public {
        address agent = agents[agentSeed % 3];
        try wallet.revoke(agent) {
            ghostRevoked[agent] = true;
        } catch {
            // Reverts when the agent never had a grant — nothing to track.
        }
    }

    function setRecipientAllowed(uint8 rSeed, bool allowed) public {
        address r = recipients[rSeed % 3];
        // Per-agent allowlist (bug-fix round): the handler toggles a recipient
        // for every agent, so the per-recipient ghost model stays valid.
        for (uint256 i = 0; i < 3; i++) {
            wallet.setRecipientAllowed(agents[i], r, allowed);
        }
        ghostAllowed[r] = allowed;
    }

    function spend(uint8 agentSeed, uint8 rSeed, uint256 amount) public {
        address agent = agents[agentSeed % 3];
        address to = recipients[rSeed % 3];
        amount = bound(amount, 1, 500e8);
        vm.prank(agent);
        try wallet.spend(to, amount) {
            // A successful spend MUST have gone to an allowlisted recipient:
            // if this assert ever fires, the allowlist is bypassable.
            assertTrue(ghostAllowed[to], "spend succeeded to non-allowlisted recipient");
            ghostSpent[agent] += amount;
            totalSpent += amount;
        } catch {}
    }

    function warp(uint256 seconds_) public {
        vm.warp(block.timestamp + bound(seconds_, 0, 7 days));
    }
}

/// @notice Round-2 invariant suite: random operation sequences must never
///         break conservation, the cumulative cap, or the allowlist.
contract AttackRound2Invariants is Test {
    AgentAllowanceWallet public wallet;
    MockERC20 public token;
    Round2Handler public handler;

    function setUp() public {
        handler = new Round2Handler();
        wallet = handler.wallet();
        token = handler.token();
        targetContract(address(handler));
    }

    /// @notice Vault balance == deposited - withdrawn - spent, always.
    function invariant_R2_tokenConservation() public view {
        uint256 bal = token.balanceOf(address(wallet));
        assertEq(
            bal, handler.totalDeposited() - handler.totalWithdrawn() - handler.totalSpent()
        );
    }

    /// @notice No agent's total spent ever exceeds the largest cap it was
    ///         ever granted, and on-chain state matches the ghost model.
    function invariant_R2_spentBoundedByMaxCap() public view {
        for (uint256 i = 0; i < 3; i++) {
            address agent = handler.agents(i);
            (uint256 cap, uint256 spent,,) = wallet.allowanceOf(agent);
            assertLe(spent, handler.ghostMaxCap(agent));
            assertEq(spent, handler.ghostSpent(agent));
            assertEq(cap, handler.ghostCap(agent));
        }
    }

    /// @notice remaining() is min(cap-spent, spendable pool) while live,
    ///         and 0 once revoked or expired.
    /// @dev EXPECTATION CHANGE (bug-fix round, BUG-1 + BUG-4): remaining()
    ///      used to be exactly the saturating cap-minus-spent; it is now
    ///      also capped by the deposit ledger, so a drained pool reads 0
    ///      even with cap left.
    function invariant_R2_remainingMatchesState() public view {
        for (uint256 i = 0; i < 3; i++) {
            address agent = handler.agents(i);
            (uint256 cap, uint256 spent, uint256 expiry, bool revoked) =
                wallet.allowanceOf(agent);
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
    ///         withdrawals) — the vault cannot print money.
    function invariant_R2_totalSpentBounded() public view {
        assertLe(handler.totalSpent(), handler.totalDeposited() - handler.totalWithdrawn());
    }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {AgentAllowanceWallet} from "../src/AgentAllowanceWallet.sol";
import {MockERC20} from "./mocks/Mocks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice v3 test suite: rolling 24h daily cap, multi-token, emergency
///         stop, batch ops. The v2 suite (139 tests) is untouched and must
///         stay green; these 47 tests bring the total to 186.
contract AgentAllowanceWalletV3Test is Test {
    event DailyCapSet(address indexed agent, address indexed token, uint256 cap);
    event Paused(address indexed account);
    event Unpaused(address indexed account);
    event AllowanceSetFor(address indexed agent, address indexed token, uint256 cap, uint256 expiry);
    event SpentFor(
        address indexed agent, address indexed token, address indexed to, uint256 amount
    );
    event RevokedFor(address indexed agent, address indexed token);

    AgentAllowanceWallet public wallet;
    MockERC20 public token;
    MockERC20 public tokenB;

    address owner = address(this);
    address agent = address(0xA1);
    address agent2 = address(0xA2);
    address receiver = address(0xB2);
    address receiver2 = address(0xB3);
    address nobody = address(0xC3);

    uint256 constant DEPOSIT = 1000e8;
    uint256 constant CAP = 500e8;
    uint256 constant ONE_DAY = 86_400;

    function setUp() public {
        token = new MockERC20();
        tokenB = new MockERC20();
        wallet = new AgentAllowanceWallet(address(token));

        token.mint(owner, DEPOSIT);
        token.approve(address(wallet), DEPOSIT);
        wallet.deposit(DEPOSIT);

        tokenB.mint(owner, DEPOSIT);
        tokenB.approve(address(wallet), DEPOSIT);

        wallet.setRecipientAllowed(agent, receiver, true);
        wallet.setRecipientAllowed(agent, receiver2, true);
    }

    function _grant() internal returns (uint256 expiry) {
        expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);
    }

    function _grantB(uint256 cap) internal returns (uint256 expiry) {
        expiry = block.timestamp + ONE_DAY;
        wallet.setAllowanceFor(agent, tokenB, cap, expiry);
    }

    // rolling 24h daily cap

    function test_dailyCap_setByOwner() public {
        vm.expectEmit(true, true, false, true);
        emit DailyCapSet(agent, address(token), 200e8);
        wallet.setDailyCap(agent, token, 200e8);
        assertEq(wallet.dailyCapOf(agent, token), 200e8);
    }

    function test_dailyCap_zeroMeansUnset() public {
        assertEq(wallet.dailyCapOf(agent, token), 0);
        _grant();
        vm.prank(agent);
        wallet.spend(receiver, CAP);
        assertEq(wallet.dailySpentLast24h(agent, token), 0);
    }

    function test_dailyCap_spendUpToCapOk() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.startPrank(agent);
        wallet.spend(receiver, 120e8);
        wallet.spend(receiver, 80e8);
        vm.stopPrank();
        assertEq(token.balanceOf(receiver), 200e8);
        assertEq(wallet.dailySpentLast24h(agent, token), 200e8);
    }

    function test_dailyCap_spendOverCapReverts() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        wallet.spend(receiver, 150e8);

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsDailyCap.selector, 150e8, 200e8, 100e8
            )
        );
        wallet.spend(receiver, 100e8);
    }

    function test_dailyCap_singleSpendOverCapReverts() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsDailyCap.selector, 0, 200e8, 201e8
            )
        );
        wallet.spend(receiver, 201e8);
    }

    function test_dailyCap_windowRollsAfter24h() public {
        // 7-day grant: warping past 24h must not expire the allowance itself.
        wallet.setAllowance(agent, CAP, block.timestamp + 7 days);
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        wallet.spend(receiver, 200e8);
        assertEq(wallet.dailySpentLast24h(agent, token), 200e8);

        vm.warp(block.timestamp + ONE_DAY + 1);
        assertEq(wallet.dailySpentLast24h(agent, token), 0);

        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.dailySpentLast24h(agent, token), 100e8);
        assertEq(token.balanceOf(receiver), 300e8);
    }

    function test_dailyCap_partialWindow() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        vm.warp(block.timestamp + 12 hours);
        assertEq(wallet.dailySpentLast24h(agent, token), 100e8);

        vm.prank(agent);
        wallet.spend(receiver, 50e8); // 150e8 in the window: still ok

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsDailyCap.selector, 150e8, 200e8, 100e8
            )
        );
        wallet.spend(receiver, 100e8);
    }

    function test_dailyCap_spendAtExactly24hBoundary() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        wallet.spend(receiver, 200e8);

        // Exactly 24h later the first spend has expired out of the window.
        vm.warp(block.timestamp + ONE_DAY);
        assertEq(wallet.dailySpentLast24h(agent, token), 0);

        vm.prank(agent);
        wallet.spend(receiver, 200e8);
        assertEq(token.balanceOf(receiver), 400e8);
    }

    function test_dailyCap_nonOwnerReverts() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.setDailyCap(agent, token, 200e8);
    }

    function test_dailyCap_zeroAgentOrTokenReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.setDailyCap(address(0), token, 200e8);
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.setDailyCap(agent, IERC20(address(0)), 200e8);
    }

    function test_dailyCap_clearBySettingZero() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        wallet.spend(receiver, 150e8);

        wallet.setDailyCap(agent, token, 0);
        assertEq(wallet.dailyCapOf(agent, token), 0);

        vm.prank(agent);
        wallet.spend(receiver, 300e8);
        assertEq(token.balanceOf(receiver), 450e8);
    }

    function test_dailyCap_boundedByAllowanceCap() public {
        _grant();
        wallet.setDailyCap(agent, token, 1000e8); // above the 500e8 allowance cap
        vm.prank(agent);
        wallet.spend(receiver, CAP);

        // The cumulative cap binds first, not the daily cap.
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(AgentAllowanceWallet.ExceedsCap.selector, 0, 1)
        );
        wallet.spend(receiver, 1);
    }

    function test_dailyCap_dailySpentView() public {
        _grant();
        wallet.setDailyCap(agent, token, 400e8);
        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.dailySpentLast24h(agent, token), 100e8);
        vm.prank(agent);
        wallet.spend(receiver, 50e8);
        assertEq(wallet.dailySpentLast24h(agent, token), 150e8);
    }

    function test_dailyCap_loweringCapBelowSpent() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        vm.prank(agent);
        wallet.spend(receiver, 150e8);

        wallet.setDailyCap(agent, token, 100e8);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsDailyCap.selector, 150e8, 100e8, 1
            )
        );
        wallet.spend(receiver, 1);
    }

    // multi-token

    function test_multiToken_depositToken() public {
        wallet.depositToken(tokenB, 500e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 500e8);
        assertEq(wallet.walletBalanceOf(tokenB), 500e8);
        assertEq(wallet.spendableBalance(), DEPOSIT); // wallet token untouched
    }

    function test_multiToken_setAllowanceForAndSpend() public {
        wallet.depositToken(tokenB, 500e8);
        _grantB(300e8);
        wallet.setRecipientAllowedFor(agent, tokenB, receiver, true);

        vm.prank(agent);
        wallet.spendToken(tokenB, receiver, 100e8);
        assertEq(tokenB.balanceOf(receiver), 100e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 400e8);
    }

    function test_multiToken_isolationBetweenTokens() public {
        wallet.depositToken(tokenB, 500e8);
        _grant();
        _grantB(300e8);
        wallet.setRecipientAllowedFor(agent, tokenB, receiver2, true);

        vm.prank(agent);
        wallet.spendToken(tokenB, receiver2, 100e8);

        // Token B moved; token A (wallet token) is untouched.
        (, uint256 spentA,,) = wallet.allowanceOf(agent);
        assertEq(spentA, 0);
        assertEq(wallet.spendableBalance(), DEPOSIT);
        (, uint256 spentB,,) = wallet.allowanceOfFor(agent, tokenB);
        assertEq(spentB, 100e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 400e8);

        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 400e8); // still untouched
        assertEq(wallet.spendableBalance(), DEPOSIT - 100e8);
    }

    function test_multiToken_separateAllowances() public {
        _grant();
        _grantB(300e8);
        (uint256 capA,,,) = wallet.allowanceOf(agent);
        (uint256 capB,,,) = wallet.allowanceOfFor(agent, tokenB);
        assertEq(capA, CAP);
        assertEq(capB, 300e8);
    }

    function test_multiToken_separateRecipients() public {
        wallet.depositToken(tokenB, 500e8);
        _grant();
        _grantB(300e8);
        wallet.setRecipientAllowedFor(agent, tokenB, receiver2, true);

        // `receiver` is allowlisted for the wallet token only, not for token B.
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, receiver
            )
        );
        wallet.spendToken(tokenB, receiver, 10e8);

        vm.prank(agent);
        wallet.spendToken(tokenB, receiver2, 10e8);
        assertEq(tokenB.balanceOf(receiver2), 10e8);
    }

    function test_multiToken_wrapperStillUsesWalletToken() public {
        wallet.depositToken(tokenB, 500e8);
        _grant();
        token.mint(owner, 100e8);
        token.approve(address(wallet), 100e8);
        wallet.deposit(100e8); // legacy deposit: wallet token only
        assertEq(wallet.spendableBalance(), DEPOSIT + 100e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 500e8);

        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(token.balanceOf(receiver), 10e8);
        assertEq(tokenB.balanceOf(receiver), 0);
    }

    function test_multiToken_withdrawToken() public {
        wallet.depositToken(tokenB, 500e8);
        uint256 before = tokenB.balanceOf(owner);
        wallet.withdrawToken(tokenB, 200e8);
        assertEq(tokenB.balanceOf(owner), before + 200e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 300e8);
    }

    function test_multiToken_rescueManagedTokenReverts() public {
        wallet.depositToken(tokenB, 500e8);
        vm.expectRevert(AgentAllowanceWallet.CannotRescueWalletToken.selector);
        wallet.rescueToken(tokenB, receiver, 1);
    }

    function test_multiToken_rescueUnmanagedTokenWorks() public {
        MockERC20 other = new MockERC20();
        other.mint(address(wallet), 77e8);
        wallet.rescueToken(other, receiver, 77e8);
        assertEq(other.balanceOf(receiver), 77e8);
    }

    function test_multiToken_rescueExcessToken() public {
        wallet.depositToken(tokenB, 500e8);
        tokenB.mint(address(wallet), 100e8); // stray: sent straight, never deposited
        wallet.rescueExcessToken(tokenB, receiver, 100e8);
        assertEq(tokenB.balanceOf(receiver), 100e8);
        assertEq(wallet.spendableBalanceOf(tokenB), 500e8); // pool untouched

        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector, 0, 1
            )
        );
        wallet.rescueExcessToken(tokenB, receiver, 1);
    }

    function test_multiToken_revokeFor() public {
        _grant();
        _grantB(300e8);
        wallet.setRecipientAllowedFor(agent, tokenB, receiver, true);
        wallet.revokeFor(agent, tokenB);

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spendToken(tokenB, receiver, 1);

        // The wallet-token allowance is unaffected.
        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(token.balanceOf(receiver), 10e8);
    }

    function test_multiToken_remainingFor() public {
        wallet.depositToken(tokenB, 500e8);
        _grantB(300e8);
        assertEq(wallet.remainingFor(agent, tokenB), 300e8);
        wallet.setRecipientAllowedFor(agent, tokenB, receiver, true);
        vm.prank(agent);
        wallet.spendToken(tokenB, receiver, 100e8);
        assertEq(wallet.remainingFor(agent, tokenB), 200e8);
    }

    function test_multiToken_zeroTokenReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.depositToken(IERC20(address(0)), 1);
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.spendToken(IERC20(address(0)), receiver, 1);
        vm.expectRevert(AgentAllowanceWallet.ZeroAddress.selector);
        wallet.setAllowanceFor(agent, IERC20(address(0)), CAP, block.timestamp + ONE_DAY);
    }

    // emergency stop

    function test_pause_blocksSpend() public {
        _grant();
        wallet.pause();
        assertTrue(wallet.paused());
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ContractPaused.selector);
        wallet.spend(receiver, 1);
    }

    function test_pause_blocksSpendToken() public {
        wallet.depositToken(tokenB, 500e8);
        _grantB(300e8);
        wallet.setRecipientAllowedFor(agent, tokenB, receiver, true);
        wallet.pause();
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ContractPaused.selector);
        wallet.spendToken(tokenB, receiver, 1);
    }

    function test_pause_unpauseRestores() public {
        _grant();
        wallet.pause();
        wallet.unpause();
        assertFalse(wallet.paused());
        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(token.balanceOf(receiver), 10e8);
    }

    function test_pause_onlyOwner() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.pause();

        wallet.pause();
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.unpause();
    }

    function test_pause_doublePauseReverts() public {
        wallet.pause();
        vm.expectRevert(AgentAllowanceWallet.AlreadyPaused.selector);
        wallet.pause();
    }

    function test_pause_unpauseWhenNotPausedReverts() public {
        vm.expectRevert(AgentAllowanceWallet.NotPaused.selector);
        wallet.unpause();
    }

    function test_pause_emitsEvents() public {
        vm.expectEmit(true, false, false, false);
        emit Paused(owner);
        wallet.pause();

        vm.expectEmit(true, false, false, false);
        emit Unpaused(owner);
        wallet.unpause();
    }

    function test_pause_setAllowanceStillWorks() public {
        wallet.pause();
        wallet.setAllowance(agent, CAP, block.timestamp + ONE_DAY);
        wallet.setDailyCap(agent, token, 200e8);
        wallet.revoke(agent);
        (uint256 cap,,, bool revoked) = wallet.allowanceOf(agent);
        assertEq(cap, CAP);
        assertTrue(revoked);
    }

    function test_pause_withdrawStillWorks() public {
        wallet.pause();
        uint256 before = token.balanceOf(owner);
        wallet.withdraw(100e8);
        assertEq(token.balanceOf(owner), before + 100e8);
    }

    function test_pause_remainingReadsZero() public {
        _grant();
        assertEq(wallet.remaining(agent), CAP);
        wallet.pause();
        assertEq(wallet.remaining(agent), 0);
        wallet.unpause();
        assertEq(wallet.remaining(agent), CAP);
    }

    // batch ops

    function test_batch_setAllowance() public {
        address[] memory agents = new address[](2);
        agents[0] = agent;
        agents[1] = agent2;
        uint256[] memory caps = new uint256[](2);
        caps[0] = CAP;
        caps[1] = 100e8;
        uint256[] memory expiries = new uint256[](2);
        expiries[0] = block.timestamp + ONE_DAY;
        expiries[1] = block.timestamp + ONE_DAY;

        wallet.batchSetAllowance(agents, token, caps, expiries);
        (uint256 cap1,,,) = wallet.allowanceOf(agent);
        (uint256 cap2,,,) = wallet.allowanceOf(agent2);
        assertEq(cap1, CAP);
        assertEq(cap2, 100e8);
    }

    function test_batch_setAllowance_lengthMismatchReverts() public {
        address[] memory agents = new address[](1);
        agents[0] = agent;
        uint256[] memory caps = new uint256[](2);
        caps[0] = CAP;
        caps[1] = CAP;
        uint256[] memory expiries = new uint256[](1);
        expiries[0] = block.timestamp + ONE_DAY;

        vm.expectRevert(AgentAllowanceWallet.ArrayLengthMismatch.selector);
        wallet.batchSetAllowance(agents, token, caps, expiries);
    }

    function test_batch_setAllowance_emptyReverts() public {
        vm.expectRevert(AgentAllowanceWallet.EmptyBatch.selector);
        wallet.batchSetAllowance(new address[](0), token, new uint256[](0), new uint256[](0));
    }

    function test_batch_setAllowance_badEntryRevertsWholeBatch() public {
        address[] memory agents = new address[](2);
        agents[0] = agent;
        agents[1] = agent2;
        uint256[] memory caps = new uint256[](2);
        caps[0] = CAP;
        caps[1] = 0; // invalid: zero cap
        uint256[] memory expiries = new uint256[](2);
        expiries[0] = block.timestamp + ONE_DAY;
        expiries[1] = block.timestamp + ONE_DAY;

        vm.expectRevert(AgentAllowanceWallet.InvalidCap.selector);
        wallet.batchSetAllowance(agents, token, caps, expiries);

        // All-or-nothing: the first agent got nothing either.
        (uint256 cap1,,,) = wallet.allowanceOf(agent);
        assertEq(cap1, 0);
    }

    function test_batch_revoke() public {
        _grant();
        wallet.setAllowance(agent2, 100e8, block.timestamp + ONE_DAY);
        wallet.setRecipientAllowed(agent2, receiver, true);
        address[] memory agents = new address[](2);
        agents[0] = agent;
        agents[1] = agent2;
        wallet.batchRevoke(agents, token);

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(receiver, 1);
        vm.prank(agent2);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(receiver, 1);
    }

    function test_batch_revoke_unknownAgentRevertsWholeBatch() public {
        _grant();
        address[] memory agents = new address[](2);
        agents[0] = agent;
        agents[1] = nobody; // never granted
        vm.expectRevert(AgentAllowanceWallet.NoAllowance.selector);
        wallet.batchRevoke(agents, token);

        // All-or-nothing: the first agent was NOT revoked.
        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(token.balanceOf(receiver), 10e8);
    }

    function test_batch_spend() public {
        _grant();
        address[] memory recipients = new address[](2);
        recipients[0] = receiver;
        recipients[1] = receiver2;
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 100e8;
        amounts[1] = 50e8;

        vm.prank(agent);
        wallet.batchSpend(token, recipients, amounts);
        assertEq(token.balanceOf(receiver), 100e8);
        assertEq(token.balanceOf(receiver2), 50e8);
        (, uint256 spent,,) = wallet.allowanceOf(agent);
        assertEq(spent, 150e8);
    }

    function test_batch_spend_lengthMismatchReverts() public {
        _grant();
        address[] memory recipients = new address[](1);
        recipients[0] = receiver;
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 100e8;
        amounts[1] = 50e8;

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ArrayLengthMismatch.selector);
        wallet.batchSpend(token, recipients, amounts);
    }

    function test_batch_spend_overDailyCapReverts() public {
        _grant();
        wallet.setDailyCap(agent, token, 200e8);
        address[] memory recipients = new address[](2);
        recipients[0] = receiver;
        recipients[1] = receiver2;
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 150e8;
        amounts[1] = 100e8; // 150 + 100 > 200 daily cap

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsDailyCap.selector, 150e8, 200e8, 100e8
            )
        );
        wallet.batchSpend(token, recipients, amounts);

        // All-or-nothing: nobody was paid.
        assertEq(token.balanceOf(receiver), 0);
        assertEq(token.balanceOf(receiver2), 0);
    }

    function test_batch_spend_nonAllowlistedReverts() public {
        _grant();
        address[] memory recipients = new address[](2);
        recipients[0] = receiver;
        recipients[1] = nobody; // not allowlisted
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 100e8;
        amounts[1] = 50e8;

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.RecipientNotAllowed.selector, nobody
            )
        );
        wallet.batchSpend(token, recipients, amounts);
        assertEq(token.balanceOf(receiver), 0);
    }
}

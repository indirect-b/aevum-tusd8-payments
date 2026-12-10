// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {AgentAllowanceWallet} from "../src/AgentAllowanceWallet.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Deploy the v3 wallet and run the one-step setup: deploy for
/// tUSD8, approve + deposit 2 tUSD8, allowlist agent -> merchant, grant
/// cap 1 tUSD8 until 11 Dec 2026 11:30 Tehran, set a 0.5 tUSD8 daily cap.
/// Run with --interactive; the signer becomes the wallet owner and must be
/// 0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34 (Taha's wallet).
/// After this runs, update VITE_CONTRACT_ADDRESS in the frontend to the new
/// address printed below and redeploy the site.
contract SetupV3 is Script {
    address constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    address constant AGENT = 0x10dD5Ae1c4DA948c3B6CfD35933e19Bc5f321520;
    address constant MERCHANT = 0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34;
    uint256 constant DEPOSIT_AMOUNT = 2_000_000; // 2 tUSD8 (6 decimals)
    uint256 constant ALLOWANCE_CAP = 1_000_000; // 1 tUSD8
    uint256 constant DAILY_CAP = 500_000; // 0.5 tUSD8 per rolling 24h (v3)
    uint256 constant EXPIRY = 1796976000; // 2026-12-11 11:30 Tehran (hackathon deadline)

    function run() external {
        vm.startBroadcast();
        AgentAllowanceWallet wallet = new AgentAllowanceWallet(TUSD8);
        IERC20 token = wallet.token();

        token.approve(address(wallet), DEPOSIT_AMOUNT);
        wallet.deposit(DEPOSIT_AMOUNT);
        wallet.setRecipientAllowed(AGENT, MERCHANT, true);
        wallet.setAllowance(AGENT, ALLOWANCE_CAP, EXPIRY);
        wallet.setDailyCap(AGENT, token, DAILY_CAP);
        vm.stopBroadcast();

        console2.log("v3 wallet:", address(wallet));
        console2.log("Version:", wallet.VERSION());
        console2.log("Owner:", wallet.owner());
        console2.log("Token:", address(wallet.token()));
        console2.log("Paused:", wallet.paused());
        console2.log("Vault spendable:", wallet.spendableBalance());
        console2.log("Merchant allowed:", wallet.allowedRecipients(AGENT, MERCHANT));
        (uint256 cap, uint256 spent, uint256 expiry, bool revoked) = wallet.allowanceOf(AGENT);
        console2.log("Allowance cap:", cap);
        console2.log("Allowance spent:", spent);
        console2.log("Allowance expiry:", expiry);
        console2.log("Allowance revoked:", revoked);
        console2.log("Daily cap:", wallet.dailyCapOf(AGENT, token));
    }
}

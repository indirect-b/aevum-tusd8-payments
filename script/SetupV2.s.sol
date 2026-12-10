// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {AgentAllowanceWallet} from "../src/AgentAllowanceWallet.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice One-step setup for the deployed v2 wallet (0xe8fc2DC31b8d4c04bF1685e5CF655fDf8af46883):
/// 1) approve tUSD8 -> wallet, 2) deposit 2 tUSD8,
/// 3) allowlist agent -> merchant, 4) grant allowance cap 1 tUSD8 until 11 Dec 2026 11:30 Tehran.
/// Run with --interactive; the signer must be the wallet owner (0x333E...AC34).
contract SetupV2 is Script {
    address constant WALLET = 0xe8fc2DC31b8d4c04bF1685e5CF655fDf8af46883;
    address constant AGENT = 0x10dD5Ae1c4DA948c3B6CfD35933e19Bc5f321520;
    address constant MERCHANT = 0x333E6F6Af74f3DF1c4e73df041d2d618b5b4AC34;
    uint256 constant DEPOSIT_AMOUNT = 2_000_000; // 2 tUSD8 (6 decimals)
    uint256 constant ALLOWANCE_CAP = 1_000_000; // 1 tUSD8
    uint256 constant EXPIRY = 1796976000; // 2026-12-11 11:30 Tehran (hackathon deadline)

    function run() external {
        AgentAllowanceWallet wallet = AgentAllowanceWallet(WALLET);
        IERC20 token = wallet.token();

        vm.startBroadcast();
        token.approve(WALLET, DEPOSIT_AMOUNT);
        wallet.deposit(DEPOSIT_AMOUNT);
        wallet.setRecipientAllowed(AGENT, MERCHANT, true);
        wallet.setAllowance(AGENT, ALLOWANCE_CAP, EXPIRY);
        vm.stopBroadcast();

        console2.log("Vault spendable:", wallet.spendableBalance());
        console2.log("Merchant allowed:", wallet.allowedRecipients(AGENT, MERCHANT));
        (uint256 cap, uint256 spent, uint256 expiry, bool revoked) = wallet.allowanceOf(AGENT);
        console2.log("Allowance cap:", cap);
        console2.log("Allowance spent:", spent);
        console2.log("Allowance expiry:", expiry);
        console2.log("Allowance revoked:", revoked);
    }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {AgentAllowanceWallet} from "../src/AgentAllowanceWallet.sol";

/// @notice Deploys AgentAllowanceWallet for the tUSD8 address in $TUSD8_ADDRESS.
/// The deployer (the account that signs) becomes the wallet owner.
contract Deploy is Script {
    function run() external returns (AgentAllowanceWallet wallet) {
        address tusd8 = vm.envAddress("TUSD8_ADDRESS");
        require(tusd8.code.length > 0, "TUSD8_ADDRESS is not a contract on this chain");

        vm.startBroadcast();
        wallet = new AgentAllowanceWallet(tusd8);
        vm.stopBroadcast();

        console2.log("AgentAllowanceWallet:", address(wallet));
        console2.log("Owner:", wallet.owner());
        console2.log("Token:", address(wallet.token()));
    }
}

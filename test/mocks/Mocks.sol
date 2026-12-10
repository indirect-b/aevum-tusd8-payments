// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.20;

import {AgentAllowanceWallet} from "../../src/AgentAllowanceWallet.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev Minimal 8-decimal ERC20 used as a stand-in for tUSD8.
contract MockERC20 is IERC20 {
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

    function transfer(address to, uint256 amount) external virtual returns (bool) {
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

/// @dev Token whose `transfer` reports failure by returning false.
contract FalseReturnToken is MockERC20 {
    function transfer(address, uint256) external pure override returns (bool) {
        return false;
    }
}

interface IReceiverHook {
    function onReceive() external;
}

/// @dev ERC777-style token: calls `onReceive()` on contract recipients after `transfer`.
contract HookToken is MockERC20 {
    function transfer(address to, uint256 amount) external override returns (bool) {
        require(balanceOf[msg.sender] >= amount, "ERC20: insufficient balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        if (to.code.length > 0) IReceiverHook(to).onReceive();
        return true;
    }
}

/// @dev Agent that tries to re-enter `spend` from inside the token hook.
contract ReentrantAgent {
    AgentAllowanceWallet public immutable wallet;
    bool public reentered;
    bytes4 public caught;

    constructor(AgentAllowanceWallet _wallet) {
        wallet = _wallet;
    }

    function attack(uint256 amount) external {
        wallet.spend(address(this), amount);
    }

    function onReceive() external {
        if (reentered) return;
        reentered = true;
        try wallet.spend(address(this), 1) {}
        catch (bytes memory reason) {
            caught = bytes4(reason);
        }
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

contract AgentAllowanceWallet {
    using SafeERC20 for IERC20;

    error NotOwner();
    error ZeroAddress();
    error ZeroAmount();
    error TransferFailed();
    error NoAllowance();
    error AllowanceRevoked();
    error AllowanceExpired();
    error ExceedsCap(uint256 remaining, uint256 requested);
    error InsufficientBalance(uint256 available, uint256 requested);
    error Reentrancy();

    event AllowanceSet(address indexed agent, uint256 cap, uint256 expiry);
    event Spent(address indexed agent, address indexed to, uint256 amount);
    event Revoked(address indexed agent);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);

    struct Allowance {
        uint256 cap;
        uint256 spent;
        uint256 expiry;
        bool revoked;
    }

    IERC20 public immutable token;
    address public immutable owner;

    mapping(address => Allowance) private _allowances;

    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;
    uint256 private _status = _NOT_ENTERED;

    modifier nonReentrant() {
        if (_status == _ENTERED) revert Reentrancy();
        _status = _ENTERED;
        _;
        _status = _NOT_ENTERED;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address _token) {
        if (_token == address(0)) revert ZeroAddress();
        token = IERC20(_token);
        owner = msg.sender;
    }

    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    function setAllowance(address agent, uint256 cap, uint256 expiry) external onlyOwner {
        if (agent == address(0)) revert ZeroAddress();
        _allowances[agent] = Allowance({
            cap: cap,
            spent: 0,
            expiry: expiry,
            revoked: false
        });
        emit AllowanceSet(agent, cap, expiry);
    }

    function spend(address to, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (to == address(0)) revert ZeroAddress();

        Allowance storage a = _allowances[msg.sender];

        if (a.cap == 0 && a.expiry == 0) revert NoAllowance();
        if (a.revoked) revert AllowanceRevoked();
        if (block.timestamp > a.expiry) revert AllowanceExpired();

        uint256 rem = a.cap - a.spent;
        if (amount > rem) revert ExceedsCap(rem, amount);

        uint256 bal = token.balanceOf(address(this));
        if (amount > bal) revert InsufficientBalance(bal, amount);

        a.spent += amount;
        token.safeTransfer(to, amount);

        emit Spent(msg.sender, to, amount);
    }

    function revoke(address agent) external onlyOwner {
        _allowances[agent].revoked = true;
        emit Revoked(agent);
    }

    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 bal = token.balanceOf(address(this));
        if (amount > bal) revert InsufficientBalance(bal, amount);

        token.safeTransfer(owner, amount);
        emit Withdrawn(owner, amount);
    }

    function allowanceOf(address agent)
        external
        view
        returns (uint256 cap, uint256 spent, uint256 expiry, bool revoked)
    {
        Allowance storage a = _allowances[agent];
        return (a.cap, a.spent, a.expiry, a.revoked);
    }

    function remaining(address agent) external view returns (uint256) {
        Allowance storage a = _allowances[agent];
        if (a.revoked || block.timestamp > a.expiry) {
            return 0;
        }
        return a.cap - a.spent;
    }
}

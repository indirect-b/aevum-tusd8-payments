// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/AgentAllowanceWallet.sol";

contract MockERC20 {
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

    function transfer(address to, uint256 amount) external returns (bool) {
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

contract AgentAllowanceWalletTest is Test {
    event AllowanceSet(address indexed agent, uint256 cap, uint256 expiry);
    event Spent(address indexed agent, address indexed to, uint256 amount);
    event Revoked(address indexed agent);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);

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
    }

    function test_setAllowance_byOwner() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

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

    function test_spend_withinCap() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        uint256 amount = 100e8;

        vm.prank(agent);
        wallet.spend(receiver, amount);

        assertEq(token.balanceOf(receiver), amount);
        assertEq(wallet.remaining(agent), CAP - amount);
    }

    function test_spend_emitsSpent() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        uint256 amount = 50e8;

        vm.expectEmit(true, true, false, true);
        emit Spent(agent, receiver, amount);

        vm.prank(agent);
        wallet.spend(receiver, amount);
    }

    function test_spend_remainingDecreases() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.prank(agent);
        wallet.spend(receiver, 200e8);

        assertEq(wallet.remaining(agent), CAP - 200e8);

        vm.prank(agent);
        wallet.spend(receiver, 100e8);

        assertEq(wallet.remaining(agent), CAP - 300e8);
    }

    function test_spend_overCapReverts() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.ExceedsCap.selector,
                CAP,
                CAP + 1
            )
        );
        wallet.spend(receiver, CAP + 1);
    }

    function test_spend_afterRevokeReverts() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);
        wallet.revoke(agent);

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceRevoked.selector);
        wallet.spend(receiver, 1);
    }

    function test_spend_afterExpiryReverts() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.warp(expiry + 1);

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 1);
    }

    function test_spend_nonAgentReverts() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NoAllowance.selector);
        wallet.spend(receiver, 1);
    }

    function test_spend_exceedsContractBalanceReverts() public {
        uint256 hugeCap = DEPOSIT * 10;
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, hugeCap, expiry);

        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector,
                DEPOSIT,
                DEPOSIT + 1
            )
        );
        wallet.spend(receiver, DEPOSIT + 1);
    }

    function test_deposit_increasesBalance() public {
        uint256 extra = 500e8;
        token.mint(owner, extra);
        token.approve(address(wallet), extra);
        wallet.deposit(extra);

        assertEq(token.balanceOf(address(wallet)), DEPOSIT + extra);
    }

    function test_withdraw_byOwner() public {
        uint256 before = token.balanceOf(owner);
        wallet.withdraw(100e8);
        assertEq(token.balanceOf(owner), before + 100e8);
    }

    function test_withdraw_nonOwnerReverts() public {
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
    }

    function test_withdraw_agentCannotWithdraw() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.withdraw(1);
    }

    function test_remaining_zeroIfRevoked() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);
        wallet.revoke(agent);

        assertEq(wallet.remaining(agent), 0);
    }

    function test_remaining_zeroIfExpired() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);
        vm.warp(expiry + 1);

        assertEq(wallet.remaining(agent), 0);
    }

    function test_revoke_emitsEvent() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.expectEmit(true, false, false, false);
        emit Revoked(agent);
        wallet.revoke(agent);
    }

    function test_revoke_nonOwnerReverts() public {
        vm.prank(nobody);
        vm.expectRevert(AgentAllowanceWallet.NotOwner.selector);
        wallet.revoke(agent);
    }

    function test_reGrantAfterRevoke() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.prank(agent);
        wallet.spend(receiver, 100e8);
        assertEq(wallet.remaining(agent), CAP - 100e8);

        wallet.revoke(agent);
        assertEq(wallet.remaining(agent), 0);

        uint256 newExpiry = block.timestamp + 2 * ONE_DAY;
        wallet.setAllowance(agent, CAP, newExpiry);

        (uint256 cap, uint256 spent, uint256 exp, bool revoked) = wallet.allowanceOf(agent);
        assertEq(cap, CAP);
        assertEq(spent, 0);
        assertEq(exp, newExpiry);
        assertFalse(revoked);
        assertEq(wallet.remaining(agent), CAP);

        vm.prank(agent);
        wallet.spend(receiver, CAP);
        assertEq(wallet.remaining(agent), 0);
        assertEq(token.balanceOf(receiver), 100e8 + CAP);
    }

    function test_spend_atExactlyExpiry_succeeds_then_pastExpiry_reverts() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.warp(expiry);
        vm.prank(agent);
        wallet.spend(receiver, 10e8);
        assertEq(token.balanceOf(receiver), 10e8);

        vm.warp(expiry + 1);
        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.AllowanceExpired.selector);
        wallet.spend(receiver, 10e8);
    }

    function test_deposit_withoutApprovalReverts() public {
        uint256 amount = 100e8;
        token.mint(nobody, amount);

        vm.prank(nobody);
        vm.expectRevert();
        wallet.deposit(amount);
    }

    function test_withdraw_moreThanBalanceReverts() public {
        uint256 bal = token.balanceOf(address(wallet));
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentAllowanceWallet.InsufficientBalance.selector,
                bal,
                bal + 1
            )
        );
        wallet.withdraw(bal + 1);
    }

    function test_spend_zeroAmountReverts() public {
        uint256 expiry = block.timestamp + ONE_DAY;
        wallet.setAllowance(agent, CAP, expiry);

        vm.prank(agent);
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.spend(receiver, 0);
    }

    function test_deposit_zeroAmountReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.deposit(0);
    }

    function test_withdraw_zeroAmountReverts() public {
        vm.expectRevert(AgentAllowanceWallet.ZeroAmount.selector);
        wallet.withdraw(0);
    }
}

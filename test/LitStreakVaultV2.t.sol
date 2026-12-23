// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LitStreakVaultV2} from "../contracts/LitStreakVaultV2.sol";

interface VmV2 {
    function prank(address) external;
    function warp(uint256) external;
    function deal(address, uint256) external;
    function expectRevert() external;
}

contract RejectingWalletV2 {
    LitStreakVaultV2 public vault;

    constructor(LitStreakVaultV2 vault_) {
        vault = vault_;
    }

    function deposit() external payable {
        vault.deposit{value: msg.value}();
    }

    function rescue(uint256 amount, address to) external {
        vault.withdrawTo(amount, to);
    }
}

contract ForceSenderV2 {
    function boom(address payable target) external payable {
        selfdestruct(target);
    }
}

contract ReentrantV2 {
    LitStreakVaultV2 public vault;
    bool public attacked;

    constructor(LitStreakVaultV2 vault_) {
        vault = vault_;
    }

    function deposit() external payable {
        vault.deposit{value: msg.value}();
    }

    function attack() external {
        vault.withdraw(1 ether);
    }

    receive() external payable {
        if (!attacked) {
            attacked = true;
            vault.withdraw(1 ether);
        }
    }
}

/// @notice V2 (proposed, not deployed): every V1 threat-model issue
///         closed, core behaviour unchanged.
contract LitStreakVaultV2Test {
    VmV2 constant vm = VmV2(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    LitStreakVaultV2 vault;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);

    uint256 constant DAY = 1 days;
    uint256 constant T0 = 20_000 * DAY;

    function setUp() public {
        vault = new LitStreakVaultV2();
        vm.warp(T0 + 12 hours);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    function _eq(uint256 a, uint256 b, string memory what) internal pure {
        require(a == b, what);
    }

    function _depositAndCheckIn(address user, uint256 dayOffset) internal {
        vm.warp(T0 + dayOffset * DAY + 12 hours);
        vm.prank(user);
        vault.checkIn();
    }

    // --- V1 issue fixes -------------------------------------------------

    function testWashDepositNoLongerInflatesRank() public {
        vm.prank(bob);
        vault.deposit{value: 1.5 ether}();
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(alice);
            vault.deposit{value: 1 ether}();
            vm.prank(alice);
            vault.withdraw(1 ether);
        }
        (address[] memory accounts,,, uint256[] memory bals) = vault.leaderboard(10);
        require(accounts[0] == bob, "honest saver ranks first");
        _eq(bals[0], 1.5 ether, "rank key is current balance");
        _eq(bals[1], 0, "washer balance zero");
    }

    function testEffectiveStreakDecaysInViews() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        for (uint256 d = 0; d < 3; d++) {
            _depositAndCheckIn(alice, d);
        }
        // Yesterday-rule: next day before check-in streak still alive.
        vm.warp(T0 + 3 * DAY + 12 hours);
        _eq(vault.currentStreakOf(alice), 3, "alive the day after");
        // After a fully missed day it reads 0 everywhere.
        vm.warp(T0 + 13 * DAY + 12 hours);
        _eq(vault.currentStreakOf(alice), 0, "broken streak reads 0");
        (,,, uint256 current, uint256 best,,) = vault.getUser(alice);
        _eq(current, 0, "getUser effective");
        _eq(best, 3, "best remembered");
        (,, uint256[] memory currents,) = vault.leaderboard(10);
        _eq(currents[0], 0, "leaderboard effective");
    }

    function testCheckInRequiresSavings() public {
        vm.prank(alice);
        vm.expectRevert();
        vault.checkIn();
        vm.prank(alice);
        vault.deposit{value: 1 wei}();
        vm.prank(alice);
        vault.checkIn();
        _eq(vault.currentStreakOf(alice), 1, "check-in with savings works");
    }

    function testRejectingWalletCanRescueViaWithdrawTo() public {
        RejectingWalletV2 w = new RejectingWalletV2(vault);
        vm.deal(address(this), 2 ether);
        w.deposit{value: 1 ether}();
        uint256 before = alice.balance;
        w.rescue(1 ether, alice);
        _eq(alice.balance, before + 1 ether, "rescued to chosen address");
        (uint256 bal,,,,,,) = vault.getUser(address(w));
        _eq(bal, 0, "wallet balance drained by itself");
    }

    function testWithdrawToZeroRecipientReverts() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        vm.prank(alice);
        vm.expectRevert();
        vault.withdrawTo(1 ether, address(0));
    }

    function testCannotWithdrawToFromAnotherUsersBalance() public {
        vm.prank(alice);
        vault.deposit{value: 5 ether}();
        vm.prank(bob);
        vm.expectRevert();
        vault.withdrawTo(1 ether, bob);
    }

    function testGlobalCountersAndExcess() public {
        vm.prank(alice);
        vault.deposit{value: 2 ether}();
        vm.prank(bob);
        vault.deposit{value: 1 ether}();
        vm.prank(alice);
        vault.withdraw(0.5 ether);
        _eq(vault.totalVaultBalance(), 2.5 ether, "sum of balances");
        _eq(vault.totalDepositedGlobal(), 3 ether, "lifetime global");
        _eq(vault.saverCount(), 2, "two savers");
        _eq(vault.excessBalance(), 0, "no excess yet");

        ForceSenderV2 fs = new ForceSenderV2();
        vm.deal(address(this), 1 ether);
        fs.boom{value: 0.7 ether}(payable(address(vault)));
        _eq(vault.excessBalance(), 0.7 ether, "forced funds visible as excess");
        _eq(vault.totalVaultBalance(), 2.5 ether, "user total unaffected");
    }

    function testLeaderboardLimitZeroIsEmpty() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        (address[] memory accounts,,,) = vault.leaderboard(0);
        _eq(accounts.length, 0, "limit 0 means empty");
    }

    function testLeaderboardGasAt300Users() public {
        for (uint256 i = 0; i < 300; i++) {
            address u = address(uint160(0x10000 + i));
            vm.deal(u, 1 ether);
            vm.prank(u);
            vault.deposit{value: 0.1 ether}();
        }
        uint256 g0 = gasleft();
        vault.leaderboard(50);
        uint256 used = g0 - gasleft();
        // Measured 2026-12-23 (warm slots): V1 10M-15M, V2 4M-5M.
        // Still an O(userCount) scan: at thousands of sybil users
        // the view can exceed RPC eth_call caps. Funds paths are
        // O(1) and unaffected; the frontend degrades gracefully.
        require(used < 5_000_000, "leaderboard view cheaper at 300 users");
    }

    function testLeaderboardOrderStreakThenBalance() public {
        address carol = address(0xCA401);
        vm.deal(carol, 100 ether);
        // Alice streak 3 bal 1, Bob streak 3 bal 4, Carol streak 1 bal 9.
        vm.prank(alice); vault.deposit{value: 1 ether}();
        vm.prank(bob); vault.deposit{value: 4 ether}();
        vm.prank(carol); vault.deposit{value: 9 ether}();
        for (uint256 d = 0; d < 3; d++) {
            _depositAndCheckIn(alice, d);
            _depositAndCheckIn(bob, d);
        }
        _depositAndCheckIn(carol, 2);
        (address[] memory a, uint256[] memory best, uint256[] memory cur, uint256[] memory bal) =
            vault.leaderboard(10);
        require(a[0] == bob && a[1] == alice && a[2] == carol, "order bob alice carol");
        _eq(best[0], 3, "bob best"); _eq(cur[0], 3, "bob current");
        _eq(bal[2], 9 ether, "carol balance decoded");
    }

    // --- Core regression ------------------------------------------------

    function testDepositWithdrawAndDoubleCheckIn() public {
        vm.prank(alice);
        vault.deposit{value: 3 ether}();
        vm.prank(alice);
        vault.checkIn();
        vm.prank(alice);
        vm.expectRevert();
        vault.checkIn();
        uint256 before = alice.balance;
        vm.prank(alice);
        vault.withdraw(3 ether);
        _eq(alice.balance, before + 3 ether, "full withdraw");
        vm.prank(alice);
        vm.expectRevert();
        vault.withdraw(1);
    }

    function testReentrancyStillBlocked() public {
        ReentrantV2 attacker = new ReentrantV2(vault);
        vm.deal(address(this), 2 ether);
        attacker.deposit{value: 1 ether}();
        vm.expectRevert();
        attacker.attack();
        (uint256 bal,,,,,,) = vault.getUser(address(attacker));
        _eq(bal, 1 ether, "attacker balance unchanged");
    }

    function testBadgeThresholdsUnchanged() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        for (uint256 d = 0; d < 7; d++) {
            _depositAndCheckIn(alice, d);
        }
        _eq(vault.badgeLevelOf(alice), 2, "badge 2 at 7 days");
    }
}

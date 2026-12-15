// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LitStreakVault} from "../contracts/LitStreakVault.sol";

interface Vm {
    function prank(address) external;
    function warp(uint256) external;
    function deal(address, uint256) external;
    function expectRevert() external;
}

contract ReentrantAttacker {
    LitStreakVault public vault;
    bool public attacked;

    constructor(LitStreakVault vault_) {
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
            vault.withdraw(1 ether); // must revert: reentrancy guard
        }
    }
}

contract LitStreakVaultTest {
    Vm constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    LitStreakVault vault;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address carol = address(0xCA401);

    uint256 constant DAY = 1 days;
    // Start every test at a clean UTC day boundary (day 20,000).
    uint256 constant T0 = 20_000 * DAY;

    function setUp() public {
        vault = new LitStreakVault();
        vm.warp(T0 + 12 hours);
        vm.deal(alice, 10 ether);
        vm.deal(bob, 10 ether);
        vm.deal(carol, 10 ether);
    }

    // --------------------------------------------------------------
    // Helpers
    // --------------------------------------------------------------

    function _assertEq(uint256 a, uint256 b, string memory what) internal pure {
        require(a == b, what);
    }

    function _checkInOn(address user, uint256 dayOffset) internal {
        vm.warp(T0 + dayOffset * DAY + 12 hours);
        vm.prank(user);
        vault.checkIn();
    }

    // --------------------------------------------------------------
    // Deposit / withdraw
    // --------------------------------------------------------------

    function testDepositCreditsOwnBalance() public {
        vm.prank(alice);
        vault.deposit{value: 2 ether}();

        (uint256 balance, uint256 totalDeposited,,,,,) = vault.getUser(alice);
        _assertEq(balance, 2 ether, "balance");
        _assertEq(totalDeposited, 2 ether, "totalDeposited");
        _assertEq(address(vault).balance, 2 ether, "vault balance");
        _assertEq(vault.userCount(), 1, "userCount");
    }

    function testPlainTransferCountsAsDeposit() public {
        vm.prank(alice);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        require(ok, "transfer failed");

        (uint256 balance,,,,,,) = vault.getUser(alice);
        _assertEq(balance, 1 ether, "balance after plain transfer");
    }

    function testZeroDepositReverts() public {
        vm.prank(alice);
        vm.expectRevert();
        vault.deposit{value: 0}();
    }

    function testWithdrawPartialAndFull() public {
        vm.prank(alice);
        vault.deposit{value: 3 ether}();

        uint256 before = alice.balance;
        vm.prank(alice);
        vault.withdraw(1 ether);
        _assertEq(alice.balance, before + 1 ether, "alice received partial");

        vm.prank(alice);
        vault.withdraw(2 ether);
        (uint256 balance,,,,,,) = vault.getUser(alice);
        _assertEq(balance, 0, "balance drained by owner");
        _assertEq(address(vault).balance, 0, "vault empty");
    }

    function testWithdrawMoreThanBalanceReverts() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();

        vm.prank(alice);
        vm.expectRevert();
        vault.withdraw(1 ether + 1);
    }

    function testCannotWithdrawAnotherUsersFunds() public {
        vm.prank(alice);
        vault.deposit{value: 5 ether}();

        // Bob has no balance of his own; Alice's funds are unreachable.
        vm.prank(bob);
        vm.expectRevert();
        vault.withdraw(1 ether);

        (uint256 balance,,,,,,) = vault.getUser(alice);
        _assertEq(balance, 5 ether, "alice balance untouched");
    }

    function testZeroWithdrawReverts() public {
        vm.prank(alice);
        vm.expectRevert();
        vault.withdraw(0);
    }

    function testReentrancyBlocked() public {
        ReentrantAttacker attacker = new ReentrantAttacker(vault);
        vm.deal(address(this), 2 ether);
        attacker.deposit{value: 1 ether}();

        // The reentrant inner withdraw reverts, which bubbles up and
        // reverts the whole attack; the attacker's deposit stays put.
        vm.expectRevert();
        attacker.attack();

        (uint256 balance,,,,,,) = vault.getUser(address(attacker));
        _assertEq(balance, 1 ether, "attacker balance unchanged");
    }

    // --------------------------------------------------------------
    // Check-in / streak / badge
    // --------------------------------------------------------------

    function testFirstCheckInStartsStreakAtOne() public {
        _checkInOn(alice, 0);
        (,, uint256 totalCheckIns, uint256 currentStreak, uint256 bestStreak,,) = vault.getUser(alice);
        _assertEq(totalCheckIns, 1, "totalCheckIns");
        _assertEq(currentStreak, 1, "currentStreak");
        _assertEq(bestStreak, 1, "bestStreak");
    }

    function testDoubleCheckInSameDayReverts() public {
        _checkInOn(alice, 0);
        vm.prank(alice);
        vm.expectRevert();
        vault.checkIn();
    }

    function testStreakGrowsOnConsecutiveDays() public {
        _checkInOn(alice, 0);
        _checkInOn(alice, 1);
        _checkInOn(alice, 2);
        (,,, uint256 currentStreak, uint256 bestStreak,,) = vault.getUser(alice);
        _assertEq(currentStreak, 3, "streak of 3");
        _assertEq(bestStreak, 3, "best streak of 3");
    }

    function testStreakResetsAfterMissedDay() public {
        _checkInOn(alice, 0);
        _checkInOn(alice, 1);
        _checkInOn(alice, 2);
        _checkInOn(alice, 4); // day 3 missed
        (,,, uint256 currentStreak, uint256 bestStreak,,) = vault.getUser(alice);
        _assertEq(currentStreak, 1, "streak reset to 1");
        _assertEq(bestStreak, 3, "best streak remembered");
    }

    function testBadgeThresholds() public {
        for (uint256 d = 0; d < 30; d++) {
            _checkInOn(alice, d);
            if (d == 1) _assertEq(vault.badgeLevelOf(alice), 0, "no badge at 2 days");
            if (d == 2) _assertEq(vault.badgeLevelOf(alice), 1, "badge 1 at 3 days");
            if (d == 6) _assertEq(vault.badgeLevelOf(alice), 2, "badge 2 at 7 days");
            if (d == 13) _assertEq(vault.badgeLevelOf(alice), 3, "badge 3 at 14 days");
        }
        _assertEq(vault.badgeLevelOf(alice), 4, "badge 4 at 30 days");
    }

    function testBadgeSurvivesStreakReset() public {
        for (uint256 d = 0; d < 7; d++) {
            _checkInOn(alice, d);
        }
        _assertEq(vault.badgeLevelOf(alice), 2, "badge 2 earned");

        _checkInOn(alice, 20); // long gap resets the streak
        (,,, uint256 currentStreak,,,) = vault.getUser(alice);
        _assertEq(currentStreak, 1, "streak reset");
        _assertEq(vault.badgeLevelOf(alice), 2, "badge kept");
    }

    // --------------------------------------------------------------
    // Leaderboard
    // --------------------------------------------------------------

    function testLeaderboardOrdersByStreakThenDeposits() public {
        // Alice: streak 3, deposited 1. Bob: streak 3, deposited 4.
        // Carol: streak 1, deposited 9. Expected order: Bob, Alice, Carol.
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        vm.prank(bob);
        vault.deposit{value: 4 ether}();
        vm.prank(carol);
        vault.deposit{value: 9 ether}();

        for (uint256 d = 0; d < 3; d++) {
            _checkInOn(alice, d);
            _checkInOn(bob, d);
        }
        _checkInOn(carol, 2);

        (address[] memory accounts, uint256[] memory bestStreaks,, uint256[] memory deposits) =
            vault.leaderboard(10);
        _assertEq(accounts.length, 3, "three rows");
        require(accounts[0] == bob, "bob first");
        require(accounts[1] == alice, "alice second");
        require(accounts[2] == carol, "carol third");
        _assertEq(bestStreaks[0], 3, "bob streak");
        _assertEq(deposits[2], 9 ether, "carol deposits");
    }

    function testLeaderboardLimitAndEmpty() public {
        (address[] memory empty,,,) = vault.leaderboard(10);
        _assertEq(empty.length, 0, "empty leaderboard");

        _checkInOn(alice, 0);
        _checkInOn(bob, 0);
        (address[] memory top1,,,) = vault.leaderboard(1);
        _assertEq(top1.length, 1, "limit respected");
    }

    function testUserRegisteredOnce() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        _checkInOn(alice, 0);
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        _assertEq(vault.userCount(), 1, "registered once");
    }
}

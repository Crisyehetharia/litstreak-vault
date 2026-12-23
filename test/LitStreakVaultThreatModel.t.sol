// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LitStreakVault} from "../contracts/LitStreakVault.sol";

interface VmTM {
    function prank(address) external;
    function warp(uint256) external;
    function deal(address, uint256) external;
    function expectRevert() external;
}

/// @dev A contract wallet that can deposit but refuses native transfers,
///      so V1 withdraw() (payable only to msg.sender) can never pay it.
contract RejectingWallet {
    LitStreakVault public vault;

    constructor(LitStreakVault vault_) {
        vault = vault_;
    }

    function deposit() external payable {
        vault.deposit{value: msg.value}();
    }

    function withdraw(uint256 amount) external {
        vault.withdraw(amount);
    }
    // No receive()/fallback: native transfers to this contract revert.
}

/// @dev Force-sends native currency via selfdestruct (no receive() call).
contract ForceSender {
    function boom(address payable target) external payable {
        selfdestruct(target);
    }
}

/// @notice Threat-model proofs against the DEPLOYED V1 contract logic.
///         Each test asserts the current (flawed) behaviour so the issue
///         is proven from code, not asserted. Fixes live in
///         contracts/LitStreakVaultV2.sol (not deployed).
contract LitStreakVaultThreatModelTest {
    VmTM constant vm = VmTM(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    LitStreakVault vault;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);

    uint256 constant DAY = 1 days;
    uint256 constant T0 = 20_000 * DAY;

    function setUp() public {
        vault = new LitStreakVault();
        vm.warp(T0 + 12 hours);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    function _eq(uint256 a, uint256 b, string memory what) internal pure {
        require(a == b, what);
    }

    /// ISSUE V1-1 (leaderboard wash): cycling the same 1 ether
    /// deposit->withdraw->deposit inflates lifetime totalDeposited,
    /// the leaderboard tie-break, with zero net savings.
    function testV1WashDepositInflatesLeaderboardRank() public {
        // Bob honestly saves 1.5 ether and keeps it in.
        vm.prank(bob);
        vault.deposit{value: 1.5 ether}();
        // Alice cycles 1 ether three times; ends with 0 in the vault.
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(alice);
            vault.deposit{value: 1 ether}();
            vm.prank(alice);
            vault.withdraw(1 ether);
        }
        (uint256 aliceBal, uint256 aliceTotal,,,,,) = vault.getUser(alice);
        _eq(aliceBal, 0, "alice net savings zero");
        _eq(aliceTotal, 3 ether, "alice lifetime total inflated to 3");

        // Same best streak (0): Alice outranks Bob despite saving nothing.
        (address[] memory accounts,,,) = vault.leaderboard(10);
        require(accounts[0] == alice, "washer ranks first");
        require(accounts[1] == bob, "honest saver second");
    }

    /// ISSUE V1-2 (stale streak): currentStreak is never decayed in
    /// views. Ten days after the last check-in it still reads as the
    /// old streak until the next checkIn() resets it.
    function testV1CurrentStreakStaleAfterMissedDays() public {
        for (uint256 d = 0; d < 3; d++) {
            vm.warp(T0 + d * DAY + 12 hours);
            vm.prank(alice);
            vault.checkIn();
        }
        vm.warp(T0 + 13 * DAY + 12 hours); // 10 days missed
        (,,, uint256 currentStreak, uint256 bestStreak,,) = vault.getUser(alice);
        _eq(currentStreak, 3, "stale currentStreak still 3");
        _eq(bestStreak, 3, "bestStreak 3");
        (,, uint256[] memory currents,) = vault.leaderboard(10);
        _eq(currents[0], 3, "leaderboard current also stale");
    }

    /// ISSUE V1-3 (badge without saving): checkIn needs no deposit,
    /// so streaks/badges/leaderboard places are farmable by sybils
    /// that never save anything.
    function testV1CheckInWithoutAnyDeposit() public {
        for (uint256 d = 0; d < 3; d++) {
            vm.warp(T0 + d * DAY + 12 hours);
            vm.prank(alice);
            vault.checkIn();
        }
        (uint256 bal, uint256 total,,,,, uint256 badge) = vault.getUser(alice);
        _eq(bal, 0, "zero balance");
        _eq(total, 0, "zero deposited");
        _eq(badge, 1, "badge earned with no savings");
        _eq(vault.userCount(), 1, "counts as a registered saver");
    }

    /// ISSUE V1-4 (locked contract-wallet funds): withdraw pays only
    /// msg.sender. A contract account that cannot receive native
    /// currency can deposit but can never withdraw; there is no
    /// withdrawTo / rescue path.
    function testV1RejectingContractWalletFundsLocked() public {
        RejectingWallet w = new RejectingWallet(vault);
        vm.deal(address(this), 2 ether);
        w.deposit{value: 1 ether}();
        vm.expectRevert();
        w.withdraw(1 ether);
        (uint256 bal,,,,,,) = vault.getUser(address(w));
        _eq(bal, 1 ether, "funds stuck in vault");
    }

    /// ISSUE V1-5 (forced funds locked / solvency display): native
    /// currency force-sent via selfdestruct is credited to nobody
    /// and can never leave; contract balance then exceeds the sum
    /// of user balances with no way to reconcile on-chain.
    function testV1ForcedFundsLockedAndUnaccounted() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();
        ForceSender fs = new ForceSender();
        vm.deal(address(this), 2 ether);
        fs.boom{value: 0.7 ether}(payable(address(vault)));
        _eq(address(vault).balance, 1.7 ether, "contract holds 1.7");
        (uint256 bal,,,,,,) = vault.getUser(alice);
        _eq(bal, 1 ether, "only 1 ether accounted");
        // Alice can take her 1 ether; the forced 0.7 stays forever.
        vm.prank(alice);
        vault.withdraw(1 ether);
        _eq(address(vault).balance, 0.7 ether, "forced excess locked");
    }

    /// ISSUE V1-6 (leaderboard view scaling): leaderboard() copies
    /// and selection-sorts over every registered user with storage
    /// reads inside the comparison, so eth_call cost grows with
    /// sybil registrations. Funds paths stay O(1); only the view
    /// (and any UI coupled to it) degrades.
    function testV1LeaderboardGasGrowsWithUsers() public {
        uint256 n = 300;
        for (uint256 i = 0; i < n; i++) {
            address u = address(uint160(0x10000 + i));
            vm.deal(u, 1 ether);
            vm.prank(u);
            vault.checkIn();
        }
        uint256 g0 = gasleft();
        vault.leaderboard(50);
        uint256 used = g0 - gasleft();
        // Measured 2026-12-23: 10M-15M gas at 300 users (warm slots;
        // a cold eth_call costs more). Cost scales ~50 x userCount
        // comparisons, each re-reading storage.
        require(used > 10_000_000, "leaderboard view is expensive at 300 users");
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title LitStreakVault
/// @notice A daily savings-streak vault for the LitVM LiteForge testnet.
/// @dev Users deposit native zkLTC into their own vault balance and can
///      withdraw at any time. A daily on-chain check-in grows a streak;
///      missing a UTC day resets it. Badges unlock at streaks of
///      3 / 7 / 14 / 30 days and are based on the best streak ever reached,
///      so an earned badge is never lost.
///      There is no admin, no owner, and no fee in V1: nobody — including
///      the deployer — can move another user's funds.
contract LitStreakVault {
    struct User {
        uint256 balance; // current vault balance (wei)
        uint256 totalDeposited; // lifetime deposits (wei)
        uint256 totalCheckIns; // lifetime check-ins
        uint256 currentStreak; // consecutive UTC days checked in
        uint256 bestStreak; // longest streak ever reached
        uint256 lastCheckInDay; // UTC day index of the last check-in
        bool registered;
    }

    mapping(address => User) private _users;
    address[] private _userList;

    uint256 private _reentrancyStatus = 1;

    uint256 public constant MAX_LEADERBOARD = 50;

    event Deposited(address indexed user, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed user, uint256 amount, uint256 newBalance);
    event CheckIn(address indexed user, uint256 day, uint256 currentStreak, uint256 bestStreak);
    event BadgeEarned(address indexed user, uint256 badgeLevel, uint256 streak);

    error ZeroAmount();
    error InsufficientBalance(uint256 available, uint256 requested);
    error AlreadyCheckedInToday();
    error TransferFailed();
    error ReentrantCall();

    modifier nonReentrant() {
        if (_reentrancyStatus != 1) revert ReentrantCall();
        _reentrancyStatus = 2;
        _;
        _reentrancyStatus = 1;
    }

    /// @notice Deposit native zkLTC into your own vault balance.
    function deposit() external payable {
        _deposit(msg.sender, msg.value);
    }

    /// @notice Plain transfers are treated as deposits.
    receive() external payable {
        _deposit(msg.sender, msg.value);
    }

    /// @notice Withdraw any part of your own vault balance, at any time.
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        User storage user = _users[msg.sender];
        if (amount > user.balance) revert InsufficientBalance(user.balance, amount);

        // Effects before interaction (checks-effects-interactions).
        user.balance -= amount;
        emit Withdrawn(msg.sender, amount, user.balance);

        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Check in once per UTC day to grow your streak.
    /// @dev Consecutive days increment the streak; a missed day resets it to 1.
    function checkIn() external {
        User storage user = _register(msg.sender);
        uint256 today = block.timestamp / 1 days;

        if (user.totalCheckIns > 0 && user.lastCheckInDay == today) {
            revert AlreadyCheckedInToday();
        }

        if (user.totalCheckIns > 0 && user.lastCheckInDay == today - 1) {
            user.currentStreak += 1;
        } else {
            user.currentStreak = 1;
        }
        user.lastCheckInDay = today;
        user.totalCheckIns += 1;

        if (user.currentStreak > user.bestStreak) {
            user.bestStreak = user.currentStreak;
        }

        emit CheckIn(msg.sender, today, user.currentStreak, user.bestStreak);

        uint256 level = _badgeLevelForStreak(user.currentStreak);
        if (level > 0 && user.currentStreak == _badgeThreshold(level)) {
            emit BadgeEarned(msg.sender, level, user.currentStreak);
        }
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function getUser(address account)
        external
        view
        returns (
            uint256 balance,
            uint256 totalDeposited,
            uint256 totalCheckIns,
            uint256 currentStreak,
            uint256 bestStreak,
            uint256 lastCheckInDay,
            uint256 badgeLevel
        )
    {
        User storage user = _users[account];
        return (
            user.balance,
            user.totalDeposited,
            user.totalCheckIns,
            user.currentStreak,
            user.bestStreak,
            user.lastCheckInDay,
            _badgeLevelForStreak(user.bestStreak)
        );
    }

    /// @notice Badge level 0-4 from the best streak ever reached.
    /// @dev Thresholds: 3 days = 1, 7 = 2, 14 = 3, 30 = 4.
    function badgeLevelOf(address account) external view returns (uint256) {
        return _badgeLevelForStreak(_users[account].bestStreak);
    }

    function userCount() external view returns (uint256) {
        return _userList.length;
    }

    /// @notice Top users by best streak, then by total deposited.
    /// @param limit Maximum rows to return; capped at MAX_LEADERBOARD.
    function leaderboard(uint256 limit)
        external
        view
        returns (
            address[] memory accounts,
            uint256[] memory bestStreaks,
            uint256[] memory currentStreaks,
            uint256[] memory totalDeposits
        )
    {
        uint256 count = _userList.length;
        if (limit == 0 || limit > MAX_LEADERBOARD) limit = MAX_LEADERBOARD;
        if (limit > count) limit = count;

        // Copy to memory and selection-sort the top `limit` rows.
        address[] memory sorted = new address[](count);
        for (uint256 i = 0; i < count; i++) {
            sorted[i] = _userList[i];
        }
        for (uint256 i = 0; i < limit; i++) {
            uint256 best = i;
            for (uint256 j = i + 1; j < count; j++) {
                if (_ranksBefore(sorted[j], sorted[best])) best = j;
            }
            if (best != i) {
                (sorted[i], sorted[best]) = (sorted[best], sorted[i]);
            }
        }

        accounts = new address[](limit);
        bestStreaks = new uint256[](limit);
        currentStreaks = new uint256[](limit);
        totalDeposits = new uint256[](limit);
        for (uint256 i = 0; i < limit; i++) {
            User storage user = _users[sorted[i]];
            accounts[i] = sorted[i];
            bestStreaks[i] = user.bestStreak;
            currentStreaks[i] = user.currentStreak;
            totalDeposits[i] = user.totalDeposited;
        }
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _deposit(address account, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();
        User storage user = _register(account);
        user.balance += amount;
        user.totalDeposited += amount;
        emit Deposited(account, amount, user.balance);
    }

    function _register(address account) internal returns (User storage user) {
        user = _users[account];
        if (!user.registered) {
            user.registered = true;
            _userList.push(account);
        }
    }

    function _ranksBefore(address a, address b) internal view returns (bool) {
        User storage ua = _users[a];
        User storage ub = _users[b];
        if (ua.bestStreak != ub.bestStreak) return ua.bestStreak > ub.bestStreak;
        return ua.totalDeposited > ub.totalDeposited;
    }

    function _badgeThreshold(uint256 level) internal pure returns (uint256) {
        if (level == 1) return 3;
        if (level == 2) return 7;
        if (level == 3) return 14;
        if (level == 4) return 30;
        return 0;
    }

    function _badgeLevelForStreak(uint256 streak) internal pure returns (uint256) {
        if (streak >= 30) return 4;
        if (streak >= 14) return 3;
        if (streak >= 7) return 2;
        if (streak >= 3) return 1;
        return 0;
    }
}

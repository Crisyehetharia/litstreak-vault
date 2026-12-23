// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title LitStreakVaultV2 (PROPOSED — NOT DEPLOYED)
/// @notice Hardened successor to the deployed V1 LitStreakVault,
///         prepared 2026-12-23 from a threat-model audit. Deploying it
///         creates a NEW contract address: V1 balances/streaks do not
///         carry over, so deployment + frontend switch + user
///         migration (withdraw from V1 first) need the founder's
///         explicit approval. The live site still points at V1.
/// @dev Changes vs V1, each proven by test/LitStreakVaultThreatModel.t.sol:
///      1. checkIn() requires a non-zero vault balance, so streaks and
///         badges cannot be farmed by sybils that never save.
///      2. withdrawTo(recipient) lets a contract wallet that cannot
///         receive native currency rescue its own balance to an
///         address it chooses. Only msg.sender's balance can move.
///      3. Leaderboard tie-break is current balance (net savings),
///         not lifetime totalDeposited, so deposit/withdraw cycling
///         and flash deposits no longer inflate rank permanently.
///      4. currentStreak views are effective: a streak broken by a
///         missed day reads 0 immediately, not at the next check-in.
///      5. O(1) global counters (totalVaultBalance,
///         totalDepositedGlobal, saverCount) so UIs never have to
///         sum a top-50 page or guess from the contract balance.
///         excessBalance() exposes force-sent funds (still locked by
///         design: there is no owner and no rescue sweep).
///      6. leaderboard() packs each score into one memory word
///         before sorting and the user struct is storage-packed
///         (measured warm at 300 users: V1 10M-15M gas, V2 4M-5M).
///         It is still an O(userCount) scan, so thousands of sybil
///         registrations can push the view past RPC eth_call caps;
///         deposit/withdraw/checkIn stay O(1). limit == 0 returns
///         an empty page.
///      Still: no admin, no owner, no pause, no fee, no oracle, no
///      keeper. Nobody can move another user's funds, reset another
///      user's streak, or liquidate anything (there is no debt).
contract LitStreakVaultV2 {
    // Packed: balance | totalDeposited | four uint64 counters | flags.
    // Leaderboard reads 2 storage slots per user instead of 5.
    struct User {
        uint256 balance;
        uint256 totalDeposited;
        uint64 totalCheckIns;
        uint64 currentStreak;
        uint64 bestStreak;
        uint64 lastCheckInDay;
        bool registered;
        bool everDeposited;
    }

    mapping(address => User) private _users;
    address[] private _userList;

    uint256 private _reentrancyStatus = 1;

    uint256 public constant MAX_LEADERBOARD = 50;

    /// @notice Sum of all user vault balances (excludes forced funds).
    uint256 public totalVaultBalance;
    /// @notice Lifetime deposits across all users.
    uint256 public totalDepositedGlobal;
    /// @notice Wallets that have deposited at least once.
    uint256 public saverCount;

    event Deposited(address indexed user, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed user, uint256 amount, uint256 newBalance);
    event WithdrawnTo(address indexed user, address indexed recipient, uint256 amount, uint256 newBalance);
    event CheckIn(address indexed user, uint256 day, uint256 currentStreak, uint256 bestStreak);
    event BadgeEarned(address indexed user, uint256 badgeLevel, uint256 streak);

    error ZeroAmount();
    error ZeroRecipient();
    error NoVaultBalance();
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

    function deposit() external payable {
        _deposit(msg.sender, msg.value);
    }

    receive() external payable {
        _deposit(msg.sender, msg.value);
    }

    /// @notice Withdraw part of your own balance to yourself.
    function withdraw(uint256 amount) external nonReentrant {
        _withdraw(amount, msg.sender);
    }

    /// @notice Withdraw part of your own balance to a recipient you
    ///         choose (rescue path for contract wallets that cannot
    ///         receive native currency). The frontend never calls
    ///         this; it exists for direct contract interaction.
    function withdrawTo(uint256 amount, address recipient) external nonReentrant {
        if (recipient == address(0)) revert ZeroRecipient();
        _withdraw(amount, recipient);
    }

    /// @notice Check in once per UTC day. Requires savings in the
    ///         vault so a streak always represents actual saving.
    function checkIn() external {
        User storage user = _register(msg.sender);
        if (user.balance == 0) revert NoVaultBalance();
        uint256 today = block.timestamp / 1 days;

        if (user.totalCheckIns > 0 && user.lastCheckInDay == today) {
            revert AlreadyCheckedInToday();
        }
        if (user.totalCheckIns > 0 && user.lastCheckInDay == today - 1) {
            user.currentStreak += 1;
        } else {
            user.currentStreak = 1;
        }
        user.lastCheckInDay = uint64(today);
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

    /// @dev currentStreak here is EFFECTIVE (0 once a day is missed),
    ///      unlike V1 which returned the stale stored value.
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
            _effectiveStreak(user),
            user.bestStreak,
            user.lastCheckInDay,
            _badgeLevelForStreak(user.bestStreak)
        );
    }

    function currentStreakOf(address account) external view returns (uint256) {
        return _effectiveStreak(_users[account]);
    }

    function badgeLevelOf(address account) external view returns (uint256) {
        return _badgeLevelForStreak(_users[account].bestStreak);
    }

    function userCount() external view returns (uint256) {
        return _userList.length;
    }

    /// @notice Force-sent funds credited to nobody. Locked by design
    ///         (no owner sweep); exposed so UIs can reconcile the
    ///         contract balance against totalVaultBalance.
    function excessBalance() external view returns (uint256) {
        return address(this).balance - totalVaultBalance;
    }

    /// @notice Top users by best streak, then by current balance
    ///         (net savings still in the vault).
    function leaderboard(uint256 limit)
        external
        view
        returns (
            address[] memory accounts,
            uint256[] memory bestStreaks,
            uint256[] memory currentStreaks,
            uint256[] memory balances
        )
    {
        uint256 count = _userList.length;
        if (limit > MAX_LEADERBOARD) limit = MAX_LEADERBOARD;
        if (limit > count) limit = count;

        // Cache one packed sort key per user in memory:
        // bestStreak (32 bits) | balance (192 bits, capped) |
        // effective currentStreak (32 bits). Sorting then compares
        // single words and touches no storage. Balance above
        // 2^192 wei cannot exist in practice (far beyond supply).
        address[] memory addrs = new address[](count);
        uint256[] memory keys = new uint256[](count);
        for (uint256 i = 0; i < count; i++) {
            User storage user = _users[_userList[i]];
            uint256 bal = user.balance;
            if (bal > type(uint192).max) bal = type(uint192).max;
            addrs[i] = _userList[i];
            keys[i] = (uint256(user.bestStreak) << 224) | (bal << 32)
                | uint256(_effectiveStreak(user));
        }
        for (uint256 i = 0; i < limit; i++) {
            uint256 top = i;
            for (uint256 j = i + 1; j < count; j++) {
                if (keys[j] > keys[top]) top = j;
            }
            if (top != i) {
                (addrs[i], addrs[top]) = (addrs[top], addrs[i]);
                (keys[i], keys[top]) = (keys[top], keys[i]);
            }
        }

        accounts = new address[](limit);
        bestStreaks = new uint256[](limit);
        currentStreaks = new uint256[](limit);
        balances = new uint256[](limit);
        for (uint256 i = 0; i < limit; i++) {
            accounts[i] = addrs[i];
            bestStreaks[i] = keys[i] >> 224;
            balances[i] = (keys[i] >> 32) & type(uint192).max;
            currentStreaks[i] = keys[i] & type(uint32).max;
        }
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _deposit(address account, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();
        User storage user = _register(account);
        if (!user.everDeposited) {
            user.everDeposited = true;
            saverCount += 1;
        }
        user.balance += amount;
        user.totalDeposited += amount;
        totalVaultBalance += amount;
        totalDepositedGlobal += amount;
        emit Deposited(account, amount, user.balance);
    }

    function _withdraw(uint256 amount, address recipient) internal {
        if (amount == 0) revert ZeroAmount();
        User storage user = _users[msg.sender];
        if (amount > user.balance) revert InsufficientBalance(user.balance, amount);

        user.balance -= amount;
        totalVaultBalance -= amount;
        if (recipient == msg.sender) {
            emit Withdrawn(msg.sender, amount, user.balance);
        } else {
            emit WithdrawnTo(msg.sender, recipient, amount, user.balance);
        }

        (bool ok,) = recipient.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function _register(address account) internal returns (User storage user) {
        user = _users[account];
        if (!user.registered) {
            user.registered = true;
            _userList.push(account);
        }
    }

    function _effectiveStreak(User storage user) internal view returns (uint256) {
        if (user.totalCheckIns == 0) return 0;
        uint256 today = block.timestamp / 1 days;
        // Checked in today or yesterday: streak still alive.
        if (user.lastCheckInDay + 1 >= today) return user.currentStreak;
        return 0;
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

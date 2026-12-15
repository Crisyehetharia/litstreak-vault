// LitStreak Vault configuration.
// After deploying to LitVM LiteForge testnet, paste the contract address
// below. While it is the zero address, the app runs in demo mode only.
window.LITSTREAK_CONFIG = {
  CONTRACT_ADDRESS: "0xc79c485FCf0338714108E1e35D6aa6Be51508271",
  CHAIN_ID: 4441,
  CHAIN_ID_HEX: "0x1159", // 4441
  CHAIN_NAME: "LitVM LiteForge",
  RPC_URL: "https://rpc.testnet.liteforge.zeeve.net/",
  EXPLORER_URL: "https://explorer.testnet.liteforge.zeeve.net",
  FAUCET_URL: "https://faucet.testnet.liteforge.zeeve.net/",
  CURRENCY: { name: "zkLTC", symbol: "zkLTC", decimals: 18 },
  ABI: [
    "function deposit() payable",
    "function withdraw(uint256 amount)",
    "function checkIn()",
    "function getUser(address account) view returns (uint256 balance, uint256 totalDeposited, uint256 totalCheckIns, uint256 currentStreak, uint256 bestStreak, uint256 lastCheckInDay, uint256 badgeLevel)",
    "function badgeLevelOf(address account) view returns (uint256)",
    "function userCount() view returns (uint256)",
    "function leaderboard(uint256 limit) view returns (address[] accounts, uint256[] bestStreaks, uint256[] currentStreaks, uint256[] totalDeposits)",
    "event Deposited(address indexed user, uint256 amount, uint256 newBalance)",
    "event Withdrawn(address indexed user, uint256 amount, uint256 newBalance)",
    "event CheckIn(address indexed user, uint256 day, uint256 currentStreak, uint256 bestStreak)",
    "event BadgeEarned(address indexed user, uint256 badgeLevel, uint256 streak)",
  ],
};

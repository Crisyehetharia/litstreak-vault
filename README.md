# LitStreak Vault

Built by **alifuru**.

**Save a little zkLTC. Show up every day.**

LitStreak Vault is a daily savings-streak dApp for the LitVM LiteForge
testnet. Deposit native zkLTC into your own vault, check in once per UTC
day to grow your streak, earn badges at 3 / 7 / 14 / 30-day streaks, and
climb the public leaderboard. Your funds stay yours — withdraw any amount,
at any time. Nothing is locked.

- **Live site:** https://crisyehetharia.github.io/litstreak-vault/
- **Network:** LitVM LiteForge testnet · Chain ID 4441 · Gas token zkLTC
- **Contract:** `0xc79c485FCf0338714108E1e35D6aa6Be51508271`
- **Explorer:** https://explorer.testnet.liteforge.zeeve.net
- **Faucet:** https://faucet.testnet.liteforge.zeeve.net/ (0.05 zkLTC / 24h)

> Testnet only. zkLTC on LiteForge has no real-world value. This project
> is not financial advice.

## How to play

1. Add LitVM LiteForge to MetaMask (the app offers to add/switch for you)
   and claim free zkLTC from the faucet.
2. Deposit any amount into your vault.
3. Press **Check in** once per UTC day. Consecutive days grow your streak;
   miss a day and it resets to 1.
4. Earn badges — Spark (3d), Flame (7d), Blaze (14d), Inferno (30d).
   Badges are based on your best streak ever, so they are never lost.
5. Withdraw whenever you like. The leaderboard ranks by best streak, then
   by total deposited.

No wallet handy? Global stats and the leaderboard still load live from
the contract read-only. There is no demo data. Deposit, withdraw and
check-in need a wallet on chain 4441; the app verifies the chain and
contract identity before every transaction.

## Why LitVM

LiteForge needs apps that bring users back daily, not one-swap tourists.
A savings streak turns into a repeat on-chain transaction every single
day, and the theme fits Litecoin: steady, routine saving in LTC rather
than speculation.

## Architecture

| Piece | Details |
| --- | --- |
| Contract | `contracts/LitStreakVault.sol` — Solidity 0.8.28, no admin/owner, no fees in V1, reentrancy-guarded withdrawals, checks-effects-interactions |
| Tests | Foundry: `test/LitStreakVault.t.sol` (17 core), `test/LitStreakVaultThreatModel.t.sol` (6 V1 issue proofs), `test/LitStreakVaultV2.t.sol` (13 V2 fixes); frontend: `scripts/test-ui.mjs`, `scripts/test-app.mjs` |
| Frontend | Static vanilla JS/CSS (`index.html`, `style.css`, `app.js`, `config.js`) + ethers v6 vendored locally (`vendor/`); GitHub Pages-ready, mobile-first |
| Deploy | `script/Deploy.s.sol` — Foundry script for chain 4441 |

Contract surface:

- `deposit()` payable / plain transfer — credit your own vault balance
- `withdraw(amount)` — withdraw your own funds at any time
- `checkIn()` — once per UTC day; grows or resets the streak; emits
  `CheckIn` and `BadgeEarned`
- `getUser(address)`, `badgeLevelOf(address)`, `userCount()`,
  `leaderboard(limit)` — public views (leaderboard capped at 50 rows)

## Run the tests

```bash
forge test -vv
node scripts/test-ui.mjs
node scripts/test-app.mjs
```

Threat model, proven findings and residual risks: `docs/THREAT-MODEL.md`.
`contracts/LitStreakVaultV2.sol` is a proposed hardened successor —
**not deployed**; the live site still uses the V1 contract above.

## Deploy to LiteForge

You need a testnet-only wallet with faucet zkLTC for gas. Never use a
wallet that holds real funds, and never commit a private key.

```bash
export PRIVATE_KEY=0x...   # testnet-only deployer key, shell only
forge script script/Deploy.s.sol:Deploy \
  --rpc-url https://rpc.testnet.liteforge.zeeve.net/ \
  --broadcast
```

Then paste the deployed address into `CONTRACT_ADDRESS` in `config.js`
and publish the static frontend (e.g. GitHub Pages from the repo root).

## Roadmap

- **V1 (live):** deposit/withdraw, daily check-in, streaks, badges,
  leaderboard — all read live from the contract.
- **V2:** weekly missions, referrals, 30-day seasons with a testnet
  reward pool, streak-freeze items.
- **V3 (mainnet, if LitVM launches one):** yield strategies for idle
  vault balances, group savings circles, check-in reminders, and a small
  protocol fee on yield — entry stays free.

## License

MIT

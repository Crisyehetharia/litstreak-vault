# LitVM Testnet Hub — submission draft (DO NOT SUBMIT without Crisye's approval)

Submit at: https://testnet.litvm.com
Status: DRAFT. Contract not deployed yet; links are placeholders.

## Project name

```
LitStreak Vault by alifuru
```

## Category

```
DeFi
```

## One-liner

```
A daily savings-streak vault on LitVM: deposit zkLTC, check in every day, earn badges, climb the leaderboard.
```

## Description

```
LitStreak Vault turns saving into a daily habit on the LitVM LiteForge
testnet. Users deposit native zkLTC into their own vault — funds stay
theirs and can be withdrawn at any time — then check in once per UTC day
to grow an on-chain streak. Miss a day and the streak resets. Badges
unlock at 3, 7, 14, and 30-day streaks, and a public leaderboard ranks
savers by best streak and total deposited.

Why it matters for LitVM: streaks are the strongest retention loop in
consumer apps. Every check-in is a repeat on-chain transaction, giving
LiteForge daily active users instead of one-time visitors — and the theme
fits Litecoin: steady, routine saving in LTC.

The contract has no admin and no fees: nobody can move another user's
funds. A no-wallet demo mode mirrors the exact contract rules so anyone
can try the game loop in 30 seconds.
```

## Links

- Live app: https://crisyehetharia.github.io/litstreak-vault/ *(placeholder — publish first)*
- GitHub repo: https://github.com/Crisyehetharia/litstreak-vault *(placeholder — push first)*
- Contract (LiteForge): `0xc79c485FCf0338714108E1e35D6aa6Be51508271` *(fill after deploy)*
- Explorer: https://explorer.testnet.liteforge.zeeve.net/address/0xc79c485FCf0338714108E1e35D6aa6Be51508271

## Checklist before submitting

1. [ ] Crisye claims faucet zkLTC (0.05 zkLTC / 24h) to the testnet wallet.
2. [ ] Deploy `LitStreakVault` to chain 4441; record address + deploy tx.
3. [ ] Paste contract address into `config.js`; smoke-test deposit,
       check-in, withdraw with the testnet wallet.
4. [ ] Push repo to GitHub; enable GitHub Pages; verify the live link.
5. [ ] Replace every placeholder above with the real links.
6. [ ] Crisye approves the final text, then submit on the Testnet Hub.

# LitStreak Vault — Threat Model (2026-12-23)

Scope: live V1 contract `0xc79c485FCf0338714108E1e35D6aa6Be51508271`
on LitVM LiteForge testnet (chain 4441), static frontend, and the
proposed `contracts/LitStreakVaultV2.sol` (**not deployed**).
Method: source-to-sink reading of the Solidity, `app.js`, `config.js`,
`index.html`; every finding below is proven by a local test, not
asserted. Testnet zkLTC has no real-world value; severities assume a
future mainnet with the same code.

## Trust boundaries

| Boundary | Trusted | Not trusted / failure mode |
| --- | --- | --- |
| Browser → wallet | Wallet shows chain, account, value, calldata | Page JS (GitHub Pages account compromise swaps contract address); user approving without reading |
| Wallet → RPC | EIP-155 chain binding of signed txs | Wallet's configured RPC for chain 4441 can lie about balances/simulation, censor, or serve stale state; it cannot forge signatures |
| Frontend reads → public RPC (Zeeve) | Nothing blindly: chain ID + contract code verified before stats render | RPC can lie/stale the leaderboard and balances (display only; signing uses the wallet) |
| RPC → contract | Contract logic only; `msg.sender` binds every action to its owner | Sequencer/validator timestamp skew (seconds–minutes) at the UTC day boundary; chain downtime or empty faucet breaks streaks — no keeper/delegate exists |
| Price / oracle | **None.** Native zkLTC only, no debt, no liquidation, no yield | Symbol confusion: zkLTC ≠ real LTC; sending real LTC/ETH or ERC-20 tokens to the vault address is unrecoverable |
| Owner / keeper / rescue | **None.** No admin, pause, upgrade, fee, or sweep | No rescue either: contract bugs or force-sent funds are permanent; redeploy orphans V1 balances/streaks (migration = users withdraw first) |

Identity: the contract is its address + chain 4441, not its name.
Leaderboard identity is a raw address (short form in UI, full address
in the explorer link tooltip). A look-alike vanity address can mimic
the short form; verify the full address. Wallet identity is whatever
account signs; depositing from an exchange hot wallet credits the
exchange, not you.

## Proven findings

### Frontend (fixed 2026-12-23, `scripts/test-app.mjs` 13/13)

1. **Wrong-chain deposit (critical if mainnet).** `ensureChain()`
   added chain 4441 on error 4902 but never re-switched or verified
   the chain. `wallet_addEthereumChain` does not guarantee a switch,
   so a deposit could be signed on the previous chain, where the
   vault address may be empty and the value a plain irreversible
   transfer. Fix: re-switch after add, verify `eth_chainId == 4441`
   and non-empty code at the vault address at connect and before
   every transaction; verify signer account still matches the UI.
2. **Float amounts.** `parseFloat` rounded 18-decimal amounts
   (`0.123456789012345678` → `…5680` wei) and `Number(wei)` rendered
   `0.00004 zkLTC` as `0`. Fix: exact decimal-string parsing
   (≤18 decimals, no exponent) and `formatEther` display.
3. **Double-submit race.** Buttons stayed live during a pending tx;
   double-click could double-deposit/withdraw. Fix: busy guard.
4. **Confirmed tx reported as failed.** Refresh errors after
   `tx.wait()` fell into the same catch, inviting a retry
   double-deposit. Fix: separate confirmation and refresh errors;
   submitted/confirmed toasts carry the tx hash prefix.
5. **Misleading stats.** "Total deposited" summed only the top-50
   leaderboard page; "Savers" counted check-in-only wallets; current
   streaks were stale after missed days (V1 view never decays);
   device clock decided "checked in today". Fix: honest labels
   ("Registered wallets", "Deposited (top N)"), effective streaks
   recomputed per row, chain block timestamp for the UTC day.
6. **Leaderboard failure coupling.** One failing read killed all
   stats. Fix: `allSettled` partial rendering + leaderboard fallback
   50 → 10 → 1 rows.

### Contract V1 (proven in `test/LitStreakVaultThreatModel.t.sol`, fixed in V2 proposal)

1. **Wash/flash rank inflation.** Leaderboard tie-break is lifetime
   `totalDeposited`: cycling 1 ether three times outranks honestly
   saving 1.5 ether, with zero net savings. V2: tie-break is current
   balance.
2. **Stale current streak.** 10 days after the last check-in,
   `currentStreak` still reads 3. V2: effective streak views.
3. **Badge without saving.** `checkIn()` needs no deposit; sybils
   farm streaks/badges/leaderboard places (matters if V2 NFT/points
   ever carry value). V2: check-in requires balance > 0 (dust still
   possible — identity signal, not a sybil proof).
4. **Locked contract-wallet funds.** `withdraw` pays only
   `msg.sender`; a contract that cannot receive native currency can
   deposit but never withdraw. V2: `withdrawTo(recipient)` for the
   owner's own balance (frontend never exposes it).
5. **Force-sent funds locked/unaccounted.** `selfdestruct` excess is
   credited to nobody and can never leave; contract balance then
   exceeds user balances. V2: O(1) counters + `excessBalance()` so
   UIs reconcile; excess stays locked by design (no owner sweep).
6. **Leaderboard view scaling.** V1 re-reads storage per comparison:
   measured 10M–15M gas (warm) at 300 registered users, scaling
   ~50 × userCount. Sybil registrations can push the view past RPC
   `eth_call` caps. Funds paths are O(1) and unaffected. V2 packed
   struct + packed sort keys: 4M–5M at 300 users — still an O(n)
   scan, so thousands of sybils still degrade the view; the
   frontend fallback above is the live mitigation.

### Rejected after checking

- Reentrancy (guard + checks-effects-interactions; attack test
  reverts), cross-function reentry into `deposit`/`checkIn` (own
  account only), withdrawing another user's funds, double check-in
  same UTC day, deposit/withdraw/check-in front-running against a
  victim (`msg.sender`-bound), owner rug / pause / forced withdraw
  (no owner exists), liquidation/oracle manipulation (none exists),
  streak-reset griefing by third parties (nobody can act for another
  address), overflow (Solidity 0.8 checked), `today - 1` underflow
  (unreachable), XSS via leaderboard addresses (ABI-decoded address
  type, not free text; toasts use `textContent`).

## Residual risks (honest)

- V1 issues 1–6 remain live until a V2 redeploy is approved;
  redeploy changes the address and orphans V1 streaks/balances
  unless users withdraw/migrate first. Frontend mitigations cover
  display honesty and view degradation, not rank gaming.
- Sybil resistance is economic only (gas + faucet limits). Any
  future reward/NFT value needs a real identity or cost design.
- GitHub Pages / repo account compromise can swap the frontend
  contract address; the chain/code gate cannot detect a *different
  valid* contract on chain 4441. Verify the address on the explorer.
- Public RPC and wallet RPC can lie about reads; only the wallet's
  signing prompt and the explorer are ground truth for a tx.
- No independent audit. Testnet only; no yield/airdrop promised.

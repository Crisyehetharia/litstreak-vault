// Frontend threat-model regression tests (2026-12-23).
// Runs app.js in a vm with stub DOM / wallet / ethers and proves:
//  1. Wrong chain after wallet_addEthereumChain blocks connect
//     (no contract is ever constructed for signing on chain 1).
//  2. Amounts are exact (18-decimal string -> exact wei).
//  3. Double-click during a pending deposit sends one transaction.
//  4. Small balances format exactly; stale streaks display as 0.
//  5. A refresh failure after confirmation is not reported as a
//     failed transaction.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const realEthers = require("../vendor/ethers.umd.min.js");
const configSrc = readFileSync(new URL("../config.js", import.meta.url), "utf8");
const appSrc = readFileSync(new URL("../app.js", import.meta.url), "utf8");

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };
const tick = () => new Promise((r) => setTimeout(r, 20));

const ACCOUNT = "0x676Cf5657aAC3f5E87481c0f7c3B9f39482b56b5";
const DAY = 86400;
const T0 = 20000 * DAY; // chain "today" = day 20000

function makeWorld({ chainHex = "0x1159", code = "0x6000" } = {}) {
  const els = {};
  const mkEl = () => ({
    textContent: "", innerHTML: "", className: "", value: "", disabled: false,
    classList: { toggle() {} },
    listeners: {},
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
  });
  const calls = { deposit: [], withdraw: [], checkIn: 0, contracts: 0 };
  const world = {
    els, calls,
    user: null, // getUser result override
    depositImpl: null,
    getUserImpl: null,
  };
  const provider = {
    send: async (method) => {
      if (method === "eth_chainId") return chainHex;
      throw new Error("unexpected send " + method);
    },
    getCode: async () => code,
    getBalance: async () => 300000000000000000n,
    getBlock: async () => ({ number: 123, timestamp: T0 + 3600 }),
    getSigner: async () => signer,
  };
  const signer = { provider, getAddress: async () => ACCOUNT };
  class FakeContract {
    constructor(address, abi, runner) {
      calls.contracts++;
      this.runner = runner && runner.provider ? runner : provider;
      if (runner && runner.getAddress) this.runner = runner;
    }
    async userCount() { return 1n; }
    async leaderboard() {
      return [[ACCOUNT], [1n], [1n], [300000000000000000n]];
    }
    async getUser() {
      if (world.getUserImpl) return world.getUserImpl();
      return world.user;
    }
    deposit(opts) {
      calls.deposit.push(opts.value);
      return world.depositImpl();
    }
    withdraw(wei) { calls.withdraw.push(wei); return world.depositImpl(); }
    checkIn() { calls.checkIn++; return world.depositImpl(); }
  }
  const ethers = {
    BrowserProvider: class { constructor() { return provider; } },
    JsonRpcProvider: class { constructor() { return provider; } },
    Contract: FakeContract,
    parseEther: realEthers.parseEther,
    formatEther: realEthers.formatEther,
  };
  const ethereum = {
    requests: [],
    on() {},
    async request({ method }) {
      this.requests.push(method);
      if (method === "wallet_switchEthereumChain" && world.switchFails4902Once) {
        world.switchFails4902Once = false;
        const e = new Error("unknown chain"); e.code = 4902; throw e;
      }
      return null;
    },
  };
  world.ethereum = ethereum;
  const sandbox = {
    console, setTimeout, BigInt, Promise, Math, Number, String, parseInt,
    document: { getElementById: (id) => (els[id] ??= mkEl()) },
    ethers,
  };
  sandbox.window = sandbox;
  sandbox.window.ethereum = ethereum;
  sandbox.window.location = { reload() {} };
  vm.createContext(sandbox);
  vm.runInContext(configSrc, sandbox);
  vm.runInContext(appSrc, sandbox);
  return world;
}

// --- Scenario 1: wallet adds chain 4441 but stays on chain 1 -------
{
  const w = makeWorld({ chainHex: "0x1" });
  w.switchFails4902Once = true;
  await tick(); // initial read-only refresh (identity check fails)
  check("wrong-chain read stats refused",
    w.els.globalHint.textContent.includes("wrong chain"));
  await w.els.connectBtn.listeners.click();
  await tick();
  check("add-chain then re-switch attempted",
    w.ethereum.requests.filter((m) => m === "wallet_switchEthereumChain").length === 2 &&
    w.ethereum.requests.includes("wallet_addEthereumChain"));
  check("connect blocked on wrong chain",
    w.els.toast.textContent.includes("Connect failed") &&
    w.els.toast.textContent.includes("wrong chain"));
  check("no deposit possible on wrong chain", w.calls.deposit.length === 0);
}

// --- Scenario 2: happy connect, exact amount, double-click, refresh -
{
  const w = makeWorld();
  // Stale streak: current 3 but last check-in 10 days ago.
  // Small balance: 0.00004 zkLTC must not render as 0.
  w.user = [40000000000000n, 40000000000000n, 3n, 3n, 3n, BigInt(20000 - 10), 1n];
  await tick();
  await w.els.connectBtn.listeners.click();
  await tick();
  check("connected on chain 4441", w.els.walletLine.textContent.includes(ACCOUNT));
  check("small balance exact", w.els.vaultBalance.textContent === "0.00004 zkLTC");
  check("stale streak displays 0", String(w.els.streakCount.textContent) === "0");
  check("broken streak hint", w.els.checkInHint.textContent.includes("reset"));

  // Exact 18-decimal amount + double-click while pending.
  let resolveTx;
  w.depositImpl = () => new Promise((r) => { resolveTx = r; });
  w.els.amountInput.value = "0.123456789012345678";
  w.els.depositBtn.listeners.click();
  await tick();
  w.els.depositBtn.listeners.click(); // double-click
  await tick();
  check("double-click sends one deposit", w.calls.deposit.length === 1);
  check("deposit wei exact", w.calls.deposit[0] === 123456789012345678n);

  // Confirm, then make the refresh fail: toast must say confirmed.
  w.getUserImpl = () => { throw new Error("RPC down"); };
  resolveTx({ hash: "0xabcdef0123456789", wait: async () => ({ status: 1 }) });
  await tick(); await tick();
  check("confirmed tx not reported failed",
    w.els.toast.textContent.includes("confirmed") &&
    w.els.toast.textContent.includes("refreshing") &&
    !w.els.toast.textContent.includes("Deposit failed"));

  // Exponent / over-precision amounts rejected without a transaction.
  w.getUserImpl = null;
  for (const bad of ["1e-3", "0.1234567890123456789", "-1", "0", "abc"]) {
    w.els.amountInput.value = bad;
    w.els.depositBtn.listeners.click();
    await tick();
  }
  check("invalid amounts rejected", w.calls.deposit.length === 1);

  // Withdraw above balance blocked client-side.
  w.els.amountInput.value = "1";
  w.els.withdrawBtn.listeners.click();
  await tick();
  check("over-balance withdraw blocked", w.calls.withdraw.length === 0 &&
    w.els.toast.textContent.includes("exceeds"));
}

console.log(`\n${pass}/${pass + fail} app checks passed`);
process.exit(fail ? 1 : 0);

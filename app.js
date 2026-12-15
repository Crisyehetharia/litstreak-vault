/* LitStreak Vault frontend — vanilla JS + ethers v6 (CDN).
   Two modes:
   - Live: contract address set in config.js + MetaMask on chain 4441.
   - Demo: no wallet / no contract yet. Mirrors the exact contract rules
     in localStorage so anyone can try the loop in 30 seconds. */
(function () {
  "use strict";

  var CFG = window.LITSTREAK_CONFIG;
  var ZERO = "0x0000000000000000000000000000000000000000";
  var BADGES = [
    { level: 1, days: 3, name: "Spark" },
    { level: 2, days: 7, name: "Flame" },
    { level: 3, days: 14, name: "Blaze" },
    { level: 4, days: 30, name: "Inferno" },
  ];

  var els = {};
  ["connectBtn", "modeBanner", "streakCount", "vaultBalance", "totalDeposited",
   "bestStreak", "totalCheckIns", "checkInBtn", "checkInHint", "badges",
   "amountInput", "depositBtn", "withdrawBtn", "walletLine", "leaderboard",
   "contractLine", "toast"].forEach(function (id) {
    els[id] = document.getElementById(id);
  });

  var state = {
    mode: "demo", // "demo" | "live"
    account: null,
    contract: null,
    user: null, // normalized user stats
  };

  function toast(message, isError) {
    els.toast.textContent = message;
    els.toast.className = "toast show" + (isError ? " error" : "");
    setTimeout(function () { els.toast.className = "toast"; }, 4200);
  }

  function shortAddr(addr) {
    return addr.slice(0, 6) + "…" + addr.slice(-4);
  }

  function fmt(wei) {
    var n = Number(wei) / 1e18;
    return (Math.round(n * 10000) / 10000).toString() + " zkLTC";
  }

  function todayIndex() {
    return Math.floor(Date.now() / 86400000);
  }

  // ----------------------------------------------------------------
  // Demo mode — mirrors LitStreakVault.sol rules exactly
  // ----------------------------------------------------------------
  var DEMO_KEY = "litstreak-demo-v1";

  function demoLoad() {
    try {
      var raw = localStorage.getItem(DEMO_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* private mode */ }
    return {
      balance: 0, totalDeposited: 0, totalCheckIns: 0,
      currentStreak: 0, bestStreak: 0, lastCheckInDay: -1, dayOffset: 0,
    };
  }

  function demoSave(d) {
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (e) {}
  }

  function demoBadgeLevel(bestStreak) {
    if (bestStreak >= 30) return 4;
    if (bestStreak >= 14) return 3;
    if (bestStreak >= 7) return 2;
    if (bestStreak >= 3) return 1;
    return 0;
  }

  var demo = demoLoad();

  function demoUser() {
    return {
      balance: BigInt(Math.round(demo.balance * 1e18)),
      totalDeposited: BigInt(Math.round(demo.totalDeposited * 1e18)),
      totalCheckIns: demo.totalCheckIns,
      currentStreak: demo.currentStreak,
      bestStreak: demo.bestStreak,
      lastCheckInDay: demo.lastCheckInDay,
      badgeLevel: demoBadgeLevel(demo.bestStreak),
    };
  }

  var DEMO_LEADERBOARD = [
    { addr: "0x7a3F…9c21", best: 21, current: 21, deposited: 0.42 },
    { addr: "0xB812…04de", best: 14, current: 6, deposited: 0.35 },
    { addr: "0x51cD…77a0", best: 9, current: 9, deposited: 0.18 },
  ];

  // ----------------------------------------------------------------
  // Rendering
  // ----------------------------------------------------------------
  function renderBadges(level) {
    els.badges.innerHTML = BADGES.map(function (b) {
      var earned = level >= b.level;
      return '<span class="badge' + (earned ? " earned" : "") + '">' +
        (earned ? "🏅 " : "🔒 ") + b.name + " · " + b.days + "d</span>";
    }).join("");
  }

  function renderUser(user) {
    state.user = user;
    els.streakCount.textContent = user.currentStreak;
    els.vaultBalance.textContent = fmt(user.balance);
    els.totalDeposited.textContent = fmt(user.totalDeposited);
    els.bestStreak.textContent = user.bestStreak + " days";
    els.totalCheckIns.textContent = user.totalCheckIns;
    renderBadges(user.badgeLevel);

    var today = state.mode === "demo" ? todayIndex() + demo.dayOffset : todayIndex();
    var checkedToday = user.totalCheckIns > 0 && user.lastCheckInDay === today;
    els.checkInBtn.disabled = checkedToday;
    els.checkInBtn.textContent = checkedToday ? "Checked in today ✓" : "Check in today";
    els.checkInHint.textContent = checkedToday
      ? "Come back tomorrow (UTC) to keep the streak alive."
      : "One check-in per UTC day. Miss a day and the streak resets.";
  }

  function renderLeaderboard(rows) {
    if (!rows.length) {
      els.leaderboard.innerHTML = "<li><span class='meta'>No savers yet — be the first.</span></li>";
      return;
    }
    els.leaderboard.innerHTML = rows.map(function (r, i) {
      var me = state.account && r.addr.toLowerCase() === state.account.toLowerCase();
      return "<li" + (me ? " class='me'" : "") + "><span>#" + (i + 1) +
        " <span class='addr'>" + r.addr + "</span></span>" +
        "<span class='meta'>🔥 " + r.best + "d best · " + r.deposited + "</span></li>";
    }).join("");
  }

  function renderDemo() {
    renderUser(demoUser());
    var rows = DEMO_LEADERBOARD.map(function (r) {
      return { addr: r.addr, best: r.best, deposited: r.deposited + " zkLTC" };
    });
    rows.push({
      addr: "You (demo)",
      best: demo.bestStreak,
      deposited: demo.totalDeposited + " zkLTC",
      total: demo.totalDeposited,
    });
    rows.sort(function (a, b) { return b.best - a.best; });
    renderLeaderboard(rows);
  }

  function setBanner() {
    if (state.mode === "live") {
      els.modeBanner.innerHTML = "<strong>Live on LitVM LiteForge testnet.</strong> " +
        "Need gas? <a href='" + CFG.FAUCET_URL + "' target='_blank' rel='noopener'>Claim free zkLTC</a>.";
      els.contractLine.innerHTML = "Contract: <a href='" + CFG.EXPLORER_URL + "/address/" +
        CFG.CONTRACT_ADDRESS + "' target='_blank' rel='noopener'>" +
        shortAddr(CFG.CONTRACT_ADDRESS) + "</a> · Chain 4441";
    } else {
      els.modeBanner.innerHTML = "<strong>Demo mode</strong> — no wallet needed. " +
        "Rules mirror the contract exactly; connect a wallet once the vault is deployed.";
      els.contractLine.textContent = "Contract deployment pending — demo data is stored only in your browser.";
    }
  }

  // ----------------------------------------------------------------
  // Live mode
  // ----------------------------------------------------------------
  async function ensureChain() {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: CFG.CHAIN_ID_HEX }],
      });
    } catch (err) {
      if (err && err.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: CFG.CHAIN_ID_HEX,
            chainName: CFG.CHAIN_NAME,
            nativeCurrency: CFG.CURRENCY,
            rpcUrls: [CFG.RPC_URL],
            blockExplorerUrls: [CFG.EXPLORER_URL],
          }],
        });
      } else {
        throw err;
      }
    }
  }

  async function refreshLive() {
    var u = await state.contract.getUser(state.account);
    renderUser({
      balance: u[0],
      totalDeposited: u[1],
      totalCheckIns: Number(u[2]),
      currentStreak: Number(u[3]),
      bestStreak: Number(u[4]),
      lastCheckInDay: Number(u[5]),
      badgeLevel: Number(u[6]),
    });
    var lb = await state.contract.leaderboard(10);
    var rows = lb[0].map(function (addr, i) {
      return {
        addr: shortAddr(addr),
        full: addr,
        best: Number(lb[1][i]),
        deposited: fmt(lb[3][i]),
      };
    });
    // Highlight by full address before shortening for display.
    els.leaderboard.innerHTML = rows.length ? rows.map(function (r, i) {
      var me = state.account && r.full.toLowerCase() === state.account.toLowerCase();
      return "<li" + (me ? " class='me'" : "") + "><span>#" + (i + 1) +
        " <span class='addr'>" + r.addr + "</span></span>" +
        "<span class='meta'>🔥 " + r.best + "d best · " + r.deposited + "</span></li>";
    }).join("") : "<li><span class='meta'>No savers yet — be the first.</span></li>";
  }

  async function connect() {
    if (!window.ethereum) {
      toast("No wallet found. Install MetaMask, or keep playing the demo.", true);
      return;
    }
    if (CFG.CONTRACT_ADDRESS === ZERO) {
      toast("Vault contract is not deployed yet — demo mode for now.");
      return;
    }
    if (typeof ethers === "undefined") {
      toast("Could not load ethers library. Check your connection.", true);
      return;
    }
    try {
      els.connectBtn.disabled = true;
      els.connectBtn.textContent = "Connecting…";
      await ensureChain();
      var provider = new ethers.BrowserProvider(window.ethereum);
      var signer = await provider.getSigner();
      state.account = await signer.getAddress();
      state.contract = new ethers.Contract(CFG.CONTRACT_ADDRESS, CFG.ABI, signer);
      state.mode = "live";
      els.connectBtn.textContent = shortAddr(state.account);
      els.walletLine.textContent = "Connected: " + state.account;
      setBanner();
      await refreshLive();
      toast("Wallet connected on LitVM LiteForge.");
    } catch (err) {
      toast("Connect failed: " + (err.shortMessage || err.message || err), true);
      els.connectBtn.textContent = "Connect Wallet";
    } finally {
      els.connectBtn.disabled = false;
    }
  }

  // ----------------------------------------------------------------
  // Actions
  // ----------------------------------------------------------------
  function readAmount() {
    var v = parseFloat(els.amountInput.value);
    if (!v || v <= 0) {
      toast("Enter an amount above zero.", true);
      return null;
    }
    return v;
  }

  async function withTx(label, fn) {
    try {
      toast(label + " — confirm in your wallet…");
      var tx = await fn();
      await tx.wait();
      toast(label + " confirmed ✓");
      await refreshLive();
    } catch (err) {
      toast(label + " failed: " + (err.shortMessage || err.reason || err.message || err), true);
    }
  }

  els.connectBtn.addEventListener("click", connect);

  els.depositBtn.addEventListener("click", function () {
    var amount = readAmount();
    if (amount === null) return;
    if (state.mode === "demo") {
      demo.balance += amount;
      demo.totalDeposited += amount;
      demoSave(demo);
      renderDemo();
      toast("Demo deposit saved. Streak it up!");
      return;
    }
    withTx("Deposit", function () {
      return state.contract.deposit({ value: ethers.parseEther(String(amount)) });
    });
  });

  els.withdrawBtn.addEventListener("click", function () {
    var amount = readAmount();
    if (amount === null) return;
    if (state.mode === "demo") {
      if (amount > demo.balance) {
        toast("Demo balance is only " + demo.balance + " zkLTC.", true);
        return;
      }
      demo.balance -= amount;
      demoSave(demo);
      renderDemo();
      toast("Demo withdrawal done.");
      return;
    }
    withTx("Withdraw", function () {
      return state.contract.withdraw(ethers.parseEther(String(amount)));
    });
  });

  els.checkInBtn.addEventListener("click", function () {
    if (state.mode === "demo") {
      var today = todayIndex() + demo.dayOffset;
      if (demo.totalCheckIns > 0 && demo.lastCheckInDay === today) {
        toast("Already checked in today (demo).", true);
        return;
      }
      demo.currentStreak =
        demo.totalCheckIns > 0 && demo.lastCheckInDay === today - 1
          ? demo.currentStreak + 1
          : 1;
      demo.lastCheckInDay = today;
      demo.totalCheckIns += 1;
      if (demo.currentStreak > demo.bestStreak) demo.bestStreak = demo.currentStreak;
      demoSave(demo);
      renderDemo();
      toast("Checked in! Streak: " + demo.currentStreak + " day(s). " +
        "Tip: demo day-skip is in the console: litstreakDemoNextDay()");
      return;
    }
    withTx("Check-in", function () { return state.contract.checkIn(); });
  });

  // Demo helper: simulate tomorrow to preview streaks/badges.
  window.litstreakDemoNextDay = function () {
    demo.dayOffset += 1;
    demoSave(demo);
    renderDemo();
    toast("Demo clock advanced one day.");
  };

  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on("accountsChanged", function () { window.location.reload(); });
    window.ethereum.on("chainChanged", function () { window.location.reload(); });
  }

  setBanner();
  renderDemo();
})();

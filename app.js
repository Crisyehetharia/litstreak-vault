/* LitStreak Vault frontend — vanilla JS + ethers v6 (CDN).
   All data is read live from the LitStreakVault contract on LitVM
   LiteForge testnet (chain 4441). No demo data: global stats and the
   leaderboard load read-only over RPC; deposit/withdraw/check-in need
   a connected wallet. */
(function () {
  "use strict";

  var CFG = window.LITSTREAK_CONFIG;
  var BADGES = [
    { level: 1, days: 3, name: "Spark" },
    { level: 2, days: 7, name: "Flame" },
    { level: 3, days: 14, name: "Blaze" },
    { level: 4, days: 30, name: "Inferno" },
  ];

  var els = {};
  ["connectBtn", "onboardConnectBtn", "modeBanner", "streakCount", "vaultBalance",
   "totalDeposited", "bestStreak", "totalCheckIns", "checkInBtn", "checkInHint",
   "badges", "amountInput", "depositBtn", "withdrawBtn", "walletLine",
   "leaderboard", "contractLine", "toast", "statSavers", "statVault",
   "statBest", "statDeposited", "globalHint", "proofContract",
   "stepConnect", "stepDeposit", "stepCheckIn"].forEach(function (id) {
    els[id] = document.getElementById(id);
  });

  var state = { account: null, contract: null, user: null };

  function toast(message, isError) {
    els.toast.textContent = message;
    els.toast.className = "toast show" + (isError ? " error" : "");
    setTimeout(function () { els.toast.className = "toast"; }, 4200);
  }
  function shortAddr(addr) { return addr.slice(0, 6) + "…" + addr.slice(-4); }
  function fmt(wei) {
    var n = Number(wei) / 1e18;
    return (Math.round(n * 10000) / 10000).toString() + " zkLTC";
  }
  function todayIndex() { return Math.floor(Date.now() / 86400000); }

  function renderBadges(level) {
    els.badges.innerHTML = BADGES.map(function (b) {
      var earned = level >= b.level;
      return '<span class="badge' + (earned ? " earned" : "") + '">' +
        (earned ? "🏅 " : "🔒 ") + b.name + " · " + b.days + "d</span>";
    }).join("");
  }

  function markSteps(user) {
    els.stepConnect.classList.toggle("done", !!state.account);
    els.stepDeposit.classList.toggle("done", !!(user && user.totalDeposited > 0n));
    els.stepCheckIn.classList.toggle("done",
      !!(user && user.totalCheckIns > 0 && user.lastCheckInDay === todayIndex()));
  }

  function renderUser(user) {
    state.user = user;
    els.streakCount.textContent = user.currentStreak;
    els.vaultBalance.textContent = fmt(user.balance);
    els.totalDeposited.textContent = fmt(user.totalDeposited);
    els.bestStreak.textContent = user.bestStreak + " days";
    els.totalCheckIns.textContent = user.totalCheckIns;
    renderBadges(user.badgeLevel);
    var checkedToday = user.totalCheckIns > 0 && user.lastCheckInDay === todayIndex();
    els.checkInBtn.disabled = checkedToday;
    els.checkInBtn.textContent = checkedToday ? "Checked in today ✓" : "Check in today";
    els.checkInHint.textContent = checkedToday
      ? "Come back tomorrow (UTC) to keep the streak alive."
      : "One check-in per UTC day. Miss a day and the streak resets.";
    markSteps(user);
  }

  function renderLeaderboard(lb) {
    var rows = lb[0].map(function (addr, i) {
      return { full: addr, best: Number(lb[1][i]), current: Number(lb[2][i]), deposited: lb[3][i] };
    });
    els.leaderboard.innerHTML = rows.length ? rows.map(function (r, i) {
      var me = state.account && r.full.toLowerCase() === state.account.toLowerCase();
      return "<li" + (me ? " class='me'" : "") + "><span>#" + (i + 1) +
        " <span class='addr'>" + shortAddr(r.full) + "</span></span>" +
        "<span class='meta'>🔥 " + r.best + "d best · " + r.current + "d now · " +
        fmt(r.deposited) + "</span></li>";
    }).join("") : "<li><span class='meta'>No savers yet — be the first.</span></li>";
    return rows;
  }

  async function refreshGlobal(contract) {
    var results = await Promise.all([
      contract.userCount(),
      contract.leaderboard(50),
      contract.runner.provider.getBalance(CFG.CONTRACT_ADDRESS),
    ]);
    var rows = renderLeaderboard(results[1]);
    var totalDeposited = rows.reduce(function (sum, r) { return sum + r.deposited; }, 0n);
    var best = rows.reduce(function (m, r) { return Math.max(m, r.best); }, 0);
    els.statSavers.textContent = results[0].toString();
    els.statVault.textContent = fmt(results[2]);
    els.statBest.textContent = best + " days";
    els.statDeposited.textContent = fmt(totalDeposited);
    els.globalHint.textContent = "Live from the contract on LitVM LiteForge testnet.";
  }

  async function refreshLive() {
    var u = await state.contract.getUser(state.account);
    renderUser({
      balance: u[0], totalDeposited: u[1], totalCheckIns: Number(u[2]),
      currentStreak: Number(u[3]), bestStreak: Number(u[4]),
      lastCheckInDay: Number(u[5]), badgeLevel: Number(u[6]),
    });
    await refreshGlobal(state.contract);
  }

  function setBanner() {
    els.modeBanner.innerHTML = "<strong>Live on LitVM LiteForge testnet.</strong> " +
      "Need gas? <a href='" + CFG.FAUCET_URL + "' target='_blank' rel='noopener'>Claim free zkLTC</a>.";
    var link = "<a href='" + CFG.EXPLORER_URL + "/address/" + CFG.CONTRACT_ADDRESS +
      "' target='_blank' rel='noopener'>" + shortAddr(CFG.CONTRACT_ADDRESS) + "</a>";
    els.contractLine.innerHTML = "Contract: " + link + " · Chain 4441";
    els.proofContract.innerHTML = link;
  }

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
            chainId: CFG.CHAIN_ID_HEX, chainName: CFG.CHAIN_NAME,
            nativeCurrency: CFG.CURRENCY, rpcUrls: [CFG.RPC_URL],
            blockExplorerUrls: [CFG.EXPLORER_URL],
          }],
        });
      } else { throw err; }
    }
  }

  async function connect() {
    if (!window.ethereum) {
      toast("No wallet found. Install MetaMask to deposit and check in.", true);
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
      els.connectBtn.textContent = shortAddr(state.account);
      els.onboardConnectBtn.textContent = "Connected " + shortAddr(state.account);
      els.walletLine.textContent = "Connected: " + state.account;
      await refreshLive();
      toast("Wallet connected on LitVM LiteForge.");
    } catch (err) {
      toast("Connect failed: " + (err.shortMessage || err.message || err), true);
      els.connectBtn.textContent = "Connect Wallet";
    } finally {
      els.connectBtn.disabled = false;
    }
  }

  function readAmount() {
    var v = parseFloat(els.amountInput.value);
    if (!v || v <= 0) { toast("Enter an amount above zero.", true); return null; }
    return v;
  }
  function requireWallet() {
    if (state.contract) return true;
    toast("Connect your wallet first.", true);
    connect();
    return false;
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
  els.onboardConnectBtn.addEventListener("click", connect);
  els.depositBtn.addEventListener("click", function () {
    var amount = readAmount();
    if (amount === null || !requireWallet()) return;
    withTx("Deposit", function () {
      return state.contract.deposit({ value: ethers.parseEther(String(amount)) });
    });
  });
  els.withdrawBtn.addEventListener("click", function () {
    var amount = readAmount();
    if (amount === null || !requireWallet()) return;
    withTx("Withdraw", function () {
      return state.contract.withdraw(ethers.parseEther(String(amount)));
    });
  });
  els.checkInBtn.addEventListener("click", function () {
    if (!requireWallet()) return;
    withTx("Check-in", function () { return state.contract.checkIn(); });
  });

  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on("accountsChanged", function () { window.location.reload(); });
    window.ethereum.on("chainChanged", function () { window.location.reload(); });
  }

  setBanner();
  renderBadges(0);
  markSteps(null);
  if (typeof ethers !== "undefined") {
    var readProvider = new ethers.JsonRpcProvider(CFG.RPC_URL, CFG.CHAIN_ID);
    var readContract = new ethers.Contract(CFG.CONTRACT_ADDRESS, CFG.ABI, readProvider);
    refreshGlobal(readContract).catch(function (err) {
      els.globalHint.textContent = "Could not read the contract right now — check your connection and reload.";
      els.leaderboard.innerHTML = "<li><span class='meta'>Leaderboard unavailable right now.</span></li>";
      console.error(err);
    });
  } else {
    els.globalHint.textContent = "Could not load ethers library. Check your connection.";
  }
})();

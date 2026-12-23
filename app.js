/* LitStreak Vault frontend — vanilla JS + ethers v6 (vendored locally).
   All data is read live from the LitStreakVault contract on LitVM
   LiteForge testnet (chain 4441). No demo data: global stats and the
   leaderboard load read-only over RPC; deposit/withdraw/check-in need
   a connected wallet.

   Threat-model hardening (2026-12-23):
   - Chain/account/contract identity is verified at connect AND
     before every transaction. A wallet that added chain 4441 but
     stayed on another chain (wallet_addEthereumChain does not
     guarantee a switch) must never receive a deposit: on the wrong
     chain the same address may be empty and the value would be a
     plain, irreversible transfer.
   - Amounts are parsed as exact decimal strings (no floats),
     balances are formatted exactly (no float rounding).
   - One transaction at a time (double-click cannot double-deposit).
   - A confirmed transaction is never reported as failed just
     because the follow-up refresh failed.
   - Stats say what they are: registered wallets (check-in-only
     wallets included), total deposited over the leaderboard page
     actually fetched, effective (not stale) current streaks. */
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
   "statBest", "statDeposited", "statDepositedLabel", "globalHint", "proofContract",
   "stepConnect", "stepDeposit", "stepCheckIn"].forEach(function (id) {
    els[id] = document.getElementById(id);
  });

  var state = {
    account: null, contract: null, user: null,
    busy: false, checkedToday: false, chainToday: null,
  };

  function toast(message, isError) {
    els.toast.textContent = message;
    els.toast.className = "toast show" + (isError ? " error" : "");
    setTimeout(function () { els.toast.className = "toast"; }, 6000);
  }
  function shortAddr(addr) { return addr.slice(0, 6) + "…" + addr.slice(-4); }
  function errText(err) {
    return (err && (err.shortMessage || err.reason || err.message)) || String(err);
  }

  /* Exact decimal formatting: 0.00004 zkLTC must not display as 0,
     and large balances must not lose digits through Number(wei). */
  function fmt(wei) {
    if (typeof ethers === "undefined") return wei.toString() + " wei";
    var s = ethers.formatEther(wei);
    if (s.indexOf(".") !== -1) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s + " zkLTC";
  }

  /* UTC day index from the chain clock when known (device clocks
     skew around midnight; the contract uses block.timestamp). */
  function todayIndex() {
    return state.chainToday !== null
      ? state.chainToday
      : Math.floor(Date.now() / 86400000);
  }
  /* The V1 contract returns the stored currentStreak even after a
     missed day; display the effective streak instead. */
  function effectiveStreak(currentStreak, totalCheckIns, lastCheckInDay) {
    if (!totalCheckIns) return 0;
    return lastCheckInDay + 1 >= todayIndex() ? currentStreak : 0;
  }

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

  function applyBusy() {
    els.connectBtn.disabled = state.busy;
    els.onboardConnectBtn.disabled = state.busy;
    els.depositBtn.disabled = state.busy;
    els.withdrawBtn.disabled = state.busy;
    els.checkInBtn.disabled = state.busy || state.checkedToday;
  }

  function renderUser(user) {
    state.user = user;
    var today = todayIndex();
    state.checkedToday = user.totalCheckIns > 0 && user.lastCheckInDay === today;
    var streak = effectiveStreak(user.currentStreak, user.totalCheckIns, user.lastCheckInDay);
    var broken = user.totalCheckIns > 0 && !state.checkedToday && streak === 0;
    els.streakCount.textContent = streak;
    els.vaultBalance.textContent = fmt(user.balance);
    els.totalDeposited.textContent = fmt(user.totalDeposited);
    els.bestStreak.textContent = user.bestStreak + " days";
    els.totalCheckIns.textContent = user.totalCheckIns;
    renderBadges(user.badgeLevel);
    els.checkInBtn.textContent = state.checkedToday ? "Checked in today ✓" : "Check in today";
    els.checkInHint.textContent = state.checkedToday
      ? "Come back tomorrow (UTC) to keep the streak alive."
      : broken
        ? "A day was missed, so the streak reset. Check in today to start again — badges from your best streak are kept."
        : "One check-in per UTC day. Miss a day and the streak resets.";
    markSteps(user);
    applyBusy();
  }

  async function renderLeaderboard(contract, lb) {
    var rows = lb[0].map(function (addr, i) {
      return { full: addr, best: Number(lb[1][i]), deposited: lb[3][i], current: null };
    });
    /* Leaderboard currentStreaks from V1 are stale after a missed
       day; recompute effective streaks per row. A failed row read
       omits "now" instead of showing a stale number. */
    var details = await Promise.allSettled(rows.map(function (r) {
      return contract.getUser(r.full);
    }));
    details.forEach(function (d, i) {
      if (d.status === "fulfilled") {
        rows[i].current = effectiveStreak(
          Number(d.value[3]), Number(d.value[2]), Number(d.value[5]));
      }
    });
    els.leaderboard.innerHTML = rows.length ? rows.map(function (r, i) {
      var me = state.account && r.full.toLowerCase() === state.account.toLowerCase();
      var now = r.current === null ? "" : " · " + r.current + "d now";
      return "<li" + (me ? " class='me'" : "") + "><span>#" + (i + 1) +
        " <a class='addr' href='" + CFG.EXPLORER_URL + "/address/" + r.full +
        "' target='_blank' rel='noopener' title='" + r.full + "'>" +
        shortAddr(r.full) + "</a></span>" +
        "<span class='meta'>🔥 " + r.best + "d best" + now + " · " +
        fmt(r.deposited) + " deposited</span></li>";
    }).join("") : "<li><span class='meta'>No savers yet — be the first.</span></li>";
    return rows;
  }

  /* Identity gate for any provider we read from or sign with:
     the chain must be 4441 and the vault address must hold code. */
  async function verifyDeployment(provider) {
    var chainHex = await provider.send("eth_chainId", []);
    if (parseInt(chainHex, 16) !== CFG.CHAIN_ID) {
      throw new Error("wrong chain (got " + parseInt(chainHex, 16) +
        ", need " + CFG.CHAIN_ID + " LitVM LiteForge)");
    }
    var code = await provider.getCode(CFG.CONTRACT_ADDRESS);
    if (!code || code === "0x") {
      throw new Error("no contract code at the vault address on this chain");
    }
  }

  async function leaderboardWithFallback(contract) {
    /* V1 leaderboard scans every registered user; if sybil
       registrations push the 50-row call past the RPC gas cap,
       degrade to fewer rows instead of losing the whole panel. */
    var limits = [50, 10, 1];
    var lastErr = null;
    for (var i = 0; i < limits.length; i++) {
      try { return await contract.leaderboard(limits[i]); }
      catch (err) { lastErr = err; }
    }
    throw lastErr;
  }

  async function refreshGlobal(contract) {
    var provider = contract.runner.provider || contract.runner;
    try {
      await verifyDeployment(provider);
    } catch (err) {
      els.globalHint.textContent = "Not reading stats: " + errText(err) + ".";
      els.leaderboard.innerHTML =
        "<li><span class='meta'>Leaderboard unavailable — chain identity check failed.</span></li>";
      return;
    }
    var settled = await Promise.allSettled([
      contract.userCount(),
      leaderboardWithFallback(contract),
      provider.getBalance(CFG.CONTRACT_ADDRESS),
      provider.getBlock("latest"),
    ]);
    var failures = 0;

    if (settled[3].status === "fulfilled" && settled[3].value) {
      state.chainToday = Math.floor(Number(settled[3].value.timestamp) / 86400);
    }
    var userCount = null;
    if (settled[0].status === "fulfilled") {
      userCount = settled[0].value;
      els.statSavers.textContent = userCount.toString();
    } else { failures++; }

    if (settled[2].status === "fulfilled") {
      els.statVault.textContent = fmt(settled[2].value);
    } else { failures++; }

    if (settled[1].status === "fulfilled") {
      var rows = await renderLeaderboard(contract, settled[1].value);
      var pageTotal = rows.reduce(function (sum, r) { return sum + r.deposited; }, 0n);
      var best = rows.reduce(function (m, r) { return Math.max(m, r.best); }, 0);
      els.statBest.textContent = best + " days";
      els.statDeposited.textContent = fmt(pageTotal);
      /* The sum covers only the fetched page. Label it as such
         whenever more wallets exist than rows shown. */
      if (els.statDepositedLabel) {
        els.statDepositedLabel.textContent =
          userCount !== null && userCount > BigInt(rows.length)
            ? "Deposited (top " + rows.length + ")"
            : "Total deposited";
      }
    } else {
      failures++;
      els.leaderboard.innerHTML =
        "<li><span class='meta'>Leaderboard unavailable right now.</span></li>";
    }

    var blockNote = settled[3].status === "fulfilled" && settled[3].value
      ? " Block " + settled[3].value.number + "."
      : "";
    els.globalHint.textContent = failures
      ? "Some live stats could not be read right now — reload to retry." + blockNote
      : "Live from the contract on LitVM LiteForge testnet." + blockNote;
  }

  async function refreshLive() {
    var provider = state.contract.runner.provider;
    var results = await Promise.all([
      state.contract.getUser(state.account),
      provider.getBlock("latest").catch(function () { return null; }),
    ]);
    if (results[1]) {
      state.chainToday = Math.floor(Number(results[1].timestamp) / 86400);
    }
    var u = results[0];
    renderUser({
      balance: u[0], totalDeposited: u[1], totalCheckIns: Number(u[2]),
      currentStreak: Number(u[3]), bestStreak: Number(u[4]),
      lastCheckInDay: Number(u[5]), badgeLevel: Number(u[6]),
    });
    await refreshGlobal(state.contract);
  }

  function setBanner() {
    els.modeBanner.innerHTML = "<strong>Live on LitVM LiteForge testnet.</strong> " +
      "zkLTC here is free testnet currency with no real-world value. " +
      "Need gas? <a href='" + CFG.FAUCET_URL + "' target='_blank' rel='noopener'>Claim free zkLTC</a>.";
    var link = "<a href='" + CFG.EXPLORER_URL + "/address/" + CFG.CONTRACT_ADDRESS +
      "' target='_blank' rel='noopener' title='" + CFG.CONTRACT_ADDRESS + "'>" +
      shortAddr(CFG.CONTRACT_ADDRESS) + "</a>";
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
        /* Adding a chain does not guarantee the wallet switched to
           it. Switch explicitly; verifyDeployment double-checks. */
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: CFG.CHAIN_ID_HEX }],
        });
      } else { throw err; }
    }
  }

  async function connect() {
    if (state.busy) return;
    if (!window.ethereum) {
      toast("No wallet found. Install MetaMask to deposit and check in.", true);
      return;
    }
    if (typeof ethers === "undefined") {
      toast("Could not load ethers library. Check your connection.", true);
      return;
    }
    state.busy = true;
    applyBusy();
    els.connectBtn.textContent = "Connecting…";
    try {
      await window.ethereum.request({ method: "eth_requestAccounts" });
      await ensureChain();
      var provider = new ethers.BrowserProvider(window.ethereum);
      await verifyDeployment(provider);
      var signer = await provider.getSigner();
      state.account = await signer.getAddress();
      state.contract = new ethers.Contract(CFG.CONTRACT_ADDRESS, CFG.ABI, signer);
      els.connectBtn.textContent = shortAddr(state.account);
      els.onboardConnectBtn.textContent = "Connected " + shortAddr(state.account);
      els.walletLine.textContent = "Connected: " + state.account;
    } catch (err) {
      state.account = null;
      state.contract = null;
      els.connectBtn.textContent = "Connect Wallet";
      toast("Connect failed: " + errText(err), true);
      state.busy = false;
      applyBusy();
      return;
    }
    /* Connected. A data-refresh failure from here is not a connect
       failure and must not reset the connected identity. */
    try {
      await refreshLive();
      toast("Wallet connected on LitVM LiteForge.");
    } catch (err) {
      toast("Wallet connected, but loading your vault failed: " +
        errText(err) + " Reload to retry.", true);
    } finally {
      state.busy = false;
      applyBusy();
    }
  }

  /* Exact decimal amount -> wei. Rejects exponent notation, more
     than 18 decimals, and anything a float would have rounded. */
  function readAmountWei() {
    var raw = String(els.amountInput.value || "").trim();
    if (!/^(?:\d+(?:\.\d{1,18})?|\.\d{1,18})$/.test(raw)) {
      toast("Enter an amount like 0.01 (max 18 decimals).", true);
      return null;
    }
    var wei = ethers.parseEther(raw);
    if (wei <= 0n) { toast("Enter an amount above zero.", true); return null; }
    return wei;
  }
  function requireWallet() {
    if (state.contract) return true;
    toast("Connect your wallet first.", true);
    connect();
    return false;
  }

  async function preflight() {
    var provider = state.contract.runner.provider;
    await verifyDeployment(provider);
    var signerAddress = await state.contract.runner.getAddress();
    if (signerAddress.toLowerCase() !== state.account.toLowerCase()) {
      throw new Error("wallet account changed — reconnect before transacting");
    }
  }

  async function withTx(label, fn) {
    if (state.busy) return;
    state.busy = true;
    applyBusy();
    var tx = null;
    try {
      await preflight();
      toast(label + " — confirm in your wallet…");
      tx = await fn();
      toast(label + " submitted (" + shortAddr(tx.hash) + ") — waiting for confirmation…");
      var receipt = await tx.wait();
      if (receipt && receipt.status === 0) {
        throw new Error("transaction reverted on-chain");
      }
    } catch (err) {
      toast(label + (tx ? " may not have confirmed — check the explorer before retrying: "
                         : " failed: ") + errText(err), true);
      state.busy = false;
      applyBusy();
      return;
    }
    /* Confirmed on-chain from here: refresh problems are reported
       as refresh problems, never as a failed transaction, so the
       user does not retry and double-deposit. */
    toast(label + " confirmed ✓ (" + shortAddr(tx.hash) + ")");
    try {
      await refreshLive();
    } catch (err) {
      toast(label + " confirmed ✓ but refreshing your vault failed: " +
        errText(err) + " Reload to see the new balance.", true);
    } finally {
      state.busy = false;
      applyBusy();
    }
  }

  els.connectBtn.addEventListener("click", connect);
  els.onboardConnectBtn.addEventListener("click", connect);
  els.depositBtn.addEventListener("click", function () {
    if (state.busy) return;
    var wei = readAmountWei();
    if (wei === null || !requireWallet()) return;
    withTx("Deposit", function () {
      return state.contract.deposit({ value: wei });
    });
  });
  els.withdrawBtn.addEventListener("click", function () {
    if (state.busy) return;
    var wei = readAmountWei();
    if (wei === null || !requireWallet()) return;
    if (state.user && wei > state.user.balance) {
      toast("Amount exceeds your vault balance (" + fmt(state.user.balance) + ").", true);
      return;
    }
    withTx("Withdraw", function () {
      return state.contract.withdraw(wei);
    });
  });
  els.checkInBtn.addEventListener("click", function () {
    if (state.busy || !requireWallet()) return;
    withTx("Check-in", function () { return state.contract.checkIn(); });
  });

  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on("accountsChanged", function () { window.location.reload(); });
    window.ethereum.on("chainChanged", function () { window.location.reload(); });
  }

  setBanner();
  renderBadges(0);
  markSteps(null);
  applyBusy();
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

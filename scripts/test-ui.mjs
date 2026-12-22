// UI pattern checks (2026-12-22): flat near-black dashboard pattern,
// brand/logo unchanged, real functions still wired.
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../app.js", import.meta.url), "utf8");
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}`); };

check("brand and logo unchanged", html.includes("LitStreak Vault") && html.includes('class="brand-mark"') && html.includes("Ł") && html.includes("by alifuru"));
check("no polyester brand", !/polyester/i.test(html + css));
check("flat near-black background, no gradient glow", css.includes("--bg: #0A0A0B") && css.includes("background: var(--bg)") && !css.includes("radial-gradient") && !css.includes("linear-gradient"));
check("slim sticky topbar", css.includes(".topbar {") && css.includes("position: sticky") && css.includes("min-height: 52px"));
check("panel radius 16", /\.card \{[^}]*border-radius: 16px/.test(css));
check("card/row radius 12", css.includes(".hero-stats > div") && css.includes("border-radius: 12px"));
check("button radius 8 height 40", /\.btn \{[^}]*min-height: 40px[^}]*border-radius: 8px/.test(css));
check("uppercase gray labels over white values", css.includes("text-transform: uppercase") && css.includes("letter-spacing: 0.08em") && css.includes(".hero-stats strong") && css.includes("color: #fff"));
check("one sparing accent", css.includes("--accent: #2EE6A8") && !css.includes("--accent-2"));
check("mobile one column full-width actions", css.includes("@media (max-width: 640px)") && css.includes("grid-template-columns: 1fr") && css.includes(".row .btn { width: 100%"));
check("app shell sidebar left", html.includes('class="app-shell"') && html.includes('class="app-side"') && css.includes("grid-template-columns: 212px minmax(0, 1fr)"));
check("content grid side-by-side spans", css.includes("grid-template-columns: repeat(12, minmax(0, 1fr))") && css.includes(".app-content .hero { grid-column: span 7; }") && css.includes(".app-content .vault-card { grid-column: span 5; }") && css.includes(".app-content .leaderboard-card { grid-column: span 7; }") && css.includes(".app-content .how { grid-column: span 5; }"));
check("sidebar nav anchors to sections", ["#overview", "#vault", "#leaderboard-section", "#how"].every((h) => html.includes(`href="${h}"`)) && ["overview", "vault", "leaderboard-section", "how"].every((id) => html.includes(`id="${id}"`)));
check("mobile one column bottom-nav", html.includes('class="bottom-nav"') && css.includes("@media (max-width: 1024px)") && css.includes(".app-side { display: none; }") && css.includes("position: fixed; left: 0; right: 0; bottom: 0"));
check("all function ids present", ["connectBtn", "checkInBtn", "depositBtn", "withdrawBtn", "amountInput", "leaderboard", "badges"].every((id) => html.includes(`id="${id}"`)));
check("functions still wired in app.js", js.includes("els.connectBtn.addEventListener") && js.includes("els.depositBtn.addEventListener") && js.includes("els.withdrawBtn.addEventListener") && js.includes("els.checkInBtn.addEventListener"));
check("no duplicate ids", (() => { const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); return new Set(ids).size === ids.length; })());
check("full content sections", ["hero-top","onboardSteps","roadmap","proof","statSavers","statVault"].every((x) => html.includes(x)));
check("no demo data", !/Demo mode/.test(html) && !/DEMO_LEADERBOARD|demoLoad|localStorage/.test(js));
check("live contract reads", js.includes("JsonRpcProvider") && js.includes("userCount()") && js.includes("leaderboard(50)"));
check("roadmap and proof honest", html.includes("soulbound streak NFT") && html.includes("No demo data") && html.includes("No yield or airdrop is promised"));
check("footer like RoyaltyMint, honest testnet", html.includes("LitStreak Vault</strong> by alifuru") && html.includes("Save. Show up. Grow.") && html.includes("not yet independently audited") && html.includes("Nothing here is financial advice") && html.includes("@CrisyeHet93") && html.includes("Discord @elcriscuy"));
check("roadmap honest staged", ["Phase 1","Testnet Hub listing","First user feedback","V2 soulbound streak NFT","Independent audit","Mainnet decision","No airdrop or yield is promised"].every((x) => html.includes(x)));
check("community group direction honest", html.includes('id="community"') && html.includes("https://t.me/+1Xq03wFrUro5YWQ1") && html.includes("Join the LitStreak Vault Telegram group") && html.includes("Founder: Crisye Hetharia"));
check("no github links on site", !/github\.com/i.test(html));
console.log(`\n${pass}/${pass + fail} UI checks passed`);
process.exit(fail ? 1 : 0);

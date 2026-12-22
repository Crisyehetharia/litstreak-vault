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
check("desktop two-column dashboard grid", css.includes("@media (min-width: 860px)") && css.includes("grid-template-areas"));
check("all function ids present", ["connectBtn", "checkInBtn", "depositBtn", "withdrawBtn", "amountInput", "leaderboard", "badges"].every((id) => html.includes(`id="${id}"`)));
check("functions still wired in app.js", js.includes("els.connectBtn.addEventListener") && js.includes("els.depositBtn.addEventListener") && js.includes("els.withdrawBtn.addEventListener") && js.includes("els.checkInBtn.addEventListener"));
check("no duplicate ids", (() => { const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); return new Set(ids).size === ids.length; })());
console.log(`\n${pass}/${pass + fail} UI checks passed`);
process.exit(fail ? 1 : 0);

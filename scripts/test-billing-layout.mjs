// Chromium layout for the Billing page (December 2026): the production page
// and CSS with a synthetic backend (scripts/fixtures/billing-client.mjs), no
// credentials and no outside network. At phone, tablet and desktop widths, in
// the light and the midnight-navy dark theme, for a paid plan, a plan that
// ends in 3 days, and a workspace with no plan yet (plus, at one phone width,
// a free trial, an ended plan, checkout switched off, a confirmed Paystack
// payment, a specialist credit top-up, a server from before prepaid credit,
// a snapshot that failed and one still loading), and inside the real
// workspace shell (AppDemo with every page's CSS, sidebar open) at 1024 and
// 1280px, where the sidebar leaves the page less room than a 768px tablet:
//   - "Your plan" says the plan, its status in words and when access ends;
//   - a plan about to end says so in words, not only with colour;
//   - the order summary lists each fact once;
//   - an abandoned checkout reads "Not completed", never "pending" forever;
//   - all text passes WCAG AA contrast and is at least 12px;
//   - button labels stay on one line and every button is at least 44px tall;
//   - edges are inset rings (box-shadow), never CSS borders;
//   - nothing scrolls sideways, the page logs no errors;
//   - the arrow keys move the plan choice (radio group keyboard pattern);
//   - a disabled checkout always says why, and an unknown plan is never shown
//     as "No plan yet";
//   - the layout follows the page's own width: plan cards are never squeezed,
//     money never breaks across lines, and a total stacked under the summary
//     gets a full-width button.
// JD_BILLING_EVIDENCE_DIR=<dir> also saves a full-page screenshot of each state.
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { resolve, extname } from "node:path";
import { build } from "vite";
import { chromium } from "playwright-core";
import { contrastAudit } from "./fixtures/contrast-audit.mjs";

const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || ["/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
assert.ok(executablePath, "Set CHROMIUM_EXECUTABLE_PATH to an installed Chromium.");
const evidence = process.env.JD_BILLING_EVIDENCE_DIR;
if (evidence) mkdirSync(evidence, { recursive: true });
const shootOnly = process.env.JD_BILLING_SHOOT_ONLY === "1";

// Two bundles: the page on its own, and the whole workspace (the site fixture's
// AppDemo with the billing answers mixed in) with every page's CSS loaded.
async function bundle(entry, client) {
  const result = await build({
    configFile: false, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "billing-fixture", enforce: "pre", resolveId(id) { if (id.endsWith("supabaseClient.js")) return resolve(client); } }],
    build: { write: false, minify: false, lib: { entry: resolve(entry), formats: ["es"] }, rollupOptions: { output: { codeSplitting: false } } },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  return {
    js: output.find((item) => item.type === "chunk").code,
    css: output.filter((item) => item.fileName.endsWith(".css")).map((item) => item.source).join("\n"),
    assets: output.filter((item) => item.type === "asset").map((item) => ["/" + item.fileName, item.source]),
  };
}
const standalone = await bundle("scripts/fixtures/billing-page.jsx", "scripts/fixtures/billing-client.mjs");
const shell = await bundle("scripts/fixtures/site-ui.jsx", "scripts/fixtures/billing-shell-client.mjs");
const assets = new Map([...standalone.assets, ...shell.assets]);
const types = { ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg" };

const STATES = [
  { state: "active", tab: "overview", widths: [320, 390, 768, 1280] },
  { state: "active", tab: "invoices" },
  { state: "ending", tab: "overview" },
  { state: "none", tab: "overview" },
  { state: "trial", tab: "overview", widths: [390] },
  { state: "expired", tab: "overview", widths: [390] },
  { state: "active", tab: "overview", widths: [390], name: "checkout-off", query: "checkout=off" },
  { state: "active", tab: "overview", widths: [390], name: "paid", query: "billing=paystack&reference=jd_builder_3m_fixture" },
  { state: "active", tab: "overview", widths: [390], name: "topped-up", query: "billing=paystack&credit=work_10&reference=jd_credit_fixture" },
  { state: "active", tab: "overview", widths: [320, 1280], name: "credit-legacy", query: "credit=legacy" },
  { state: "active", tab: "overview", widths: [390], name: "unavailable", query: "fail=snapshot" },
  { state: "active", tab: "overview", widths: [390], name: "loading", query: "hold=snapshot", loading: true },
  { state: "active", tab: "overview", widths: [1024, 1280], shell: true },
  { state: "active", tab: "invoices", widths: [1024], shell: true },
  { state: "none", tab: "overview", widths: [1024], shell: true },
];
// What "Your plan" and the checkout area must say in each state.
const PLAN_TEXT = {
  active: [/Builder · 1 month/, /Active/, /Access until/],
  ending: [/Builder · 1 month/, /Active/, /Access until/, /Ends in 3 days/],
  none: [/No plan yet/],
  trial: [/Free trial/, /Trial ends/],
  expired: [/Your plan has ended/, /Ended/],
  "checkout-off": [/Builder · 1 month/, /Active/],
  paid: [/Builder · 1 month/, /Active/],
  "topped-up": [/Builder · 1 month/, /Active/],
  "credit-legacy": [/Builder · 1 month/, /Active/],
  unavailable: [/Plan details unavailable/],
  loading: [],
};
const CHECKOUT_BLOCKED = { trial: /free trial ends/, "checkout-off": /isn't switched on/, unavailable: /didn't load/ };
// States whose snapshot sells top-ups (a paid plan, Paystack on, a credit-aware server).
const snapshotTopUpOpen = (name) => ["active", "ending", "paid", "topped-up"].includes(name);

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
let passed = 0;
try {
  for (const { state, tab, widths = [320, 390, 1280], name = state, query = "", loading = false, shell: inShell = false } of STATES) {
    for (const theme of ["light", "dark"]) {
      for (const width of widths) {
        const label = `${name}/${tab}${inShell ? " in the workspace" : ""} ${theme} ${width}`;
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
        await page.route("**/*", (route) => {
          const url = new URL(route.request().url());
          if (url.hostname !== "billing.test") return route.abort();
          if (url.pathname === "/fixture.js") return route.fulfill({ body: standalone.js, contentType: "text/javascript" });
          if (url.pathname === "/fixture.css") return route.fulfill({ body: standalone.css, contentType: "text/css" });
          if (url.pathname === "/shell.js") return route.fulfill({ body: shell.js, contentType: "text/javascript" });
          if (url.pathname === "/shell.css") return route.fulfill({ body: shell.css, contentType: "text/css" });
          const asset = assets.get(url.pathname);
          const file = resolve("public", "." + url.pathname);
          if (asset || existsSync(file) && /^\/(fonts|design|connectors)\//.test(url.pathname)) {
            return route.fulfill({ body: asset || readFileSync(file), contentType: types[extname(url.pathname)] || "application/octet-stream" });
          }
          const name = url.searchParams.has("shell") ? "shell" : "fixture";
          return route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/${name}.css"></head><body><div id="root"></div><script type="module" src="/${name}.js"></script></body></html>` });
        });
        try {
          await page.goto(`http://billing.test/?theme=${theme}&state=${state}${query ? `&${query}` : ""}${inShell ? "&shell=1" : ""}`);
          if (inShell) {
            // Reach Billing the way an owner does: through the workspace navigation.
            const header = page.locator(".reference-workspace-header");
            await header.waitFor();
            if (theme === "dark") await header.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
            await page.evaluate(() => window.__appNavigate("Billing"));
          }
          await page.locator(".jd-billing-plan-option").first().waitFor();
          if (loading) await page.locator(".jd-billing-current[aria-busy='true']").waitFor();
          else await page.waitForFunction(() => !document.querySelector(".jd-billing-page .jd-billing-spin"));
          if (tab === "invoices") {
            await page.getByRole("tab", { name: /Invoices/ }).or(page.getByRole("button", { name: /Invoices/ })).first().click();
            await page.locator(".jd-billing-record").first().waitFor();
          }
          await page.evaluate(() => document.fonts.ready);
          // Let entrance and number transitions settle before measuring.
          await page.evaluate(() => Promise.race([
            Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))),
            new Promise((done) => setTimeout(done, 2500)),
          ]));
          if (evidence) await page.screenshot({ path: `${evidence}/${name}-${tab}${inShell ? "-workspace" : ""}-${theme}-${width}.png`, fullPage: true });
          if (shootOnly) { console.log(`${label}: screenshot`); continue; }

          const text = await page.locator(".jd-billing-page").innerText();
          if (tab === "overview") {
            const plan = await page.locator(".jd-billing-current").innerText();
            for (const expected of PLAN_TEXT[name]) assert.match(plan, expected, `${label}: "Your plan" says ${expected}`);
            if (name !== "none") assert.doesNotMatch(plan, /No plan yet/, `${label}: a known or unknown plan is never shown as no plan`);
            const pay = page.locator(".jd-billing-primary");
            if (CHECKOUT_BLOCKED[name]) {
              assert.equal(await pay.isDisabled(), true, `${label}: checkout is off in this state`);
              assert.match(await page.locator(".jd-billing-summary-reason").innerText(), CHECKOUT_BLOCKED[name], `${label}: a disabled checkout says why`);
            } else if (!loading) {
              assert.equal(await pay.isDisabled(), false, `${label}: checkout is available`);
            }
            if (name === "paid") assert.match(await page.locator(".jd-billing-flash.is-success").innerText(), /Payment confirmed/, `${label}: a confirmed payment says so`);
            // Specialist credit: a balance and the work it paid for, never the old chat-time hours.
            const credit = await page.locator(".jd-billing-credit").innerText();
            assert.match(credit, name === "credit-legacy" ? /Specialist credit/ : /Work credits/, `${label}: the card names the specialist ledger`);
            assert.doesNotMatch(credit, /Work measured|124 h|an hour/, `${label}: JD's chat time is not counted`);
            const topUp = page.locator(".jd-billing-secondary");
            if (name === "topped-up") {
              assert.match(await page.locator(".jd-billing-flash.is-success").innerText(), /10 specialist rounds were added, so you have 10 extra rounds/, `${label}: a top-up says what it added`);
            }
            if (name === "credit-legacy") {
              assert.equal(await topUp.isDisabled(), true, `${label}: an older server sells no top-ups`);
              assert.match(await page.locator(".jd-billing-topup-reason").innerText(), /once the latest billing update is live/, `${label}: and says why`);
              assert.doesNotMatch(credit, /Included this month|Extra rounds/, `${label}: a summary from before work credits is not shown as one`);
            } else if (snapshotTopUpOpen(name)) {
              assert.match(credit, /Included this month\s*20/, `${label}: included rounds show`);
              assert.match(credit, /Extra rounds\s*0/, `${label}: purchased extras show`);
              assert.match(credit, /Reports delivered\s*24/, `${label}: delivered reports show`);
              assert.match(credit, /11 runs didn't deliver a report, so they cost nothing/, `${label}: failed runs cost nothing`);
              assert.equal(await topUp.isDisabled(), false, `${label}: top-ups are open`);
              const before = await page.locator(".jd-billing-pack[aria-checked='true']").innerText();
              await page.locator(".jd-billing-pack[aria-checked='true']").focus();
              await page.keyboard.press("ArrowRight");
              assert.notEqual(await page.locator(".jd-billing-pack[aria-checked='true']").innerText(), before, `${label}: ArrowRight moves the top-up choice`);
              assert.match(await topUp.innerText(), /Top up ₦9,000/, `${label}: the button names the amount`);
              await page.keyboard.press("ArrowLeft");
            }
            if (name === "unavailable") assert.match(await page.locator(".jd-billing-flash.is-error[role='alert']").innerText(), /unavailable/, `${label}: a failed load is announced`);
            const rows = await page.locator(".jd-billing-summary-row > :first-child").allInnerTexts();
            assert.ok(rows.length >= 3, `${label}: the order summary lists the plan and its dates`);
            assert.equal(new Set(rows).size, rows.length, `${label}: each order-summary fact appears once (${rows.join(" | ")})`);
          } else {
            assert.match(text, /Not completed/, `${label}: an abandoned checkout reads "Not completed"`);
            assert.doesNotMatch(text, /\bpending\b/i, `${label}: no checkout stays "pending" forever`);
          }

          const contrast = await contrastAudit(page, ".jd-billing-page");
          assert.ok(contrast.checked > 15, `${label}: the audit checked the page (${contrast.checked})`);
          assert.deepEqual(contrast.findings, [], `${label}: text passes WCAG AA contrast`);

          const audit = await page.evaluate(() => {
            const root = document.querySelector(".jd-billing-page");
            const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
            const small = [];
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const el = node.parentElement;
              if (!node.textContent.trim() || !el || !visible(el) || el.closest("[aria-hidden='true']")) continue;
              const size = parseFloat(getComputedStyle(el).fontSize);
              if (size < 12) small.push(`${size}px "${node.textContent.trim().slice(0, 30)}"`);
            }
            const borders = [...root.querySelectorAll("*")].filter(visible).filter((el) => {
              const s = getComputedStyle(el);
              return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none"
                && !/rgba\([^)]*,\s*0\)$|transparent/.test(s[`border${side}Color`]));
            }).map((el) => el.className || el.tagName).slice(0, 8);
            const buttons = [...root.querySelectorAll("button")].filter(visible).map((button) => {
              const range = document.createRange(); range.selectNodeContents(button);
              const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top + r.height / 2)));
              const lines = [...tops].sort((a, b) => a - b).filter((top, i, all) => i === 0 || top - all[i - 1] > 6).length;
              return { text: (button.textContent.trim() || button.getAttribute("aria-label") || "").slice(0, 40), height: button.getBoundingClientRect().height, lines, plan: button.matches(".jd-billing-plan-option") };
            });
            // Money and figures stay on one line (no "₦188,33" / "9").
            const lineCount = (el) => {
              const range = document.createRange(); range.selectNodeContents(el);
              const tops = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top + r.height / 2)).sort((a, b) => a - b);
              return tops.filter((top, i) => i === 0 || top - tops[i - 1] > 6).length;
            };
            const brokenMoney = [...root.querySelectorAll(".jd-billing-plan-option-price, .jd-billing-summary-total, .jd-billing-figures dd, .jd-billing-record-amount, .jd-billing-facts dd")]
              .filter(visible).filter((el) => lineCount(el) > 1).map((el) => el.textContent.trim());
            const plans = [...root.querySelectorAll(".jd-billing-plan-option")].filter(visible).map((el) => Math.round(el.getBoundingClientRect().width));
            const body = root.querySelector(".jd-billing-summary-body"), action = root.querySelector(".jd-billing-summary-action"), primary = root.querySelector(".jd-billing-primary");
            let stacked = null;
            if (body && action && primary && visible(action)) {
              const under = action.getBoundingClientRect().top >= body.getBoundingClientRect().bottom - 1;
              stacked = { under, button: Math.round(primary.getBoundingClientRect().width), summary: Math.round(root.querySelector(".jd-billing-summary").getBoundingClientRect().width) };
            }
            return { small, borders, buttons, brokenMoney, plans, stacked, scroll: document.documentElement.scrollWidth, width: innerWidth, pageWidth: Math.round(root.getBoundingClientRect().width) };
          });
          assert.deepEqual(audit.small, [], `${label}: no text smaller than 12px`);
          assert.deepEqual(audit.borders, [], `${label}: edges are rings, not CSS borders`);
          for (const button of audit.buttons) {
            assert.ok(button.height >= 43.5, `${label}: "${button.text}" is at least 44px tall (${button.height})`);
            if (!button.plan) assert.equal(button.lines, 1, `${label}: "${button.text}" keeps its label on one line`);
          }
          assert.ok(audit.scroll <= audit.width, `${label}: no sideways scrolling (${audit.scroll} > ${audit.width})`);
          assert.ok(audit.pageWidth > 280, `${label}: the page fills its column (${audit.pageWidth}px)`);
          assert.deepEqual(audit.brokenMoney, [], `${label}: money and figures stay on one line`);
          for (const planWidth of audit.plans) assert.ok(planWidth >= 180, `${label}: plan cards are not squeezed (${audit.plans.join(", ")}px)`);
          if (audit.stacked?.under) {
            assert.ok(audit.stacked.button >= audit.stacked.summary * 0.9, `${label}: a total stacked under the summary gets a full-width button (${audit.stacked.button} of ${audit.stacked.summary}px)`);
          }

          if (tab === "overview" && width === 390) {
            const selected = () => page.locator(".jd-billing-plan-option[aria-checked='true']").innerText();
            const before = await selected();
            await page.locator(".jd-billing-plan-option[aria-checked='true']").focus();
            await page.keyboard.press("ArrowRight");
            const after = await selected();
            assert.notEqual(after, before, `${label}: ArrowRight moves the plan choice`);
            assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-checked")), "true", `${label}: focus follows the choice`);
          }
          assert.deepEqual(errors, [], `${label}: no page errors`);
          passed++;
          console.log(`${label}: PASS (${contrast.checked} texts checked)`);
        } finally {
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
if (!shootOnly) console.log(`Billing page layout passed in ${passed} states.`);

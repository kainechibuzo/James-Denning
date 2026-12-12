// Chromium layout for the company builder's cards and the JD Cloud plan
// (December 2026): the production components and CSS with a synthetic
// backend, no credentials and no outside network. Each view is built on its
// own with only the stylesheets production loads with it, so the JD Cloud
// panel's quote cannot lean on the chat's LaunchCards chunk (or the other way
// round). At phone, tablet and desktop widths, in the light and the
// midnight-navy dark theme:
//   - all text passes WCAG AA contrast against its composited background;
//   - the new cards' edges are inset rings (box-shadow), never CSS borders;
//   - nothing overflows the screen sideways;
//   - the plan's controls are at least 44px tall;
//   - the page logs no errors.
// JD_LAUNCH_EVIDENCE_DIR=<dir> also saves a screenshot of each state.
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { resolve, extname } from "node:path";
import { build } from "vite";
import { chromium } from "playwright-core";
import { contrastAudit } from "./fixtures/contrast-audit.mjs";

const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || ["/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
assert.ok(executablePath, "Set CHROMIUM_EXECUTABLE_PATH to an installed Chromium.");
const evidence = process.env.JD_LAUNCH_EVIDENCE_DIR;
if (evidence) mkdirSync(evidence, { recursive: true });

async function bundleFor(view) {
  const result = await build({
    configFile: false, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "launch-cards-fixture", enforce: "pre", resolveId(id) { if (id.endsWith("supabaseClient.js")) return resolve("scripts/fixtures/launch-cards-client.mjs"); } }],
    build: { write: false, minify: false, lib: { entry: resolve(`scripts/fixtures/launch-cards-${view}.jsx`), formats: ["es"] }, rollupOptions: { output: { codeSplitting: false } } },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  return {
    js: output.find((item) => item.type === "chunk").code,
    css: output.filter((item) => item.fileName.endsWith(".css")).map((item) => item.source).join("\n"),
    assets: new Map(output.filter((item) => item.type === "asset").map((item) => ["/" + item.fileName, item.source])),
  };
}
const bundles = { chat: await bundleFor("chat"), cloud: await bundleFor("cloud") };
assert.doesNotMatch(bundles.cloud.css, /\.jd-launch-ideas/, "the JD Cloud fixture leaves out the LaunchCards stylesheet");
assert.doesNotMatch(bundles.chat.css, /\.jd-cloud-plan\b/, "the chat fixture leaves out the JD Cloud stylesheet");
const types = { ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg" };

// Card containers this release adds: each must draw its edge as a ring.
const RINGED = [".jd-launch-ideas", ".jd-launch-summary", ".jd-launch-idea", ".jd-launch-figures li", ".jd-launch-manager", ".jd-cloud-quote", ".jd-cloud-plan"];

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
let states = 0;
try {
  for (const view of ["chat", "cloud"]) {
    for (const theme of ["light", "dark"]) {
      for (const width of [320, 708, 1280]) {
        const label = `${view} ${theme} ${width}`;
        const { js, css, assets } = bundles[view];
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
        await page.route("**/*", (route) => {
          const url = new URL(route.request().url());
          if (url.hostname !== "launch.test") return route.abort();
          if (url.pathname === "/fixture.js") return route.fulfill({ body: js, contentType: "text/javascript" });
          if (url.pathname === "/fixture.css") return route.fulfill({ body: css, contentType: "text/css" });
          const asset = assets.get(url.pathname);
          const file = resolve("public", "." + url.pathname);
          if (asset || existsSync(file) && /^\/(fonts|design|connectors)\//.test(url.pathname)) {
            return route.fulfill({ body: asset || readFileSync(file), contentType: types[extname(url.pathname)] || "application/octet-stream" });
          }
          return route.fulfill({ contentType: "text/html", body: '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>' });
        });
        try {
          await page.goto(`http://launch.test/?theme=${theme}`);
          if (view === "chat") {
            await page.locator(".jd-launch-idea").nth(2).waitFor();
            await page.locator(".jd-launch-manager .jd-agent-quote-figures").waitFor();
            await page.locator(".jd-cloud-quote").waitFor();
            assert.equal(await page.locator(".jd-launch-idea").count(), 3, `${label}: three ideas`);
          } else {
            await page.locator(".jd-cloud-plan").waitFor();
            await page.getByRole("button", { name: /^Quote Growth/ }).click();
            await page.locator(".jd-cloud-plan .jd-cloud-quote").waitFor();
          }
          await page.evaluate(() => document.fonts.ready);

          const contrast = await contrastAudit(page, "#root");
          assert.ok(contrast.checked > 20, `${label}: the audit checked the cards`);
          assert.deepEqual(contrast.findings, [], `${label}: text passes WCAG AA contrast`);

          const edges = await page.evaluate((selectors) => selectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((node) => {
            const style = getComputedStyle(node);
            const border = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none" && !/rgba\([^)]*,\s*0\)$|transparent/.test(style[`border${side}Color`]));
            return { selector, border, ring: style.boxShadow !== "none" };
          })), RINGED);
          assert.ok(edges.length >= (view === "chat" ? 10 : 2), `${label}: the cards are on the page`);
          for (const edge of edges) {
            assert.equal(edge.border, false, `${label}: ${edge.selector} has no CSS border`);
            assert.equal(edge.ring, true, `${label}: ${edge.selector} draws its edge as an inset ring`);
          }

          // Buttons that are not filled draw a ring edge, so they still read as
          // buttons on a card of the same colour (the dark theme clears borders).
          const outlined = await page.evaluate(() => [...document.querySelectorAll(".jd-launch-stack button, .jd-cloud-quote button")]
            .filter((button) => !button.matches(".jd-specialist-primary-btn"))
            .map((button) => { const style = getComputedStyle(button); return { text: button.textContent.trim(), ring: style.boxShadow !== "none",
              border: parseFloat(style.borderTopWidth) > 0 && !/rgba\([^)]*,\s*0\)$|transparent/.test(style.borderTopColor) }; }));
          assert.ok(outlined.length >= (view === "chat" ? 5 : 1), `${label}: the secondary buttons are on the page`);
          for (const button of outlined) {
            assert.equal(button.ring && !button.border, true, `${label}: "${button.text}" draws its edge as a ring`);
          }

          const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth,
            wide: [...document.querySelectorAll("#root *")].filter((node) => node.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(node).position !== "fixed").map((node) => node.className).slice(0, 5) }));
          assert.ok(overflow.scroll <= overflow.width, `${label}: no sideways scrolling (${overflow.scroll} > ${overflow.width}: ${overflow.wide.join(", ")})`);

          if (view === "cloud") {
            const short = await page.evaluate(() => [...document.querySelectorAll(".jd-cloud-plan button")].filter((button) => button.getBoundingClientRect().height < 43.5).map((button) => button.textContent.trim()));
            assert.deepEqual(short, [], `${label}: the plan's controls are at least 44px tall`);
          }
          assert.deepEqual(errors, [], `${label}: no page errors`);
          if (evidence) await page.screenshot({ path: `${evidence}/${view}-${theme}-${width}.png`, fullPage: true });
          states++;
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
console.log(`Company builder and JD Cloud plan layouts passed in ${states} states.`);

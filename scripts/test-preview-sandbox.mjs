// Phase 2 browser test: the preview iframe runs inline scripts inside a sandbox
// (allow-scripts only, no allow-same-origin), cannot read the parent page, and
// may load Google Fonts while other networks stay blocked.
// Run: node --experimental-strip-types scripts/test-preview-sandbox.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { PREVIEW_CSP_META } from "../src/utils/website-preview.ts";

const candidates = [
  process.env.CHROMIUM_EXECUTABLE_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
assert.ok(executablePath, "Set CHROMIUM_EXECUTABLE_PATH to an installed Chromium.");

const fixtureA = `<!doctype html><html lang="en"><head>${PREVIEW_CSP_META}<title>Fixture A</title></head><body>
<h1>Interactive page</h1>
<button id="toggle" type="button">Show message</button>
<p id="out">Hidden</p>
<script>document.title = "ran"; document.getElementById("toggle").addEventListener("click", function () { var p = document.getElementById("out"); p.textContent = p.textContent === "Shown" ? "Hidden" : "Shown"; });</script>
</body></html>`;

const fixtureB = `<!doctype html><html lang="en"><head>${PREVIEW_CSP_META}<title>Fixture B</title></head><body>
<p id="result">pending</p>
<script>
try { var body = window.parent.document.body; document.getElementById("result").textContent = body ? "allowed" : "blocked"; }
catch (e) { document.getElementById("result").textContent = "blocked"; }
</script>
</body></html>`;

const fixtureFont = `<!doctype html><html lang="en"><head>${PREVIEW_CSP_META}<title>Fixture font</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display"><style>h1{font-family:"DM Serif Display",serif}</style></head>
<body><h1>Font check</h1><script>window.__violations=[];document.addEventListener("securitypolicyviolation",function(e){window.__violations.push(e.violatedDirective+"|"+e.blockedURI);});</script></body></html>`;

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const fontRequests = [];
  page.on("request", (request) => { if (request.url().includes("fonts.gstatic.com") || request.url().includes("fonts.googleapis.com")) fontRequests.push(request.url()); });
  await page.route("https://example.com/**", (route) => route.abort());

  await page.route("http://preview.test/**", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><body><iframe id="frame" title="Site preview" sandbox="allow-scripts" style="width:900px;height:600px;border:0"></iframe></body></html>',
  }));
  const mount = async (srcdoc) => {
    await page.goto("http://preview.test/");
    await page.evaluate((html) => { document.getElementById("frame").srcdoc = html; }, srcdoc);
    const frame = page.frameLocator("#frame");
    await frame.locator("body").waitFor();
    return frame;
  };

  // Page A: inline script runs and the button toggles text.
  let frame = await mount(fixtureA);
  const frameEl = page.frames().find((f) => f !== page.mainFrame());
  assert.ok(frameEl, "preview iframe exists");
  await frameEl.waitForLoadState("load");
  const ranTitle = await frameEl.title();
  results.push(["inline script runs in sandbox", ranTitle === "ran", `document.title=${JSON.stringify(ranTitle)}`]);
  await frame.locator("#toggle").click();
  const toggled = await frame.locator("#out").textContent();
  results.push(["interactive button toggles text", toggled === "Shown", `text=${JSON.stringify(toggled)}`]);

  // Page B: parent access is blocked.
  frame = await mount(fixtureB);
  const frameB = page.frames().find((f) => f !== page.mainFrame());
  await frameB.waitForLoadState("load");
  const resultText = await frame.locator("#result").textContent();
  results.push(["parent page access is blocked", resultText === "blocked", `result=${JSON.stringify(resultText)}`]);

  // Control: the sandbox string has no allow-same-origin.
  const sandboxAttr = await page.locator("#frame").getAttribute("sandbox");
  results.push(["sandbox is exactly allow-scripts", sandboxAttr === "allow-scripts", `sandbox=${JSON.stringify(sandboxAttr)}`]);

  // Google Fonts link is allowed by the CSP: the sheet loads and no CSP violation fires.
  frame = await mount(fixtureFont);
  const frameFont = page.frames().find((f) => f !== page.mainFrame());
  await frameFont.waitForLoadState("load");
  let sheetLoaded = false;
  for (let i = 0; i < 30 && !sheetLoaded; i++) {
    await page.waitForTimeout(150);
    sheetLoaded = await frameFont.evaluate(() => Boolean(document.querySelector('link[rel="stylesheet"]')?.sheet));
  }
  const violations = await frameFont.evaluate(() => window.__violations || []);
  results.push(["Google Fonts stylesheet loads in preview", sheetLoaded, `sheet loaded=${sheetLoaded}, font requests=${fontRequests.length}`]);
  results.push(["no CSP violation on the Google Fonts link", violations.length === 0, `violations=${JSON.stringify(violations)}`]);
} finally {
  await browser.close();
}

let failed = 0;
for (const [name, ok, detail] of results) {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name} (${detail})`);
}
if (failed) process.exit(1);
console.log(`All ${results.length} preview sandbox checks passed.`);

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";

const root = process.cwd();
const read = (file) => readFileSync(join(root, file), "utf8");
const app = read("src/App.jsx");
const landing = read("src/pages/public-landing.jsx");
const auth = read("src/pages/saas-entry.jsx");
const profileMigration = read("supabase/migrations/20261118174815_profiles_authenticated_update_full_name.sql");
const product = read("src/config/product.js");
const tour = read("src/AppDemo.jsx");
const jdChat = read("src/chat/ChatHome.jsx");
const jdChatRenderers = read("src/chat/chat-renderers.jsx");
const jdVisual = read("src/chat/JDVisualWorkspace.jsx");
const sourceHtml = read("index.html");

assert.match(app, /lazy\(\(\)\s*=>\s*import\(["']\.\/AppDemo\.jsx["']\)\)/, "Workspace must be lazy-loaded");
assert.match(app, /lazy\(\(\)\s*=>\s*import\(["']\.\/pages\/saas-entry\.jsx["']\)\.then\(/, "Authentication must be lazy-loaded");
assert.match(app, /lazy\(\(\)\s*=>\s*import\(["']\.\/pages\/public-landing\.jsx["']\)\.then\(/, "Landing page must be lazy-loaded");
assert.match(app, /<Suspense\s+fallback=/, "Lazy routes need a loading state");
assert.match(jdChat, /import \{renderMessageContent, friendlyActivityLabel\} from "\.\/chat-renderers\.jsx"/, "Chat must use the extracted response renderer");
assert.match(jdChatRenderers, /function loadKatexAssets\(/, "KaTeX must load on demand from the chat math renderer");
assert.match(jdChatRenderers, /import\("katex"\)[\s\S]*import\("katex\/dist\/katex.min.css"\)/, "KaTeX must load from locally bundled, on-demand assets");
assert.doesNotMatch(jdChat, /cdn\.jsdelivr\.net/, "The response renderer must not rely on a third-party CDN");
assert.match(app, /class LazyRouteBoundary/, "Lazy routes need a recoverable error boundary");

// Multi-industry product identity and mobile regression guards.
assert.match(product, /defaultIndustry:\s*"business"/, "General business is the default workspace type");
assert.match(product, /defaultModule:\s*"core"/, "The core module is the default");
assert.match(landing, /James-Denning turns business questions into approved, trackable work/i, "Landing page must use the approved-work operating-system positioning");
assert.match(landing, /Illustrative James-Denning work plan/i, "The hero must expose an accessible product-artifact description");
assert.match(landing, /Sample workflow, not live workspace data/i, "The work plan must disclose that it is illustrative");
assert.match(landing, /className="[^"]*\breference-folio\b[^"]*"/, "The public hero must show the work plan");
assert.match(landing, /data-motion="folio"/, "The work plan must expose its intentional motion hook");
assert.doesNotMatch(jdChat, /paris-skyline|jd-script/i, "The workspace greeting must not use geographic or script-font decoration");
for (const asset of ["jd-monogram.png", "jd-tile.png"]) {
  assert.ok(existsSync(join(root, "public/design", asset)), `Missing product identity artwork: ${asset}`);
  assert.ok(existsSync(join(root, "dist/design", asset)), `Product identity artwork missing from build: ${asset}`);
}
const embeddedFonts = read("src/styles/font-noto.css");
assert.equal([...embeddedFonts.matchAll(/data:font\/woff2;base64,/g)].length, 1, "The interface font must use a binary-safe embedded source");
for (const license of ["noto-sans-display-LICENSE.txt"]) {
  assert.ok(existsSync(join(root, "public/fonts", license)), `Missing interface font license: ${license}`);
  assert.ok(existsSync(join(root, "dist/fonts", license)), `Interface font license missing from build: ${license}`);
}
const builtCss = readdirSync(join(root, "dist/assets")).filter(file => file.endsWith(".css")).map(file => read(`dist/assets/${file}`)).join("\n");
assert.match(builtCss, /JD Noto Sans Display[\s\S]*data:font\/woff2;base64,/, "Noto Sans Display must be embedded in the production CSS");
assert.match(builtCss, /jd-folio-enter[\s\S]*jd-glass-sheen/, "Production CSS must retain the finite hero and material motion");
assert.match(builtCss, /backdrop-filter:\s*blur\(/, "Production CSS must retain real glass backdrop filtering");
assert.match(builtCss, /prefers-reduced-motion:\s*reduce/, "Production CSS must retain reduced-motion behavior");
assert.doesNotMatch(builtCss, /JD Marcellus|JD Caslon|JD Script/, "Retired editorial and script fonts must not ship in the production CSS");
assert.doesNotMatch(sourceHtml, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\D|$)/i, "Mobile browser zoom must remain available");
assert.match(tour, /if\(isMobile \|\| left < 12\)/, "Tour tooltip must stay inside mobile viewport");
assert.match(auth, /window\.location\.origin/, "Auth redirects must use the current verified application origin");
assert.doesNotMatch(auth, /james-denning-james-projects-57651351\.vercel\.app/, "Auth must not pin invitation or recovery redirects to a stale deployment URL");
assert.doesNotMatch(auth, /rgs-portal-master\.vercel\.app/, "Auth must not redirect to the retired school-portal deployment URL");

// Verify every marketing-page button has an action and every in-page link resolves.
const buttonTags = [...landing.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
assert.ok(buttonTags.length > 0, "Landing page should expose interactive buttons");
for (const tag of buttonTags) assert.match(tag, /\bonClick=/, `Button has no action: ${tag.slice(0, 100)}`);
const linkTags = [...landing.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
for (const tag of linkTags) assert.match(tag, /\bhref=/, `Anchor has no destination: ${tag.slice(0, 100)}`);
const ids = new Set([...landing.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
const anchors = [...landing.matchAll(/href=["']#([^"']+)["']/g)].map((m) => m[1]);
for (const anchor of anchors) {
  if (anchor === "signin") {
    assert.match(landing, /preventDefault\(\).*onSignIn/, "Sign-in anchor must invoke the sign-in action");
  } else {
    assert.ok(ids.has(anchor), `Landing link #${anchor} has no matching section`);
  }
}
assert.match(landing, /onGetStarted/, "Get-started actions must be wired");
assert.match(landing, /onSignIn/, "Sign-in action must be wired");

// Guard the auth flows and the app's hand-off into the authenticated workspace.
for (const method of ["signInWithPassword", "signInWithOAuth", "createSchoolSignup", "resetPasswordForEmail", "updateUser"]) {
  assert.ok(auth.includes(method), `Missing authentication flow: ${method}`);
}
assert.match(app, /onAuthenticated=\{onAuthenticated\}/, "Successful auth must hand off to the app");
assert.match(auth, /confirmPassword/, "Invitation and recovery password setup must require confirmation");
assert.match(auth, /password.length<10/, "Password setup must enforce the 10-character minimum");
assert.match(auth, /Create password & continue/, "Invitation activation must explicitly create a password before continuing");
assert.ok(tour.includes("supabase.auth.updateUser({password:pw})"), "Profile password changes must use Supabase Auth");
assert.ok(profileMigration.toLowerCase().includes("grant update (full_name) on table public.profiles to authenticated"), "Authenticated profile updates must be narrowly granted to the full_name column");
assert.match(app, /authListener\.subscription\.unsubscribe\(\)/, "Auth listener must be cleaned up");

// ── Responsive layout foundation guard ───────────────────────────────────────
// Regression guard for the "site is broken on mobile" class of bug.
//
// Components declare layout with inline styles (gridTemplateColumns:"1fr 1fr").
// Inline declarations outrank normal CSS, so responsiveness depends on the
// attribute selectors in src/styles/system.css. Those selectors were previously
// written against the AUTHORED value ("repeat(3,1fr)"), but React serialises an
// inline style through the CSSOM, which inserts a space after the colon and
// after each comma ("repeat(3, 1fr)"). The rules therefore never matched and
// every two-column page overflowed on a phone.
//
// These assertions fail the build if that mechanism is broken again.
const systemCss = read("src/styles/system.css");

assert.match(
  systemCss,
  /\[style\*="1fr 1fr"\]/,
  "system.css must collapse inline two-column grids on phones ([style*=\"1fr 1fr\"])",
);
assert.match(
  systemCss,
  /\[style\*="repeat\(3,"\]|[\s\S]*repeat\(3, 1fr\)/,
  "system.css must match React's serialised grid values (repeat(3, 1fr) keeps the space)",
);
assert.match(
  systemCss,
  /@media\(max-width:760px\)/,
  "system.css must define a phone breakpoint for layout collapse",
);
assert.match(
  systemCss,
  /\*\{min-width:0\}|\*\s*\{\s*min-width:\s*0/,
  "system.css must allow flex/grid children to shrink (min-width:0)",
);
// Custom WebKit scrollbars replace a touch screen's auto-hiding overlay with a
// permanent grey strip (December 2026 phone audit), so every styled scrollbar
// in the stylesheets must sit inside the fine-pointer media query.
{
  const cssFiles = [];
  const walk = (dir) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (path.endsWith(".css")) cssFiles.push(path); } };
  walk(join(root, "src"));
  for (const file of cssFiles) {
    const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const fine = css.match(/@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g) || [];
    const outside = fine.reduce((rest, block) => rest.replace(block, ""), css);
    assert.doesNotMatch(outside, /::-webkit-scrollbar/, `${file.slice(root.length + 1)}: style WebKit scrollbars only inside @media(hover:hover) and (pointer:fine)`);
  }
}
// Guard against the specific trap: a selector that only matches the authored,
// space-free form of a repeat() value can never match a React-rendered style.
assert.doesNotMatch(
  systemCss,
  /\[style\*="grid-template-columns:repeat\(\d,1fr\)"\]/,
  'Selector matches only the authored value; React emits "repeat(3, 1fr)" with a space — match a value fragment instead',
);

// No literal JavaScript unicode escapes may survive into rendered JSX text or
// attributes: JSX attribute string literals do not process \uXXXX, so the
// placeholder literally displayed "Search name or email\u2026" on screen.
const jsxFiles = readdirSync(join(root, "src"), { recursive: true })
  .filter((f) => String(f).endsWith(".jsx"))
  .map((f) => join(root, "src", String(f)));
for (const file of jsxFiles) {
  const src = readFileSync(file, "utf8");
  const badAttr = src.match(/\s[a-zA-Z-]+="[^"]*\\u[0-9a-fA-F]{4}[^"]*"/);
  assert.ok(!badAttr, "Literal unicode escape in a JSX attribute will render as visible text: " + file + " -> " + String(badAttr?.[0] || "").slice(0, 80));
}

// JD structured visual workspace contract: all supported block renderers must
// exist and be wired to real assistant-message metadata, not fabricated state.
assert.match(jdChat, /JDVisualWorkspace/, "JD chat must mount the structured visual workspace renderer");
assert.match(jdChat, /content_json\?\.visual_workspace/, "JD chat must read persisted visual workspace metadata");
for (const blockType of ["checklist", "workflow", "question", "timeline", "departments", "evidence"]) {
  assert.ok(jdVisual.includes('"'+blockType+'"'), "Missing JD visual block renderer: " + blockType);
}
assert.match(jdVisual, /setChecked/, "Checklist interactions must be wired");
assert.match(jdVisual, /onAnswer/, "Decision choices must be wired back to JD chat");
assert.match(jdVisual, /list\(ui\?\.blocks,\s*12\)/, "Visual block count must be bounded");
assert.match(jdVisual, /list\(block\.items,\s*40\)/, "Checklist item count must be bounded");
assert.match(jdVisual, /React text|aria-label/, "Visual renderer must use accessible, non-HTML content rendering");

const dist = resolve(root, "dist");
assert.ok(existsSync(join(dist, "index.html")), "Production build must emit dist/index.html");
const html = readFileSync(join(dist, "index.html"), "utf8");
assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/katex/, "The initial HTML must not load KaTeX for visitors who never open mathematical content");
// Ignore deferred third-party scripts (for example KaTeX). Only the local
// module entry is part of the initial application bundle and its size budget.
const scriptAttributes = [...html.matchAll(/<script\b([^>]*)>/g)].map((match) => match[1]);
const moduleScript = scriptAttributes.find((attributes) =>
  /\btype=["']module["']/.test(attributes) &&
  /\bsrc=["'][^"']+\.js["']/.test(attributes)
);
assert.ok(moduleScript, "Built HTML must reference a module JavaScript entry asset");
const entryMatch = moduleScript.match(/\bsrc=["']([^"']+\.js)["']/);
assert.ok(entryMatch, "Module entry must have a JavaScript source");
const entryPath = resolve(dist, entryMatch[1].replace(/^\//, ""));
assert.ok(existsSync(entryPath), "Entry JavaScript asset must exist");
const entry = readFileSync(entryPath);
const entryGzip = gzipSync(entry);
const maxEntryBytes = 900 * 1024;
const maxEntryGzipBytes = 260 * 1024;
assert.ok(entry.length <= maxEntryBytes, `Initial JS entry too large: ${Math.round(entry.length / 1024)} KB (budget 900 KB)`);
assert.ok(entryGzip.length <= maxEntryGzipBytes, `Initial gzipped JS entry too large: ${Math.round(entryGzip.length / 1024)} KB (budget 260 KB)`);

const jsAssets = readdirSync(join(dist, "assets")).filter((name) => name.endsWith(".js"));
const workspaceAsset = jsAssets.find((name) => name.startsWith("AppDemo-"));
assert.ok(workspaceAsset, "Authenticated workspace must remain a separately loaded route chunk");
const workspaceGzipBytes = gzipSync(readFileSync(join(dist, "assets", workspaceAsset))).length;
assert.ok(workspaceGzipBytes <= 120 * 1024, `Workspace route chunk too large: ${Math.round(workspaceGzipBytes / 1024)} KB gzip (budget 120 KB)`);
const spreadsheetAsset = jsAssets.find((name) => name.startsWith("spreadsheet-vendor-"));
if (spreadsheetAsset) {
  const spreadsheetGzipBytes = gzipSync(readFileSync(join(dist, "assets", spreadsheetAsset))).length;
  assert.ok(spreadsheetGzipBytes <= 300 * 1024, `Deferred spreadsheet importer too large: ${Math.round(spreadsheetGzipBytes / 1024)} KB gzip (budget 300 KB)`);
}
assert.ok(jsAssets.length >= 4, `Expected route/vendor splitting; found only ${jsAssets.length} JS asset(s)`);
assert.ok(existsSync(join(dist, "manifest.json")), "PWA manifest must be included in the web build");
console.log(`Web verification passed: ${buttonTags.length} landing buttons, ${linkTags.length} links, ${jsAssets.length} JS chunks, entry ${Math.round(entry.length / 1024)} KB (${Math.round(entryGzip.length / 1024)} KB gzip).`);

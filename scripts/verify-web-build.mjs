import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";

const root = process.cwd();
const read = (file) => readFileSync(join(root, file), "utf8");
const sourceHtml = read("index.html");

// ── Source contract: the workspace is a TypeScript + Tailwind 4 app ──────────
const app = read("src/App.tsx");
const entry = read("src/main.tsx");
const client = read("src/data/client.ts");
const theme = read("src/index.css");

assert.match(app, /from "\.\/shell\/Shell"/, "App must mount the workspace shell");
assert.match(app, /createPreviewInvoke/, "App must offer the design-preview backend when Supabase is not configured");
assert.match(client, /VITE_SUPABASE_URL/, "The data client must read Supabase config from VITE_SUPABASE_URL");
assert.match(client, /VITE_SUPABASE_ANON_KEY/, "The data client must read Supabase config from VITE_SUPABASE_ANON_KEY");
assert.match(entry, /@capacitor\/core/, "The entry must keep the Capacitor native bootstrap");
assert.match(entry, /serviceWorker.*register\("\/sw\.js"/, "The entry must register the PWA service worker on web production builds");
assert.match(theme, /@import "tailwindcss"/, "index.css must load Tailwind 4");
assert.match(theme, /prefers-reduced-motion:\s*reduce/, "Production CSS must retain reduced-motion behavior");
assert.doesNotMatch(sourceHtml, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\D|$)/i, "Mobile browser zoom must remain available");

// ── Production build contract ────────────────────────────────────────────────
const dist = resolve(root, "dist");
assert.ok(existsSync(join(dist, "index.html")), "Production build must emit dist/index.html");
const html = readFileSync(join(dist, "index.html"), "utf8");
assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/katex/, "The initial HTML must not load KaTeX for visitors who never open mathematical content");

// CSP (vercel.json) only allows script-src 'self': the entry must stay an
// external module file, never an inline <script>.
const scriptTags = [...html.matchAll(/<script\b([^>]*)>/g)].map((match) => match[1]);
const inlineScript = scriptTags.find((attrs) => !/\bsrc=/.test(attrs));
assert.ok(!inlineScript, "Built HTML must not contain inline scripts (CSP script-src 'self')");
const moduleScript = scriptTags.find((attributes) =>
  /\btype=["']module["']/.test(attributes) && /\bsrc=["'][^"']+\.js["']/.test(attributes)
);
assert.ok(moduleScript, "Built HTML must reference a module JavaScript entry asset");
const entryMatch = moduleScript.match(/\bsrc=["']([^"']+\.js)["']/);
assert.ok(entryMatch, "Module entry must have a JavaScript source");
const entryPath = resolve(dist, entryMatch[1].replace(/^\//, ""));
assert.ok(existsSync(entryPath), "Entry JavaScript asset must exist");
const entryBytes = readFileSync(entryPath);
const entryGzip = gzipSync(entryBytes);
const maxEntryBytes = 900 * 1024;
const maxEntryGzipBytes = 300 * 1024;
assert.ok(entryBytes.length <= maxEntryBytes, `Initial JS entry too large: ${Math.round(entryBytes.length / 1024)} KB (budget 900 KB)`);
assert.ok(entryGzip.length <= maxEntryGzipBytes, `Initial gzipped JS entry too large: ${Math.round(entryGzip.length / 1024)} KB (budget 300 KB)`);

const jsAssets = readdirSync(join(dist, "assets")).filter((name) => name.endsWith(".js"));
assert.ok(jsAssets.length >= 4, `Expected route/vendor splitting; found only ${jsAssets.length} JS asset(s)`);
assert.ok(existsSync(join(dist, "manifest.json")), "PWA manifest must be included in the web build");

// The Tailwind stylesheet must ship as a real CSS asset.
const cssAssets = readdirSync(join(dist, "assets")).filter((name) => name.endsWith(".css"));
assert.ok(cssAssets.length > 0, "Production build must emit a CSS asset");
const builtCss = cssAssets.map((name) => readFileSync(join(dist, "assets", name), "utf8")).join("\n");
assert.match(builtCss, /--color-bg|--bg:/, "Production CSS must carry the theme tokens");

console.log(`Web verification passed: ${jsAssets.length} JS chunks, entry ${Math.round(entryBytes.length / 1024)} KB (${Math.round(entryGzip.length / 1024)} KB gzip), ${cssAssets.length} CSS asset(s).`);

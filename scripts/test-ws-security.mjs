// Guards the ws (GHSA-37g9-w4hg-h9qr) backport.
//
// ws 8.0.0-8.22.2 is vulnerable to memory exhaustion via unbounded automatic
// pong responses. ws reaches this project transitively through
// @supabase/supabase-js -> @supabase/realtime-js and through jsdom, so a plain
// `npm update` can silently re-pin the vulnerable range. These tests fail
// closed before the `npm audit --audit-level=high` gate in CI.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const lock = JSON.parse(readFileSync(resolve(root, "package-lock.json"), "utf8"));
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

// First release outside the advisory range.
const MINIMUM_FIXED = [8, 23, 0];
const ADVISORY = "GHSA-37g9-w4hg-h9qr";

const parse = (version) => {
  const [major, minor, patch] = String(version).split("-")[0].split(".").map(Number);
  return [major, minor, patch];
};
const isFixed = (version) => {
  const [maj, min, pat] = parse(version);
  if (maj !== MINIMUM_FIXED[0]) return maj > MINIMUM_FIXED[0];
  if (min !== MINIMUM_FIXED[1]) return min > MINIMUM_FIXED[1];
  return pat >= MINIMUM_FIXED[2];
};

// ws can leave the tree when its consumers drop it. No copy means the advisory
// does not apply; if a copy returns, these tests hold it to the patched release.
const lockedCopies = () => Object.entries(lock.packages).filter(([name]) => name.endsWith("node_modules/ws"));
const installedWs = () => {
  try { return require.resolve("ws/package.json"); } catch { return null; }
};

test(`${ADVISORY}: every resolved ws is outside the vulnerable range`, () => {
  const copies = lockedCopies();
  for (const [path, entry] of copies) {
    assert.equal(isFixed(entry.version), true, `${path} pinned to vulnerable ws ${entry.version}`);
    assert.equal(entry.resolved, `https://registry.npmjs.org/ws/-/ws-${entry.version}.tgz`,
      `${path} must resolve from the npm registry`);
  }
});

test("the installed runtime ws is the patched version, not just the lockfile", (t) => {
  if (!lockedCopies().length) return t.skip("ws is not in the dependency tree");
  const wsJson = installedWs();
  assert.ok(wsJson, "ws is in the lockfile, so npm ci must install it");
  const installed = JSON.parse(readFileSync(wsJson, "utf8")).version;
  assert.equal(isFixed(installed), true, `installed ws ${installed} is vulnerable`);
});

test("every transitive consumer of ws resolves the single patched copy", (t) => {
  if (!lockedCopies().length) return t.skip("ws is not in the dependency tree");
  const wsRoot = installedWs();
  assert.ok(wsRoot, "ws is in the lockfile, so npm ci must install it");
  const supabaseRequire = createRequire(require.resolve("@supabase/supabase-js/package.json"));
  const realtimeRequire = createRequire(supabaseRequire.resolve("@supabase/realtime-js/package.json"));
  const jsdomRequire = createRequire(require.resolve("jsdom/package.json"));
  for (const [label, consumer] of [["realtime-js", realtimeRequire], ["jsdom", jsdomRequire]]) {
    let resolved = null;
    try { resolved = consumer.resolve("ws/package.json"); } catch { resolved = null; }
    assert.equal(resolved, wsRoot,
      `${label} must not carry its own nested ws copy`);
    assert.equal(isFixed(JSON.parse(readFileSync(consumer.resolve("ws/package.json"), "utf8")).version), true, label);
  }
});

test("the override that guarantees the fix is declared and pinned", () => {
  assert.equal(pkg.overrides?.ws, "^8.23.1",
    "package.json overrides.ws must stay at or above the first patched release");
});

test("the patched pong flood guard is present in the installed receiver", (t) => {
  // The advisory is unbounded automatic pong replies. The fix bounds the number
  // of in-flight automatic pongs and terminates the socket beyond that ceiling.
  if (!installedWs()) return t.skip("ws is not installed");
  const receiver = readFileSync(resolve(root, "node_modules/ws/lib/receiver.js"), "utf8");
  const websocket = readFileSync(resolve(root, "node_modules/ws/lib/websocket.js"), "utf8");
  assert.match(receiver, /'ping'/, "receiver must handle ping frames");
  assert.match(websocket, /_maxPendingAutoPongs/, "the bounded auto-pong ceiling must exist");
  assert.match(websocket, /_pendingAutoPongs >= websocket\._maxPendingAutoPongs/,
    "the ceiling must be enforced before sending another pong");
  assert.match(websocket, /_pendingAutoPongs--/, "in-flight pongs must be released");
});

test("an unpatched ws build would be rejected by these tests", () => {
  // Prove the version predicate is not vacuous: 8.22.2 (vulnerable) must fail
  // and 8.23.x (patched) must pass, so a future downgrade cannot slip through.
  const vulnerable = ["8.0.0", "8.17.0", "8.22.1", "8.22.2"];
  const patched = ["8.23.0", "8.23.1", "8.24.0", "9.0.0"];
  for (const version of vulnerable) assert.equal(isFixed(version), false, `${version} must be rejected`);
  for (const version of patched) assert.equal(isFixed(version), true, `${version} must be accepted`);
});

test("the audit gate this protects still exists in both workflows", () => {
  for (const workflow of [".github/workflows/ci.yml", ".github/workflows/verify.yml"]) {
    const text = readFileSync(resolve(root, workflow), "utf8");
    assert.match(text, /npm audit --audit-level=high/, `${workflow} must keep the audit gate`);
    const security = text.indexOf("npm run test:dependency-security");
    const audit = text.indexOf("npm audit --audit-level=high");
    assert.ok(security >= 0 && audit > security, `${workflow} must run the backport test before the audit`);
  }
});

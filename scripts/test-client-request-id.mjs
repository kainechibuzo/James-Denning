// Client request-id stability: retries of the same intent must reuse the
// server-supplied request_id so the backend can de-duplicate identical writes
// (e.g. repeated hire approvals that previously produced duplicate plans).
// client.ts reads import.meta.env at module scope, which plain Node lacks, so
// it is shimmed and its relative imports are remapped to staged copies.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const temp = resolve(root, ".reqidtest-cache");
mkdirSync(temp, { recursive: true });
after(async () => { await rmSync(temp, { recursive: true, force: true }); });

const envShim = "{ VITE_SUPABASE_URL: undefined, VITE_SUPABASE_ANON_KEY: undefined }";
const stage = (rel, shimEnv = false) => {
  const abs = resolve(root, rel);
  let code = readFileSync(abs, "utf8");
  if (shimEnv) {
    code = code.replace(
      /const env = \(import\.meta as unknown as \{ env: Record<string, string \| undefined> \}\)\.env;/,
      `const env = ${envShim};`
    );
  }
  // Remap relative imports to staged absolute file URLs (resolving the .ts extension).
  code = code.replace(/from ['"](\.\/[^'"]+)['"]/g, (_, p) => {
    let target = resolve(dirname(abs), p);
    if (!existsSync(target) && existsSync(target + ".ts")) target += ".ts";
    return `from '${pathToFileURL(target).href}'`;
  });
  const out = resolve(temp, rel.split("/").pop());
  writeFileSync(out, code);
  return pathToFileURL(out).href;
};

// contracts.ts and billing-normalization.ts have no relative imports; stage raw.
stage("src/data/contracts.ts");
stage("src/data/billing-normalization.ts");
const clientUrl = stage("src/data/client.ts", true);

const { requestIdFrom } = await import(clientUrl);

const VALID = "22222222-2222-4222-8222-222222222222";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test("requestIdFrom passes a valid payload request_id through", () => {
  assert.equal(requestIdFrom({ request_id: VALID }), VALID);
});

test("requestIdFrom passes a valid payload requestId through", () => {
  assert.equal(requestIdFrom({ requestId: VALID }), VALID);
});

test("requestIdFrom prefers request_id over requestId", () => {
  assert.equal(requestIdFrom({ request_id: VALID, requestId: "11111111-1111-4111-8111-111111111111" }), VALID);
});

test("requestIdFrom falls back to a fresh UUID when missing or malformed", () => {
  assert.match(requestIdFrom({}), UUID_RE);
  assert.match(requestIdFrom({ request_id: "nope" }), UUID_RE);
  assert.match(requestIdFrom({ request_id: undefined }), UUID_RE);
  assert.notEqual(requestIdFrom({}), requestIdFrom({}));
});

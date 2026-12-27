import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const runtime = readFileSync("supabase/functions/_shared/jd-agent-runtime.ts", "utf8");
const envExample = readFileSync(".env.example", "utf8");
const docs = readFileSync("docs/jd-autonomous-automation.md", "utf8");

test("model requests use the configurable 120s timeout instead of a hard 45s cutoff", () => {
  assert.ok(runtime.includes("JD_MODEL_TIMEOUT_MS"));
  assert.ok(runtime.includes("DEFAULT_MODEL_TIMEOUT_MS = 120_000"));
  assert.ok(runtime.includes("MAX_MODEL_TIMEOUT_MS = 300_000"));
  assert.ok(runtime.includes("AbortSignal.timeout(resolveModelTimeoutMs())"));
  assert.ok(!runtime.includes("AbortSignal.timeout(45000)"));
  assert.ok(envExample.includes("JD_MODEL_TIMEOUT_MS"));
  assert.ok(docs.includes("JD_MODEL_TIMEOUT_MS"));
});

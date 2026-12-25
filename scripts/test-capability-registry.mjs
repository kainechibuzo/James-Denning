// JD-236 capability registry + external runner adapter tests.
// Verifies the honesty contract: nothing is "available" without configuration
// AND supplied live evidence; unavailable capabilities name their blocker;
// write operations to an external runner refuse to run without approval.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPABILITY_REGISTRY, CAPABILITY_STATUSES, resolveCapabilityRegistry,
  validateCapabilityOverride, getCapability,
} from "../supabase/functions/_shared/jd-capability-registry.mjs";
import {
  createExternalRunner, RunnerError, mapRunnerStatus, classifyHttpStatus,
  withRunnerRetry, hmacSha256Hex,
} from "../supabase/functions/_shared/jd-external-runner.mjs";

const LIVE_ENV = new Set(["OPENROUTER_API_KEY", "GEMINI_API_KEY", "JD_SECRETS_JSON", "JD_MCP_OAUTH_CALLBACK_URL", "SERPAPI_API_KEY", "RESEND_API_KEY", "PAYSTACK_SECRET_KEY", "PAYSTACK_WEBHOOK_SECRET"]);
const LIVE_FLAGS = new Set(["JD_AGENT_WORKFORCE_ENABLED", "JD_AGENT_REGISTRY_ENABLED", "JD_SKILLS_ENABLED", "JD_BILLING_CHECKOUT_ENABLED"]);
const env = (names) => (n) => names.has(n);
const byId = (res, id) => res.capabilities.find((c) => c.id === id);

test("registry covers every delegation class in the standard contract", () => {
  const kinds = new Set(CAPABILITY_REGISTRY.map((c) => c.kind));
  for (const kind of ["model", "coding_agent", "mcp_server", "connector", "browser", "research", "document", "media", "communications", "data", "workforce", "skills", "billing"]) {
    assert.ok(kinds.has(kind), `missing kind ${kind}`);
  }
  assert.equal(new Set(CAPABILITY_REGISTRY.map((c) => c.id)).size, CAPABILITY_REGISTRY.length, "ids unique");
  for (const c of CAPABILITY_REGISTRY) {
    assert.ok(c.operations.length >= 1, `${c.id} operations`);
    assert.ok(c.authType, `${c.id} auth`);
    assert.ok(c.permissions?.default_effect, `${c.id} effect`);
    assert.ok(c.execution?.mode, `${c.id} execution mode`);
    assert.ok(CAPABILITY_STATUSES.includes("available"));
  }
  assert.ok(getCapability("claude_code_runner"));
  assert.ok(getCapability("openai_codex_runner"));
});

test("nothing is advertised as available with no configuration or evidence", () => {
  const res = resolveCapabilityRegistry({ hasEnv: () => false, flagTrue: () => false, evidence: {}, verification: {} });
  for (const c of res.capabilities) {
    assert.notEqual(c.status, "available", `${c.id} must not be available`);
    if (c.status === "unavailable") assert.ok(c.blocker.length > 0, `${c.id} blocker text`);
  }
  assert.equal(res.summary.available, 0);
  assert.equal(res.summary.total, res.capabilities.length);
  const coding = byId(res, "claude_code_runner");
  assert.equal(coding.status, "unavailable");
  assert.match(coding.blocker, /JD_CODE_RUNNER_URL/);
  assert.match(coding.blocker, /not operational/i);
  assert.equal(byId(res, "browser_automation").status, "unavailable");
  assert.equal(byId(res, "image_generation").status, "unavailable");
  assert.equal(byId(res, "video_generation").status, "unavailable");
  assert.equal(byId(res, "sms_delivery").status, "unavailable");
  assert.equal(byId(res, "document_ocr_external").status, "unavailable");
});

test("configured without live evidence is unverified, never available", () => {
  const res = resolveCapabilityRegistry({ hasEnv: env(LIVE_ENV), flagTrue: env(LIVE_FLAGS), evidence: { connector_grants: 0 }, verification: {} });
  assert.equal(byId(res, "openrouter_model_api").status, "unverified");
  assert.equal(byId(res, "specialist_workforce").status, "unverified");
  assert.equal(byId(res, "tenant_mcp_connectors").status, "unavailable");
  assert.match(byId(res, "tenant_mcp_connectors").reason, /No tenant grant/);
  assert.equal(res.summary.available, 0);
});

test("configuration plus supplied live evidence resolves to available", () => {
  const res = resolveCapabilityRegistry({
    hasEnv: env(LIVE_ENV), flagTrue: env(LIVE_FLAGS),
    evidence: { connector_grants: 3, connector_executions: 6 },
    verification: {
      openrouter_model_api: "235 completed automation runs recorded",
      tenant_mcp_connectors: "6 connector executions recorded",
      claude_code_runner: "a claim with no endpoint configured",
    },
  });
  assert.equal(byId(res, "openrouter_model_api").status, "available");
  assert.equal(byId(res, "tenant_mcp_connectors").status, "available");
  // Evidence alone cannot conjure a missing runner endpoint.
  assert.equal(byId(res, "claude_code_runner").status, "unavailable");
});

test("tenant overrides can restrict but never invent availability", () => {
  const base = { hasEnv: env(LIVE_ENV), flagTrue: env(LIVE_FLAGS), evidence: { connector_grants: 2 }, verification: { openrouter_model_api: "evidence" } };
  const disabled = resolveCapabilityRegistry({ ...base, overrides: { openrouter_model_api: { status: "disabled", reason: "maintenance" } } });
  assert.equal(byId(disabled, "openrouter_model_api").status, "disabled");
  const fakeUpgrade = resolveCapabilityRegistry({ hasEnv: () => false, flagTrue: () => false, evidence: {}, verification: {}, overrides: { openrouter_model_api: { status: "available", reason: "we think so" } } });
  assert.equal(byId(fakeUpgrade, "openrouter_model_api").status, "unverified");
  assert.match(byId(fakeUpgrade, "openrouter_model_api").reason, /cannot be treated as available|still missing/);
  const restricted = resolveCapabilityRegistry({ ...base, overrides: { openrouter_model_api: { status: "unverified" } } });
  assert.equal(byId(restricted, "openrouter_model_api").status, "unverified");
});

test("override validation rejects unknown capabilities, bad statuses and secrets", () => {
  assert.equal(validateCapabilityOverride({ capabilityId: "openrouter_model_api", status: "disabled", reason: "paused" }).ok, true);
  assert.equal(validateCapabilityOverride({ capabilityId: "nope", status: "disabled", reason: "" }).ok, false);
  assert.equal(validateCapabilityOverride({ capabilityId: "openrouter_model_api", status: "live", reason: "" }).ok, false);
  assert.equal(validateCapabilityOverride({ capabilityId: "openrouter_model_api", status: "disabled", reason: "x".repeat(501) }).ok, false);
  assert.equal(validateCapabilityOverride({ capabilityId: "openrouter_model_api", status: "disabled", reason: "key is sk_live_1234567890abcdef" }).ok, false);
  assert.equal(validateCapabilityOverride({ capabilityId: "openrouter_model_api", status: "disabled", reason: "Bearer abcdefgh123456" }).ok, false);
});

// ─── External runner adapter ────────────────────────────────────────────────

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), opts });
    const { status, body } = await handler(String(url), opts, calls.length);
    return { status, json: async () => body };
  };
  return { calls, fetchImpl };
}
const runner = (fetchImpl, overrides = {}) => createExternalRunner({
  baseUrl: "https://runner.example.invalid", secret: "test-secret-value", fetchImpl,
  now: () => new Date("2026-12-22T10:00:00.000Z"), ...overrides,
});

test("runner refuses to construct without configuration or https", async () => {
  assert.throws(() => createExternalRunner({ baseUrl: "", secret: "" }), (e) => e instanceof RunnerError && e.code === "runner_not_configured");
  assert.throws(() => createExternalRunner({ baseUrl: "https://x.example", secret: "" }), /not configured/);
  assert.throws(() => createExternalRunner({ baseUrl: "http://runner.example.invalid", secret: "s" }), (e) => e.code === "runner_invalid_url");
  assert.doesNotThrow(() => createExternalRunner({ baseUrl: "http://localhost:9999", secret: "s", fetchImpl: async () => ({}) }));
});

test("write operations refuse to submit without an approval reference and send nothing", async () => {
  const { calls, fetchImpl } = fakeFetch(async () => ({ status: 200, body: { status: "queued" } }));
  const r = runner(fetchImpl);
  await assert.rejects(
    r.submit({ assignmentId: "a1", capabilityId: "claude_code_runner", operation: "edit_files", objective: "Fix the failing test" }),
    (e) => e.code === "approval_required",
  );
  assert.equal(calls.length, 0, "no network call on approval refusal");
});

test("submit signs requests, is deterministic per assignment, and passes approval through", async () => {
  const { calls, fetchImpl } = fakeFetch(async () => ({ status: 201, body: { status: "queued" } }));
  const r = runner(fetchImpl);
  const first = await r.submit({ assignmentId: "assign-1", capabilityId: "claude_code_runner", operation: "edit_files", objective: "Fix the failing test", approvalRef: "approval-42" });
  const second = await r.submit({ assignmentId: "assign-1", capabilityId: "claude_code_runner", operation: "edit_files", objective: "Fix the failing test", approvalRef: "approval-42" });
  assert.equal(first.status, "queued");
  assert.equal(first.idempotency_key, second.idempotency_key, "retry replays the same key");
  const other = await r.submit({ assignmentId: "assign-2", capabilityId: "claude_code_runner", operation: "edit_files", objective: "Fix the failing test", approvalRef: "approval-42" });
  assert.notEqual(other.idempotency_key, first.idempotency_key);
  const sent = calls[0];
  assert.equal(sent.url, "https://runner.example.invalid/assignments");
  const body = JSON.parse(sent.opts.body);
  assert.equal(body.approval_ref, "approval-42");
  const expectedSig = await hmacSha256Hex("test-secret-value", `2026-12-22T10:00:00.000Z.POST./assignments.${sent.opts.body}`);
  assert.equal(sent.opts.headers["X-JD-Runner-Signature"], expectedSig);
  assert.equal(sent.opts.headers["Idempotency-Key"], first.idempotency_key);
  assert.ok(!JSON.stringify(sent.opts.headers).includes("test-secret-value"), "secret itself is never sent as a header value");
});

test("runner status mapping is explicit and unknown is never success", async () => {
  assert.equal(mapRunnerStatus("in_progress"), "running");
  assert.equal(mapRunnerStatus("COMPLETED"), "succeeded");
  assert.equal(mapRunnerStatus("mystery"), "unknown");
  assert.equal(mapRunnerStatus(""), "unknown");
  const { fetchImpl } = fakeFetch(async () => ({ status: 200, body: { status: "mystery" } }));
  const polled = await runner(fetchImpl).poll("assign-9");
  assert.equal(polled.status, "unknown");
});

test("cancellation is only reported when the runner confirms it", async () => {
  const unsupported = fakeFetch(async () => ({ status: 405, body: {} }));
  await assert.rejects(runner(unsupported.fetchImpl).cancel("a1"), (e) => e.code === "cancellation_unsupported");
  const stillRunning = fakeFetch(async () => ({ status: 200, body: { status: "running" } }));
  await assert.rejects(runner(stillRunning.fetchImpl).cancel("a1"), (e) => e.code === "cancellation_unconfirmed");
  const confirmed = fakeFetch(async () => ({ status: 200, body: { status: "cancelled" } }));
  assert.deepEqual(await runner(confirmed.fetchImpl).cancel("a1"), { assignment_id: "a1", status: "cancelled" });
});

test("results require runner-reported completion and are bounded", async () => {
  const notReady = fakeFetch(async () => ({ status: 200, body: { status: "running" } }));
  await assert.rejects(runner(notReady.fetchImpl).result("a1"), (e) => e.code === "result_not_ready");
  const done = fakeFetch(async () => ({ status: 200, body: { status: "succeeded", summary: "tests pass", artifacts: [{ ref: "branch:fix/tests" }, "report.pdf"] } }));
  const res = await runner(done.fetchImpl).result("a1");
  assert.equal(res.status, "succeeded");
  assert.deepEqual(res.artifacts, ["branch:fix/tests", "report.pdf"]);
});

test("retry classification is bounded and never retries validation/auth failures", async () => {
  assert.equal(classifyHttpStatus(200).ok, true);
  assert.equal(classifyHttpStatus(429).retryable, true);
  assert.equal(classifyHttpStatus(503).retryable, true);
  assert.equal(classifyHttpStatus(400).retryable, false);
  assert.equal(classifyHttpStatus(401).retryable, false);

  let attempts = 0;
  const flaky = await withRunnerRetry(async () => {
    attempts += 1;
    if (attempts < 3) throw new RunnerError("busy", { code: "runner_rejected", retryable: true, status: 503 });
    return "ok";
  }, { maxAttempts: 3, sleep: async () => {} });
  assert.equal(flaky, "ok");
  assert.equal(attempts, 3);

  let calls = 0;
  await assert.rejects(withRunnerRetry(async () => { calls += 1; throw new RunnerError("bad", { code: "runner_rejected", retryable: false, status: 400 }); }, { sleep: async () => {} }), /bad/);
  assert.equal(calls, 1);

  let capped = 0;
  await assert.rejects(withRunnerRetry(async () => { capped += 1; throw new RunnerError("busy", { retryable: true }); }, { maxAttempts: 99, sleep: async () => {} }), /busy/);
  assert.equal(capped, 5, "hard cap of 5 attempts");
});

test("runner HTTP failures never echo the shared secret", async () => {
  const { fetchImpl } = fakeFetch(async () => ({ status: 401, body: { detail: "denied" } }));
  const error = await runner(fetchImpl).poll("a1").catch((e) => e);
  assert.equal(error.code, "runner_auth_failed");
  assert.ok(!String(error.message).includes("test-secret-value"));
  assert.equal(error.retryable, false);
});

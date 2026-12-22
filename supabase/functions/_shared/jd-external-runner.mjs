// JD-236 — standard external-runner adapter (Phase 2 of JAMES-DENNING 2.0).
//
// JD orchestrates; this adapter delegates to an isolated runner the tenant
// hosts (for example a machine with Claude Code or Codex installed). The
// contract is deliberately narrow and fail-closed:
//
// - Every request is HMAC-SHA256 signed (timestamp + body) with the shared
//   runner secret; the secret is never logged or echoed in errors.
// - Write operations refuse to start without an approval reference. There is
//   no code path that submits a write silently.
// - Submission carries a deterministic Idempotency-Key derived from the
//   assignment, so retries replay instead of duplicating side effects.
// - Status mapping is explicit. Unknown runner states surface as "unknown",
//   never as success. Cancellation is only reported when the runner itself
//   confirms it; an unsupported cancel is an error, not a pretend success.
// - Retries are bounded and classified: transient failures (network, 408,
//   429, 502/503/504) may retry; validation/auth failures never do.
//
// Pure of platform credentials: callers inject baseUrl, secret and fetch.
// Configuration presence comes from resolveCapabilityRegistry (JD_CODE_RUNNER_*).

const WRITE_OPERATIONS = new Set(["edit_files", "run_tests", "propose_changes", "fill_form", "browse_page"]);
const MAX_ATTEMPTS_CAP = 5;

export class RunnerError extends Error {
  constructor(message, { code = "runner_error", retryable = false, status = null } = {}) {
    super(message);
    this.name = "RunnerError";
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(secret)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return hex(new Uint8Array(sig));
}

/** Deterministic UUID-shaped idempotency key for one assignment operation. */
export async function runnerIdempotencyKey(assignmentId, capabilityId, operation) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(["jd.external.runner", assignmentId, capabilityId, operation].join("|")));
  const h = hex(new Uint8Array(digest));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const STATUS_MAP = new Map([
  ["queued", "queued"], ["pending", "queued"], ["accepted", "queued"],
  ["running", "running"], ["in_progress", "running"], ["started", "running"],
  ["succeeded", "succeeded"], ["success", "succeeded"], ["completed", "succeeded"], ["complete", "succeeded"], ["done", "succeeded"],
  ["failed", "failed"], ["failure", "failed"], ["error", "failed"], ["errored", "failed"],
  ["cancelled", "cancelled"], ["canceled", "cancelled"],
  ["timeout", "timeout"], ["timed_out", "timeout"],
]);

export function mapRunnerStatus(raw) {
  return STATUS_MAP.get(String(raw || "").trim().toLowerCase()) || "unknown";
}

export function classifyHttpStatus(httpStatus) {
  if (httpStatus >= 200 && httpStatus < 300) return { ok: true, retryable: false };
  if (httpStatus === 408 || httpStatus === 429 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) return { ok: false, retryable: true };
  return { ok: false, retryable: false };
}

/**
 * Create a runner client. Throws RunnerError("runner_not_configured") when
 * baseUrl/secret are missing — callers must surface that as unavailable,
 * never fall back to pretending the agent ran locally.
 * @param {{baseUrl?: string, secret?: string, fetchImpl?: Function, now?: () => Date, timeoutMs?: number}} [options]
 */
export function createExternalRunner({ baseUrl, secret, fetchImpl = fetch, now = () => new Date(), timeoutMs = 30000 } = {}) {
  const base = String(baseUrl || "").trim().replace(/\/+$/, "");
  const hasSecret = Boolean(String(secret || "").trim());
  if (!base || !hasSecret) {
    throw new RunnerError("External runner is not configured (JD_CODE_RUNNER_URL / JD_CODE_RUNNER_SECRET). No assignment was submitted.", { code: "runner_not_configured" });
  }
  let parsed;
  try { parsed = new URL(base); } catch { throw new RunnerError("External runner URL is invalid. No assignment was submitted.", { code: "runner_invalid_url" }); }
  const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !local) {
    throw new RunnerError("External runner URL must use https. No assignment was submitted.", { code: "runner_invalid_url" });
  }

  const safeId = (value, label) => {
    const id = String(value || "").trim();
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw new RunnerError(`${label} is invalid. No request was sent.`, { code: "runner_invalid_request" });
    return id;
  };

  async function request(path, { method = "GET", body = null, idempotencyKey = null } = {}) {
    const payload = body === null ? "" : JSON.stringify(body);
    const timestamp = now().toISOString();
    const signature = await hmacSha256Hex(secret, `${timestamp}.${method}.${path}.${payload}`);
    const headers = { "Content-Type": "application/json", "X-JD-Runner-Timestamp": timestamp, "X-JD-Runner-Signature": signature };
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, { method, headers, body: body === null ? undefined : payload, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new RunnerError("Runner could not be reached. The assignment may or may not have been accepted; retry with the same assignment id so the idempotency key makes it safe.", { code: "runner_network_error", retryable: true });
    }
    const verdict = classifyHttpStatus(response.status);
    const data = await response.json().catch(() => null);
    if (!verdict.ok) {
      throw new RunnerError(`Runner rejected the request (HTTP ${response.status}).`, { code: response.status === 401 || response.status === 403 ? "runner_auth_failed" : "runner_rejected", retryable: verdict.retryable, status: response.status });
    }
    return data && typeof data === "object" ? data : {};
  }

  return Object.freeze({
    baseUrl: base,
    /**
     * @param {{assignmentId: string, capabilityId: string, operation: string, objective: string, inputs?: Object, approvalRef?: string|null, effect?: string|null}} args
     */
    async submit({ assignmentId, capabilityId, operation, objective, inputs = {}, approvalRef = null, effect = null } = {}) {
      const aId = safeId(assignmentId, "Assignment id");
      const cId = safeId(capabilityId, "Capability id");
      const op = String(operation || "").trim();
      if (!/^[a-z][a-z0-9_]{1,63}$/.test(op)) throw new RunnerError("Operation is invalid. No request was sent.", { code: "runner_invalid_request" });
      const text = String(objective || "").trim();
      if (text.length < 4 || text.length > 4000) throw new RunnerError("Objective must be between 4 and 4000 characters. No request was sent.", { code: "runner_invalid_request" });
      const isWrite = effect === "write" || WRITE_OPERATIONS.has(op);
      if (isWrite && !String(approvalRef || "").trim()) {
        throw new RunnerError("Write operations require a human approval reference before submission. Nothing was sent to the runner.", { code: "approval_required" });
      }
      const idempotencyKey = await runnerIdempotencyKey(aId, cId, op);
      const data = await request("/assignments", {
        method: "POST", idempotencyKey,
        body: { assignment_id: aId, capability_id: cId, operation: op, objective: text, inputs: inputs && typeof inputs === "object" ? inputs : {}, approval_ref: approvalRef ? String(approvalRef).trim() : null, submitted_at: now().toISOString() },
      });
      const status = mapRunnerStatus(data.status);
      return { assignment_id: aId, capability_id: cId, operation: op, status, runner_status: String(data.status || ""), idempotency_key: idempotencyKey };
    },
    async poll(assignmentId) {
      const aId = safeId(assignmentId, "Assignment id");
      const data = await request(`/assignments/${encodeURIComponent(aId)}`);
      return { assignment_id: aId, status: mapRunnerStatus(data.status), runner_status: String(data.status || "") };
    },
    async cancel(assignmentId) {
      const aId = safeId(assignmentId, "Assignment id");
      let data;
      try {
        data = await request(`/assignments/${encodeURIComponent(aId)}/cancel`, { method: "POST", body: {} });
      } catch (error) {
        if (error instanceof RunnerError && (error.status === 404 || error.status === 405)) {
          throw new RunnerError("This runner does not support cancellation. The assignment was not cancelled by JD.", { code: "cancellation_unsupported" });
        }
        throw error;
      }
      const status = mapRunnerStatus(data.status);
      if (status !== "cancelled") {
        throw new RunnerError(`Runner has not confirmed cancellation (status: ${status}). Treat the assignment as still active until it reports cancelled.`, { code: "cancellation_unconfirmed" });
      }
      return { assignment_id: aId, status };
    },
    async result(assignmentId) {
      const aId = safeId(assignmentId, "Assignment id");
      const data = await request(`/assignments/${encodeURIComponent(aId)}/result`);
      const status = mapRunnerStatus(data.status);
      if (status !== "succeeded") {
        throw new RunnerError(`No completed result is available yet (status: ${status}). A report from the runner is required before completion can be claimed.`, { code: "result_not_ready" });
      }
      const artifacts = Array.isArray(data.artifacts) ? data.artifacts.slice(0, 20).map((a) => String(a?.ref || a || "").slice(0, 500)).filter(Boolean) : [];
      return { assignment_id: aId, status, summary: String(data.summary || "").slice(0, 4000), artifacts };
    },
  });
}

/**
 * Bounded retry wrapper. Retries only RunnerError failures marked retryable,
 * up to maxAttempts (hard cap 5). `sleep` is injectable for tests.
 */
export async function withRunnerRetry(fn, { maxAttempts = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const cap = Math.min(MAX_ATTEMPTS_CAP, Math.max(1, Math.round(Number(maxAttempts)) || 1));
  let lastError;
  for (let attempt = 1; attempt <= cap; attempt += 1) {
    try { return await fn(attempt); } catch (error) {
      lastError = error;
      const retryable = error instanceof RunnerError ? error.retryable : false;
      if (!retryable || attempt === cap) throw error;
      await sleep(Math.min(2000, 100 * 2 ** (attempt - 1)));
    }
  }
  throw lastError;
}

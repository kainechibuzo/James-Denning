import { isQueueMessage, retryDelaySeconds, safeWorkerId, isTerminalProviderRejection, isProviderRateLimit, isProviderOutOfCredit, NonRetryableExecutionEvidenceError, isNonRetryableExecutionEvidenceError } from "./jd-execution-worker-helpers.ts";

function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, received ${String(actual)}`);
}

Deno.test("accepts only version-one opaque job messages", () => {
  assertEquals(isQueueMessage({ message_id: 12, read_count: 1, message: { job_id: "job-1", schema_version: 1 } }), true, "valid queue message");
  assertEquals(isQueueMessage({ message_id: 12, message: { job_id: "job-1", schema_version: 2 } }), false, "unsupported schema version");
  assertEquals(isQueueMessage({ message_id: 0, message: { job_id: "job-1", schema_version: 1 } }), false, "invalid message id");
  assertEquals(isQueueMessage({ message_id: 12, message: { prompt: "private", schema_version: 1 } }), false, "prompt payload rejected");
});

Deno.test("worker identifiers are bounded and normalised", () => {
  assertEquals(safeWorkerId("worker/eu west"), "worker-eu-west", "worker id normalisation");
  assertEquals(safeWorkerId(""), "jd-edge-worker", "worker id fallback");
  assertEquals(safeWorkerId("x".repeat(150)).length, 120, "worker id length bound");
});

Deno.test("retry delay is exponential and bounded", () => {
  assertEquals(retryDelaySeconds(1), 5, "first retry delay");
  assertEquals(retryDelaySeconds(2), 10, "second retry delay");
  assertEquals(retryDelaySeconds(3), 20, "third retry delay");
  assertEquals(retryDelaySeconds(20), 300, "maximum retry delay");
});

Deno.test("execution evidence persistence failures are terminal and non-retryable", () => {
  const error = new NonRetryableExecutionEvidenceError("evidence write failed");
  assertEquals(isNonRetryableExecutionEvidenceError(error), true, "typed evidence failure recognised");
  assertEquals(isNonRetryableExecutionEvidenceError({ code: "JD_EXECUTION_EVIDENCE_PERSISTENCE_FAILED" }), true, "serialised evidence failure recognised");
  assertEquals(isNonRetryableExecutionEvidenceError(new Error("temporary network error")), false, "ordinary transient error remains retryable");
});

Deno.test("HTTP 429 uses bounded durable retry instead of terminal provider rejection", () => {
  const detail = "Model provider returned HTTP 429 after 3 attempt(s): upstream rate limited";
  assertEquals(isProviderRateLimit(detail), true, "429 is classified as rate limited");
  assertEquals(isTerminalProviderRejection(detail), false, "429 is not terminal");
});

Deno.test("permanent provider 4xx remains terminal", () => {
  const detail = "Model provider returned HTTP 400 after 1 attempt(s): malformed request";
  assertEquals(isProviderRateLimit(detail), false, "400 is not rate limited");
  assertEquals(isTerminalProviderRejection(detail), true, "400 is terminal");
});

Deno.test("HTTP 402 is terminal and read as JD's AI credit running out", () => {
  // The exact text OpenRouter returned on 12 December 2026 when the balance ran out.
  const detail = 'Model provider returned HTTP 402 after 1 attempt(s): {"error":{"message":"This request\'s maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size.","code":402,"metadata":{"reason":"weight_exceeds_budget"}}}';
  assertEquals(isProviderOutOfCredit(detail), true, "402 is out of credit");
  assertEquals(isTerminalProviderRejection(detail), true, "402 stays terminal: retrying cannot succeed until credit is added");
  assertEquals(isProviderRateLimit(detail), false, "402 is not rate limited");
  for (const other of [
    "Model provider returned HTTP 400 after 1 attempt(s): malformed request",
    "Model provider returned HTTP 429 after 3 attempt(s): upstream rate limited",
    "Model provider returned HTTP 4020 after 1 attempt(s): not a real status",
    "Model provider request failed after 3 attempts: 402 bytes received",
  ]) {
    assertEquals(isProviderOutOfCredit(other), false, `${other.slice(0, 40)} is not out of credit`);
  }
});

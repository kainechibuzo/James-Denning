export type QueueMessage = {
  message_id: number;
  read_count: number;
  message: { job_id?: string; schema_version?: number };
};

export function isQueueMessage(value: unknown): value is QueueMessage {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const message = item.message as Record<string, unknown> | undefined;
  return Number.isSafeInteger(item.message_id) && Number(item.message_id) > 0
    && !!message && typeof message.job_id === "string"
    && message.schema_version === 1;
}

export function safeWorkerId(value: string | undefined): string {
  const candidate = (value || "jd-edge-worker").trim();
  return candidate.replace(/[^a-zA-Z0-9._:-]/g, "-").slice(0, 120) || "jd-edge-worker";
}

export function retryDelaySeconds(attempt: number): number {
  return Math.min(300, Math.max(5, 5 * (2 ** Math.max(0, attempt - 1))));
}


/** A side effect may have happened, but its durable evidence could not be saved. */
export class NonRetryableExecutionEvidenceError extends Error {
  readonly code = "JD_EXECUTION_EVIDENCE_PERSISTENCE_FAILED";

  constructor(message = "Execution evidence could not be persisted") {
    super(message);
    this.name = "NonRetryableExecutionEvidenceError";
  }
}

export function isNonRetryableExecutionEvidenceError(error: unknown): boolean {
  return error instanceof NonRetryableExecutionEvidenceError
    || (!!error && typeof error === "object"
      && (error as Record<string, unknown>).code === "JD_EXECUTION_EVIDENCE_PERSISTENCE_FAILED");
}

/** HTTP 429 is temporary provider backpressure and must use the bounded durable job retry path. */
export function isTerminalProviderRejection(detail: string): boolean {
  return /Model provider returned HTTP 4\d\d/.test(detail) && !/Model provider returned HTTP 429/.test(detail);
}

export function isProviderRateLimit(detail: string): boolean {
  return /Model provider returned HTTP 429/.test(detail);
}

/**
 * HTTP 402: JD's AI account has run out of credit (OpenRouter: "This request's
 * maximum cost exceeds your available credits"). Terminal like any other 4xx,
 * because retrying cannot succeed until credit is added, but people are told
 * the real reason instead of being sent to check the model settings.
 */
export function isProviderOutOfCredit(detail: string): boolean {
  return /Model provider returned HTTP 402\b/.test(detail);
}

// Edge function calls that always settle (December 2026).
//
// supabase.functions.invoke has no deadline of its own. A request that stalls
// (a weak mobile connection, or a phone waking up while its session is being
// refreshed) never resolves, so a list waiting on it said "Loading chats…"
// for good, with no error and no way to retry. These helpers settle within
// their deadline either way: with the function's own { data, error }, or with
// an error marked `timedOut` once the stalled request has been aborted.

// Mutable so tests can shorten the waits.
export const edgeInvokeTiming = { timeoutMs: 15000, retryDelayMs: 1500 };

export function invokeWithin(client, name, body, { timeoutMs = edgeInvokeTiming.timeoutMs } = {}) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller?.abort();
      resolve({ data: null, error: { name: "TimeoutError", message: "The request took too long to answer.", timedOut: true } });
    }, timeoutMs);
  });
  // The deadline also covers a call that never reaches the network (the
  // session lookup before it can wait too), and a call that throws.
  const call = new Promise((resolve) => {
    resolve(client.functions.invoke(name, { body, ...(controller ? { signal: controller.signal } : {}) }));
  }).catch((error) => ({ data: null, error }));
  return Promise.race([call, deadline]).finally(() => clearTimeout(timer));
}

// Worth one quiet retry: the deadline passed, the connection dropped, or the
// server had a bad moment (5xx, 429). Any other refusal is shown at once.
export function isTransientInvokeError(error) {
  if (!error) return false;
  if (error.timedOut || error.name === "FunctionsFetchError" || error.name === "FunctionsRelayError") return true;
  const status = Number(error.context?.status ?? error.status);
  return status >= 500 || status === 429;
}

// A read that is safe to repeat, with one quiet retry after a transient failure.
export async function invokeWithRetry(client, name, body, { timeoutMs, retryDelayMs = edgeInvokeTiming.retryDelayMs } = {}) {
  const first = await invokeWithin(client, name, body, { timeoutMs });
  if (!first.error || !isTransientInvokeError(first.error)) return first;
  await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  return invokeWithin(client, name, body, { timeoutMs });
}

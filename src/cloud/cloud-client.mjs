// Calls to JD Cloud and JD Connect from the app (December 2026): each call
// settles within its deadline and fails with the server's own plain-language
// reason, so screens can show what happened and what to do next.
import { supabase } from "../supabaseClient.js";
import { invokeWithin } from "../lib/edge-invoke.mjs";

export class JdCallError extends Error {
  constructor(message, code = "failed", detail = null) {
    super(message);
    this.name = "JdCallError";
    this.code = code;
    this.detail = detail;
  }
}

async function call(functionName, body, { timeoutMs, fallback } = {}) {
  const { data, error } = await invokeWithin(supabase, functionName, body, timeoutMs ? { timeoutMs } : undefined);
  if (!error && data && typeof data === "object" && !data.error) return data;
  let detail = data && typeof data === "object" ? data : null;
  if (error && !error.timedOut) {
    try {
      const parsed = await error.context?.json?.();
      if (parsed && typeof parsed === "object") detail = parsed;
    } catch { /* keep the general message */ }
  }
  if (error?.timedOut) throw new JdCallError("JD is taking too long to answer. Check your connection, then try again.", "timeout");
  const message = typeof detail?.error === "string" && detail.error.trim() ? detail.error.trim() : fallback;
  throw new JdCallError(message, typeof detail?.code === "string" ? detail.code : "failed", detail);
}

/** A jd-automation action (cloud.*, outreach.*, businesses.*). */
export function callJd(body, options = {}) {
  return call("jd-automation", body, { fallback: "JD Cloud is unavailable right now. Try again.", ...options });
}

/** A JD Connect action (approvals.resolve). */
export function callConnect(body, options = {}) {
  return call("jd-connect", body, { fallback: "Your email connection didn't answer. Nothing was sent.", ...options });
}

import {
  SITE_BUILD_MAX_HTML_CHARS, SITE_BUILD_MAX_LOG_CHARS, validateNodeRuntimeProject,
  validateReactViteProject,
} from "../supabase/functions/_shared/jd-site-build-contract.mjs";
import { validSiteBuildRequestId, verifySiteBuildRequest } from "../supabase/functions/_shared/jd-site-build-protocol.mjs";

const BODY_MAX_BYTES = 1900000;
const REQUEST_WINDOW_SECONDS = 90;

function reply(status, body) {
  return { status, body };
}

export function createSiteBuildHandler({
  secret, runBuild, runRuntime, activateRuntime, abortRuntime, deactivateRuntime,
  now = Date.now, maxConcurrent = 2, logError = () => {},
}) {
  const seen = new Map();
  let active = 0;

  return async function handle({ method, pathname, headers = {}, body = "" }) {
    if (method === "GET" && pathname === "/healthz") return reply(200, { ok: true });
    const buildPath = pathname === "/v1/build";
    const runtimeAction = ({
      "/v1/runtime/preview": "preview",
      "/v1/runtime/prepare": "prepare",
      "/v1/runtime/activate": "activate",
      "/v1/runtime/abort": "abort",
      "/v1/runtime/deactivate": "deactivate",
    })[pathname];
    if (method !== "POST" || (!buildPath && !runtimeAction)) return reply(404, { ok: false, error: "not_found" });
    if (new TextEncoder().encode(body).length > BODY_MAX_BYTES) return reply(413, { ok: false, error: "request_too_large" });

    const timestamp = String(headers["x-jd-site-build-timestamp"] || "");
    const requestId = String(headers["x-jd-site-build-request-id"] || "");
    const signature = String(headers["x-jd-site-build-signature"] || "");
    const currentTime = now();
    for (const [id, expiresAt] of seen) if (expiresAt <= currentTime) seen.delete(id);

    if (!validSiteBuildRequestId(requestId) || seen.has(requestId)) return reply(409, { ok: false, error: "request_replayed" });
    const timestampSeconds = Number(timestamp);
    if (!Number.isInteger(timestampSeconds) || Math.abs(Math.floor(currentTime / 1000) - timestampSeconds) > REQUEST_WINDOW_SECONDS) {
      return reply(401, { ok: false, error: "request_expired" });
    }
    let verified = false;
    try {
      verified = await verifySiteBuildRequest(secret, timestamp, requestId, body, signature, currentTime, pathname);
    } catch {
      verified = false;
    }
    if (!verified) return reply(401, { ok: false, error: "invalid_signature" });
    seen.set(requestId, currentTime + REQUEST_WINDOW_SECONDS * 1000);

    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return reply(400, { ok: false, error: "invalid_json" });
    }
    if (["activate", "abort", "deactivate"].includes(runtimeAction)) {
      const callback = runtimeAction === "activate" ? activateRuntime : runtimeAction === "abort" ? abortRuntime : deactivateRuntime;
      if (typeof callback !== "function") return reply(503, { ok: false, error: "runtime_unavailable" });
      try {
        const result = await callback({ runtimeId: payload?.runtimeId, siteId: payload?.siteId, slug: payload?.slug });
        return reply(200, { ok: true, ...(result || {}) });
      } catch (error) {
        logError(requestId, error);
        return reply(503, { ok: false, error: "runtime_operation_failed" });
      }
    }

    if (active >= maxConcurrent) return reply(429, { ok: false, error: "build_capacity_reached" });
    const checked = buildPath
      ? validateReactViteProject(payload?.files)
      : validateNodeRuntimeProject(payload?.files);
    if (checked.error) return reply(422, { ok: false, status: "failed", error: checked.error, logs: "" });
    if (!buildPath && payload?.profile && payload.profile !== checked.profile) {
      return reply(422, { ok: false, status: "failed", error: "The requested app profile does not match its project files.", logs: "" });
    }

    active += 1;
    try {
      if (!buildPath) {
        if (typeof runRuntime !== "function") return reply(503, { ok: false, error: "runtime_unavailable" });
        const preview = runtimeAction === "preview";
        let result;
        try {
          result = await runRuntime({
            files: checked.files,
            profile: checked.profile,
            siteId: String(payload?.siteId || ""),
            slug: String(payload?.slug || ""),
            endpoint: String(payload?.endpoint || ""),
            appConfig: payload?.appConfig && typeof payload.appConfig === "object" ? payload.appConfig : null,
            preview,
          });
        } catch (error) {
          logError(requestId, error);
          const message = error instanceof Error ? error.message.slice(0, 500) : "The Node application could not start.";
          const status = message.includes("wildcard domain is not configured") || message.includes("Linux Docker host") ? 503 : 422;
          return reply(status, { ok: false, status: "failed", error: message, logs: "" });
        }
        return reply(200, {
          ok: true,
          status: "completed",
          ...(preview ? { previewUrl: result.runtimeUrl } : { runtimeId: result.id, runtimeUrl: result.runtimeUrl }),
          logs: "",
        });
      }

      const result = await runBuild(checked.files);
      const logs = typeof result?.logs === "string" ? result.logs.slice(0, SITE_BUILD_MAX_LOG_CHARS) : "";
      if (result?.ok !== true) {
        return reply(422, {
          ok: false,
          status: "failed",
          error: String(result?.error || "The React project did not build.").slice(0, 500),
          logs,
        });
      }
      const html = typeof result.html === "string" ? result.html : "";
      if (html.length > SITE_BUILD_MAX_HTML_CHARS || !/<html\b/i.test(html) || !/<\/html\s*>/i.test(html)) {
        return reply(503, { ok: false, error: "The build worker did not produce a usable page." });
      }
      return reply(200, { ok: true, status: "completed", html, logs });
    } catch (error) {
      logError(requestId, error);
      return reply(503, { ok: false, error: "The isolated build could not be completed." });
    } finally {
      active -= 1;
    }
  };
}

import {
  detectSiteProjectProfile, isReactViteProject, SITE_BUILD_MAX_HTML_CHARS,
  SITE_BUILD_MAX_LOG_CHARS, validateNodeRuntimeProject, validateReactViteProject,
} from "./jd-site-build-contract.mjs";
import { signSiteBuildRequest } from "./jd-site-build-protocol.mjs";

const BUILD_TIMEOUT_MS = 110000;

export { isReactViteProject };

async function signedWorkerRequest(pathname, payload, {
  workerUrl,
  workerSecret,
  fetcher = fetch,
  requestId = crypto.randomUUID(),
  now = Date.now(),
  timeout = BUILD_TIMEOUT_MS,
} = {}) {
  let endpoint;
  try {
    endpoint = new URL(String(workerUrl || ""));
  } catch {
    return { ok: false, kind: "unavailable", error: "The isolated site build worker is not configured." };
  }
  const localHttp = ["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname);
  if ((endpoint.protocol !== "https:" && !(localHttp && endpoint.protocol === "http:")) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    return { ok: false, kind: "unavailable", error: "The isolated site build worker URL is not valid." };
  }
  if (typeof workerSecret !== "string" || new TextEncoder().encode(workerSecret).length < 32) {
    return { ok: false, kind: "unavailable", error: "The isolated site build worker is not configured." };
  }

  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(now / 1000));
  let signature;
  try {
    signature = await signSiteBuildRequest(workerSecret, timestamp, requestId, body, pathname);
  } catch {
    return { ok: false, kind: "unavailable", error: "Could not authenticate the isolated site build request." };
  }

  let response;
  try {
    response = await fetcher(new URL(pathname, endpoint), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-JD-Site-Build-Timestamp": timestamp,
        "X-JD-Site-Build-Request-Id": requestId,
        "X-JD-Site-Build-Signature": signature,
      },
      body,
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    return { ok: false, kind: "unavailable", error: "The isolated site build worker could not be reached." };
  }

  let result;
  try {
    result = await response.json();
  } catch {
    return { ok: false, kind: "unavailable", error: "The isolated site worker returned an invalid response." };
  }
  return { ok: true, response, result };
}

export async function requestReactSiteBuild(files, options = {}) {
  const checked = validateReactViteProject(files);
  if (checked.error) return { ok: false, kind: "invalid", error: checked.error };
  const request = await signedWorkerRequest("/v1/build", { files: checked.files }, options);
  if (!request.ok) return request;
  const { response, result } = request;
  const logs = typeof result?.logs === "string" ? result.logs.slice(0, SITE_BUILD_MAX_LOG_CHARS) : "";
  if (response.status === 422 && result?.status === "failed") {
    return { ok: false, kind: "build_failed", error: String(result.error || "The React project did not build.").slice(0, 500), logs };
  }
  const html = typeof result?.html === "string" ? result.html : "";
  if (!response.ok || result?.ok !== true || result?.status !== "completed" || html.length > SITE_BUILD_MAX_HTML_CHARS || !/<html\b/i.test(html) || !/<\/html\s*>/i.test(html)) {
    return { ok: false, kind: "unavailable", error: "The isolated site build worker did not return a usable build." };
  }
  return { ok: true, html, logs };
}

export async function requestNodeSiteRuntime(files, {
  action = "preview",
  siteId = "",
  slug = "",
  endpoint = "",
  appConfig = null,
  ...workerOptions
} = {}) {
  const checked = validateNodeRuntimeProject(files);
  if (checked.error) return { ok: false, kind: "invalid", error: checked.error };
  if (action !== "preview" && action !== "prepare") return { ok: false, kind: "invalid", error: "Choose preview or prepare for a Node app runtime." };
  if (action === "prepare" && (!siteId || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug))) {
    return { ok: false, kind: "invalid", error: "Save the Node app before preparing it for publishing." };
  }
  const pathname = action === "preview" ? "/v1/runtime/preview" : "/v1/runtime/prepare";
  const request = await signedWorkerRequest(pathname, {
    files: checked.files,
    profile: checked.profile,
    siteId,
    slug,
    endpoint,
    appConfig,
  }, { ...workerOptions, timeout: 190000 });
  if (!request.ok) return request;
  const { response, result } = request;
  const logs = typeof result?.logs === "string" ? result.logs.slice(0, SITE_BUILD_MAX_LOG_CHARS) : "";
  if (response.status === 422 && result?.status === "failed") {
    return { ok: false, kind: "build_failed", error: String(result.error || "The Node app did not start.").slice(0, 500), logs };
  }
  const runtimeUrl = action === "preview" ? result?.previewUrl : result?.runtimeUrl;
  if (!response.ok || result?.ok !== true || result?.status !== "completed" || typeof runtimeUrl !== "string") {
    return { ok: false, kind: "unavailable", error: "The isolated Node runtime did not return a usable URL." };
  }
  return {
    ok: true,
    runtimeId: typeof result.runtimeId === "string" ? result.runtimeId : "",
    runtimeUrl,
    profile: detectSiteProjectProfile(checked.files),
    logs,
  };
}

async function requestRuntimeOperation(pathname, payload, options) {
  const request = await signedWorkerRequest(pathname, payload, options);
  if (!request.ok) return request;
  if (!request.response.ok || request.result?.ok !== true) return { ok: false, kind: "unavailable", error: "The isolated Node runtime could not complete the request." };
  return { ok: true, ...request.result };
}

export function activateNodeSiteRuntime(input, options = {}) {
  return requestRuntimeOperation("/v1/runtime/activate", input, options);
}

export function abortNodeSiteRuntime(input, options = {}) {
  return requestRuntimeOperation("/v1/runtime/abort", input, options);
}

export function deactivateNodeSiteRuntime(input, options = {}) {
  return requestRuntimeOperation("/v1/runtime/deactivate", input, options);
}

import {
  detectSiteProjectProfile, isReactViteProject, SITE_BUILD_MAX_HTML_CHARS,
  SITE_BUILD_MAX_LOG_CHARS, validateNodeRuntimeProject, validateReactViteProject,
} from "./jd-site-build-contract.mjs";

const GITHUB_API = "https://api.github.com";

export { isReactViteProject };

async function githubDispatch({ owner, repo, token, callbackUrl, callbackSecret, siteId, files }) {
  const filesJson = JSON.stringify(files);
  let binary = "";
  for (let i = 0; i < filesJson.length; i += 1) binary += String.fromCharCode(filesJson.charCodeAt(i));
  const payload = {
    files: btoa(binary),
    siteId,
    callbackUrl,
    callbackSecret,
  };
  const body = JSON.stringify(payload);
  let response;
  try {
    response = await fetch(`${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/dispatches`, {
      method: "POST",
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ event_type: "jd-site-build", client_payload: payload }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    return { ok: false, kind: "unavailable", error: "GitHub Actions could not be reached." };
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    return { ok: false, kind: "unavailable", error: `GitHub dispatch failed (HTTP ${response.status})${text ? `: ${text.slice(0, 200)}` : ""}` };
  }
  return { ok: true };
}

export async function requestReactSiteBuild(files, options = {}) {
  const checked = validateReactViteProject(files);
  if (checked.error) return { ok: false, kind: "invalid", error: checked.error };

  const token = Deno.env.get("JD_GITHUB_TOKEN");
  const owner = Deno.env.get("JD_GITHUB_OWNER");
  const repo = Deno.env.get("JD_GITHUB_REPO");
  const callbackUrl = Deno.env.get("JD_SITE_BUILD_CALLBACK_URL");
  const callbackSecret = Deno.env.get("JD_BUILD_CALLBACK_SECRET");
  const siteId = options.siteId || "";

  if (typeof token !== "string" || !owner || !repo || !callbackUrl || !callbackSecret) {
    return { ok: false, kind: "unavailable", error: "The GitHub Actions build is not configured. Set JD_GITHUB_TOKEN, JD_GITHUB_OWNER, JD_GITHUB_REPO, JD_SITE_BUILD_CALLBACK_URL and JD_BUILD_CALLBACK_SECRET." };
  }

  const dispatched = await githubDispatch({ owner, repo, token, callbackUrl, callbackSecret, siteId, files: checked.files });
  if (!dispatched.ok) return dispatched;

  return { ok: true, kind: "pending", buildId: siteId };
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

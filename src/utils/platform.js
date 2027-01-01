/**
 * Platform utilities — Capacitor detection, file sharing, script loading,
 * safe async wrappers.  No React or theme dependencies.
 */

/** Returns true when running inside the Capacitor Android/iOS native app. */
export const isNative = () => !!(window.Capacitor?.isNativePlatform?.());

/**
 * Download a file on web, or invoke the native share sheet on mobile.
 * @param {string}       filename  e.g. "report.csv"
 * @param {string|Blob}  content
 * @param {string}       mimeType  e.g. "text/csv"
 */
export async function shareOrDownload(filename, content, mimeType = "text/plain") {
  if (isNative()) {
    try {
      const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    } catch (e) {
      if (e.name === "AbortError") return; // user cancelled
      console.warn("[JD] share failed, falling back to download", e);
    }
  }
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
}

/** Dynamically load a remote script once (idempotent). */
export function loadScript(src) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(src); } catch { reject(new Error("Invalid script URL")); return; }
    if (parsed.protocol !== "https:" || parsed.hostname !== "cdnjs.cloudflare.com" || !parsed.pathname.startsWith("/ajax/libs/")) {
      reject(new Error("External script host is not approved"));
      return;
    }
    if (document.querySelector(`script[src="${parsed.href}"]`)) { resolve(); return; }
    const s = document.createElement("script");
    s.src = parsed.href;
    s.crossOrigin = "anonymous";
    s.referrerPolicy = "no-referrer";
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

/**
 * Safe async wrapper — always returns { data, error } shape.
 * Prevents uncaught promise rejections from propagating.
 */
export async function safe(fn) {
  try {
    const result = await fn();
    if (result && typeof result === "object" && "error" in result) return result;
    return { data: result, error: null };
  } catch (err) {
    console.warn("[JD safe]", err?.message || err);
    return { data: null, error: err };
  }
}

/**
 * Retry a Supabase query once on network failure.
 * Returns { data, error } — same shape as `safe()`.
 */
export async function safeRetry(fn, retries = 1) {
  let last;
  for (let i = 0; i <= retries; i++) {
    last = await safe(fn);
    if (!last.error) return last;
    if (i < retries) await new Promise(r => setTimeout(r, 800));
  }
  return last;
}

/** Auto-incrementing unique ID (for React list keys, etc.) */
let _id = 1000;
export const uid = () => ++_id;

/**
 * Generate a cryptographically secure opaque single-device session token.
 * Fail closed rather than falling back to Math.random() on unsupported runtimes.
 */
export const genSessionToken = () => {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure session token generation is unavailable in this browser");
  }
  return globalThis.crypto.randomUUID();
};

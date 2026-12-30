const encoder = new TextEncoder();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}

function fromHex(value) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function requestKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export function validSiteBuildRequestId(value) {
  return UUID_RE.test(String(value || ""));
}

export async function signSiteBuildRequest(secret, timestamp, requestId, body, pathname = "/v1/build") {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(body));
  const canonical = `${timestamp}\n${requestId}\n${pathname}\n${hex(digest)}`;
  const signature = await crypto.subtle.sign("HMAC", await requestKey(secret), encoder.encode(canonical));
  return hex(signature);
}

export async function verifySiteBuildRequest(secret, timestamp, requestId, body, signature, now = Date.now(), pathname = "/v1/build") {
  if (typeof secret !== "string" || new TextEncoder().encode(secret).length < 32) return false;
  if (!validSiteBuildRequestId(requestId)) return false;
  const seconds = Number(timestamp);
  if (!Number.isInteger(seconds) || Math.abs(Math.floor(now / 1000) - seconds) > 90) return false;
  const bytes = fromHex(String(signature || ""));
  if (!bytes) return false;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(body));
  const canonical = `${timestamp}\n${requestId}\n${pathname}\n${hex(digest)}`;
  return crypto.subtle.verify("HMAC", await requestKey(secret), bytes, encoder.encode(canonical));
}

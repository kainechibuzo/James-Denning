// Password and session helpers for customer accounts on published JD apps.
// Only the jd-site Edge Function (service role) reads the tables these helpers
// protect. Passwords use salted PBKDF2-SHA256; sessions store only a SHA-256
// hash of the random bearer token handed to the app.
const PASSWORD_PREFIX = "pbkdf2_sha256";
const PASSWORD_ITERATIONS = 120000;

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  const pairs = String(hex).match(/.{2}/g) || [];
  return new Uint8Array(pairs.map((pair) => parseInt(pair, 16)));
}

async function derivePassword(password, saltHex, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(password)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations },
    key,
    256,
  );
  return toHex(bits);
}

export async function hashAppPassword(password) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derivePassword(password, salt, PASSWORD_ITERATIONS);
  return `${PASSWORD_PREFIX}$${PASSWORD_ITERATIONS}$${salt}$${hash}`;
}

export async function verifyAppPassword(password, stored) {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== PASSWORD_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000) return false;
  if (!/^[0-9a-f]{32}$/.test(parts[2]) || !/^[0-9a-f]{64}$/.test(parts[3])) return false;
  const candidate = fromHex(await derivePassword(password, parts[2], iterations));
  const expected = fromHex(parts[3]);
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i += 1) diff |= candidate[i] ^ expected[i];
  return diff === 0;
}

export function createAppSessionToken() {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashAppSessionToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(token || "")));
  return toHex(digest);
}

export function normaliseAppEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (email.length < 6 || email.length > 254) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

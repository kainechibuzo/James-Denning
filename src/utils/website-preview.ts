/** Generate a cryptographically random base64url nonce for CSP script authorization. */
export function generateNonce(): string {
  const array = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(array);
  } else {
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 256);
  }
  return btoa(String.fromCharCode(...array)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Build a nonce-based CSP string for a preview iframe. */
export function makePreviewCSP(nonce: string): string {
  return `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
}

/** Build a CSP meta tag with a nonce for a preview iframe. */
export function makePreviewCSPMeta(nonce: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${makePreviewCSP(nonce)}">`;
}

/** Backward-compatible constant (uses 'unsafe-inline' for non-nonce contexts). */
export const PREVIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
export const PREVIEW_CSP_META = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;

/** Add a nonce attribute to every inline <script> tag in an HTML string. */
export function addNonceToScripts(html: string, nonce: string): string {
  return html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (tag, attrs, content) => {
      if (attrs.includes("nonce=")) return tag;
      const trimmed = attrs.trim();
      const suffix = trimmed ? ` ${trimmed}` : "";
      return `<script nonce="${nonce}"${suffix}>${content}</script>`;
    }
  );
}
const MODEL_CONTROL_TOKEN_BODY = String.raw`<\|[^<>\n]{0,120}\|>|<\/?(?:tool_call|tool_calls|tool_call_begin|tool_call_end|tool_response|thinking|analysis|h:analysis)\b(?:\s[^<>]{0,120})?>?`;
const MODEL_CONTROL_TOKEN = new RegExp(MODEL_CONTROL_TOKEN_BODY, "gi");
const MODEL_CONTROL_TOKEN_TEST = new RegExp(MODEL_CONTROL_TOKEN_BODY, "i");

/** Raw model chat-template markers must never be shown to users. */
export function hasModelControlTokens(value: string): boolean {
  return MODEL_CONTROL_TOKEN_TEST.test(String(value ?? ""));
}

export function stripModelControlTokens(value: string): string {
  return String(value ?? "").replace(MODEL_CONTROL_TOKEN, "");
}

/** Keep edited previews isolated even when the user removes the generated CSP meta tag. */
export function hardenWebsitePreviewHtml(html: string): string {
  const source = typeof html === "string" ? html : "";
  const meta = PREVIEW_CSP_META;
  if (/<head\b[^>]*>/i.test(source)) {
    return source.replace(/<head\b[^>]*>/i, (head) => `${head}${meta}`);
  }
  if (/<html\b[^>]*>/i.test(source)) {
    return source.replace(/<html\b[^>]*>/i, (tag) => `${tag}<head>${meta}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${meta}</head><body>${source}</body></html>`;
}

/** Ensure preview HTML is a complete document with our CSP meta first in <head>. */
export function ensurePreviewDocument(html: string, nonce?: string): string {
  let source = typeof html === "string" ? html.trim() : "";
  if (!/<html\b/i.test(source)) {
    source = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${source}</body></html>`;
  }
  source = source.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, "");
  const cspMeta = nonce ? makePreviewCSPMeta(nonce) : PREVIEW_CSP_META;
  source = source.replace(/<head\b[^>]*>/i, (head) => `${head}${cspMeta}`);
  // Add nonce to every inline script so it can execute under a nonce-based CSP.
  if (nonce) source = addNonceToScripts(source, nonce);
  return source;
}

/** Build the document used by the editable preview: CSP meta first, fonts, optional bridge. */
export function buildEditorPreviewDocument(html: string, options: { edit: boolean; bridge: string; fontLink: string; nonce?: string }): string {
  const { nonce } = options;
  let source = ensurePreviewDocument(html, nonce);
  if (!/<head\b/i.test(source)) {
    source = source.replace(/<html\b[^>]*>/i, (tag) => `${tag}<head>${nonce ? makePreviewCSPMeta(nonce) : PREVIEW_CSP_META}${options.fontLink}</head>`);
  } else if (!/fonts\.googleapis\.com/i.test(source)) {
    source = source.replace(/<head\b[^>]*>/i, (head) => `${head}${options.fontLink}`);
  }
  if (options.edit) {
    const bridge = nonce
      ? `<script data-editor-ui="true" nonce="${nonce}">${options.bridge}</script>`
      : `<script data-editor-ui="true">${options.bridge}</script>`;
    if (/<\/body>/i.test(source)) source = source.replace(/<\/body>/i, `${bridge}</body>`);
    else source = `${source}${bridge}`;
  }
  return source;
}

export function websiteDownloadName(title: string): string {
  const slug = String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "website"}.html`;
}

/** Starter code shown in the always-available code editor before JD makes a site. */
export const STARTER_WEBSITE: { title: string; html: string } = {
  title: "My Website",
  html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Website</title>
  <style>
    :root { --ink: #1b1a17; --paper: #f4efe6; --accent: #b4491e; --muted: #6f6a61; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Instrument Sans", ui-sans-serif, system-ui, sans-serif; color: var(--ink); background: var(--paper); line-height: 1.6; }
    .wrap { width: min(1080px, calc(100% - 40px)); margin: 0 auto; }
    header { padding: 28px 0; display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid rgba(27, 26, 23, .12); }
    .mark { font-family: "DM Serif Display", Georgia, serif; font-size: 24px; }
    .tag { font-size: 13px; color: var(--muted); }
    .hero { padding: 96px 0 64px; display: grid; gap: 24px; grid-template-columns: minmax(0, 1.2fr) minmax(0, .8fr); align-items: end; }
    h1 { margin: 0; font-family: "DM Serif Display", Georgia, serif; font-weight: 400; font-size: clamp(40px, 6vw, 76px); line-height: .98; letter-spacing: -0.02em; }
    .lead { margin: 0; font-size: 19px; max-width: 46ch; color: var(--muted); }
    .note { border-left: 2px solid var(--accent); padding: 4px 0 4px 16px; font-size: 14px; color: var(--ink); }
    .foot { padding: 32px 0; font-size: 13px; color: var(--muted); }
    @media (max-width: 760px) { .hero { grid-template-columns: 1fr; padding: 64px 0 40px; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <span class="mark">My Website</span>
      <span class="tag">A start page, ready to make yours</span>
    </header>
    <main class="hero">
      <h1>Say what you sell in one clear line.</h1>
      <div>
        <p class="lead">Tell the visitor who this is for and why it helps. Ask JD in chat to build the full site for your business.</p>
        <p class="note">Double-click the headline to edit it, or select any element to change its style.</p>
      </div>
    </main>
    <p class="foot">Replace this text with your real offer and the way customers reach you.</p>
  </div>
</body>
</html>`,
};

export type WebsiteDraft = { title: string; html: string };

const DRAFT_KEY = "jd.websiteEditor.draft.v1";
/** The last code edited in the side editor, kept per browser. */
export const LATEST_WEBSITE_EVENT = "jd-latest-website";

export function loadLatestWebsite(): WebsiteDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as WebsiteDraft;
    if (typeof value?.html === "string" && value.html.length >= 100 && typeof value?.title === "string"
      && !hasModelControlTokens(value.title) && !hasModelControlTokens(value.html)) return value;
  } catch { /* storage blocked or corrupt */ }
  return null;
}

export function saveLatestWebsite(draft: WebsiteDraft) {
  if (hasModelControlTokens(draft.title) || hasModelControlTokens(draft.html)) return;
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ title: draft.title.slice(0, 100), html: draft.html.slice(0, 32000) })); } catch { /* storage blocked */ }
  window.dispatchEvent(new CustomEvent(LATEST_WEBSITE_EVENT));
}

/** Chat text for display: JD must never show raw HTML code in chat. */
export function hideRawHtml(text: string): string {
  const source = stripModelControlTokens(String(text ?? ""));
  const cleaned = source
    .replace(/```(?:html|htm)?\s*\n(?=[\s\S]*?(?:<!doctype\s+html|<html[\s>]))[\s\S]*?```/gi, "\n\n")
    .replace(/<!doctype\s+html[\s\S]*?<\/html>/gi, "\n\n")
    .replace(/<html[\s>][\s\S]*?<\/html>/gi, "\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (cleaned === source.trim()) return source;
  return cleaned || "The website is shown in the live preview.";
}

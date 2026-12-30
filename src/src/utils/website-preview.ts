const PREVIEW_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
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
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  if (/<head\b[^>]*>/i.test(source)) {
    return source.replace(/<head\b[^>]*>/i, (head) => `${head}${meta}`);
  }
  if (/<html\b[^>]*>/i.test(source)) {
    return source.replace(/<html\b[^>]*>/i, (tag) => `${tag}<head>${meta}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${meta}</head><body>${source}</body></html>`;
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
    body { font-family: system-ui, sans-serif; margin: 0; color: #17191c; background: #f7f5f0; }
    header { padding: 56px 24px; text-align: center; background: #101214; color: #fff; }
    h1 { margin: 0 0 12px; font-size: 40px; }
    p { margin: 0 auto; max-width: 560px; line-height: 1.6; }
    main { max-width: 880px; margin: 32px auto; padding: 0 24px; display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    section { background: #fff; border: 1px solid #e5e0d6; border-radius: 14px; padding: 20px; }
    h2 { margin: 0 0 8px; font-size: 18px; }
  </style>
</head>
<body>
  <header>
    <h1>My Website</h1>
    <p>Describe what you sell and who you help. Ask JD to change this code, or edit it here.</p>
  </header>
  <main>
    <section><h2>What we do</h2><p>One clear sentence about your offer.</p></section>
    <section><h2>Why choose us</h2><p>One reason a customer should trust you.</p></section>
    <section><h2>Contact</h2><p>Add your phone, email or WhatsApp.</p></section>
  </main>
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

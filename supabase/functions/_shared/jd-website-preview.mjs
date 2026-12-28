export const WEBSITE_PREVIEW_HTML_LIMIT = 32000;

const WEBSITE_TARGET = "(?:website|web\\s*site|site|landing\\s+page|home\\s?page|web\\s+app|front[- ]?end)";
const WEBSITE_CREATE_REQUEST = new RegExp(
  `\\b(?:make|build|create|design|generate|develop|code|write|need|want)\\b[^.?!\\n]{0,100}\\b${WEBSITE_TARGET}\\b`,
  "i",
);
const WEBSITE_HOW_TO_REQUEST = /^\s*(?:how\s+(?:do|can|should)\s+i|how\s+to|steps?\s+to|explain\s+how|teach\s+me\s+how|i\s+(?:want|need)\s+to\s+(?:know|learn)\s+how)\b/i;

export function websiteTurnGuidance(message, { canPreview = true, editing = false } = {}) {
  const text = String(message || "").trim();
  if (!canPreview || !text || text.startsWith("[")) return null;
  if (editing) return {
    kind: "website",
    force: "create_website_preview",
    instruction: "Current turn specialist triage: DIRECT JD HANDLING (website editor update). WEBSITE EDITOR UPDATE. The user supplied the current website HTML in the JD WEBSITE EDITOR block. Apply only the requested change, preserve the rest of the markup, styles, text and structure, and return the complete updated HTML document with create_website_preview using the same title. Do not ask questions.",
  };
  if (WEBSITE_HOW_TO_REQUEST.test(text) || !WEBSITE_CREATE_REQUEST.test(text)) return null;
  return {
    kind: "website",
    force: "create_website_preview",
    instruction: "Current turn specialist triage: DIRECT JD HANDLING (website preview, no specialist). WEBSITE PREVIEW. Use the product or brand described in the current conversation, including a recommendation already made. Create a polished, responsive, self-contained HTML/CSS frontend preview with create_website_preview now. If the request lacks product details, make reasonable assumptions and label them; do not invent customer testimonials, performance statistics, guarantees, or real integrations. The preview is not published, has no backend, and must not claim to be live. Do not ask questions.",
  };
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

const allowedDataImage = (value) => /^data:image\/(?:png|gif|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(value);

export function createWebsitePreview({ title, html } = {}) {
  const cleanTitle = typeof title === "string" ? title.trim().replace(/\s+/g, " ").slice(0, 100) : "";
  const source = typeof html === "string" ? html.trim() : "";
  if (cleanTitle.length < 2) return { error: "Give the website preview a title." };
  if (source.length < 100) return { error: "Give the website preview a complete HTML frontend." };
  if (source.length > WEBSITE_PREVIEW_HTML_LIMIT) return { error: `Keep the website preview under ${WEBSITE_PREVIEW_HTML_LIMIT} characters.` };

  const body = source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "")
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<(?:script|iframe|object|embed|form|base|meta|link|input|textarea|select|option)\b[^>]*\/?>/gi, "")
    .replace(/\s+on[a-z][\w:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/@import\b[^;<{}]*(?:;|(?=<)|$)/gi, "")
    .replace(/url\(\s*(?:(["'])(.*?)\1|([^)]*))\s*\)/gi, (_match, _quote, quoted, bare) => {
      const value = String(quoted ?? bare ?? "").trim();
      return allowedDataImage(value) ? `url("${value}")` : "none";
    })
    .replace(/\s+(href|xlink:href|src|srcset|poster|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (_match, attribute, doubleQuoted, singleQuoted, bare) => {
      const value = doubleQuoted ?? singleQuoted ?? bare ?? "";
      const name = String(attribute).toLowerCase();
      if ((name === "href" || name === "xlink:href") && value.startsWith("#")) return ` ${name}="${escapeHtml(value)}"`;
      if (name === "src" && allowedDataImage(value)) return ` src="${value}"`;
      return "";
    })
    .trim();

  const visibleText = body.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "").replace(/<[^>]+>/g, "").trim();
  if (!visibleText && !/<(?:img|svg|canvas|video)\b/i.test(body)) return { error: "The website preview needs visible HTML content." };

  const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>${escapeHtml(cleanTitle)}</title></head><body>${body}</body></html>`;
  return {
    created: true,
    type: "website_preview",
    title: cleanTitle,
    html: document,
    published: false,
    note: "Preview only; not published or connected to live services.",
  };
}

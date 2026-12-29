import { hasModelControlTokens, stripModelControlTokens } from "./jd-model-text.mjs";
import { websiteTurnGuidanceFor } from "./jd-website-prompt.mjs";

export const WEBSITE_PREVIEW_HTML_LIMIT = 32000;

/** Route website, app and store requests to the shared website playbook. */
export function websiteTurnGuidance(message, options = {}) {
  return websiteTurnGuidanceFor(message, options);
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

const allowedDataImage = (value) => /^data:image\/(?:png|gif|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(value);
const REAL_HTML_TAG = /<(?:html|head|body|main|header|footer|nav|section|article|aside|div|span|h[1-6]|p|a|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|img|svg|canvas|video|audio|picture|source|style|figure|figcaption|blockquote|pre|code|strong|em|b|i|u|small|mark|br|hr|label|button|details|summary)\b/i;

export function createWebsitePreview({ title, html } = {}) {
  const cleanTitle = typeof title === "string" ? title.trim().replace(/\s+/g, " ").slice(0, 100) : "";
  const source = typeof html === "string" ? html.trim() : "";
  if (hasModelControlTokens(cleanTitle)) return { error: "The website title contained raw model control tokens." };
  if (hasModelControlTokens(source)) return { error: "The website HTML contained raw model control tokens. Create the preview again with clean HTML." };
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

  if (!REAL_HTML_TAG.test(body)) return { error: "The website preview needs real HTML markup." };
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

/**
 * Recover a website preview when the model answers a website request with the
 * complete HTML as chat text instead of calling create_website_preview.
 * Returns the same result shape as the tool, or null when the text does not
 * hold a usable, complete HTML document. Scripts, forms and external loads are
 * still stripped by createWebsitePreview.
 */
export function websitePreviewFromReply(message, text) {
  const body = String(text || "");
  if (!body) return null;
  const request = String(message || "");
  const askedForWebsite = /^Update the website code:/i.test(request) || Boolean(websiteTurnGuidance(request, { canPreview: true }));
  if (!askedForWebsite) return null;
  const fenced = body.match(/```(?:html|htm)?\s*\n([\s\S]*?)```/i);
  let source = (fenced ? fenced[1] : body).trim();
  if (!fenced) {
    const start = source.search(/<!doctype\s+html|<html[\s>]/i);
    if (start < 0) return null;
    const end = source.toLowerCase().lastIndexOf("</html>");
    source = (end > start ? source.slice(start, end + 7) : source.slice(start)).trim();
  }
  if (!/<(?:html|body|main|section|div|header|h1)\b/i.test(source)) return null;
  if (source.length > WEBSITE_PREVIEW_HTML_LIMIT) return null;
  const titleMatch = source.match(/<title[^>]*>([^<]{2,100})<\/title>/i);
  const title = (titleMatch?.[1] || "Website").replace(/\s+/g, " ").trim().slice(0, 100);
  const preview = createWebsitePreview({ title, html: source });
  return preview?.created === true ? preview : null;
}

/** Remove raw HTML code or documents from chat text. JD must never show HTML in chat. */
export function stripWebsiteHtmlFromReply(text) {
  const body = stripModelControlTokens(String(text || ""));
  const withoutFences = body
    .replace(/```(?:html|htm)?\s*\n[\s\S]*?```/gi, "")
    .replace(/```(?:html|htm)?\s*\n[\s\S]*?<\/html>\s*```/gi, "");
  const withoutRaw = withoutFences
    .replace(/<!doctype\s+html[\s\S]*?<\/html>/gi, "")
    .replace(/<html[\s>][\s\S]*?<\/html>/gi, "");
  return withoutRaw.replace(/\n{3,}/g, "\n\n").replace(/:\s*$/, ".").trim();
}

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

const PREVIEW_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const FONT_HOST = /^https:\/\/fonts\.googleapis\.com\//i;

const sanitizeCss = (css) => String(css || "")
  .replace(/@import\b[^;<{}]*(?:;|(?=<)|$)/gi, (match) => (/fonts\.googleapis\.com/i.test(match) ? match : ""))
  .replace(/url\(\s*(?:(["'])(.*?)\1|([^)]*))\s*\)/gi, (_m, _q, quoted, bare) => {
    const value = String(quoted ?? bare ?? "").trim();
    return allowedDataImage(value) ? `url("${value}")` : "none";
  });

const sanitizeBody = (body) => body
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/<(iframe|object|embed|form|base)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
  .replace(/<(?:iframe|object|embed|form|base|meta|input|textarea|select|option)\b[^>]*\/?>/gi, "")
  .replace(/\s+on[a-z][\w:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
  .replace(/\s+(href|xlink:href|src|srcset|poster|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (_m, attribute, doubleQuoted, singleQuoted, bare) => {
    const value = doubleQuoted ?? singleQuoted ?? bare ?? "";
    const name = String(attribute).toLowerCase();
    if ((name === "href" || name === "xlink:href") && value.startsWith("#")) return ` ${name}="${escapeHtml(value)}"`;
    if (name === "src" && allowedDataImage(value)) return ` src="${value}"`;
    return "";
  })
  .trim();

const sanitizeHead = (head) => {
  const title = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
  const styles = [...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => `<style>${sanitizeCss(m[1])}</style>`).join("");
  const links = [...head.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => /rel\s*=\s*["']?stylesheet/i.test(tag))
    .map((tag) => tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1] || "")
    .filter((href) => FONT_HOST.test(href))
    .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
    .join("");
  return { title: title.replace(/\s+/g, " ").trim(), styles, links };
};

export function createWebsitePreview({ title, html } = {}) {
  const cleanTitle = typeof title === "string" ? title.trim().replace(/\s+/g, " ").slice(0, 100) : "";
  const source = typeof html === "string" ? html.trim() : "";
  if (hasModelControlTokens(cleanTitle)) return { error: "The website title contained raw model control tokens." };
  if (hasModelControlTokens(source)) return { error: "The website HTML contained raw model control tokens. Create the preview again with clean HTML." };
  if (cleanTitle.length < 2) return { error: "Give the website preview a title." };
  if (source.length < 100) return { error: "Give the website preview a complete HTML frontend." };
  if (source.length > WEBSITE_PREVIEW_HTML_LIMIT) return { error: `Keep the website preview under ${WEBSITE_PREVIEW_HTML_LIMIT} characters.` };

  // Split the model's document into head content (title, styles, font links) and body content.
  const headMatch = source.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i);
  const bodyMatch = source.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
  let headHtml = headMatch ? headMatch[1] : "";
  let bodyHtml = bodyMatch ? bodyMatch[1] : source
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, "")
    .replace(/<\/?(?:html|body)\b[^>]*>/gi, "");
  // Fragments may carry <title> or <style> inside the body; move them into the head.
  if (!headMatch) {
    const titleInBody = bodyHtml.match(/<title\b[^>]*>[\s\S]*?<\/title>/i);
    if (titleInBody) { headHtml += titleInBody[0]; bodyHtml = bodyHtml.replace(titleInBody[0], ""); }
    const styleInBody = [...bodyHtml.matchAll(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)];
    for (const m of styleInBody) { headHtml += m[0]; bodyHtml = bodyHtml.replace(m[0], ""); }
  } else {
    // Inline <style>/<title> wrongly placed in body still move to head.
    const styleInBody = [...bodyHtml.matchAll(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)];
    for (const m of styleInBody) { headHtml += m[0]; bodyHtml = bodyHtml.replace(m[0], ""); }
  }
  const body = sanitizeBody(bodyHtml);
  const head = sanitizeHead(headHtml);

  if (!REAL_HTML_TAG.test(body)) return { error: "The website preview needs real HTML markup." };
  const visibleText = body.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "").replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "").replace(/<[^>]+>/g, "").trim();
  if (!visibleText && !/<(?:img|svg|canvas|video)\b/i.test(body)) return { error: "The website preview needs visible HTML content." };

  const pageTitle = escapeHtml(head.title || cleanTitle);
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_POLICY}"><title>${pageTitle}</title>${head.links}${head.styles}</head><body>${body}</body></html>`;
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

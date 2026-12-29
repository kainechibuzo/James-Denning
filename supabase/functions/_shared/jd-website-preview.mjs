import { hasModelControlTokens, stripModelControlTokens } from "./jd-model-text.mjs";

export const WEBSITE_PREVIEW_HTML_LIMIT = 32000;

const WEBSITE_TARGET = "(?:website|web\\s*site|site|landing\\s+page|home\\s?page|web\\s+app|homepage|storefront|front[- ]?end)";
const WEBSITE_CREATE_REQUEST = new RegExp(
  `\\b(?:make|build|create|design|generate|develop|code|write|need|want|redesign|rebuild|change|update|edit|improve|fix|remake|add)\\b[^.?!\\n]{0,100}\\b${WEBSITE_TARGET}\\b`,
  "i",
);
const WEBSITE_HOW_TO_REQUEST = /^\\s*(?:how\\s+(?:do|can|should)\\s+i|how\\s+to|steps?\\s+to|explain\\s+how|teach\\s+me\\s+how|i\\s+(?:want|need)\\s+to\\s+(?:know|learn)\\s+how)\\b/i;

export function websiteTurnGuidance(message, { canPreview = true, editing = false } = {}) {
  const text = String(message || "").trim();
  if (!canPreview || !text || text.startsWith("[")) return null;
  if (editing) return {
    kind: "website",
    force: "create_website_preview",
    instruction: "Current turn specialist triage: DIRECT JD HANDLING (website editor update). WEBSITE EDITOR UPDATE. The user supplied the current website HTML in the JD WEBSITE EDITOR block. Apply only the requested change, preserve the rest of the markup, styles, text and structure, and return the complete updated HTML document with create_website_preview using the same title. Put the HTML only in the create_website_preview tool call. Never write, quote, dump or describe HTML or CSS code in the chat reply; reply with one short sentence about what changed. Do not ask questions.",
  };
  if (WEBSITE_HOW_TO_REQUEST.test(text) || !WEBSITE_CREATE_REQUEST.test(text)) return null;
  return {
    kind: "website",
    force: "create_site_project",
    instruction: "Current turn specialist triage: DIRECT JD HANDLING (website project, no specialist). WEBSITE PROJECT BUILD. Build a real, custom, finished website for the business described in this conversation with create_site_project now. Use the business's real name, offer, prices, location and voice from the conversation and workspace; make sensible assumptions and label them; never use lorem ipsum, placeholder brands, filler headings, stock template text, fake testimonials, fake statistics or fake guarantees. Structure: files index.html (semantic, accessible, responsive page with a strong hero, clear sections and a contact form using <form data-jd-form> with named inputs), styles.css (an original design system with CSS custom properties, distinctive typography, colour palette and layout, smooth hover states and entrance transitions, fully responsive from 360px up) and app.js (real interactions such as a mobile menu, tabs, pricing toggle or scroll reveal, no frameworks). Add extra pages (about.html, pricing.html) only when useful. You may also add other text files in other languages when the project needs them (for example README.md, data.json, schema.sql, script.py, app.ts, config.yml); only an HTML page gets a visual preview. To build a full app with its own database and user accounts (including a full online store), include app.json (manifest of up to 10 tables with columns, required, unique groups, statuses, and per-table access rules {read,create,update,delete} using public, auth, owner, admin or none; auth {enabled:true, minPasswordLength} for customer accounts) and use window.JDApp in app.js for data and window.JDApp.auth (signUp, signIn, signInAdmin, signOut, currentUser, isAdmin). For a store: products read public and create/update/delete admin; orders create auth, read owner (admins see all rows) and update/delete admin, with a cart and statuses such as pending, paid, shipped and cancelled; customers sign up or in at checkout and see their own orders, and the workspace owner or manager signs in with their JAMES-DENNING email and password using signInAdmin to manage products and orders. Multi-page links such as about.html become ?page=about.html inside the published app. Write finished copy, not placeholders. Also pass notes: 2 to 5 short notes (title and body) explaining the codebase to the owner in plain words: what each file does, how the parts fit together, how to change common things, and how the contact form saves leads to JD Cloud. Keep each create_site_project call small so it finishes fast: create index.html, styles.css and app.js first in ONE create_site_project call. These three files are required together for a working website. Only after that add extra pages with site_id and only the new files. Put all code ONLY in the create_site_project tool call. If a [JD WEBSITE PROJECT] block is present, pass its site_id and title and return the complete updated files list, keeping everything the user did not ask to change. Never write, quote, describe or summarise code or raw file contents in the chat reply: reply with two or three short sentences about the site and its sections. Do not ask questions.",
  };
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

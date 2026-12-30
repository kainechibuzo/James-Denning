/**
 * Quality checks for generated site HTML (phase 8).
 * Each rule has a stable id and short label so the retry message names the rule.
 */
export const SITE_QUALITY_RULES = [
  { id: "title-in-head", label: 'missing <title> inside <head>' },
  { id: "lorem-ipsum", label: 'contains "lorem ipsum"' },
  { id: "banned-heading-phrases", label: "heading contains a banned phrase (Get Paid Faster, Unlock, Elevate your, Seamless, Supercharge, Revolutionize)" },
  { id: "start-free-trial-repeat", label: '"Start Free Trial" appears more than twice' },
  { id: "distinct-font-sizes", label: "fewer than 3 distinct font-size values in inline styles or CSS" },
  { id: "remote-image", label: 'contains a remote <img src="http..."> image' },
  { id: "viewport-meta", label: 'missing <meta name="viewport">' },
];

const BANNED_HEADING_PHRASES = ["Get Paid Faster", "Unlock", "Elevate your", "Seamless", "Supercharge", "Revolutionize"];

function headingText(headingHtml) {
  return String(headingHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** Return { ok, failed: [{ id, label }] } for one HTML document. */
export function checkSiteHtmlQuality(html) {
  const source = typeof html === "string" ? html : "";
  const failed = [];
  const fail = (id) => {
    const rule = SITE_QUALITY_RULES.find((r) => r.id === id);
    if (rule) failed.push(rule);
  };

  const headMatch = source.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i);
  const head = headMatch ? headMatch[1] : "";
  if (!/<title\b[^>]*>[\s\S]*?\S[\s\S]*?<\/title\s*>/i.test(head)) fail("title-in-head");

  if (/lorem ipsum/i.test(source)) fail("lorem-ipsum");

  const headings = [...source.matchAll(/<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((m) => headingText(m[2]));
  if (headings.some((text) => BANNED_HEADING_PHRASES.some((phrase) => text.toLowerCase().includes(phrase.toLowerCase())))) fail("banned-heading-phrases");

  if ((source.match(/Start Free Trial/gi) || []).length > 2) fail("start-free-trial-repeat");

  const styles = [
    ...[...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1]),
    ...[...source.matchAll(/\bstyle\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]),
  ].join("\n");
  const sizes = new Set(
    [...styles.matchAll(/font-size\s*:\s*([^;}"']+)/gi)]
      .map((m) => m[1].trim().toLowerCase())
      .filter(Boolean),
  );
  if (sizes.size < 3) fail("distinct-font-sizes");

  if (/<img\b[^>]*\bsrc\s*=\s*["']?\s*https?:/i.test(source)) fail("remote-image");

  if (!/<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*>/i.test(source)) fail("viewport-meta");

  return { ok: failed.length === 0, failed };
}

/** Retry instruction naming every failed rule. */
export function siteQualityRetryMessage(failed) {
  const rules = (Array.isArray(failed) && failed.length ? failed : SITE_QUALITY_RULES.slice(0, 1))
    .map((rule) => `[${rule.id}] ${rule.label}`)
    .join("; ");
  return `The website HTML failed the quality check: ${rules}. Fix every failed rule and return the corrected HTML.`;
}

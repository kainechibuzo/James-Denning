/**
 * Quality checks for generated site HTML (phase 8).
 * Each rule has a stable id and short label so the retry message names the rule.
 */
export const SITE_QUALITY_RULES = [
  { id: "title-in-head", label: 'missing <title> inside <head>' },
  { id: "lorem-ipsum", label: 'contains "lorem ipsum"' },
  { id: "banned-heading-phrases", label: "heading contains a banned phrase (Get Paid Faster, Unlock, Elevate your, Seamless, Supercharge, Revolutionize, Welcome to)" },
  { id: "start-free-trial-repeat", label: '"Start Free Trial" appears more than twice' },
  { id: "distinct-font-sizes", label: "fewer than 3 distinct font-size values in inline styles or CSS" },
  { id: "remote-image", label: 'contains a remote <img src="http..."> image' },
  { id: "viewport-meta", label: 'missing <meta name="viewport">' },
  { id: "generic-copy", label: 'contains generic placeholder copy (Your Company, Feature One, Sample Brand, Widget)' },
  { id: "emoji-icons", label: 'uses emoji as icons (use inline SVG instead)' },
  { id: "gradient-hero", label: 'hero uses a generic gradient background' },
  { id: "centered-text-wall", label: 'hero is just centered text on a colored background' },
  { id: "missing-semantic-structure", label: 'missing semantic landmarks (header, main, section, footer)' },
  { id: "poor-contrast", label: 'text may have poor contrast (light text on light background or dark on dark)' },
  { id: "too-many-shadows", label: 'uses more than 2 different box-shadow styles' },
  { id: "repetitive-card-layout", label: 'all sections use the same card layout pattern' },
];

const BANNED_HEADING_PHRASES = [
  "Get Paid Faster", "Unlock", "Elevate your", "Seamless", "Supercharge", 
  "Revolutionize", "Welcome to", "Get started", "Learn more"
];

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

  // Check for generic placeholder copy
  const genericPatterns = [/\byour company\b/i, /\bfeature one\b/i, /\bsample brand\b/i, /\bwidget\b/i, /\bplaceholder brand\b/i];
  if (genericPatterns.some((p) => p.test(source))) fail("generic-copy");

  // Check for emoji used as icons (common emoji patterns outside of text content)
  const emojiPattern = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
  const bodyMatch = source.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
  const body = bodyMatch ? bodyMatch[1] : source;
  // Check if emoji appears in buttons, links, or headings (likely used as icons)
  const interactiveElements = [...body.matchAll(/<(button|a|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)];
  if (interactiveElements.some((m) => emojiPattern.test(m[2]))) fail("emoji-icons");

  // Check for gradient hero backgrounds (generic gradient patterns)
  const heroSection = source.match(/<section[^>]*id=["']hero["'][^>]*>([\s\S]*?)<\/section>/i);
  if (heroSection) {
    // Check inline styles in the hero section
    if (/background\s*:[^;]*linear-gradient/i.test(heroSection[0])) fail("gradient-hero");
    // Check style blocks for gradients that could affect the hero
    const styleBlocks = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1]).join("\n");
    // If there's a hero section and gradients in styles, flag it (gradients are usually for hero backgrounds)
    if (/linear-gradient/i.test(styleBlocks)) fail("gradient-hero");
  }

  // Check if hero is just centered text (no interesting layout)
  if (heroSection) {
    const hasGridOrFlex = /display\s*:\s*(grid|flex)/i.test(heroSection[0]);
    const hasMultipleSections = (source.match(/<(section|div|article)\b/g) || []).length > 5;
    // If hero has no grid/flex and page has few elements, it's likely a simple centered text wall
    if (!hasGridOrFlex && !hasMultipleSections) fail("centered-text-wall");
  }

  // Check for semantic landmarks
  const hasHeader = /<header\b/i.test(source);
  const hasMain = /<main\b/i.test(source);
  const hasFooter = /<footer\b/i.test(source);
  const hasSection = /<section\b/i.test(source);
  if (!(hasHeader && hasMain && hasFooter && hasSection)) fail("missing-semantic-structure");

  // Check for poor contrast (light text on light bg or dark on dark)
  // Look for very light text colors on white/light backgrounds
  const lightTextOnLight = /color\s*:\s*#(?:f{6}|e{6}|d{6}|c{6}|b{6}|a{6})[0-9a-f]{0,2}/i.test(source) && /background\s*:\s*#(?:f{6}|e{6}|d{6})/i.test(source);
  if (lightTextOnLight) fail("poor-contrast");

  // Check for too many different shadow styles
  const shadows = [...source.matchAll(/box-shadow\s*:\s*([^;"}]+)/gi)];
  const uniqueShadows = new Set(shadows.map((m) => m[1].trim()));
  if (uniqueShadows.size > 2) fail("too-many-shadows");

  // Check for repetitive card layout (all sections using same pattern)
  const sections = [...source.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)];
  if (sections.length >= 3) {
    const cardPatterns = sections.map((s) => {
      const hasGrid = /display\s*:\s*grid/i.test(s[0]);
      const hasCards = /border-radius|box-shadow/gi.test(s[0]);
      return hasGrid && hasCards;
    });
    // If 80%+ of sections use the same card pattern, it's repetitive
    const cardCount = cardPatterns.filter(Boolean).length;
    if (cardCount >= sections.length * 0.8 && cardCount >= 3) fail("repetitive-card-layout");
  }

  return { ok: failed.length === 0, failed };
}

/** Retry instruction naming every failed rule. */
export function siteQualityRetryMessage(failed) {
  const rules = (Array.isArray(failed) && failed.length ? failed : SITE_QUALITY_RULES.slice(0, 1))
    .map((rule) => `[${rule.id}] ${rule.label}`)
    .join("; ");
  return `The website HTML failed the quality check: ${rules}. Fix every failed rule and return the corrected HTML.`;
}

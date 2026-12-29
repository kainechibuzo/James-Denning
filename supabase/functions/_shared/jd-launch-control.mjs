// The company builder's small shared half (December 2026): the Build
// message, the idea fields and the Launch Manager's terms. The chat imports
// only this, so the regular expressions and JD's instructions in
// jd-launch.mjs stay out of the app's main bundle. Pure: no I/O.

export const LAUNCH_CONTROL_PREFIX = "[JD BUILD BUSINESS]";
export const IDEA_COUNT = 3;

/** Tools whose results the chat shows as cards (ideas, the launch, a JD Cloud plan quote, a website preview). */
export const LAUNCH_CARD_TOOLS = Object.freeze(["suggest_business_ideas", "launch_business", "quote_jd_cloud_plan", "create_website_preview", "create_site_project", "publish_site_project"]);

/**
 * One line of plain text: control characters and runs of spaces collapsed,
 * cut to `max` characters with an ellipsis.
 * @param {unknown} value
 * @param {number} max
 * @returns {string}
 */
export const squash = (value, max) => {
  const text = typeof value === "string" || typeof value === "number" ? String(value).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** The fields an idea card shows, with their lengths. */
export const IDEA_FIELDS = Object.freeze({
  name: 60, industry: 80, pitch: 240, customers: 200, revenue: 240, price: 140,
  million: 280, startup_cost: 140, first_sale: 120, risk: 220, location: 80,
});

/**
 * An idea with known fields only, each trimmed; null without a name and a pitch.
 * @param {unknown} raw
 * @returns {Record<string, string> | null}
 */
export function cleanIdea(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const idea = {};
  for (const [field, max] of Object.entries(IDEA_FIELDS)) {
    const value = squash(raw[field], max);
    if (value) idea[field] = value;
  }
  if (!idea.name || idea.name.length < 2 || !idea.pitch || idea.pitch.length < 10) return null;
  return idea;
}

/**
 * Two or three usable, distinct ideas and the recommended one, or an error.
 * @param {unknown} raw
 * @param {number} [recommended]
 * @returns {{ ideas?: Array<Record<string, string>>, recommended?: number, error?: string }}
 */
export function cleanIdeas(raw, recommended = 0) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const ideas = [];
  for (const item of list) {
    const idea = cleanIdea(item);
    if (!idea) continue;
    const key = idea.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ideas.push(idea);
    if (ideas.length === IDEA_COUNT) break;
  }
  if (ideas.length < 2) return { error: "Give three distinct ideas, each with a name and a one-line pitch." };
  const pick = Number.isInteger(recommended) && recommended >= 0 && recommended < ideas.length ? recommended : 0;
  return { ideas, recommended: pick };
}

/** The message the Build button sends: what to build, as data. */
export function buildLaunchControlPrompt(idea) {
  const clean = cleanIdea(idea);
  if (!clean) return "";
  return `${LAUNCH_CONTROL_PREFIX} Build this business now: set it up, then write its launch plan.\nBusiness: ${clean.name}\nIdea: ${JSON.stringify(clean)}`;
}

/**
 * Whether a message is exactly what the Build button sends for its idea (the
 * fixed wording plus the cleaned idea, nothing added). Building sets things up
 * inside JD only, so such a message skips the high-impact approval gate that
 * words in an idea ("customers pay monthly") would otherwise trip.
 * @param {unknown} message
 */
export function isBuildButtonMessage(message) {
  const idea = parseLaunchControlPrompt(message);
  return Boolean(idea) && buildLaunchControlPrompt(idea) === String(message);
}

/** The idea a Build message carries, or null for any other message. */
export function parseLaunchControlPrompt(message) {
  const text = String(message || "");
  if (!text.startsWith(LAUNCH_CONTROL_PREFIX)) return null;
  const line = text.split("\n").find((entry) => entry.startsWith("Idea: "));
  if (!line) return null;
  try {
    return cleanIdea(JSON.parse(line.slice("Idea: ".length)));
  } catch {
    return null;
  }
}


/**
 * The Launch Manager: a continuous Business Strategy Advisor hire that works
 * through the launch plan one part per round. Each round is one report (~75
 * seconds of work); up to 8 reports a day, for 7 days. The stored round length
 * is the hire floor (300s), not working time.
 */
export const LAUNCH_MANAGER = Object.freeze({
  role: "business_advisor",
  label: "Launch Manager",
  cadence: "continuous",
  roundSeconds: 300,
  dailyCapSeconds: 2400,
  durationDays: 7,
});

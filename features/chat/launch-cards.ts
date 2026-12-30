// Launch cards: pure helpers that turn a reply's launch-card tool events into
// the ideas, the Build summary and a JD Cloud plan quote the chat can show.
// Mirrors the pre-rewrite src/chat/launch-cards.mjs, self-contained in the
// frontend so nothing is imported from backend-only modules.
import { CLOUD_PLANS } from "../../config/catalogues";
import { hasModelControlTokens, stripModelControlTokens } from "../../utils/website-preview";

export const LAUNCH_CONTROL_PREFIX = "[JD BUILD BUSINESS]";
export const IDEA_COUNT = 3;
export const LAUNCH_CARD_TOOLS: string[] = ["suggest_business_ideas", "launch_business", "quote_jd_cloud_plan", "create_website_preview", "create_site_project", "publish_site_project"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const squash = (value: unknown, max: number): string => {
  const text = typeof value === "string" || typeof value === "number"
    ? stripModelControlTokens(String(value)).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim()
    : "";
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

const ideaFields: Record<string, number> = {
  name: 60, industry: 80, pitch: 240, customers: 200, revenue: 240, price: 140,
  million: 280, startup_cost: 140, first_sale: 120, risk: 220, location: 80,
};

const cleanIdea = (raw: unknown): Record<string, string> | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const idea: Record<string, string> = {};
  for (const [field, max] of Object.entries(ideaFields)) {
    const value = squash((raw as Record<string, unknown>)[field], max);
    if (value) idea[field] = value;
  }
  if (!idea.name || idea.name.length < 2 || !idea.pitch || idea.pitch.length < 10) return null;
  return idea;
};

/** Two or three usable, distinct ideas and the recommended one, or an error. */
export const cleanIdeas = (raw: unknown, recommended = 0): { ideas?: Record<string, string>[]; recommended?: number; error?: string } => {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const ideas: Record<string, string>[] = [];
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
};

/** The message the Build button sends: what to build, as data. */
export const buildLaunchControlPrompt = (idea: Record<string, string>): string => {
  const clean = cleanIdea(idea);
  if (!clean) return "";
  return `${LAUNCH_CONTROL_PREFIX} Build this business now: set it up, then write its launch plan.\nBusiness: ${clean.name}\nIdea: ${JSON.stringify(clean)}`;
};

export const parseLaunchControlPrompt = (message: unknown): Record<string, string> | null => {
  const text = String(message || "");
  if (!text.startsWith(LAUNCH_CONTROL_PREFIX)) return null;
  const line = text.split("\n").find((entry) => entry.startsWith("Idea: "));
  if (!line) return null;
  try { return cleanIdea(JSON.parse(line.slice("Idea: ".length))); } catch { return null; }
};

/** Whether a message is exactly what the Build button sends for its idea. */
export const isBuildButtonMessage = (message: unknown): boolean => {
  const idea = parseLaunchControlPrompt(message);
  if (!idea) return false;
  return buildLaunchControlPrompt(idea) === String(message);
};

/** Chip label for a Build control message, or null for any other message. */
export const describeControlPrompt = (message: string): { kind: "build_business"; label: string; detail: string; name: string } | null => {
  const idea = parseLaunchControlPrompt(message);
  if (!idea) return null;
  return { kind: "build_business", label: `Build: ${idea.name}`, detail: "", name: idea.name };
};

const findCloudPlan = (key: string) => CLOUD_PLANS.find((p) => p.key === key) || null;
const cloudPlanLimits = (entry: { tables?: number; rows?: number } | null): string => {
  if (!entry) return "";
  return `${(entry.tables ?? 0).toLocaleString("en-GB")} tables · ${(entry.rows ?? 0).toLocaleString("en-GB")} rows`;
};

/** A launch_business result the chat can show, or null. */
const cleanLaunch = (result: any): any => {
  const business = result?.business;
  if (result?.launched !== true || !business || !UUID.test(String(business.id || "")) || !squash(business.name, 140)) return null;
  const tables = (Array.isArray(result.cloud?.tables) ? result.cloud.tables : [])
    .filter((table: any) => table && squash(table.name, 60))
    .map((table: any) => ({
      name: squash(table.name, 60),
      status: String(table.status || ""),
      ...(table.reason ? { reason: squash(table.reason, 200) } : {}),
    }));
  const plan = (Array.isArray(result.plan) ? result.plan : []).map((part: string) => squash(part, 220)).filter(Boolean).slice(0, 8);
  const manager = result.launch_manager && typeof result.launch_manager === "object" ? result.launch_manager : null;
  const brief = typeof manager?.brief === "string" ? manager.brief.trim().slice(0, 2000) : "";
  const cloudPlan = result.cloud?.plan && typeof result.cloud.plan === "object" && squash(result.cloud.plan.name, 40)
    ? { key: String(result.cloud.plan.key || ""), name: squash(result.cloud.plan.name, 40), limits: cloudPlanLimits(result.cloud.plan) }
    : null;
  return {
    business: { id: String(business.id), name: squash(business.name, 140), industry: squash(business.industry, 120), created: business.created === true },
    notesSaved: Number.isInteger(result.notes_saved) ? result.notes_saved : 0,
    tables,
    cloudNote: squash(result.cloud?.note, 200),
    cloudPlan,
    tasks: (Array.isArray(result.checklist?.tasks) ? result.checklist.tasks : []).map((task: string) => squash(task, 180)).filter(Boolean).slice(0, 12),
    tasksSaved: Number.isInteger(result.checklist?.saved) ? result.checklist.saved : 0,
    plan,
    manager: brief.length >= 20 ? { brief, role: String(manager.role || "business_advisor"), label: squash(manager.label, 60) || "Launch Manager" } : null,
  };
};

/** A JD Cloud plan quote the chat can show, or null. */
const cleanCloudQuote = (quote: any): any => {
  if (!quote || typeof quote !== "object" || !UUID.test(String(quote.quote_id || "")) || !UUID.test(String(quote.business_id || ""))) return null;
  if (!findCloudPlan(quote.plan)) return null;
  return quote;
};

const cleanWebsite = (result: any): { title: string; html: string } | null => {
  const title = squash(result?.title, 100);
  const html = typeof result?.html === "string" ? result.html : "";
  if (result?.created !== true || result?.type !== "website_preview" || !title || html.length < 100 || html.length > 40000) return null;
  if (hasModelControlTokens(html)) return null;
  return { title, html };
};

const parseEvent = (event: any): any => {
  try {
    const payload = typeof event?.toolOutput === "string" ? JSON.parse(event.toolOutput) : event?.toolOutput;
    return payload?.result || payload?.data?.result || null;
  } catch { return null; }
};

export type LaunchCardIdeas = { ideas: Record<string, string>[]; recommended: number; assumptions: string };
export type LaunchCardLaunch = ReturnType<typeof cleanLaunch>;
export type LaunchCardSite = { id: string; title: string; slug: string; files: string[] };
export type LaunchCardSitePublished = { id: string; title: string; url: string };
export type LaunchCardsData = {
  ideas: LaunchCardIdeas | null;
  launch: LaunchCardLaunch | null;
  quote: any | null;
  website: { title: string; html: string } | null;
  site: LaunchCardSite | null;
  sitePublished: LaunchCardSitePublished | null;
};

const cleanSite = (result: any): LaunchCardSite | null => {
  const id = String(result?.id || "");
  const title = squash(result?.title, 100);
  const files = Array.isArray(result?.files) ? result.files.map((f: any) => String(f).slice(0, 80)).filter(Boolean) : [];
  if ((result?.created !== true && result?.updated !== true) || result?.type !== "site_project" || !UUID.test(id) || !title || !files.length) return null;
  return { id, title, slug: squash(result?.slug, 80), files };
};
const cleanSitePublished = (result: any): LaunchCardSitePublished | null => {
  const url = typeof result?.url === "string" && /^https:\/\/james-denning\.com\.ng\/sites\/[a-z0-9-]+$/.test(result.url) ? result.url : "";
  const title = squash(result?.title, 100);
  if (result?.published !== true || result?.type !== "site_published" || !title || !url) return null;
  return { id: String(result?.id || ""), title, url };
};

/** The cards a reply's tool events carry: ideas, the launch, a cloud quote. */
export const extractLaunchCards = (events: any[] = []): LaunchCardsData => {
  const cards: LaunchCardsData = { ideas: null, launch: null, quote: null, website: null, site: null, sitePublished: null };
  for (const event of events) {
    if (!LAUNCH_CARD_TOOLS.includes(event?.name) || event?.status !== "completed") continue;
    const result = parseEvent(event);
    if (!result) continue;
    if (event.name === "suggest_business_ideas") {
      const cleaned = cleanIdeas(result.ideas, Number(result.recommended));
      if (cleaned.ideas) cards.ideas = { ideas: cleaned.ideas, recommended: cleaned.recommended ?? 0, assumptions: squash(result.assumptions, 400) };
    } else if (event.name === "launch_business") {
      cards.launch = cleanLaunch(result) || cards.launch;
    } else if (event.name === "quote_jd_cloud_plan") {
      cards.quote = cleanCloudQuote(result.quote) || cards.quote;
    } else if (event.name === "create_website_preview") {
      cards.website = cleanWebsite(result) || cards.website;
    } else if (event.name === "create_site_project") {
      cards.site = cleanSite(result) || cards.site;
    } else if (event.name === "publish_site_project") {
      cards.sitePublished = cleanSitePublished(result) || cards.sitePublished;
    }
  }
  return cards;
};

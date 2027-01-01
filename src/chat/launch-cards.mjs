// What the company builder and JD Cloud plan quotes show in the chat
// (December 2026). JD's tools return their results as data (three ideas, the
// business it set up, a plan quote); these helpers turn a reply's tool events
// into cards, and the Launch Manager offer into the exact hire the owner
// approves. Pure functions: no network. Loaded with the cards, not with the
// app's main bundle.
import { LAUNCH_CARD_TOOLS, LAUNCH_MANAGER, cleanIdeas, squash } from "../../supabase/functions/_shared/jd-launch-control.mjs";
import { CLOUD_PLAN_CHARGING_ENABLED, cloudPlanLimits, findCloudPlan, formatCloudNaira } from "../../supabase/functions/_shared/jd-cloud-plans.mjs";
import { dailyCapFor, hireMaximum, hireRequest, roundOptions } from "../specialists/hire-plan.mjs";
import { SPECIALIST_REPORT_PRICE_MINOR } from "../config/billing.mjs";

const parse = (event) => {
  try {
    const payload = typeof event?.toolOutput === "string" ? JSON.parse(event.toolOutput) : event?.toolOutput;
    return payload?.result || payload?.data?.result || null;
  } catch {
    return null;
  }
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A launch_business result the chat can show, or null. */
function cleanLaunch(result) {
  const business = result?.business;
  if (result?.launched !== true || !business || !UUID.test(String(business.id || "")) || !squash(business.name, 140)) return null;
  const tables = (Array.isArray(result.cloud?.tables) ? result.cloud.tables : [])
    .filter((table) => table && squash(table.name, 60))
    .map((table) => ({ name: squash(table.name, 60), status: String(table.status || ""), ...(table.reason ? { reason: squash(table.reason, 200) } : {}) }));
  const plan = (Array.isArray(result.plan) ? result.plan : []).map((part) => squash(part, 220)).filter(Boolean).slice(0, 8);
  const manager = result.launch_manager && typeof result.launch_manager === "object" ? result.launch_manager : null;
  const brief = typeof manager?.brief === "string" ? manager.brief.trim().slice(0, 2000) : "";
  return {
    business: { id: String(business.id), name: squash(business.name, 140), industry: squash(business.industry, 120), created: business.created === true },
    notesSaved: Number.isInteger(result.notes_saved) ? result.notes_saved : 0,
    tables,
    cloudNote: squash(result.cloud?.note, 200),
    cloudPlan: result.cloud?.plan && typeof result.cloud.plan === "object" && squash(result.cloud.plan.name, 40)
      ? { key: String(result.cloud.plan.key || ""), name: squash(result.cloud.plan.name, 40), limits: Number(result.cloud.plan.table_limit) > 0 ? cloudPlanLimits(result.cloud.plan) : "" }
      : null,
    tasks: (Array.isArray(result.checklist?.tasks) ? result.checklist.tasks : []).map((task) => squash(task, 180)).filter(Boolean).slice(0, 12),
    tasksSaved: Number.isInteger(result.checklist?.saved) ? result.checklist.saved : 0,
    plan,
    manager: brief.length >= 20 ? { brief, role: String(manager.role || LAUNCH_MANAGER.role), label: squash(manager.label, 60) || LAUNCH_MANAGER.label } : null,
  };
}

/** A JD Cloud plan quote (as the database returns it) the chat can show, or null. */
export function cleanCloudQuote(quote) {
  if (!quote || typeof quote !== "object" || !UUID.test(String(quote.quote_id || "")) || !UUID.test(String(quote.business_id || ""))) return null;
  const plan = findCloudPlan(quote.plan);
  if (!plan || plan.amountMinor <= 0) return null;
  return quote;
}

/**
 * The cards a reply's tool events carry: the ideas to choose from, the
 * business JD set up (with its Launch Manager offer) and a JD Cloud plan
 * quote. Each is the last completed result of its kind.
 */
export function extractLaunchCards(events = []) {
  const cards = { ideas: null, launch: null, quote: null };
  for (const event of Array.isArray(events) ? events : []) {
    if (!LAUNCH_CARD_TOOLS.includes(event?.name) || event?.status !== "completed") continue;
    const result = parse(event);
    if (!result) continue;
    if (event.name === "suggest_business_ideas") {
      const cleaned = cleanIdeas(result.ideas, Number(result.recommended));
      if (cleaned.ideas) cards.ideas = { ideas: cleaned.ideas, recommended: cleaned.recommended ?? 0, assumptions: squash(result.assumptions, 400) };
    } else if (event.name === "launch_business") {
      cards.launch = cleanLaunch(result) || cards.launch;
    } else if (event.name === "quote_jd_cloud_plan") {
      cards.quote = cleanCloudQuote(result.quote) || cards.quote;
    }
  }
  return cards;
}

/** What an idea card shows under its pitch, in order, with plain labels. */
export const IDEA_FACTS = Object.freeze([
  ["customers", "Customers"],
  ["revenue", "How it makes money"],
  ["price", "Price"],
  ["startup_cost", "Start-up cost"],
  ["first_sale", "First sale"],
  ["million", "The maths to $1M a year"],
  ["risk", "Biggest risk"],
]);

/**
 * The Launch Manager hire this workspace can approve: one report a round
 * (~75 seconds of work), up to 8 reports a day, for 7 days, priced per
 * report: a report per plan part plus the final review (four parts: NGN
 * 2,500), the exact most it can come to.
 */
export function launchManagerTerms({ hiring, timezone = "Africa/Lagos", now = new Date(), parts = 4 } = {}) {
  const rate = Number(hiring?.rate_minor_per_hour || 0);
  const price = Number(hiring?.price_per_report_minor) > 0 ? Number(hiring.price_per_report_minor) : SPECIALIST_REPORT_PRICE_MINOR;
  const rounds = roundOptions(hiring?.spend_ceiling_seconds);
  const roundSeconds = rounds.includes(LAUNCH_MANAGER.roundSeconds) ? LAUNCH_MANAGER.roundSeconds : rounds[rounds.length - 1];
  // Up to 8 reports a day (30-minute rounds in 4 hours), whatever round fits.
  const dailyCapSeconds = dailyCapFor(roundSeconds, LAUNCH_MANAGER.dailyCapSeconds / LAUNCH_MANAGER.roundSeconds);
  const maximum = hireMaximum({
    cadence: LAUNCH_MANAGER.cadence, roundSeconds, dailyCapSeconds, durationDays: LAUNCH_MANAGER.durationDays,
    priceMinor: price, planPartCount: parts, timezone, now,
  });
  return {
    rate,
    price,
    parts,
    reportsPerDay: maximum.reportsPerDay,
    totalReports: maximum.totalReports,
    roundSeconds,
    dailyCapSeconds,
    durationDays: LAUNCH_MANAGER.durationDays,
    dailyAmountMinor: maximum.dailyAmountMinor,
    totalAmountMinor: maximum.totalAmountMinor,
    totalSeconds: maximum.totalSeconds,
    endsAt: maximum.endsAt,
  };
}

/** Why the Launch Manager can't be hired here yet, in words; "" when it can. */
export function launchManagerBlock(hiring) {
  if (!hiring) return "";
  if (hiring.can_hire !== true) return "Only a workspace owner or admin can approve specialist time.";
  if (hiring.pricing_policy !== "specialist-report-v1" || !(Number(hiring.price_per_report_minor) > 0)) return "The per-report billing update is not live yet. Please wait for it before approving a hire.";
  if (hiring.continuous_available !== true) return "Continuous hires need the latest server update. Ask your admin to deploy it, then try again.";
  if (!(Number(hiring.rate_minor_per_hour) >= 100)) return "The specialist rate isn't set for this workspace yet.";
  return "";
}

/** The agent.hire.create request for the Launch Manager the owner approved. */
export function launchManagerRequest({ launch, terms, requestId, timezone = "Africa/Lagos", now = new Date() }) {
  return hireRequest({
    requestId,
    specialist: launch?.manager?.role || LAUNCH_MANAGER.role,
    brief: launch?.manager?.brief || "",
    businessId: launch?.business?.id || null,
    cadence: LAUNCH_MANAGER.cadence,
    roundSeconds: terms.roundSeconds,
    dailyCapSeconds: terms.dailyCapSeconds,
    durationDays: terms.durationDays,
    rateMinorPerHour: terms.rate,
    timezone,
    now,
  });
}

/** "2h", "30 min", "4h 30 min" */
export function hoursText(seconds) {
  const minutes = Math.round(Number(seconds || 0) / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours}h ${rest} min` : `${hours}h`;
}

/** How a quote's plan reads: "Growth · ₦5,000 a month · 20 tables · 10,000 rows". */
export function quoteFigures(quote) {
  return [
    `${formatCloudNaira(quote.amount_minor)} / month`,
    cloudPlanLimits({ tableLimit: quote.table_limit, rowLimit: quote.row_limit }),
  ];
}

/** The line under a quote: what the business uses now and whether it fits. */
export function quoteUsage(quote) {
  const tables = Number(quote?.usage?.tables || 0);
  const rows = Number(quote?.usage?.rows || 0);
  const current = squash(quote?.from_plan_name, 40) || "Free";
  return `Now on ${current}: ${tables.toLocaleString("en-GB")} ${tables === 1 ? "table" : "tables"} and ${rows.toLocaleString("en-GB")} ${rows === 1 ? "row" : "rows"}.`;
}

/** What approving means while charging is off (or on). */
export function cloudChargingNote(charging = CLOUD_PLAN_CHARGING_ENABLED) {
  return charging
    ? "The monthly price is charged from today; you can switch back to Free while your data fits."
    : "Nothing is charged while charging is off: approving switches the bigger limits on now and records the monthly price.";
}

/** Plain words for a quote that can no longer be decided. */
export const QUOTE_STATUS_TEXT = Object.freeze({
  approved: "Approved. The new limits are on now.",
  declined: "No problem. Nothing changed.",
  superseded: "A newer quote replaced this one.",
  expired: "This quote has expired. Ask JD or the Cloud panel for a new one.",
});

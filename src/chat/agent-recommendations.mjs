import { AGENTIC_TIME_PRICE, BILLING_RELEASE } from "../config/billing.mjs";
import { formatMinorAsNaira } from "../lib/currency-display.mjs";
import {
  SPECIALIST_ROLES,
  SPECIALIST_OFFERS,
  SPECIALIST_DECISION_POLICY,
  assessSpecialistNeed,
  buildTurnSpecialistGuidance,
  specialistDeliverablesLine,
  SPECIALIST_WORK_SECONDS_MAX,
  specialistWorkLimitSeconds,
} from "../../supabase/functions/_shared/jd-specialist-policy.mjs";

const DEFAULT_AGENTIC_HOURLY_NGN = Number(AGENTIC_TIME_PRICE?.defaultRateMinorPerHour ?? 150_000) / 100;
const formatNaira = (amount) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount);

export { SPECIALIST_DECISION_POLICY, SPECIALIST_WORK_SECONDS_MAX, assessSpecialistNeed, buildTurnSpecialistGuidance, specialistWorkLimitSeconds };

export const SPECIALISTS = SPECIALIST_ROLES.map((role) => ({
  id: role.id,
  name: role.name,
  displayLabel: role.displayLabel,
  shortCode: role.shortCode,
  estMinutes: role.estMinutes,
  whenToCall: role.whenToCall,
  whenNotToCall: role.whenNotToCall,
  terms: role.signals,
}));

export const SPECIALIST_TEAM_PRESETS = [
  {
    id: "full_product_launch_team",
    letter: "A",
    title: "Full Product Launch Team",
    recommended: true,
    agentCount: 4,
    leadSpecialist: "software_engineer",
    categories: ["software", "strategy", "ux"],
    deliverables: [
      "Market & competitor research",
      "Product positioning & UX plan",
      "Frontend & backend architecture",
      "QA testing & launch readiness",
    ],
    estHoursMin: 1.5,
    estHoursMax: 2.5,
    estTimeLabel: "1.5–2.5 hrs",
  },
  {
    id: "lean_mvp_builder_team",
    letter: "B",
    title: "Lean MVP Builder Team",
    recommended: false,
    agentCount: 3,
    leadSpecialist: "product_designer",
    categories: ["software", "ux"],
    deliverables: [
      "Product & UX design",
      "Core web app development",
      "Basic QA & deployment checklist",
    ],
    estHoursMin: 1,
    estHoursMax: 2,
    estTimeLabel: "1–2 hrs",
  },
  {
    id: "market_research_strategy_team",
    letter: "C",
    title: "Market Research & Strategy Team",
    recommended: false,
    agentCount: 2,
    leadSpecialist: "research_analyst",
    categories: ["research", "strategy", "finance"],
    deliverables: [
      "Market size & competitor analysis",
      "Business model & pricing strategy",
      "Customer persona insights",
    ],
    estHoursMin: 0.75,
    estHoursMax: 1.25,
    estTimeLabel: "45–75 mins",
  },
  {
    id: "operations_setup_team",
    letter: "D",
    title: "Operations & Execution Team",
    recommended: false,
    agentCount: 3,
    leadSpecialist: "operations_planner",
    categories: ["operations", "security", "qa"],
    deliverables: [
      "Sequenced operational workflow",
      "Permissions & risk boundary review",
      "Acceptance & verification register",
    ],
    estHoursMin: 1,
    estHoursMax: 1.75,
    estTimeLabel: "1–1.75 hrs",
  },
];

export function formatTeamEstimate(team) {
  return {
    rateLabel: "Individual quotes required",
    estTimeLabel: team.estTimeLabel,
    estCostLabel: "Not yet quoted",
    executionAvailable: false,
  };
}

export function formatSingleAgentEstimate(seconds = 1800) {
  const hours = Math.max(0.25, Number(seconds || 1800) / 3600);
  const cost = DEFAULT_AGENTIC_HOURLY_NGN * hours;
  const mins = Math.round(hours * 60);
  return {
    hourlyRate: DEFAULT_AGENTIC_HOURLY_NGN,
    rateLabel: `${formatNaira(DEFAULT_AGENTIC_HOURLY_NGN)} / hour (indicative default)`,
    estTimeLabel: mins >= 60 ? `${hours % 1 === 0 ? hours : hours.toFixed(1)} ${hours === 1 ? "hr" : "hrs"}` : `${mins} mins`,
    estCostLabel: `${formatNaira(cost)} (indicative only)`,
  };
}

export function recommendSpecialist(text) {
  const assessment = assessSpecialistNeed(text);
  if (!assessment.shouldCallSpecialist || !assessment.primary) return null;
  return {
    id: assessment.primary.id,
    name: assessment.primary.name,
    displayLabel: assessment.primary.displayLabel,
    mode: assessment.mode,
    decision: assessment.decision,
    matchedSpecialists: assessment.matchedSpecialists,
    reason: assessment.reason,
    task: assessment.task,
  };
}

export function recommendSpecialistTeams(text, preferredSpecialistId = null) {
  const lead = preferredSpecialistId || recommendSpecialist(text)?.id || "software_engineer";
  return SPECIALIST_TEAM_PRESETS.map((preset) => {
    const isMatch = preset.leadSpecialist === lead;
    return {
      ...preset,
      recommended: isMatch || (preset.id === "full_product_launch_team" && !SPECIALIST_TEAM_PRESETS.some((p) => p.leadSpecialist === lead)),
      ...formatTeamEstimate(preset),
    };
  });
}

export function extractAgentDeliverables(events = []) {
  const found = [];
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.name !== "delegate_to_specialist_agent" || event?.status !== "completed") continue;
    let payload;
    try { payload = typeof event.toolOutput === "string" ? JSON.parse(event.toolOutput) : event.toolOutput; } catch { continue; }
    const result = payload?.result || payload?.data?.result;
    if (!result || typeof result.report !== "string" || !result.report.trim()) continue;
    const identity = specialistIdentity(result.agent_role);
    const measured = (value) => (value == null || value === "" || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value));
    found.push({
      id: String(result.agent_id || result.agent_role || "specialist"),
      role: String(result.agent_role || "specialist").replaceAll("_", " "),
      roleId: identity.id,
      label: identity.label,
      shortCode: identity.shortCode,
      status: String(result.status || "report_returned"),
      scope: String(result.execution_scope || "unknown"),
      report: result.report.trim(),
      seconds: measured(result.actual_seconds),
      amountMinor: measured(result.actual_amount_minor),
      currency: typeof result.currency === "string" && result.currency ? result.currency : "NGN",
      pricing: typeof result.pricing_policy === "string" ? result.pricing_policy : "",
      chargingEnabled: typeof result.charging_enabled === "boolean" ? result.charging_enabled : null,
      coverage: reportCoverageSummary(result.coverage),
      ...(reportPartLabel(result.plan_part) ? { part: reportPartLabel(result.plan_part) } : {}),
      // For the downloaded PDF: the brief it worked from and what came with it.
      ...(typeof result.brief === "string" && result.brief.trim() ? { brief: result.brief.trim().slice(0, 8000) } : {}),
      ...(result.context_supplied && typeof result.context_supplied === "object" ? { context: result.context_supplied } : {}),
      // Live web search: the numbered pages the report cites, and what search did.
      ...(reportSources(result.sources).length ? { sources: reportSources(result.sources) } : {}),
      ...(result.web_search && typeof result.web_search === "object" ? { webSearch: { status: String(result.web_search.status || ""), results: Number(result.web_search.results) || 0 } } : {}),
      // The Outreach agent's emails, posts and prospects (checked by the server).
      ...(result.outreach_kit && typeof result.outreach_kit === "object" ? { outreachKit: result.outreach_kit } : {}),
    });
  }
  return found;
}

/** What a specialist could do, in words: reasoning only, or with live web search. */
export function specialistScopeText(agent) {
  if (agent?.scope === "reasoning_with_web_search") {
    const count = agent.sources?.length || agent.webSearch?.results || 0;
    return `Used live web search (${count} ${count === 1 ? "source" : "sources"}); no actions taken`;
  }
  return agent?.scope === "reasoning_only_no_tools" ? "Reasoning only: no outside research and no actions taken" : "";
}

// A report's numbered sources: https pages only, at most twelve.
function reportSources(list) {
  return (Array.isArray(list) ? list : [])
    .filter((item) => Number.isInteger(item?.n) && typeof item?.url === "string" && /^https:\/\//i.test(item.url))
    .slice(0, 12)
    .map((item) => ({ n: item.n, title: String(item.title || item.url).slice(0, 200), url: item.url.slice(0, 500) }));
}

// The server checks each report against the numbered items in its approved
// brief, or, for a standing hire whose brief has none, against the role's
// standard sections (basis "role"), or for a continuous hire's review against
// every part of its plan (basis "plan"). Older reports carry no check, so they
// show none.
function reportCoverageSummary(coverage) {
  const requested = Number(coverage?.requested);
  if (!coverage || !Number.isInteger(requested) || requested < 1) return null;
  const missing = (Array.isArray(coverage.missing) ? coverage.missing : [])
    .map((item) => String(item?.name || "").trim()).filter(Boolean).slice(0, requested);
  return { requested, missing, ...(coverage.basis === "role" || coverage.basis === "plan" ? { basis: coverage.basis } : {}) };
}

// Which part of a continuous hire's plan a report is: "Part 3 of 10 ·
// Component inventory" or "Review of 10 parts".
function reportPartLabel(part) {
  const total = Number.isInteger(part?.total) && part.total > 0 ? ` of ${part.total}` : "";
  if (part?.kind === "review") return total ? `Review${total} parts` : "Review of the parts";
  if (part?.kind !== "part" || !Number.isInteger(part.number) || part.number < 1) return "";
  const title = String(part.title || "").replace(/\s+/g, " ").trim().slice(0, 80);
  return `Part ${part.number}${total}${title ? ` · ${title}` : ""}`;
}

/**
 * "Covers all 10 points in the brief", "Covers 9 of 10 points in the brief
 * (not covered: Starter code)", for a standing hire's round "Covers all 10
 * standard sections", or for a continuous hire's review "Covers all 10 parts
 * of the plan".
 */
export function specialistCoverageText(coverage) {
  if (!coverage || !Number.isInteger(coverage.requested) || coverage.requested < 1) return "";
  const missing = Array.isArray(coverage.missing) ? coverage.missing : [];
  const what = coverage.basis === "role" ? "standard sections" : coverage.basis === "plan" ? "parts of the plan" : "points in the brief";
  if (!missing.length) return `Covers all ${coverage.requested} ${what}`;
  const covered = Math.max(0, coverage.requested - missing.length);
  return `Covers ${covered} of ${coverage.requested} ${what} (not covered: ${missing.join(", ")})`;
}

// How every surface names a specialist role id such as "software_engineer":
// the roster label and badge ("Frontend Developer Agent", "</>"), so the chat
// never calls the same specialist by a second name.
export function specialistIdentity(role) {
  const id = String(role || "").trim();
  const spec = SPECIALISTS.find((entry) => entry.id === id);
  if (spec) return { id: spec.id, label: spec.displayLabel, shortCode: spec.shortCode };
  const words = id.replaceAll("_", " ").trim();
  return { id: id || "specialist", label: words ? words.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Specialist", shortCode: "AI" };
}

// Run steps (from execution.job.status) as chat tool events. A finished
// specialist step carries the full report in output_json.tool_output.
export function toolEventsFromSteps(steps = []) {
  return (Array.isArray(steps) ? steps : []).map((step) => ({
    name: step?.tool_key, status: step?.status, risk: step?.risk_level, error: step?.error_message,
    toolOutput: step?.output_json?.tool_output || null,
  }));
}

// A reopened chat stores only each step's name and status on the message, so
// a finished specialist run needs its report fetched back from its run.
export function needsSpecialistReport(message) {
  return message?.role === "assistant" && Boolean(message.jobId) && (message.toolEvents || []).some((event) =>
    event?.name === "delegate_to_specialist_agent" && event?.status === "completed" && !event?.toolOutput);
}

export function formatSpecialistTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
}

// The live specialist line names its state in plain words, not ledger states
// such as "linked".
const SPECIALIST_USAGE_STATUS = Object.freeze({
  awaiting_approval: "waiting for your approval", approved: "getting ready", linked: "getting ready",
  running: "working", completed: "finished", timed_out: "stopped at its time limit", failed: "stopped",
  declined: "declined", expired: "approval expired",
});
export const specialistUsageStatus = (status) => (typeof status === "string" && Object.hasOwn(SPECIALIST_USAGE_STATUS, status)
  ? SPECIALIST_USAGE_STATUS[status]
  : String(status || "").replaceAll("_", " "));

const knownNumber = (value) => value != null && value !== "" && Number.isFinite(Number(value));

// While a specialist works: who, what it is doing and the time used against
// the most it can work (20-75 seconds, whatever was approved: the approved
// minutes are a spending cap, not working time). No running price: it reads
// "₦0" for most of a run.
export function specialistLiveLine(usage) {
  if (!usage) return "";
  const { label } = specialistIdentity(usage.role);
  const state = specialistUsageStatus(usage.status);
  const limit = Number(usage.allocated_seconds) > 0 ? specialistWorkLimitSeconds(usage.allocated_seconds) : 0;
  const elapsed = Math.max(0, Number(usage.elapsed_seconds) || 0);
  // Settling can add a second or two past the limit; never show "80s of up to 1m 15s".
  const cap = limit && elapsed <= limit ? ` of up to ${formatSpecialistTime(limit)}` : "";
  return [label, state, `${formatSpecialistTime(elapsed)}${cap}`].filter(Boolean).join(" · ");
}

// What a specialist report comes to, saying so when it isn't being charged.
// Specialist work is priced per report (a flat price, paid from prepaid
// credit), so a report's amount is exact; a run that delivered nothing costs
// nothing. Older runs were valued by the time they used ("about").
export function specialistCostText({ amountMinor, currency = "NGN", chargingEnabled = BILLING_RELEASE.agenticTimeChargingEnabled, pricing = "" } = {}) {
  if (!knownNumber(amountMinor)) return "";
  if (Number(amountMinor) === 0) return "No charge";
  const money = formatMinorAsNaira(Number(amountMinor), currency || "NGN");
  // Only explicitly tagged reports use the new price. Historical hourly
  // amounts can coincidentally be multiples of the report price.
  if (pricing === "specialist-report-v1") return chargingEnabled ? `${money} from your specialist credit` : `${money} (not charged yet)`;
  return `about ${money}${chargingEnabled ? "" : " (not charged yet)"}`;
}

// Time used and what it comes to.
export function specialistSpendText({ seconds, ...cost } = {}) {
  return [knownNumber(seconds) ? formatSpecialistTime(seconds) : "", specialistCostText(cost)].filter(Boolean).join(" · ");
}

/**
 * One-line "what the deeper pass adds" copy for the compact specialist offer,
 * from the same offer the specialist's brief and report check are built from.
 */
export const SPECIALIST_OFFER_SUMMARY = Object.freeze(Object.fromEntries(
  Object.entries(SPECIALIST_OFFERS).map(([id, spec]) => [id, spec.summary]),
));

// Internal control prompts the chat sends on the user's behalf. They are kept
// verbatim for the server, but the thread shows them as compact event chips.
// "[JD BUILD BUSINESS]" is the company builder's Build tap (equal to
// LAUNCH_CONTROL_PREFIX in jd-launch-control.mjs).
const CONTROL_PROMPTS = [
  { kind: "approved_specialist", prefix: "[JD APPROVED SPECIALIST RUN]" },
  { kind: "team_plan", prefix: "[JD TEAM PLANNING PREVIEW]" },
  { kind: "build_business", prefix: "[JD BUILD BUSINESS]" },
];

export function describeControlPrompt(content) {
  const text = String(content || "");
  const match = CONTROL_PROMPTS.find((entry) => text.startsWith(entry.prefix));
  if (!match) return null;
  if (match.kind === "approved_specialist") {
    const role = (text.match(/\nSpecialist:\s*([a-z_]+)/) || [])[1] || "";
    // Rounds of a standing hire (Specialists page) carry their round number;
    // a continuous hire's also say which part of its plan they work on.
    const round = (text.match(/\nStanding assignment: round (\d+)/) || [])[1] || "";
    const plan = (text.match(/\nWork plan: (part \d+ of \d+|final review)/) || [])[1] || "";
    const task = (text.split(/\nApproved task:\n/)[1] || "").trim();
    const spec = SPECIALISTS.find((entry) => entry.id === role);
    const label = spec ? spec.displayLabel : role ? role.replaceAll("_", " ") : "Specialist";
    const step = plan || (round ? `round ${round}` : "");
    return { kind: match.kind, label: `Approved: ${label}${step ? ` · ${step}` : ""}`, detail: task, ...(round ? { round: Number(round) } : {}) };
  }
  if (match.kind === "build_business") {
    const name = ((text.match(/\nBusiness: ([^\n]{1,140})/) || [])[1] || "").trim();
    return { kind: match.kind, label: name ? `Build: ${name}` : "Build this business", detail: "", name };
  }
  const team = (text.match(/for the (.+?) \(\d+ proposed specialists/) || [])[1] || "specialist team";
  return { kind: match.kind, label: `Team plan requested: ${team}`, detail: "" };
}

export const isControlPrompt = (content) => describeControlPrompt(content) !== null;

// A failed approved run can be tried again with a fresh quote for the same
// specialist, task and time. Its approval was used up by the run that failed,
// so nothing starts again without a new approval. Rounds of a standing hire
// retry on their own schedule and get no one-off offer.
export function specialistRetryOffer(content) {
  const control = describeControlPrompt(content);
  if (!control || control.kind !== "approved_specialist" || control.round) return null;
  const text = String(content || "");
  const spec = SPECIALISTS.find((entry) => entry.id === (text.match(/\nSpecialist:\s*([a-z_]+)/) || [])[1]);
  const task = String(control.detail || "").trim();
  // The server quotes briefs of 20 to 5,000 characters; it quoted this one before.
  if (!spec || task.length < 20 || task.length > 5000) return null;
  return {
    id: spec.id, name: spec.name, displayLabel: spec.displayLabel, mode: "single",
    task, exactTask: task, objective: task, seconds: SPECIALIST_WORK_SECONDS_MAX, retry: true,
  };
}

// "Use the specialist", "start the agent", "get the analyst on it"... These name
// a specialist without restating the work, so the offer carries the objective
// forward from the user's most recent substantive request.
const SPECIALIST_FOLLOW_UP = /\b(specialists?|agents?|analysts?|advisors?|designers?|engineers?|planners?|reviewers?|experts?|deep[- ]?dive|go\s+deeper)\b/i;

export function resolveSpecialistOffer(userTexts = []) {
  const texts = (Array.isArray(userTexts) ? userTexts : []).map((value) => String(value || "").trim()).filter(Boolean);
  const last = texts[texts.length - 1] || "";
  if (!last || isControlPrompt(last)) return null;
  // The offer remembers which message it answers (the objective) and what
  // the user said just before it, so a short follow-up such as "An attendance
  // saas" still becomes a complete brief when a quote is requested.
  const withBrief = (recommendation, objectiveIndex) => ({
    ...recommendation,
    objective: texts[objectiveIndex],
    context: briefContext(texts.slice(0, objectiveIndex)),
  });
  const direct = recommendSpecialist(last);
  if (direct) return withBrief(direct, texts.length - 1);
  if (!SPECIALIST_FOLLOW_UP.test(last)) return null;
  for (let index = texts.length - 2; index >= Math.max(0, texts.length - 4); index -= 1) {
    if (isControlPrompt(texts[index])) continue;
    const found = recommendSpecialist(texts[index]);
    if (found) return withBrief(found, index);
  }
  return null;
}

// Server quote rules (public.jd_specialist_proposal_create): the task must be
// 20 to 5,000 characters. Briefs stay well inside both limits.
export const SPECIALIST_TASK_MIN = 20;
export const SPECIALIST_TASK_MAX = 1200;
const BRIEF_CONTEXT_ITEMS = 2;
const BRIEF_CONTEXT_CHARS = 280;

const squash = (value) => String(value || "").replace(/\s+/g, " ").trim();
const asSentence = (value) => (/[.!?]$/.test(value) ? value : `${value}.`);

// Up to two earlier user messages that carry meaning (not "ok" or "yes"),
// oldest first.
function briefContext(earlierTexts = []) {
  return earlierTexts
    .map(squash)
    .filter((text) => text.length >= 12 && !isControlPrompt(text))
    .slice(-BRIEF_CONTEXT_ITEMS)
    .map((text) => (text.length > BRIEF_CONTEXT_CHARS ? `${text.slice(0, BRIEF_CONTEXT_CHARS - 1).trimEnd()}…` : text));
}

/**
 * The brief a specialist is quoted and, once approved, run against. It names
 * what the chosen specialist adds, the user's objective and the conversation
 * context, so it is always a usable instruction (and always passes the
 * server's length rule) even when the user's last message was a few words.
 * It ends with the specialist's numbered deliverables, which the report must
 * answer one by one; a long objective is shortened, never that list.
 */
export function specialistQuoteTask(specialistId, recommendation = {}) {
  const objective = squash(recommendation?.objective || recommendation?.task) || "the request in this chat";
  const focus = SPECIALIST_OFFER_SUMMARY[specialistId] || "an independent specialist review";
  let brief = `${focus.charAt(0).toUpperCase()}${focus.slice(1)} for: ${asSentence(objective)}`;
  const context = (Array.isArray(recommendation?.context) ? recommendation.context : []).map(squash).filter((text) => text && text !== objective);
  if (context.length) brief += ` Earlier in this chat: ${context.map(asSentence).join(" ")}`;
  const deliver = specialistDeliverablesLine(specialistId);
  const room = SPECIALIST_TASK_MAX - (deliver ? deliver.length + 1 : 0);
  if (brief.length > room) brief = `${brief.slice(0, room - 1).trimEnd()}…`;
  return deliver ? `${brief} ${deliver}` : brief;
}

// The quote is served by the discovery service, whose errors speak about
// "discovery". Translate them into what happened to this quote.
const QUOTE_ERRORS = [
  [/rejected as invalid|quote request, duration and spend cap/i, "JD couldn't prepare this quote: the brief, specialist or time didn't fit the quote rules. Nothing was charged or started. Try again, or pick another specialist or time."],
  [/authority, independence or mode requirements/i, "Only workspace owners, admins and managers can request specialist quotes. Nothing was charged or started."],
  [/request conflict/i, "This quote changed while it was being prepared. Try again; nothing was charged or started."],
  [/not confirmed by the database/i, "JD couldn't confirm this quote. Reload the chat before trying again; nothing was charged."],
  [/could not complete this request safely|failed to send a request|non-2xx|networkerror|failed to fetch/i, "The quote service didn't respond. Try again in a moment; nothing was charged or started."],
];

// Approving or declining a quote: an expired or already-decided quote is a
// "request conflict" on the server.
const DECISION_ERRORS = [
  [/not enough (work|specialist) credits?/i, "Not enough work credits: this report needs 1 work credit free. Top up in Billing, then approve again. Nothing was charged or started."],
  [/rate limit|paced/i, "Specialist rounds are paced: up to 2 an hour and 4 a day, so a month's work can't run in one go. Nothing was started. Try again in a bit."],
  [/request conflict/i, "This quote has expired or was already decided. Get a fresh quote; nothing was charged or started."],
  [/authority, independence or mode requirements/i, "Only the owner or admin who requested this quote can approve it. Nothing was charged or started."],
  [/rejected as invalid/i, "JD couldn't record that decision. Try again; nothing was charged or started."],
  [/could not complete this request safely|failed to send a request|non-2xx|networkerror|failed to fetch/i, "The approval service didn't respond. Try again in a moment; nothing was charged or started."],
];

export function friendlyQuoteError(message, stage = "quote") {
  const text = String(message || "").trim();
  const table = stage === "decision" ? DECISION_ERRORS : QUOTE_ERRORS;
  const match = table.find(([pattern]) => pattern.test(text));
  if (match) return match[1];
  return text || (stage === "decision" ? "Approval could not be confirmed. Nothing was charged or started." : "JD could not verify the specialist quote. Nothing was charged or started.");
}

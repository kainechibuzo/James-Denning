import { AGENTIC_TIME_PRICE } from "../config/billing.mjs";
import {
  SPECIALIST_ROLES,
  SPECIALIST_DECISION_POLICY,
  assessSpecialistNeed,
  buildTurnSpecialistGuidance,
} from "../../supabase/functions/_shared/jd-specialist-policy.mjs";

const DEFAULT_AGENTIC_HOURLY_NGN = Number(AGENTIC_TIME_PRICE?.defaultRateMinorPerHour ?? 150_000) / 100;
const formatNaira = (amount) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount);

export { SPECIALIST_DECISION_POLICY, assessSpecialistNeed, buildTurnSpecialistGuidance };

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
    found.push({
      id: String(result.agent_id || result.agent_role || "specialist"),
      role: String(result.agent_role || "specialist").replaceAll("_", " "),
      status: String(result.status || "report_returned"),
      scope: String(result.execution_scope || "unknown"),
      report: result.report.trim(),
    });
  }
  return found;
}

/** One-line "what the deeper pass adds" copy for the compact specialist offer. */
export const SPECIALIST_OFFER_SUMMARY = Object.freeze({
  research_analyst: "market size, competitors, customer segments and pricing benchmarks",
  business_advisor: "positioning, business-model trade-offs and a go-to-market brief",
  finance_analyst: "a cash-flow forecast, unit economics and break-even point",
  operations_planner: "rollout steps, standard procedures and who does what",
  product_designer: "user journeys, key screens and accessibility checks",
  software_engineer: "architecture, data model and a staged build plan",
  security_reviewer: "a threat model, access rules and data-safety checks",
  quality_assurance: "a test plan, edge cases and a launch checklist",
});

// Internal control prompts the chat sends on the user's behalf. They are kept
// verbatim for the server, but the thread shows them as compact event chips.
const CONTROL_PROMPTS = [
  { kind: "approved_specialist", prefix: "[JD APPROVED SPECIALIST RUN]" },
  { kind: "team_plan", prefix: "[JD TEAM PLANNING PREVIEW]" },
];

export function describeControlPrompt(content) {
  const text = String(content || "");
  const match = CONTROL_PROMPTS.find((entry) => text.startsWith(entry.prefix));
  if (!match) return null;
  if (match.kind === "approved_specialist") {
    const role = (text.match(/\nSpecialist:\s*([a-z_]+)/) || [])[1] || "";
    const minutes = (text.match(/\nApproved allocation:\s*(\d+)\s*minutes/) || [])[1] || "";
    // Rounds of a standing hire (Specialists page) carry their round number.
    const round = (text.match(/\nStanding assignment: round (\d+)/) || [])[1] || "";
    const task = (text.split(/\nApproved task:\n/)[1] || "").trim();
    const spec = SPECIALISTS.find((entry) => entry.id === role);
    const label = spec ? spec.displayLabel : role ? role.replaceAll("_", " ") : "Specialist";
    return { kind: match.kind, label: `Approved: ${label}${round ? ` · round ${round}` : ""}${minutes ? ` · up to ${minutes} min` : ""}`, detail: task, ...(round ? { round: Number(round) } : {}) };
  }
  const team = (text.match(/for the (.+?) \(\d+ proposed specialists/) || [])[1] || "specialist team";
  return { kind: match.kind, label: `Team plan requested: ${team}`, detail: "" };
}

export const isControlPrompt = (content) => describeControlPrompt(content) !== null;

// A failed approved run can be tried again with a fresh quote for the same
// specialist, task and time. Its approval was used up by the run that failed,
// so nothing starts again without a new approval. Rounds of a standing hire
// retry on their own schedule and get no one-off offer.
const RETRY_ALLOCATIONS = [900, 1800, 3600, 7200];
export function specialistRetryOffer(content) {
  const control = describeControlPrompt(content);
  if (!control || control.kind !== "approved_specialist" || control.round) return null;
  const text = String(content || "");
  const spec = SPECIALISTS.find((entry) => entry.id === (text.match(/\nSpecialist:\s*([a-z_]+)/) || [])[1]);
  const task = String(control.detail || "").trim();
  // The server quotes briefs of 20 to 5,000 characters; it quoted this one before.
  if (!spec || task.length < 20 || task.length > 5000) return null;
  const seconds = Number((text.match(/\nApproved allocation:\s*(\d+)\s*minutes/) || [])[1] || 0) * 60;
  return {
    id: spec.id, name: spec.name, displayLabel: spec.displayLabel, mode: "single",
    task, exactTask: task, objective: task, seconds: RETRY_ALLOCATIONS.includes(seconds) ? seconds : 1800, retry: true,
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
 */
export function specialistQuoteTask(specialistId, recommendation = {}) {
  const objective = squash(recommendation?.objective || recommendation?.task) || "the request in this chat";
  const focus = SPECIALIST_OFFER_SUMMARY[specialistId] || "an independent specialist review";
  let brief = `${focus.charAt(0).toUpperCase()}${focus.slice(1)} for: ${asSentence(objective)}`;
  const context = (Array.isArray(recommendation?.context) ? recommendation.context : []).map(squash).filter((text) => text && text !== objective);
  if (context.length) brief += ` Earlier in this chat: ${context.map(asSentence).join(" ")}`;
  return brief.length > SPECIALIST_TASK_MAX ? `${brief.slice(0, SPECIALIST_TASK_MAX - 1).trimEnd()}…` : brief;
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

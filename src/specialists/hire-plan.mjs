// Hire planner for the Specialists page: the options a customer picks from,
// the most a schedule can use (mirrors jd_specialist_hire_create, so the
// figure shown before approval is the figure the database records), and how
// a hire's state reads in the list. Pure functions; no network.
import { SPECIALISTS, SPECIALIST_OFFER_SUMMARY, SPECIALIST_WORK_SECONDS_MAX } from "../chat/agent-recommendations.mjs";
import { SPECIALIST_OFFERS } from "../../supabase/functions/_shared/jd-specialist-policy.mjs";
import { continuousHirePlan } from "../../supabase/functions/_shared/jd-specialist-briefs.mjs";
import { SPECIALIST_REPORT_PRICE_MINOR } from "../config/billing.mjs";

export const HIRE_BRIEF_MIN = 20;
export const HIRE_BRIEF_MAX = 2000;

// "Continuously" works through a plan one part per round, back to back (the
// database looks for the next part every minute), so for the most a schedule
// can use it reads like a round a minute: the daily cap binds.
export const CADENCE_OPTIONS = Object.freeze([
  { id: "once", label: "Once", seconds: null, every: "One round" },
  { id: "continuous", label: "Continuously", seconds: 60, every: "Continuously" },
  { id: "hourly", label: "Every hour", seconds: 3600, every: "Every hour" },
  { id: "every_6_hours", label: "Every 6 hours", seconds: 21600, every: "Every 6 hours" },
  { id: "daily", label: "Daily", seconds: 86400, every: "Every day" },
  { id: "weekly", label: "Weekly", seconds: 604800, every: "Every week" },
]);
// Hire create still requires 300–14400 seconds (HIRE_ROUND_MIN_SECONDS). Work
// always stops at SPECIALIST_WORK_SECONDS_MAX (~75s); 300 is the smallest
// allocation the database will store, not how long a round works.
export const HIRE_ROUND_SECONDS = 300;
export const ROUND_OPTIONS = Object.freeze([HIRE_ROUND_SECONDS]);
export const DAILY_CAP_OPTIONS = Object.freeze([3600, 7200, 14400, 28800, 86400]);
// Each round is one report, so a daily cap is a number of reports a day: the
// server takes that many rounds' time and reads it back the same way
// (jd_specialist_hire_reports_per_day).
export const REPORTS_PER_DAY_OPTIONS = Object.freeze([1, 2, 4, 8, 16]);
/** The sheet's default: up to 8 reports a day. Work credits still pace 2/hour, 4/day. */
export const DEFAULT_REPORTS_PER_DAY = 8;
// The most rounds a schedule can run in a day; continuous work runs back to back.
const ROUNDS_PER_DAY = Object.freeze({ once: 1, hourly: 24, every_6_hours: 4, daily: 1, weekly: 1, continuous: Infinity });
export const roundsPerDayFor = (cadence) => ROUNDS_PER_DAY[cadence] ?? 1;
/** Only a schedule that can run more than one round a day has reports a day to choose. */
export const choosesReportsPerDay = (cadence) => roundsPerDayFor(cadence) > 1;
export const DURATION_OPTIONS = Object.freeze([1, 3, 7, 14, 30, 90]);
export const DEFAULTS = Object.freeze({
  cadence: "daily",
  roundSeconds: HIRE_ROUND_SECONDS,
  dailyCapSeconds: HIRE_ROUND_SECONDS * DEFAULT_REPORTS_PER_DAY,
  durationDays: 7,
});

/**
 * The schedules this workspace can approve. Continuous hires need the server
 * that writes their plan and a database that takes them; the hire list says
 * when both are live (continuous_available), and until then they stay hidden.
 */
export function cadenceOptions(hiring) {
  return hiring?.continuous_available === true ? CADENCE_OPTIONS : CADENCE_OPTIONS.filter((option) => option.id !== "continuous");
}

/** The schedule a new hire starts on: continuous work where it is available. */
export function defaultCadence(hiring) {
  return hiring?.continuous_available === true ? "continuous" : DEFAULTS.cadence;
}

// Under "How often" when "Continuously" is chosen, and in the cost summary.
export const CONTINUOUS_NOTE = "It works through a plan one part per round, back to back. When every part is done it pulls them together, then waits on standby until you add more work.";
export const CONTINUOUS_COST_NOTE = "It stops when the plan is done, and starts again when you add work (a report per new part, plus a review). Pause or stop it any time.";

/** The role's standard parts: a continuous hire's plan unless the brief numbers its own. */
export function planParts(role) {
  const offer = Object.prototype.hasOwnProperty.call(SPECIALIST_OFFERS, role) ? SPECIALIST_OFFERS[role] : null;
  return offer ? [...offer.deliverables] : [];
}

/** "The plan: its 10 standard parts (Screens and routes, Key user flows, ...), or your own numbered list." */
export function planPreview(role) {
  const parts = planParts(role);
  if (!parts.length) return "";
  const shown = parts.slice(0, 3).join(", ");
  return `The plan: its ${parts.length} standard parts (${shown}${parts.length > 3 ? ", …" : ""}), or number your own in the brief (1. …, 2. …).`;
}

// Shown on the hire sheet: a round is one short report, not a 15–120 minute job.
export const ROUND_CAP_NOTE = `Each round is one report, about ${SPECIALIST_WORK_SECONDS_MAX} seconds of work. Deeper work takes more rounds.`;
export { SPECIALIST_WORK_SECONDS_MAX };

/** What each specialist is good for, with a ready-to-edit example brief. */
export const SPECIALIST_EXAMPLES = Object.freeze({
  research_analyst: "Track competitor pricing for attendance software in Lagos and flag changes worth acting on.",
  business_advisor: "Review our go-to-market plan and suggest the next three moves, with the reasoning for each.",
  finance_analyst: "Update our cash-flow forecast from the figures in this brief and flag risks to our runway.",
  operations_planner: "Turn our launch checklist into a weekly plan with owners, deadlines and dependencies.",
  product_designer: "Review our signup journey and list the fixes most likely to lift conversions.",
  software_engineer: "Turn our attendance app idea into screens, components and starter code a developer can build from.",
  security_reviewer: "Review how we collect and store customer data and list the risks to fix first.",
  quality_assurance: "Write a test plan and launch checklist for our new mobile app release.",
  outreach_specialist: "Find 20 logistics buyers in Lagos and write the first email, two follow-ups and a WhatsApp post to reach them.",
});

export const HIRE_ROSTER = Object.freeze(SPECIALISTS.map((spec) => Object.freeze({
  id: spec.id,
  label: spec.displayLabel,
  shortCode: spec.shortCode,
  summary: capitalise(SPECIALIST_OFFER_SUMMARY[spec.id] || spec.whenToCall),
  example: SPECIALIST_EXAMPLES[spec.id] || "",
})));

export function rosterEntry(id) {
  return HIRE_ROSTER.find((entry) => entry.id === id) || null;
}

function capitalise(text) {
  const value = String(text || "").trim();
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : "";
}

export function formatNaira(minor) {
  const amount = Math.round(Number(minor || 0)) / 100;
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount);
}

export function formatDuration(seconds) {
  const value = Math.max(0, Math.round(Number(seconds || 0)));
  if (value < 60) return value === 0 ? "0 min" : "under 1 min";
  if (value < 3600) return `${Math.round(value / 60)} min`;
  const hours = value / 3600;
  return Number.isInteger(hours) ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${hours.toFixed(1)} hours`;
}

/** Seconds as "3 s", "1 min 34 s", "12 min", "1 h 5 min": time actually used. */
export function formatElapsed(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  if (value < 60) return `${value} s`;
  if (value < 3600) {
    const minutes = Math.floor(value / 60), rest = value % 60;
    return minutes < 10 && rest ? `${minutes} min ${rest} s` : `${Math.round(value / 60)} min`;
  }
  const hours = Math.floor(value / 3600), minutes = Math.round((value % 3600) / 60);
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

export function formatDays(days) {
  return days === 7 ? "1 week" : days === 14 ? "2 weeks" : `${days} ${days === 1 ? "day" : "days"}`;
}

export function deviceTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos";
  } catch {
    return "Africa/Lagos";
  }
}

// Calendar date (YYYY-MM-DD) of an instant in a time zone.
function localDate(instant, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const pick = (type) => parts.find((part) => part.type === type)?.value;
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/** Reports a day a daily cap allows: whole rounds of its time, at least one. */
export function reportsPerDay(roundSeconds, dailyCapSeconds) {
  const round = Math.max(1, Number(roundSeconds) || 0);
  return Math.max(1, Math.floor((Number(dailyCapSeconds) || 0) / round));
}

/** Reports a continuous hire's plan comes to: one per part plus the final review. */
export function planReports(partCount) {
  const parts = Math.max(0, Number(partCount) || 0);
  return parts + (parts >= 2 ? 1 : 0);
}

/** The plan a continuous hire starts with, as the server writes it from the brief. */
export function continuousPlanFor(brief, role) {
  const plan = continuousHirePlan(String(brief || "").trim(), role);
  return plan?.items?.length ? plan.items : planParts(role);
}

/**
 * The most a schedule can cost, priced per report (each round is one report):
 * its reports a day on each local day it can run, never more than its rounds
 * can take (the first round runs now); a continuous hire's is its plan, a
 * report per part plus the final review. Mirrors jd_specialist_hire_create.
 */
export function hireMaximum({ cadence, roundSeconds, dailyCapSeconds, durationDays, priceMinor = SPECIALIST_REPORT_PRICE_MINOR, planPartCount = 0, timezone = "Africa/Lagos", now = new Date() }) {
  const price = Number(priceMinor) > 0 ? Number(priceMinor) : SPECIALIST_REPORT_PRICE_MINOR;
  const round = Number(roundSeconds || 0);
  const option = CADENCE_OPTIONS.find((entry) => entry.id === cadence);
  if (!option || !option.seconds) {
    return { endsAt: null, dailySeconds: round, totalSeconds: round, reportsPerDay: 1, totalReports: 1, dailyAmountMinor: price, totalAmountMinor: price, rounds: 1, priceMinor: price };
  }
  const endsAt = new Date(now.getTime() + Number(durationDays || 0) * 86400000);
  const span = (endsAt.getTime() - now.getTime()) / 1000;
  const rounds = 1 + Math.floor(span / option.seconds);
  const days = Math.round((Date.parse(localDate(endsAt, timezone)) - Date.parse(localDate(now, timezone))) / 86400000) + 1;
  // The total is exactly the database's; a day can't hold more reports than
  // the schedule has rounds that day (a daily schedule: one).
  const perDay = reportsPerDay(round, dailyCapSeconds);
  const totalReports = cadence === "continuous" ? planReports(planPartCount) : Math.min(rounds, days * perDay);
  const shownPerDay = Math.min(perDay, roundsPerDayFor(cadence));
  return {
    endsAt,
    dailySeconds: Number(dailyCapSeconds || 0),
    totalSeconds: totalReports * round,
    reportsPerDay: shownPerDay,
    totalReports,
    dailyAmountMinor: shownPerDay * price,
    totalAmountMinor: totalReports * price,
    rounds,
    priceMinor: price,
  };
}

/** The stored round length, if the workspace's agent-time limit allows it. */
export function roundOptions(ceilingSeconds = 3600) {
  const ceiling = Number(ceilingSeconds || 3600);
  if (HIRE_ROUND_SECONDS <= ceiling) return [HIRE_ROUND_SECONDS];
  // Below the stored hire floor the workspace cannot hire; still one value so
  // the sheet has something to send (the server rejects it).
  return [HIRE_ROUND_SECONDS];
}

/** Reports a day on offer with rounds of this length: each is that many rounds' time, at most a day. */
export function reportsPerDayOptions(roundSeconds) {
  const round = Number(roundSeconds || 0);
  if (!(round > 0)) return [];
  return REPORTS_PER_DAY_OPTIONS.filter((reports) => reports * round >= 300 && reports * round <= 86400);
}

/** Daily caps as up to 1, 2, 4, 8 or 16 reports a day (each that many rounds' time). */
export function dailyCapOptions(roundSeconds) {
  return reportsPerDayOptions(roundSeconds).map((reports) => reports * Number(roundSeconds));
}

/**
 * The daily cap for up to `reports` a day with rounds of this length: the
 * nearest count on offer at or under it. The choice is kept as reports, so a
 * shorter round never quietly allows more reports (and cost) a day.
 */
export function dailyCapFor(roundSeconds, reports) {
  const options = reportsPerDayOptions(roundSeconds);
  if (!options.length) return 0;
  const chosen = [...options].reverse().find((count) => count <= Number(reports)) ?? options[0];
  return chosen * Number(roundSeconds);
}

/** "1 report" / "8 reports". */
export function reportCount(count) {
  const value = Math.max(0, Math.round(Number(count) || 0));
  return `${value.toLocaleString("en-NG")} ${value === 1 ? "report" : "reports"}`;
}

/** The agent.hire.create payload for the approved form. */
export function hireRequest({ requestId, specialist, brief, businessId = null, cadence, roundSeconds, dailyCapSeconds, durationDays, rateMinorPerHour, timezone, now = new Date() }) {
  const repeating = cadence !== "once";
  return {
    action: "agent.hire.create",
    confirm: true,
    requestId,
    specialist,
    brief: String(brief || "").trim(),
    ...(businessId ? { businessId } : {}),
    cadence,
    roundSeconds,
    dailyCapSeconds: repeating ? dailyCapSeconds : null,
    endsAt: repeating ? new Date(now.getTime() + durationDays * 86400000).toISOString() : null,
    timezone,
    rateMinorPerHour,
  };
}

export const WORK_MIN = 3;
export const WORK_MAX = 2000;

/** The agent.hire.add_work payload: more work for a continuous hire. */
export function addWorkRequest({ requestId, hireId, work }) {
  return { action: "agent.hire.add_work", confirm: true, requestId, hireId, work: String(work || "").trim() };
}

export function validateWork(work) {
  const length = String(work || "").trim().length;
  if (length < WORK_MIN) return "Say what the specialist should do next.";
  if (length > WORK_MAX) return `Keep it under ${WORK_MAX.toLocaleString("en-GB")} characters.`;
  return "";
}

export function validateBrief(brief) {
  const length = String(brief || "").trim().length;
  if (length < HIRE_BRIEF_MIN) return `Write at least ${HIRE_BRIEF_MIN} characters so the specialist knows what to do.`;
  if (length > HIRE_BRIEF_MAX) return `Keep the brief under ${HIRE_BRIEF_MAX.toLocaleString("en-GB")} characters.`;
  return "";
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "in 12 min", "at 14:00", "tomorrow at 00:00", "on Sun 13 Dec". */
export function formatWhen(iso, now = new Date()) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const minutes = Math.round((at.getTime() - now.getTime()) / 60000);
  if (minutes <= 1) return "in a moment";
  if (minutes < 60) return `in ${minutes} min`;
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (sameDay(at, now)) return `at ${time}`;
  const tomorrow = new Date(now.getTime() + 86400000);
  if (sameDay(at, tomorrow)) return `tomorrow at ${time}`;
  return `on ${at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`;
}

export function formatDate(iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** "Every day · until Sun 13 Dec", or "One round". The caps are in limitsSummary(). */
export function scheduleSummary(hire) {
  const option = CADENCE_OPTIONS.find((entry) => entry.id === hire?.cadence);
  if (!option) return "";
  if (!option.seconds) return option.every;
  return `${option.every} · until ${formatDate(hire.ends_at)}`;
}

/**
 * What a hire may use and what today has used. A round is one report (~75
 * seconds of work); the stored round_seconds value is not shown as working
 * time (it once read "up to 15 min a round" beside a 3-second round). While a
 * round works its whole stored allocation is held, so today's use waits until
 * the round settles.
 */
export function limitsSummary(hire) {
  if (!hire) return "";
  if (hire.cadence === "once") return `One report · about ${SPECIALIST_WORK_SECONDS_MAX} seconds of work`;
  // Priced per report: the daily cap reads as reports a day, never more than
  // the schedule has rounds (a daily or weekly hire makes one report a round).
  const perDay = Number.isInteger(hire.max_reports_per_day) ? hire.max_reports_per_day : reportsPerDay(hire.round_seconds, hire.daily_cap_seconds);
  const reports = hire.cadence === "weekly" ? "1 report a week" : hire.cadence === "daily" ? "1 report a day"
    : `up to ${reportCount(Math.min(perDay, roundsPerDayFor(hire.cadence)))} a day`;
  const caps = `${reports}, one report a round`;
  if (isWorking(hire)) return `Caps: ${caps}`;
  if (Number.isInteger(hire.reports_today)) {
    return `Today: ${hire.reports_today ? reportCount(hire.reports_today) : "no reports yet"} · caps: ${caps}`;
  }
  const used = Math.max(0, Math.round(Number(hire.used_today_seconds) || 0));
  // Hours read like the caps beside them ("1 hour", not "1 h").
  const usedText = !used ? "none yet" : used >= 3600 ? formatDuration(used) : formatElapsed(used);
  return `Used today: ${usedText} · caps: ${caps}`;
}

const PAUSE_REASONS = Object.freeze({
  paused_by_user: "Paused",
  subscription_inactive: "Paused: the subscription isn't active",
  approver_unavailable: "Paused: needs an owner or admin to resume it",
  workspace_ceiling: "Paused: its cap per round is above the workspace's agent-time limit",
  rounds_failing: "Paused: the last 3 rounds failed",
  dispatch_failed: "Paused: rounds couldn't start",
});

const WORKING = new Set(["queued", "planning", "running", "awaiting_approval"]);
// The worker's error code when JD's AI account has run out of credit.
const OUT_OF_CREDIT = "provider_out_of_credit";

// "Round 3" (or "Part 3 of 10", "Review of the parts"), or once it has
// settled "Round 3 · 52 s of specialist time".
function roundSummary(round, total = 0) {
  const label = round.kind === "part" && round.part_number
    ? `Part ${round.part_number}${total ? ` of ${total}` : ""}`
    : round.kind === "review" ? "Review of the parts" : `Round ${round.round_number}`;
  const seconds = Math.round(Number(round.actual_seconds) || 0);
  const settled = ["completed", "timed_out"].includes(round.proposal_status) && !WORKING.has(round.run_status);
  return settled && seconds > 0 ? `${label} · ${formatElapsed(seconds)} of specialist time` : label;
}

const whole = (value) => (Number.isInteger(value) && value > 0 ? value : 0);

/**
 * Where a continuous hire's plan stands: { total, done, working, reviewed,
 * items: [{ n, title, state: done | working | next | todo }] }, or null for
 * any other hire. A part in progress is not done yet.
 */
export function planState(hire) {
  if (hire?.cadence !== "continuous") return null;
  const titles = (Array.isArray(hire.plan) ? hire.plan : []).filter((item) => typeof item === "string" && item.trim());
  const progress = hire.progress || {};
  const total = whole(progress.parts_total) || titles.length;
  const last = hire.last_round || null;
  const inFlight = Boolean(last && WORKING.has(last.run_status));
  const working = inFlight && last.kind === "part" ? whole(last.part_number) : 0;
  const reached = Math.min(whole(progress.parts_done), total);
  const done = working && working <= reached ? working - 1 : reached;
  const reviewing = inFlight && last.kind === "review";
  const reviewed = Math.min(whole(progress.reviewed_through), total);
  const items = titles.map((title, index) => {
    const n = index + 1;
    const state = n <= done ? "done" : n === working ? "working" : n === done + 1 && !working ? "next" : "todo";
    return { n, title, state };
  });
  return { total, done, working, reviewing, reviewed, items };
}

/** "Plan: 3 of 10 parts done", "Plan: all 10 parts done and pulled together". */
export function planSummary(hire) {
  const plan = planState(hire);
  if (!plan || !plan.total) return "";
  if (plan.done >= plan.total) {
    return plan.reviewed >= plan.total || plan.total < 2 ? `Plan: all ${plan.total} parts done${plan.total >= 2 ? " and pulled together" : ""}` : `Plan: all ${plan.total} parts done`;
  }
  return `Plan: ${plan.done} of ${plan.total} parts done`;
}

/**
 * How a hire reads in the list. tone: working | scheduled | waiting | paused | ended | attention.
 */
export function hireStatus(hire, now = new Date()) {
  const last = hire?.last_round || null;
  const plan = planState(hire);
  const roundNote = last?.round_number ? roundSummary(last, plan?.total || 0) : "";
  if (last && WORKING.has(last.run_status)) {
    // Pausing or stopping never interrupts a round in progress: it finishes,
    // and no new round starts.
    if (hire?.status === "paused") return { tone: "working", label: "Pausing after this round", detail: roundNote };
    if (hire?.status === "stopped") return { tone: "working", label: "Stopping after this round", detail: roundNote };
    if (plan?.working) return { tone: "working", label: `Working on part ${plan.working} of ${plan.total}`, detail: last.part_title || plan.items[plan.working - 1]?.title || "" };
    if (plan?.reviewing) return { tone: "working", label: "Pulling the parts together", detail: `A review of all ${plan.total} parts` };
    return { tone: "working", label: "Working now", detail: roundNote };
  }
  const lastFailed = last && ["failed", "cancelled"].includes(last.run_status);
  // The server adds the failed run's error code; out of AI credit is said
  // plainly, because nothing about the hire itself is wrong.
  const outOfCredit = Boolean(lastFailed && last.error_code === OUT_OF_CREDIT);
  const failNote = !lastFailed ? ""
    : outOfCredit ? (plan ? "The last part couldn't run because JD's AI credit had run out. It will run again." : "The last round couldn't run because JD's AI credit had run out.")
    : plan ? "The last part failed and will run again. Open its chat for details." : "The last round failed. Open its chat for details.";
  if (hire?.status === "active") {
    if (plan && hire.waiting_reason === "standby") {
      return { tone: "scheduled", label: "Plan done · on standby", detail: `All ${plan.total} parts are in its chat. Add work to start it again.` };
    }
    if (hire.waiting_reason === "daily_cap_reached") return { tone: "waiting", label: "Daily cap reached", detail: `Resumes ${formatWhen(hire.next_run_at, now)}` };
    if (hire.waiting_reason === "credit_approval_required") return { tone: "attention", label: "New approval needed", detail: "This hire was approved before paid reports started. Stop it and approve a new hire to continue at the per-report price." };
    if (hire.waiting_reason === "credit_low") return { tone: "attention", label: "Waiting for credit", detail: "Its next round needs 1 work credit. Top up in Billing and it carries on by itself." };
    if (hire.waiting_reason === "rate_limited") return { tone: "waiting", label: "Pacing specialist work", detail: `Rounds are paced so a month's work can't run in one go. Tries again ${formatWhen(hire.next_run_at, now)}.` };
    if (hire.waiting_reason === "capacity_busy") return { tone: "waiting", label: "Waiting for agent time", detail: `Other specialists are using the workspace's limit. Tries again ${formatWhen(hire.next_run_at, now)}.` };
    if (hire.waiting_reason === "retry_after_error") return { tone: "attention", label: "Retrying soon", detail: `The last attempt to start a round failed. Tries again ${formatWhen(hire.next_run_at, now)}.` };
    if (!last) return { tone: "scheduled", label: "Starting", detail: plan ? `Part 1 of ${plan.total} is about to start.` : "The first round is about to start." };
    if (plan) {
      const label = plan.done < plan.total ? `Next: part ${plan.done + 1} of ${plan.total}` : "Next: a review of the parts";
      return { tone: lastFailed ? "attention" : "scheduled", label, detail: failNote || roundNote };
    }
    return { tone: lastFailed ? "attention" : "scheduled", label: `Next round ${formatWhen(hire.next_run_at, now)}`, detail: failNote || roundNote };
  }
  if (hire?.status === "paused") {
    if (hire.status_reason === "rounds_failing" && outOfCredit) {
      return { tone: "attention", label: "Paused: JD's AI credit ran out", detail: "Its rounds couldn't run because JD's AI credit had run out. Resume it to try again." };
    }
    return { tone: hire.status_reason === "paused_by_user" ? "paused" : "attention", label: PAUSE_REASONS[hire.status_reason] || "Paused", detail: failNote };
  }
  if (hire?.status === "stopped") return { tone: "ended", label: "Stopped", detail: roundNote };
  if (hire?.status === "finished") {
    if (lastFailed) return { tone: "attention", label: "Finished", detail: failNote };
    return { tone: "ended", label: hire.status_reason === "single_round" ? "Done" : "Finished: reached its end date", detail: roundNote };
  }
  return { tone: "ended", label: "Unavailable", detail: "" };
}

export function hireActions(hire) {
  if (!hire) return [];
  // A continuous hire takes more work while it is running or paused.
  const more = hire.cadence === "continuous" ? ["add_work"] : [];
  if (hire.status === "active") return [...more, "pause", "stop"];
  if (hire.status === "paused") return [...more, "resume", "stop"];
  return [];
}

function lastRoundOutOfAiCredit(hire) {
  const last = hire?.last_round;
  return Boolean(last && ["failed", "cancelled"].includes(last.run_status) && last.error_code === OUT_OF_CREDIT);
}

/**
 * What unblocks this hire, if anything: a work-credit top-up (it retries on
 * its own after that) or a resume after JD's AI credit ran out.
 */
export function hireRecoveryAction(hire) {
  if (!hire) return null;
  if (hire.status === "active" && hire.waiting_reason === "credit_low") return "topup";
  if (hire.status === "paused" && hire.status_reason === "rounds_failing" && lastRoundOutOfAiCredit(hire)) return "resume";
  return null;
}

export function isWorking(hire) {
  return Boolean(hire?.last_round && WORKING.has(hire.last_round.run_status));
}

// Why direct hiring is switched off, in the server's own terms. Hiring ships
// in two halves (the server functions and a database update) and the server
// names the missing half; an older server doesn't know the action at all.
// Each case gets its own sentence, so the page never blames a half that is
// already live (it once said "server update" while the database was missing).
const STILL_IN_CHAT = " You can still ask for a specialist in any chat.";
export function hiringUnavailableNotice(message = "") {
  const text = String(message || "").trim();
  if (/unsupported action/i.test(text)) return `Hiring specialists directly needs the latest server update, which isn't running yet.${STILL_IN_CHAT}`;
  if (/database update/i.test(text)) return `Hiring specialists directly is waiting for its database update, which hasn't been applied yet.${STILL_IN_CHAT}`;
  if (/switched on|not enabled/i.test(text)) return `Hiring specialists directly isn't switched on for this workspace yet.${STILL_IN_CHAT}`;
  return `${text ? (/[.!?]$/.test(text) ? text : `${text}.`) : "Hiring specialists directly isn't available right now."}${STILL_IN_CHAT}`;
}

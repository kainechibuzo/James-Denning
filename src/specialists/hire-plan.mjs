// Hire planner for the Specialists page: the options a customer picks from,
// the most a schedule can use (mirrors jd_specialist_hire_create, so the
// figure shown before approval is the figure the database records), and how
// a hire's state reads in the list. Pure functions; no network.
import { SPECIALISTS, SPECIALIST_OFFER_SUMMARY, SPECIALIST_WORK_SECONDS_MAX } from "../chat/agent-recommendations.mjs";

export const HIRE_BRIEF_MIN = 20;
export const HIRE_BRIEF_MAX = 2000;

export const CADENCE_OPTIONS = Object.freeze([
  { id: "once", label: "Once", seconds: null, every: "One round" },
  { id: "hourly", label: "Every hour", seconds: 3600, every: "Every hour" },
  { id: "every_6_hours", label: "Every 6 hours", seconds: 21600, every: "Every 6 hours" },
  { id: "daily", label: "Daily", seconds: 86400, every: "Every day" },
  { id: "weekly", label: "Weekly", seconds: 604800, every: "Every week" },
]);
export const ROUND_OPTIONS = Object.freeze([900, 1800, 3600, 7200]);
export const DAILY_CAP_OPTIONS = Object.freeze([3600, 7200, 14400, 28800, 86400]);
export const DURATION_OPTIONS = Object.freeze([1, 3, 7, 14, 30, 90]);
export const DEFAULTS = Object.freeze({ cadence: "daily", roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7 });

// The hire sheet's note under "Cap per round". A round's specialist work
// stops after about 75 seconds whatever the cap (specialistWorkLimitSeconds),
// so the cap bounds spending; it is not how long a round works.
export const ROUND_CAP_NOTE = `The most one round may use, not how long it works: a round's work stops after about ${SPECIALIST_WORK_SECONDS_MAX} seconds, and only the time it uses counts.`;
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

/**
 * The most a schedule can use: the daily cap on each local day it can run,
 * never more than its rounds can take (the first round runs now). Mirrors
 * jd_specialist_hire_create.
 */
export function hireMaximum({ cadence, roundSeconds, dailyCapSeconds, durationDays, rateMinorPerHour, timezone = "Africa/Lagos", now = new Date() }) {
  const rate = Number(rateMinorPerHour || 0);
  const option = CADENCE_OPTIONS.find((entry) => entry.id === cadence);
  if (!option || !option.seconds) {
    const total = Number(roundSeconds || 0);
    return { endsAt: null, dailySeconds: total, totalSeconds: total, dailyAmountMinor: Math.round((total * rate) / 3600), totalAmountMinor: Math.round((total * rate) / 3600), rounds: 1 };
  }
  const endsAt = new Date(now.getTime() + Number(durationDays || 0) * 86400000);
  const span = (endsAt.getTime() - now.getTime()) / 1000;
  const rounds = 1 + Math.floor(span / option.seconds);
  const days = Math.round((Date.parse(localDate(endsAt, timezone)) - Date.parse(localDate(now, timezone))) / 86400000) + 1;
  const daily = Number(dailyCapSeconds || 0);
  const totalSeconds = Math.min(rounds * Number(roundSeconds || 0), days * daily);
  return {
    endsAt,
    dailySeconds: daily,
    totalSeconds,
    dailyAmountMinor: Math.round((daily * rate) / 3600),
    totalAmountMinor: Math.round((totalSeconds * rate) / 3600),
    rounds,
  };
}

/** Round lengths the workspace's agent-time limit allows. */
export function roundOptions(ceilingSeconds = 3600) {
  const allowed = ROUND_OPTIONS.filter((seconds) => seconds <= Number(ceilingSeconds || 3600));
  return allowed.length ? allowed : [Math.max(300, Math.min(Number(ceilingSeconds || 3600), 900))];
}

export function dailyCapOptions(roundSeconds) {
  return DAILY_CAP_OPTIONS.filter((seconds) => seconds >= Number(roundSeconds || 0));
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
 * What a hire may use and what today has used: "Used today: 52 s · caps:
 * 30 min a round, 4 hours a day". The caps bound spending, not working time:
 * a round's specialist work stops after about 75 seconds (it once read "up to
 * 15 min a round" beside a 3-second round). While a round works its whole cap
 * is held for it, so today's use waits until the round settles.
 */
export function limitsSummary(hire) {
  if (!hire) return "";
  const round = formatDuration(hire.round_seconds);
  if (hire.cadence === "once") return `Cap: ${round}`;
  const caps = `${round} a round, ${formatDuration(hire.daily_cap_seconds)} a day`;
  if (isWorking(hire)) return `Caps: ${caps}`;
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

// "Round 3", or once it has settled "Round 3 · 52 s of specialist time".
function roundSummary(round) {
  const label = `Round ${round.round_number}`;
  const seconds = Math.round(Number(round.actual_seconds) || 0);
  const settled = ["completed", "timed_out"].includes(round.proposal_status) && !WORKING.has(round.run_status);
  return settled && seconds > 0 ? `${label} · ${formatElapsed(seconds)} of specialist time` : label;
}

/**
 * How a hire reads in the list. tone: working | scheduled | waiting | paused | ended | attention.
 */
export function hireStatus(hire, now = new Date()) {
  const last = hire?.last_round || null;
  const roundNote = last?.round_number ? roundSummary(last) : "";
  if (last && WORKING.has(last.run_status)) {
    // Pausing or stopping never interrupts a round in progress: it finishes,
    // and no new round starts.
    if (hire?.status === "paused") return { tone: "working", label: "Pausing after this round", detail: roundNote };
    if (hire?.status === "stopped") return { tone: "working", label: "Stopping after this round", detail: roundNote };
    return { tone: "working", label: "Working now", detail: roundNote };
  }
  const lastFailed = last && ["failed", "cancelled"].includes(last.run_status);
  const failNote = lastFailed ? "The last round failed. Open its chat for details." : "";
  if (hire?.status === "active") {
    if (hire.waiting_reason === "daily_cap_reached") return { tone: "waiting", label: "Daily cap reached", detail: `Resumes ${formatWhen(hire.next_run_at, now)}` };
    if (hire.waiting_reason === "capacity_busy") return { tone: "waiting", label: "Waiting for agent time", detail: `Other specialists are using the workspace's limit. Tries again ${formatWhen(hire.next_run_at, now)}.` };
    if (hire.waiting_reason === "retry_after_error") return { tone: "attention", label: "Retrying soon", detail: `The last attempt to start a round failed. Tries again ${formatWhen(hire.next_run_at, now)}.` };
    if (!last) return { tone: "scheduled", label: "Starting", detail: "The first round is about to start." };
    return { tone: lastFailed ? "attention" : "scheduled", label: `Next round ${formatWhen(hire.next_run_at, now)}`, detail: failNote || roundNote };
  }
  if (hire?.status === "paused") {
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
  if (hire.status === "active") return ["pause", "stop"];
  if (hire.status === "paused") return ["resume", "stop"];
  return [];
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

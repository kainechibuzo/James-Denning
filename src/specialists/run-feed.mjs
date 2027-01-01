// Every specialist and team run on the Specialists page: the server's list
// (jd_specialist_run_feed, delivered with the hire list) checked and turned
// into plain words. Pure functions; no network.
//
// Kinds: a specialist approved once in a chat ("specialist"), a round of a
// hire ("hire_round"), team work ("team": a team card's lead specialist or a
// multi-agent deployment) and a team plan JD wrote ("team_plan").
//
// A run whose report this person can open names the job that holds it
// (report_job_id), and the page offers it as a PDF.
import { formatElapsed, rosterEntry } from "./hire-plan.mjs";

export { formatElapsed };

export const RUN_KINDS = Object.freeze(["specialist", "hire_round", "team", "team_plan"]);
export const RUN_STATUSES = Object.freeze(["queued", "running", "finishing", "finished", "time_limit", "partial", "failed", "cancelled"]);
const ACTIVE = new Set(["queued", "running", "finishing"]);
const TEAM_KINDS = new Set(["team", "team_plan"]);
export const RUNS_COLLAPSED = 5;
export const RUN_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }),
  Object.freeze({ id: "specialists", label: "Specialists" }),
  Object.freeze({ id: "teams", label: "Teams" }),
]);

const text = (value, max) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const count = (value) => (Number.isInteger(value) && value >= 0 ? value : null);
const when = (value) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value) => (typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null);

/**
 * The server's runs, checked. A malformed entry is dropped rather than shown
 * half-understood, and an unfamiliar status is never read as success.
 * Returns null when the server sent no list at all (its database update is
 * not applied yet), so the page can leave the section out.
 * @param {unknown} raw
 */
export function normaliseRuns(raw) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set();
  const runs = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const id = text(item.id, 80);
    const createdAt = when(item.created_at);
    if (!id || seen.has(id) || !RUN_KINDS.includes(item.kind) || !createdAt) continue;
    seen.add(id);
    const members = Array.isArray(item.members)
      ? item.members.slice(0, 8).filter((m) => m && typeof m.name === "string" && m.name.trim())
        .map((m) => ({ name: m.name.trim().slice(0, 80), returned: m.status === "report_returned" }))
      : [];
    runs.push({
      id,
      kind: item.kind,
      status: RUN_STATUSES.includes(item.status) ? item.status : "unknown",
      specialistRole: text(item.specialist_role, 40),
      teamName: text(item.team_name, 120),
      teamSize: count(item.team_size),
      members,
      hireId: text(item.hire_id, 40),
      roundNumber: count(item.round_number),
      task: text(item.task, 240) || "",
      createdAt,
      startedAt: when(item.started_at),
      completedAt: when(item.completed_at),
      usedSeconds: count(item.used_seconds),
      billable: item.billable === true,
      outcome: text(item.outcome, 60),
      conversationId: text(item.conversation_id, 40),
      businessId: text(item.business_id, 40),
      businessName: text(item.business_name, 120),
      reportJobId: uuid(item.report_job_id),
    });
  }
  return runs;
}

export const isActiveRun = (run) => ACTIVE.has(run?.status);
/** The run returned a report this person can download. */
export const hasReport = (run) => Boolean(run?.reportJobId);
export const isTeamRun = (run) => TEAM_KINDS.has(run?.kind);

export function filterRuns(runs, filter) {
  if (filter === "teams") return runs.filter(isTeamRun);
  if (filter === "specialists") return runs.filter((run) => !isTeamRun(run));
  return runs;
}

export function runCounts(runs) {
  const teams = runs.filter(isTeamRun).length;
  return { all: runs.length, specialists: runs.length - teams, teams, active: runs.filter(isActiveRun).length };
}

const specialistName = (role) => rosterEntry(role)?.label || "Specialist";

/** The run's name: the specialist, or the team. */
export function runTitle(run) {
  if (isTeamRun(run)) return run.teamName || "Specialist team";
  return specialistName(run.specialistRole);
}

/** Where the run came from, in a few words. */
export function runSource(run) {
  const size = run.teamSize ? ` · ${run.teamSize} specialists` : "";
  if (run.kind === "hire_round") return run.roundNumber ? `Hired · round ${run.roundNumber}` : "Hired";
  if (run.kind === "team_plan") return `Team plan by JD${size}`;
  if (run.kind === "team") return run.specialistRole ? `Team run · led by ${specialistName(run.specialistRole)}` : `Team run${size}`;
  return run.billable ? "Approved in a chat" : "From a chat";
}

const STATUS = Object.freeze({
  queued: { tone: "waiting", label: "Starting" },
  running: { tone: "working", label: "Working now" },
  finishing: { tone: "working", label: "Finishing up" },
  finished: { tone: "done", label: "Finished" },
  time_limit: { tone: "partial", label: "Stopped at its time limit" },
  partial: { tone: "partial", label: "Partly finished" },
  failed: { tone: "attention", label: "Didn't finish" },
  cancelled: { tone: "ended", label: "Cancelled" },
});

// Why a run didn't finish, by the server's outcome code.
const OUTCOMES = Object.freeze({
  run_ended_before_start: "It stopped before the specialist started, so no time was used.",
  unknown_worker_terminated: "It was interrupted before its result was saved.",
  not_approved: "It didn't start because it had no approval.",
  timed_out: "It used all its time. Anything it finished is in its chat.",
  some_members_failed: "Some specialists didn't return a report.",
  members_failed: "No specialist returned a report.",
  provider_out_of_credit: "JD's AI credit had run out, so nothing was done.",
  provider_request_rejected: "JD's AI service turned the request down.",
  invalid_model_response: "JD got an unreadable reply from its AI service.",
  run_partially_completed: "Only part of it finished.",
});

/** The status shown on the run, and why it didn't finish when it didn't. */
export function runStatus(run) {
  const status = STATUS[run.status] || { tone: "ended", label: "Status unavailable" };
  let detail = "";
  if (["failed", "time_limit", "partial", "cancelled"].includes(run.status)) {
    detail = OUTCOMES[run.outcome] || "Open its chat for details.";
    if (run.outcome === "unknown_worker_terminated" && run.usedSeconds === 0) detail += " No time was used.";
  }
  return { ...status, detail };
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "today at 23:19", "yesterday at 08:05", "Mon 7 Dec at 23:19", "4 Dec 2025". */
export function formatPast(iso, now = new Date()) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (sameDay(at, now)) return `today at ${time}`;
  if (sameDay(at, new Date(now.getTime() - 86400000))) return `yesterday at ${time}`;
  if (at.getFullYear() !== now.getFullYear()) return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `${at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} at ${time}`;
}

const capitalise = (value) => (value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : "");

/** When it ran, the time it took, and the business it was for. */
export function runMeta(run, now = new Date()) {
  const parts = [];
  const started = formatPast(run.startedAt || run.createdAt, now);
  if (isActiveRun(run)) parts.push(`Started ${started}`);
  else parts.push(capitalise(formatPast(run.createdAt, now)));
  if (!isActiveRun(run) && run.usedSeconds !== null) {
    if (run.billable) parts.push(run.usedSeconds === 0 ? "no specialist time used" : `${formatElapsed(run.usedSeconds)} of specialist time`);
    else if (run.usedSeconds > 0) parts.push(`took ${formatElapsed(run.usedSeconds)}`);
  }
  if (run.businessName) parts.push(run.businessName);
  return parts.filter(Boolean).join(" · ");
}

/** Who reported back in a team deployment. */
export function runMembers(run) {
  if (!run.members.length) return "";
  return run.members.map((member) => `${member.name}: ${member.returned ? "report back" : "no report"}`).join(" · ");
}

/** Shown under the heading: how many runs, and how many are working now. */
export function runsSummary(runs, total = runs.length) {
  const { active } = runCounts(runs);
  const all = Math.max(total || 0, runs.length);
  const head = `${all.toLocaleString("en-GB")} ${all === 1 ? "run" : "runs"}`;
  return active ? `${head} · ${active} working now` : head;
}

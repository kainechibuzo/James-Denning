// JD-236 — executive brief + independent verification (Phase 3/4 of JAMES-DENNING 2.0).
//
// The brief is computed ONLY from persisted workspace records supplied by the
// caller (pending approvals, tasks, recent runs, specialist hires,
// departments, execution-job samples). Every item carries a source reference
// to the record it came from. Empty inputs produce explicit "no records"
// statements — the module never invents progress, owners or outcomes.
//
// Authority boundaries are preserved: the brief reports decisions that need a
// human; it never approves, executes, spends or contacts anyone.

const OPEN_TASK = new Set(["open", "pending", "in_progress", "blocked", "awaiting_approval", "queued", "running", "todo", "not_started"]);
const DONE_TASK = new Set(["completed", "complete", "done", "cancelled", "canceled"]);
const ACTIVE_HIRE = new Set(["active", "running", "scheduled", "enabled"]);
const HIRE_RISK = new Set(["paused", "failed", "blocked", "disabled", "suspended"]);

const time = (v) => (v ? new Date(v).getTime() : NaN);
const str = (v, max = 160) => String(v ?? "").trim().slice(0, max);

/**
 * Independent verification verdict for one deliverable.
 * "verified" requires: a completed record, at least one acceptance check, all
 * checks passed, and an evidence reference on every check. Anything else is
 * reported honestly as unverified / failed / pending — a completed status
 * alone is never proof of a verified outcome.
 */
export function evaluateDeliverableVerification({ recordStatus = "", acceptanceChecks = [], completedAt = null } = {}) {
  const checks = Array.isArray(acceptanceChecks) ? acceptanceChecks : [];
  const failed = checks.filter((c) => c?.passed !== true && str(c?.status).toLowerCase() === "failed");
  if (String(recordStatus).toLowerCase() === "failed" || failed.length) {
    return { verdict: "failed", reason: `Record status "${str(recordStatus, 40) || "failed"}" or a failed acceptance check.` };
  }
  if (!["completed", "succeeded", "partially_completed"].includes(String(recordStatus).toLowerCase())) {
    return { verdict: "pending", reason: `Record is not completed (status: ${str(recordStatus, 40) || "unknown"}).` };
  }
  if (!checks.length) {
    return { verdict: "unverified_completion", reason: "A completion record exists, but no independent acceptance checks or evidence were supplied with it." };
  }
  const unevidenced = checks.filter((c) => c?.passed === true && !str(c?.evidence_ref));
  const unpassed = checks.filter((c) => c?.passed !== true);
  if (unpassed.length || unevidenced.length) {
    return { verdict: "unverified_completion", reason: `${unpassed.length} check(s) not passed; ${unevidenced.length} passed check(s) without evidence reference.` };
  }
  if (!completedAt || Number.isNaN(time(completedAt))) {
    return { verdict: "unverified_completion", reason: "Checks passed, but the record has no completion timestamp to bind them to." };
  }
  return { verdict: "verified", reason: `All ${checks.length} acceptance check(s) passed with evidence references.` };
}

function summariseJobs(jobs, sampleTruncated) {
  const byStatus = {};
  for (const j of jobs || []) { const s = str(j?.status, 40) || "unknown"; byStatus[s] = (byStatus[s] || 0) + 1; }
  const failed = byStatus.failed || 0;
  const active = (byStatus.queued || 0) + (byStatus.running || 0) + (byStatus.retry_wait || 0);
  return { by_status: byStatus, failed, active, sampled: (jobs || []).length, sample_truncated: Boolean(sampleTruncated) };
}

/**
 * Build the executive brief. `now` is injectable for tests.
 * Input rows are minimal projections selected by the service layer; titles
 * are truncated for display and ids are carried as source references.
 */
export function buildExecutiveBrief(input = {}, now = new Date()) {
  const at = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const approvals = Array.isArray(input.approvals) ? input.approvals : [];
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  const failedRuns = Array.isArray(input.failedRuns) ? input.failedRuns : [];
  const completedRuns = Array.isArray(input.completedRuns) ? input.completedRuns : [];
  const hires = Array.isArray(input.hires) ? input.hires : [];
  const departments = Array.isArray(input.departments) ? input.departments : [];
  const jobs = summariseJobs(input.jobs, input.jobsSampleTruncated);

  const decisionsRequired = approvals
    .map((a) => {
      const created = time(a.created_at);
      const expires = time(a.expires_at);
      return {
        id: str(a.id, 80), title: str(a.title || a.action_key || "Approval request") || "Approval request",
        action_key: str(a.action_key, 80), risk_level: str(a.risk_level, 40) || "unspecified",
        status: str(a.status, 40), execution_status: str(a.execution_status, 40),
        created_at: a.created_at || null, expires_at: a.expires_at || null,
        age_hours: Number.isFinite(created) ? Math.round(((at.getTime() - created) / 3600000) * 10) / 10 : null,
        expired: Number.isFinite(expires) ? expires < at.getTime() : false,
        source: "jd_approvals",
      };
    })
    .sort((x, y) => (x.expired === y.expired ? String(x.created_at || "").localeCompare(String(y.created_at || "")) : x.expired ? -1 : 1));

  const overdueTasks = tasks.filter((t) => {
    const due = time(t.due_at);
    return Number.isFinite(due) && due < at.getTime() && !DONE_TASK.has(str(t.status, 40).toLowerCase());
  });
  const blockedTasks = tasks.filter((t) => str(t.status, 40).toLowerCase() === "blocked");
  const openTasks = tasks.filter((t) => OPEN_TASK.has(str(t.status, 40).toLowerCase()));

  const deptMap = new Map();
  for (const t of tasks) {
    const name = str(t.department, 80) || "Unassigned";
    const row = deptMap.get(name) || { department: name, total: 0, open: 0, completed: 0, overdue: 0, blocked: 0 };
    row.total += 1;
    const s = str(t.status, 40).toLowerCase();
    if (OPEN_TASK.has(s)) row.open += 1;
    if (DONE_TASK.has(s) && s !== "cancelled" && s !== "canceled") row.completed += 1;
    if (overdueTasks.includes(t)) row.overdue += 1;
    if (s === "blocked") row.blocked += 1;
    deptMap.set(name, row);
  }
  const departmentProgress = [...deptMap.values()].sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.department.localeCompare(b.department));
  const departmentsWithKpis = departments.map((d) => {
    const kpis = Array.isArray(d.kpis) ? d.kpis : [];
    const names = kpis.map((k) => (typeof k === "string" ? k : str(k?.name || k?.label, 80))).filter(Boolean).slice(0, 20);
    return { id: str(d.id, 80), name: str(d.name, 120) || "Department", kpi_count: kpis.length, kpi_names: names, source: "jd_departments" };
  });

  const pausedHires = hires
    .filter((h) => HIRE_RISK.has(str(h.status, 40).toLowerCase()))
    .map((h) => ({
      id: str(h.id, 80), specialist_role: str(h.specialist_role, 80) || "Specialist",
      status: str(h.status, 40), reason: str(h.status_reason || h.last_error, 200),
      consecutive_failures: Number(h.consecutive_failures) || 0,
      next_run_at: h.next_run_at || null, updated_at: h.updated_at || null, source: "jd_specialist_hires",
    }));

  const risks = [];
  for (const d of decisionsRequired.filter((d) => d.expired)) {
    risks.push({ kind: "expired_approval", label: `Approval expired: ${d.title}`, detail: "This approval passed its expiry and should be re-requested rather than executed.", source_ref: d.id, source: "jd_approvals" });
  }
  for (const t of overdueTasks.slice(0, 20)) {
    risks.push({ kind: "overdue_task", label: `Overdue task: ${str(t.title, 120) || "Untitled task"}`, detail: `${str(t.department, 80) || "Unassigned department"} · due ${str(t.due_at, 40)} · priority ${str(t.priority, 40) || "unspecified"}.`, source_ref: str(t.id, 80), source: "jd_operational_tasks" });
  }
  for (const t of blockedTasks.slice(0, 20)) {
    risks.push({ kind: "blocked_task", label: `Blocked task: ${str(t.title, 120) || "Untitled task"}`, detail: `${str(t.department, 80) || "Unassigned department"} · priority ${str(t.priority, 40) || "unspecified"}.`, source_ref: str(t.id, 80), source: "jd_operational_tasks" });
  }
  for (const h of pausedHires.slice(0, 20)) {
    risks.push({ kind: "paused_hire", label: `Paused specialist hire: ${h.specialist_role}`, detail: h.reason || `Status ${h.status}; resume it on the Specialists page if the pause is no longer needed.`, source_ref: h.id, source: "jd_specialist_hires" });
  }
  if (failedRuns.length) {
    risks.push({ kind: "failed_runs", label: `${failedRuns.length} recent failed run(s)`, detail: "Latest failed automation runs in this workspace. Open the execution monitor for error detail before retrying.", source_ref: str(failedRuns[0].id, 80), source: "jd_automation_runs" });
  }
  if (jobs.failed > 0) {
    risks.push({ kind: "failed_jobs", label: `${jobs.failed} failed execution job(s) in sample`, detail: jobs.sample_truncated ? "Count comes from a bounded sample and may be understated." : "Failed durable execution jobs in this workspace sample.", source_ref: null, source: "jd_execution_jobs" });
  }

  const verification = completedRuns.slice(0, 20).map((r) => ({
    run_id: str(r.id, 80), status: str(r.status, 40), completed_at: r.completed_at || null,
    ...evaluateDeliverableVerification({ recordStatus: r.status, acceptanceChecks: [], completedAt: r.completed_at }),
    source: "jd_automation_runs",
  }));

  const nextActions = [];
  if (decisionsRequired.length) nextActions.push({ label: `Review ${decisionsRequired.length} pending approval(s) in the Review Centre. Approval authorises one action; execution evidence is checked separately.`, source: "jd_approvals" });
  if (pausedHires.length) nextActions.push({ label: `Check ${pausedHires.length} paused specialist hire(s); resume only after the cause is understood.`, source: "jd_specialist_hires" });
  if (overdueTasks.length) nextActions.push({ label: `Reassign or reschedule ${overdueTasks.length} overdue task(s).`, source: "jd_operational_tasks" });
  if (failedRuns.length) nextActions.push({ label: "Inspect the latest failed runs, then retry only when the failure cause is transient.", source: "jd_automation_runs" });
  if (!nextActions.length && (decisionsRequired.length || risks.length) === 0) {
    nextActions.push({ label: "No decision or risk items were found in the records returned. New work appears here automatically as records are created.", source: "jd_executive_brief" });
  }

  const hasAnyRecords = approvals.length + tasks.length + failedRuns.length + completedRuns.length + hires.length + departments.length > 0;
  const headline = !hasAnyRecords
    ? "No operational records were returned for this workspace yet, so there is nothing to summarise."
    : [
        decisionsRequired.length ? `${decisionsRequired.length} decision(s) need a human` : "no pending decisions",
        `${openTasks.length} open task(s)`,
        pausedHires.length ? `${pausedHires.length} paused hire(s)` : "no paused hires",
        failedRuns.length ? `${failedRuns.length} recent failed run(s)` : "no recent failed runs",
      ].join(" · ");

  return {
    report_kind: "executive_brief",
    generated_at: at.toISOString(),
    headline,
    counts: {
      pending_approvals: decisionsRequired.length,
      expired_approvals: decisionsRequired.filter((d) => d.expired).length,
      open_tasks: openTasks.length,
      overdue_tasks: overdueTasks.length,
      blocked_tasks: blockedTasks.length,
      paused_hires: pausedHires.length,
      failed_runs_recent: failedRuns.length,
      completed_runs_recent: completedRuns.length,
      active_departments: departments.length,
      jobs: { failed: jobs.failed, active: jobs.active, sampled: jobs.sampled, sample_truncated: jobs.sample_truncated },
    },
    decisions_required: decisionsRequired,
    risks,
    department_progress: departmentProgress,
    departments: departmentsWithKpis,
    verification,
    paused_hires: pausedHires,
    next_actions: nextActions,
    limits: [
      "Task and job counts come from bounded samples selected by the service; sample truncation is flagged where it applies.",
      "Completion records are listed as unverified here unless independent acceptance checks with evidence are supplied.",
      "This brief describes recorded state only; it does not contact customers, spend money or approve anything.",
    ],
  };
}

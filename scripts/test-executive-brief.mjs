// JD-236 executive brief + verification tests. The brief may only describe
// records it was given: empty input must say so, every risk carries a source,
// and completion alone never counts as independent verification.
import test from "node:test";
import assert from "node:assert/strict";
import { buildExecutiveBrief, evaluateDeliverableVerification } from "../supabase/functions/_shared/jd-executive-brief.mjs";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600000).toISOString();
const hoursAhead = (h) => new Date(NOW.getTime() + h * 3600000).toISOString();

test("empty records produce an explicit no-records brief, not invented progress", () => {
  const brief = buildExecutiveBrief({}, NOW);
  assert.match(brief.headline, /No operational records were returned/);
  assert.deepEqual(brief.decisions_required, []);
  assert.deepEqual(brief.risks, []);
  assert.equal(brief.counts.pending_approvals, 0);
  assert.ok(brief.next_actions.some((a) => /No decision or risk items/.test(a.label)));
});

test("pending approvals become decisions, oldest and expired first, with ages", () => {
  const brief = buildExecutiveBrief({
    approvals: [
      { id: "a-new", title: "Approve outreach batch", action_key: "outreach.send", risk_level: "high", status: "pending", created_at: hoursAgo(2), expires_at: hoursAhead(48), execution_status: "" },
      { id: "a-old", title: "Approve spend", action_key: "billing.charge", risk_level: "high", status: "pending", created_at: hoursAgo(50), expires_at: hoursAgo(1), execution_status: "" },
    ],
  }, NOW);
  assert.equal(brief.decisions_required.length, 2);
  assert.equal(brief.decisions_required[0].id, "a-old", "expired sorts first");
  assert.equal(brief.decisions_required[0].expired, true);
  assert.equal(brief.decisions_required[0].age_hours, 50);
  assert.equal(brief.decisions_required[1].expired, false);
  assert.ok(brief.risks.some((r) => r.kind === "expired_approval" && r.source_ref === "a-old"));
  assert.equal(brief.counts.expired_approvals, 1);
});

test("tasks roll up into department progress with overdue/blocked risks", () => {
  const tasks = [
    { id: "t1", title: "Ship onboarding", department: "Operations", priority: "high", status: "in_progress", due_at: hoursAgo(5) },
    { id: "t2", title: "Fix payroll export", department: "Finance", priority: "high", status: "blocked", due_at: hoursAhead(5) },
    { id: "t3", title: "Done thing", department: "Operations", priority: "low", status: "completed", due_at: hoursAgo(9) },
    { id: "t4", title: "Unassigned overdue", department: "", priority: "normal", status: "open", due_at: hoursAgo(1) },
  ];
  const brief = buildExecutiveBrief({
    tasks,
    departments: [{ id: "d1", name: "Operations", status: "active", kpis: ["On-time delivery", { name: "Cost per order" }] }],
  }, NOW);
  const ops = brief.department_progress.find((d) => d.department === "Operations");
  assert.deepEqual([ops.total, ops.open, ops.completed, ops.overdue, ops.blocked], [2, 1, 1, 1, 0]);
  const unassigned = brief.department_progress.find((d) => d.department === "Unassigned");
  assert.equal(unassigned.overdue, 1);
  assert.ok(brief.risks.some((r) => r.kind === "overdue_task" && r.source_ref === "t1"));
  assert.ok(brief.risks.some((r) => r.kind === "blocked_task" && r.source_ref === "t2"));
  assert.equal(brief.counts.blocked_tasks, 1);
  assert.equal(brief.departments[0].kpi_count, 2);
  assert.deepEqual(brief.departments[0].kpi_names, ["On-time delivery", "Cost per order"]);
});

test("paused hires and failed runs/jobs surface as sourced risks; active hires do not", () => {
  const brief = buildExecutiveBrief({
    hires: [
      { id: "h1", specialist_role: "Market Research Analyst", status: "paused", status_reason: "Paused: JD's AI credit ran out", consecutive_failures: 3, updated_at: hoursAgo(3) },
      { id: "h2", specialist_role: "Finance & Forecast Analyst", status: "active", consecutive_failures: 0 },
    ],
    failedRuns: [{ id: "r1", status: "failed", created_at: hoursAgo(1) }],
    jobs: [{ status: "failed" }, { status: "failed" }, { status: "completed" }, { status: "running" }],
    jobsSampleTruncated: true,
  }, NOW);
  assert.equal(brief.paused_hires.length, 1);
  assert.equal(brief.paused_hires[0].reason, "Paused: JD's AI credit ran out");
  assert.ok(brief.risks.some((r) => r.kind === "failed_runs" && r.source_ref === "r1"));
  const jobRisk = brief.risks.find((r) => r.kind === "failed_jobs");
  assert.ok(jobRisk);
  assert.match(jobRisk.detail, /may be understated/);
  assert.equal(brief.counts.jobs.failed, 2);
  assert.equal(brief.counts.jobs.active, 1);
  assert.equal(brief.counts.jobs.sample_truncated, true);
  for (const risk of brief.risks) assert.ok(risk.source, `risk ${risk.kind} carries a source`);
});

test("recent completions are reported unverified unless acceptance evidence is supplied", () => {
  const brief = buildExecutiveBrief({
    completedRuns: [{ id: "r9", status: "completed", completed_at: hoursAgo(1) }],
  }, NOW);
  assert.equal(brief.verification.length, 1);
  assert.equal(brief.verification[0].verdict, "unverified_completion");
  assert.match(brief.verification[0].reason, /no independent acceptance checks/);
});

test("verification evaluator requires checks, evidence and a completion timestamp", () => {
  assert.equal(evaluateDeliverableVerification({ recordStatus: "completed", completedAt: hoursAgo(1) }).verdict, "unverified_completion");
  assert.equal(evaluateDeliverableVerification({
    recordStatus: "completed", completedAt: hoursAgo(1),
    acceptanceChecks: [{ id: "c1", passed: true, evidence_ref: "report:42" }],
  }).verdict, "verified");
  assert.equal(evaluateDeliverableVerification({
    recordStatus: "completed", completedAt: hoursAgo(1),
    acceptanceChecks: [{ id: "c1", passed: true }],
  }).verdict, "unverified_completion", "passed without evidence is not verified");
  assert.equal(evaluateDeliverableVerification({
    recordStatus: "completed", completedAt: hoursAgo(1),
    acceptanceChecks: [{ id: "c1", passed: false, status: "failed", evidence_ref: "log:1" }],
  }).verdict, "failed");
  assert.equal(evaluateDeliverableVerification({ recordStatus: "running" }).verdict, "pending");
  assert.equal(evaluateDeliverableVerification({ recordStatus: "failed", completedAt: hoursAgo(1) }).verdict, "failed");
  assert.equal(evaluateDeliverableVerification({
    recordStatus: "completed", completedAt: null,
    acceptanceChecks: [{ id: "c1", passed: true, evidence_ref: "report:42" }],
  }).verdict, "unverified_completion", "no completion timestamp binds checks to the record");
});

test("headline is built only from returned counts", () => {
  const brief = buildExecutiveBrief({
    approvals: [{ id: "a1", title: "X", status: "pending", created_at: hoursAgo(1) }],
    tasks: [{ id: "t1", title: "Y", status: "open", due_at: hoursAhead(2) }],
  }, NOW);
  assert.match(brief.headline, /1 decision\(s\) need a human/);
  assert.match(brief.headline, /1 open task\(s\)/);
  assert.match(brief.headline, /no paused hires/);
  assert.match(brief.headline, /no recent failed runs/);
});

import { useState } from "react";
import { Download, Plus, RefreshCw } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { DEPARTMENTS, PRIORITIES, SPECIALISTS } from "../config/catalogues";
import { Button, Card, Confirm, Field, Form, Load, Modal, Notice, Page, Stat, Status, Table, Tabs, UncertainBanner, download, humanise, naira, when, type FieldSpec } from "../ui/kit";
import { Select } from "../ui/Select";
import { cn } from "../utils/cn";
import { Hiring } from "./Hiring";

const TABS: [string, string, boolean?][] = [
  ["overview", "Overview"], ["tasks", "Tasks"], ["departments", "Departments"], ["runs", "JD runs"], ["workflows", "Workflow studio"], ["schedules", "Recurring"],
  ["platform", "Business platform"], ["intelligence", "Intelligence"], ["organisation", "Organisation", true], ["hiring", "Hiring", true],
  ["capabilities", "Capabilities", true], ["saas-agents", "SaaS agents", true], ["foundation", "Foundation", true],
];

export function Operations() {
  const { role, nav } = useApp();
  const [tab, setTab] = useState<string>(nav.params.tab ?? "overview");
  const tabs = TABS.filter((t) => !t[2] || role === "admin" || role === "owner");
  const current = tabs.some((t) => t[0] === tab) ? tab : "overview";
  return (
    <Page eyebrow="Run the business" title="Operations" wide>
      <Tabs value={current} onChange={setTab} tabs={tabs.map(([a, b]) => [a, b])} />
      {current === "overview" && <Overview go={setTab} />}
      {current === "tasks" && <Tasks />}
      {current === "departments" && <Departments />}
      {current === "runs" && <Runs />}
      {current === "workflows" && <Workflows />}
      {current === "schedules" && <Schedules />}
      {current === "platform" && <Platform />}
      {current === "intelligence" && <Intelligence />}
      {current === "organisation" && <Organisation />}
      {current === "hiring" && <Hiring embedded />}
      {current === "capabilities" && <Capabilities />}
      {current === "saas-agents" && <AgentStudio />}
      {current === "foundation" && <Foundation />}
    </Page>
  );
}

function Overview({ go }: { go: (t: string) => void }) {
  const q = useQuery("overview");
  return (
    <Load q={q}>{(d: any) => (
      <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Object.entries(d.counts).map(([k, v]) => <Stat key={k} label={k} value={v as number} onClick={() => go(k.includes("Sched") ? "schedules" : k.includes("run") ? "runs" : "tasks")} />)}</div>
        <Card title="Recent records"><ul className="divide-y divide-line text-sm">{d.recent.map((r: any) => <li key={r.id} className="flex justify-between gap-3 py-2"><span><span className="font-mono text-xs">{r.action}</span> · {r.actor}</span><span className="text-muted">{when(r.at)}</span></li>)}</ul></Card>
      </>
    )}</Load>
  );
}

const NEXT: Record<string, [string, string][]> = { queued: [["in_progress", "Start"]], in_progress: [["completed", "Complete"], ["blocked", "Mark blocked"]], blocked: [["queued", "Requeue"]], completed: [] };

function Tasks() {
  const q = useQuery("tasks");
  const act = useAction();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string>();
  const move = async (op: "taskTransition" | "taskAssign", p: object) => { if (await act.run(op, p, "Task updated")) await q.reload(); };
  return (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <div className="flex justify-end gap-2"><Button icon={RefreshCw} onClick={q.reload}>Refresh</Button><Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New task</Button></div>
      <Load q={q}>{(d: any) => {
        const t = d.items.find((x: any) => x.id === open);
        return (
          <>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {["queued", "in_progress", "blocked", "completed"].map((col) => {
                const items = d.items.filter((x: any) => x.status === col);
                return (
                  <section key={col} className="rounded-2xl bg-sunken/60 p-2" aria-label={humanise(col)}>
                    <h3 className="flex justify-between px-2 py-1 font-mono text-[11px] uppercase tracking-wider text-muted">{humanise(col)}<span>{items.length}</span></h3>
                    <div className="space-y-2">
                      {items.map((x: any) => (
                        <button key={x.id} onClick={() => setOpen(x.id)} className="block w-full rounded-xl border border-line bg-surface p-3 text-left text-sm hover:border-ink">
                          <span className="font-medium">{x.title}</span>
                          <span className="mt-2 flex flex-wrap gap-1 text-[11px] text-muted"><span className={cn("rounded px-1.5", x.priority === "urgent" ? "bg-bad-soft text-bad" : x.priority === "high" ? "bg-warn-soft text-warn" : "bg-sunken")}>{x.priority}</span>{x.department} · {x.assignee || "Unassigned"}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
            {t && (
              <Modal title={t.title} drawer onClose={() => setOpen(undefined)}>
                <Status value={t.status} />
                <p className="text-sm text-muted">{t.department} · {t.priority} · due {when(t.due)}</p>
                <Field label="Assignee"><Select aria-label="Assignee" value={t.assignee ?? ""} onChange={(value) => move("taskAssign", { id: t.id, assignee: value })} options={[{ value: "", label: "Unassigned" }, ...d.members.map((m: string) => ({ value: m, label: m }))]} /></Field>
                <div className="flex flex-wrap gap-2">
                  {!t.assignee && <Button onClick={() => move("taskAssign", { id: t.id, assignee: null })}>Auto-assign</Button>}
                  {(NEXT[t.status] ?? []).map(([to, label]) => <Button key={to} variant="dark" busy={act.busy} disabled={act.uncertain} onClick={() => move("taskTransition", { id: t.id, to })}>{label}</Button>)}
                </div>
                <h3 className="font-semibold">History</h3>
                <ol className="border-l border-line pl-3 text-sm">{t.history?.map((h: string, i: number) => <li key={i} className="py-1">{h}</li>)}</ol>
              </Modal>
            )}
            {creating && (
              <Modal title="New task" onClose={() => setCreating(false)}>
                <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); setCreating(false); }} />
                <Form submitLabel="Create task" busy={act.busy} disabled={act.uncertain}
                  fields={[{ name: "title", label: "Title", required: true }, { name: "department", label: "Department", type: "select", required: true, options: DEPARTMENTS.map((x) => [x, x] as [string, string]) }, { name: "priority", label: "Priority", type: "select", required: true, options: PRIORITIES, initial: "normal" }, { name: "due", label: "Due date", type: "date" }, { name: "description", label: "Description", type: "textarea" }, { name: "autoAssign", label: "Auto-assign", type: "checkbox" }]}
                  onSubmit={async (v) => { if (await act.run("taskCreate", v, "Task created")) { setCreating(false); void q.reload(); } }} />
              </Modal>
            )}
          </>
        );
      }}</Load>
    </>
  );
}

function Departments() {
  const q = useQuery("tasks");
  return (
    <Load q={q}>{(d: any) => (
      <div className="grid gap-3 md:grid-cols-3">
        {DEPARTMENTS.map((dept) => {
          const items = d.items.filter((t: any) => t.department === dept);
          const team = [...new Set(items.map((t: any) => t.assignee).filter(Boolean))] as string[];
          return (
            <Card key={dept} title={dept} hint={team.length ? team.join(", ") : "No one assigned"}>
              <ul className="space-y-2 text-sm">{items.map((t: any) => <li key={t.id} className="flex justify-between gap-2"><span>{t.title}</span><Status value={t.status} /></li>)}{!items.length && <li className="text-muted">No tasks.</li>}</ul>
            </Card>
          );
        })}
      </div>
    )}</Load>
  );
}

function Runs() {
  const q = useQuery("execRuns");
  const act = useAction();
  const { role } = useApp();
  const [retry, setRetry] = useState<any>();
  const [cancelling, setCancelling] = useState<string | null>(null);
  return (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <div className="flex justify-end"><Button icon={RefreshCw} onClick={q.reload}>Refresh</Button></div>
      <Load q={q}>{(d: any) => (
        <Table empty="No runs recorded" head={["Run", "Status", "Attempts", "Started"]} rows={d.items.map((r: any) => ({
          key: r.id, cells: [r.title, <Status key="s" value={r.status} />, r.attempts ? [r.attempts, r.maxAttempts].filter(Boolean).join("/") : "—", when(r.createdAt)],
          detail: (
            <div className="space-y-2">
              <ol className="list-decimal pl-5 text-sm">{r.steps?.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>
              {role !== "manager" && r.status === "failed" && <Button size="sm" onClick={() => setRetry(r)}>Review retry</Button>}
              {["queued", "running", "retry_wait", "cancellation_requested"].includes(r.status) && (
                <Button size="sm" variant="danger" busy={cancelling === r.id || act.busy} disabled={cancelling === r.id || act.busy || r.status === "cancellation_requested"} onClick={async () => { setCancelling(r.id); if (await act.run("jobCancel", { jobId: r.id }, "Cancellation requested")) { setCancelling(null); void q.reload(); } setCancelling(null); }}>Cancel</Button>
              )}
              {r.status === "cancellation_requested" && <span className="text-xs text-muted">Cancellation requested…</span>}
              {/* Identifiers stay hidden by default, but an operator needs the
                  recorded reference to correlate a run with the audit log. */}
              <details className="text-xs text-muted"><summary className="cursor-pointer">Diagnostic record reference</summary><code className="break-all font-mono">{r.id}</code></details>
            </div>
          ),
        }))} />
      )}</Load>
      {retry && <Confirm title="Retry this run?" confirmLabel="I checked — retry" busy={act.busy} onClose={() => setRetry(undefined)} body={<>Check the steps below did not already take effect outside JD.<ol className="mt-2 list-decimal pl-5">{retry.steps.map((s: string) => <li key={s}>{s}</li>)}</ol></>} onConfirm={async () => { if (await act.run("execRetry", { id: retry.id }, "Retry queued")) { setRetry(undefined); void q.reload(); } }} />}
    </>
  );
}

function Workflows() {
  const q = useQuery("workflows");
  const act = useAction();
  const [edit, setEdit] = useState<any>();
  const save = async (op: "workflowSave" | "workflowSubmit", p: object, m: string) => { const r = await act.run(op, p, m); if (r) await q.reload(); return r; };
  const runAction = async (op: "workflowActivate" | "workflowRun", w: any, m: string) => { if (await act.run(op, { id: w.id }, m)) await q.reload(); };
  const problems = (w: any) => [!w.name?.trim() && "Name is required", w.steps.split("\n").filter((s: string) => s.trim()).length < 2 && "Add at least two task steps"].filter(Boolean);
  return (
    <>
      <Notice tone="info">Workflows can run now. Activate a version, then press Run. Each task step creates an operational task.</Notice>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <div className="flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setEdit({ name: "", steps: "" })}>New workflow</Button></div>
      <Load q={q}>{(d: any) => d.items.map((w: any) => (
        <Card key={w.id} title={`${w.name} · v${w.version}`} actions={<Status value={w.status} />}>
          <ol className="flex flex-wrap items-center gap-2 text-sm">{w.steps.map((s: string, i: number) => <li key={i} className="rounded-xl border border-line px-3 py-1.5"><span className="mr-2 font-mono text-[10px] text-muted">{i + 1}</span>{s}</li>)}</ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setEdit({ ...w, steps: w.steps.join("\n") })}>Edit as new version</Button>
            <Button size="sm" disabled={w.status === "needs_review"} onClick={() => save("workflowSubmit", { id: w.id, versionId: w.versionId }, "Submitted for review")}>Submit for review</Button>
            <Button size="sm" disabled={act.busy || w.status === "active"} onClick={() => runAction("workflowActivate", w, "Workflow activated")}>Activate</Button>
            <Button size="sm" variant="primary" disabled={act.busy || w.status !== "active"} onClick={() => runAction("workflowRun", w, "Workflow ran")}>Run</Button>
          </div>
        </Card>
      ))}</Load>
      {edit && (
        <Modal title={edit.id ? "New version" : "New workflow"} onClose={() => setEdit(undefined)}>
          <Field label="Name"><input className="field" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Task steps, one per line"><textarea className="field" rows={6} value={edit.steps} onChange={(e) => setEdit({ ...edit, steps: e.target.value })} /></Field>
          {problems(edit).map((p) => <p key={String(p)} className="text-xs text-bad">{p}</p>)}
          <Button variant="primary" busy={act.busy} disabled={!!problems(edit).length} onClick={async () => { if (await save("workflowSave", { id: edit.id ?? null, name: edit.name, steps: edit.steps.split("\n").filter((s: string) => s.trim()) }, "Version saved")) setEdit(undefined); }}>Save version</Button>
        </Modal>
      )}
    </>
  );
}

function Schedules() {
  const q = useQuery("schedules");
  const tasks = useQuery("tasks");
  const act = useAction();
  const [creating, setCreating] = useState(false);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones: string[] = (Intl as any).supportedValuesOf?.("timeZone") ?? [tz];
  return (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <div className="flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New schedule</Button></div>
      <Load q={q}>{(d: any) => <Table empty="No recurring work" head={["Task", "When", "Assignee", "State", ""]} rows={d.items.map((s: any) => ({ key: s.id, cells: [s.title, `${humanise(s.frequency)} ${s.time} · ${s.timezone}`, s.assignee, <Status key="s" value={s.paused ? "paused" : "active"} />, <Button key="b" size="sm" onClick={async () => { if (await act.run("scheduleToggle", { id: s.id, paused: !s.paused })) void q.reload(); }}>{s.paused ? "Resume" : "Pause"}</Button>] }))} />}</Load>
      {creating && (
        <Modal title="New schedule" onClose={() => setCreating(false)}>
          <Form busy={act.busy} disabled={act.uncertain} fields={[
            { name: "title", label: "Task title", required: true }, { name: "frequency", label: "Frequency", type: "select", required: true, options: ["daily", "weekly"] },
            { name: "time", label: "Local time", type: "time", required: true, initial: "09:00" }, { name: "timezone", label: "Timezone", type: "select", required: true, options: zones.map((z) => [z, z] as [string, string]), initial: zones.includes(tz) ? tz : zones[0] },
            { name: "priority", label: "Priority", type: "select", required: true, options: PRIORITIES, initial: "normal" }, { name: "assignee", label: "Fixed assignee", type: "select", options: (tasks.data?.members ?? []).map((m: string) => [m, m] as [string, string]), hint: "Leave empty to auto-assign from the department pool." },
            { name: "maxOpen", label: "Max open tasks per person", type: "number" },
          ]} onSubmit={async (v) => { if (await act.run("scheduleSave", v, "Schedule saved")) { setCreating(false); void q.reload(); } }} />
        </Modal>
      )}
    </>
  );
}

const MODULES = ["CRM", "Sales", "Expenses", "Contracts", "Support", "SLA policies", "Documents", "Integrations", "Cash flow", "Budgets"];
const REPORTS = ["Revenue intelligence", "KPI trends", "Predictive analysis", "Executive report", "Business health"];
const SLA_PRIORITIES = ["low", "normal", "high", "urgent"];
/** Fields the jd-business-platform create action stores as numbers, not text. */
const NUMERIC_FIELDS = new Set(["amount", "probability", "value", "renewal_notice_days", "budget_amount", "alert_threshold_pct"]);
/** Field lists mirror the required columns of jd-business-platform create for each kind. */
const RECORD_FIELDS: Record<string, FieldSpec[]> = {
  CRM: [
    { name: "name", label: "Name", required: true },
    { name: "email", label: "Email", type: "email" },
    { name: "phone", label: "Phone" },
    { name: "company", label: "Company" },
    { name: "customer_type", label: "Type", type: "select", options: [["organisation", "Organisation"], ["person", "Person"]], initial: "organisation" },
    { name: "notes", label: "Notes", type: "textarea" },
  ],
  Sales: [
    { name: "title", label: "Opportunity title", required: true },
    { name: "amount", label: "Amount", type: "number", required: true, initial: 0 },
    { name: "currency", label: "Currency", initial: "NGN" },
    { name: "probability", label: "Probability %", type: "number", initial: 10 },
    { name: "expected_close_date", label: "Expected close date", type: "date" },
    { name: "next_action", label: "Next action" },
  ],
  Expenses: [
    { name: "category", label: "Category", required: true },
    { name: "description", label: "Description", required: true },
    { name: "amount", label: "Amount", type: "number", required: true, initial: 0 },
    { name: "incurred_on", label: "Date incurred", type: "date", required: true },
    { name: "currency", label: "Currency", initial: "NGN" },
    { name: "vendor", label: "Vendor" },
  ],
  Contracts: [
    { name: "title", label: "Contract title", required: true },
    { name: "contract_type", label: "Type", type: "select", options: ["proposal", "service", "supply", "employment", "other"], initial: "proposal" },
    { name: "value", label: "Value", type: "number", initial: 0 },
    { name: "currency", label: "Currency", initial: "NGN" },
    { name: "starts_on", label: "Starts on", type: "date" },
    { name: "expires_on", label: "Expires on", type: "date" },
    { name: "renewal_notice_days", label: "Renewal notice (days)", type: "number", initial: 30 },
  ],
  Support: [
    { name: "title", label: "Case title", required: true },
    { name: "description", label: "Description", type: "textarea" },
    { name: "priority", label: "Priority", type: "select", options: ["low", "normal", "high", "urgent"], initial: "normal" },
  ],
  "Cash flow": [
    { name: "direction", label: "Direction", type: "select", required: true, options: [["inflow", "Money in"], ["outflow", "Money out"]], initial: "inflow" },
    { name: "amount", label: "Amount", type: "number", required: true, initial: 0 },
    { name: "occurred_on", label: "Date", type: "date", required: true },
    { name: "category", label: "Category", required: true },
    { name: "description", label: "Description", required: true },
    { name: "currency", label: "Currency", initial: "NGN" },
    { name: "reference", label: "Reference" },
  ],
  Budgets: [
    { name: "category", label: "Category", required: true },
    { name: "budget_amount", label: "Budget amount", type: "number", required: true, initial: 0 },
    { name: "period_start", label: "Period start", type: "date", required: true },
    { name: "period_end", label: "Period end", type: "date", required: true },
    { name: "currency", label: "Currency", initial: "NGN" },
    { name: "alert_threshold_pct", label: "Alert threshold %", type: "number", initial: 80 },
  ],
};
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => isoDay(new Date(Date.now() - n * 864e5));

function Platform() {
  const [module, setModule] = useState("CRM");
  const report = REPORTS.includes(module);
  return (
    <>
      <div className="flex flex-wrap gap-1">{MODULES.map((m) => <Button key={m} size="sm" variant={m === module ? "dark" : "secondary"} onClick={() => setModule(m)}>{m}</Button>)}</div>
      <div className="flex flex-wrap gap-1">{REPORTS.map((m) => <Button key={m} size="sm" variant={m === module ? "dark" : "secondary"} onClick={() => setModule(m)}>{m}</Button>)}</div>
      {report ? <PlatformReport kind={module} />
        : module === "SLA policies" ? <PlatformSla />
        : module === "Integrations" ? <PlatformIntegrations />
        : <PlatformRecords module={module} />}
    </>
  );
}

function PlatformRecords({ module }: { module: string }) {
  const q = useQuery("platform", { module });
  const act = useAction();
  const [adding, setAdding] = useState(false);
  const specs = RECORD_FIELDS[module];
  const canAdd = Boolean(specs);
  return (
    <>
      {canAdd && <div className="flex justify-end"><Button icon={Plus} onClick={() => setAdding(true)}>Add {module} record</Button></div>}
      {module === "Documents" && <Notice>Documents are added through the business document upload flow. This list shows saved documents and their extraction state.</Notice>}
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => <Table empty={`No ${module} records yet`} head={["Name", "Detail", "State"]} rows={d.items.map((r: any) => ({ key: r.id, cells: [r.name || "—", r.detail || "—", r.status ? <Status key="s" value={r.status} /> : "—"] }))} />}</Load>
      {adding && specs && (
        <Modal title={`Add · ${module}`} onClose={() => setAdding(false)}>
          <Form busy={act.busy} disabled={act.uncertain} fields={specs}
            onSubmit={async (v) => {
              const record: Record<string, any> = {};
              for (const [k, val] of Object.entries(v)) {
                if (val === "" || val === undefined || val === null) continue;
                record[k] = NUMERIC_FIELDS.has(k) ? Number(val) : val;
              }
              if (await act.run("platformCreate", { module, record }, "Saved")) { setAdding(false); void q.reload(); }
            }} />
        </Modal>
      )}
    </>
  );
}

function PlatformSla() {
  const q = useQuery("platformSla");
  const act = useAction();
  const [editing, setEditing] = useState<any>();
  return (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => {
        const policies: any[] = d.policies ?? [];
        return (
          <>
            <div className="flex justify-end"><Button icon={Plus} onClick={() => setEditing({})}>Set policy</Button></div>
            <Table empty="No SLA policies configured" head={["Priority", "First response (min)", "Resolve within (min)", "Escalate after (min)", "Notify", "State", ""]}
              rows={policies.map((p: any) => ({
                key: p.id,
                cells: [humanise(p.priority), p.first_response_minutes, p.resolution_minutes, p.escalation_after_minutes, [p.notify_email, p.notify_phone].filter(Boolean).join(" · ") || "—", <Status key="s" value={p.enabled ? "active" : "paused"} />,
                  <Button key="e" size="sm" onClick={() => setEditing({ id: p.id, priority: p.priority, first_response_minutes: p.first_response_minutes, resolution_minutes: p.resolution_minutes, escalation_after_minutes: p.escalation_after_minutes, notify_email: p.notify_email ?? "", notify_phone: p.notify_phone ?? "", enabled: p.enabled !== false })}>Edit</Button>],
              }))} />
          </>
        );
      }}</Load>
      {editing && (
        <Modal title={editing.id ? "Edit SLA policy" : "Set SLA policy"} onClose={() => setEditing(undefined)}>
          <Form busy={act.busy} disabled={act.uncertain} submitLabel="Save policy" fields={[
            { name: "priority", label: "Priority", type: "select", required: true, options: SLA_PRIORITIES, initial: editing.priority ?? "normal" },
            { name: "first_response_minutes", label: "First response (minutes)", type: "number", required: true, initial: editing.first_response_minutes ?? 60 },
            { name: "resolution_minutes", label: "Resolve within (minutes)", type: "number", required: true, initial: editing.resolution_minutes ?? 480 },
            { name: "escalation_after_minutes", label: "Escalate after (minutes)", type: "number", required: true, initial: editing.escalation_after_minutes ?? 120 },
            { name: "notify_email", label: "Alert email", type: "email", initial: editing.notify_email ?? "" },
            { name: "notify_phone", label: "SMS number (E.164, e.g. +234...)", initial: editing.notify_phone ?? "" },
            { name: "enabled", label: "Enabled", type: "checkbox", initial: editing.enabled !== false },
          ]} onSubmit={async (v) => {
            const payload = { priority: v.priority, first_response_minutes: Number(v.first_response_minutes), resolution_minutes: Number(v.resolution_minutes), escalation_after_minutes: Number(v.escalation_after_minutes), notify_email: v.notify_email || "", notify_phone: v.notify_phone || "", enabled: v.enabled !== false };
            if (await act.run("platformSlaSave", payload, "Policy saved")) { setEditing(undefined); void q.reload(); }
          }} />
        </Modal>
      )}
    </>
  );
}

function PlatformIntegrations() {
  const q = useQuery("platformIntegrations");
  return (
    <Load q={q}>{(d: any) => {
      const checks = new Map((d.service_checks ?? []).map((c: any) => [c.provider_id, c]));
      return (
        <>
          <Table empty="No integrations configured" head={["Integration", "Category", "Connection", "Public check", "Last checked"]}
            rows={(d.integrations ?? []).map((i: any) => {
              const c: any = checks.get(i.id);
              const state = i.connection?.status ?? "not_connected";
              return { key: i.id, cells: [i.name, i.category ?? "—", <Status key="s" value={state === "connected" ? "active" : state} label={humanise(state)} />, c ? <Status key="c" value={c.status} /> : "—", c ? when(c.checked_at) : "—"] };
            })} />
          {(d.service_alerts ?? []).length > 0 && (
            <Notice tone="warn" title="Service alerts">
              {(d.service_alerts ?? []).map((a: any, i: number) => <p key={i} className="text-sm">{a.provider_id}: {a.status}{a.error_code ? ` (${a.error_code})` : ""} — opened {when(a.opened_at)}</p>)}
            </Notice>
          )}
        </>
      );
    }}</Load>
  );
}

function PlatformReport({ kind }: { kind: string }) {
  if (kind === "Revenue intelligence") return <RevenueReport />;
  if (kind === "KPI trends") return <KpiReport />;
  if (kind === "Predictive analysis") return <ForecastReport />;
  if (kind === "Executive report") return <ExecutiveReport />;
  return <HealthReport />;
}

function RevenueReport() {
  const [period, setPeriod] = useState({ period_start: daysAgo(365), period_end: isoDay(new Date()) });
  const q = useQuery("platformRevenue", period);
  return (
    <>
      <Card title="Revenue intelligence" hint="Uses only manually recorded cleared cash-in transactions. Opportunity wins are not cash receipts.">
        <Form submitLabel="Load period" fields={[
          { name: "period_start", label: "From", type: "date", required: true, initial: period.period_start },
          { name: "period_end", label: "To", type: "date", required: true, initial: period.period_end },
        ]} onSubmit={(v) => setPeriod({ period_start: v.period_start, period_end: v.period_end })} />
      </Card>
      <Load q={q}>{(d: any) => {
        const byCurrency = Object.entries(d.by_currency ?? {}) as [string, any][];
        return (
          <>
            <Table empty="No cleared cash-in transactions in this period" head={["Currency", "Cleared cash received", "Pending inflows", "Transactions"]}
              rows={byCurrency.map(([cur, v]) => ({ key: cur, cells: [cur, naira(v.cleared_cash_received ?? 0), naira(v.pending_inflows ?? 0), v.transaction_count ?? 0] }))} />
            {(d.top_customers ?? []).length > 0 && (
              <Table head={["Top customer", "Currency", "Cleared received"]} rows={d.top_customers.map((c: any) => ({ key: `${c.customer_id}-${c.currency}`, cells: [c.customer_id, c.currency, naira(c.amount ?? 0)] }))} />
            )}
            {d.caveat && <Notice>{d.caveat}</Notice>}
          </>
        );
      }}</Load>
    </>
  );
}

function KpiReport() {
  const [months, setMonths] = useState(12);
  const q = useQuery("platformKpi", { months_back: months });
  return (
    <>
      <Card title="KPI trends" hint="Monthly buckets over the last N months. Money is grouped by currency.">
        <Form submitLabel="Update" fields={[{ name: "months_back", label: "Months back (1-24)", type: "number", required: true, initial: months }]}
          onSubmit={(v) => setMonths(Math.min(24, Math.max(1, Number(v.months_back) || 12)))} />
      </Card>
      <Load q={q}>{(d: any) => {
        const monthList: string[] = d.months ?? [];
        const counts: [string, number[] | undefined, any][] = [
          ["New opportunities", d.series?.new_opportunities, d.movement?.new_opportunities],
          ["Won opportunities (by creation month)", d.series?.won_opportunities_created, null],
          ["Resolved support cases", d.series?.resolved_support_cases, d.movement?.resolved_support_cases],
          ["New customers", d.series?.new_customers, d.movement?.new_customers],
        ];
        const money: [string, Record<string, number[]> | undefined][] = [
          ["Cleared cash in", d.series?.cash_in_by_currency],
          ["Cleared cash out", d.series?.cash_out_by_currency],
          ["Approved expenses", d.series?.approved_expenses_by_currency],
        ];
        return (
          <>
            <Table head={["Metric", "Last 3 months", "Prior 3 months", "Change", "Monthly"]}
              rows={counts.map(([label, series, mv]) => ({ key: label, cells: [label, mv?.trailing_3m ?? "—", mv?.prior_3m ?? "—", mv ? (mv.delta > 0 ? `+${mv.delta}` : String(mv.delta)) : "—", (series ?? []).join(" · ") || "—"] }))} />
            {money.flatMap(([label, byCur]) => Object.entries(byCur ?? {}).map(([cur, series]) => (
              <Table key={`${label}-${cur}`} head={[`${label} (${cur})`, ...monthList]}
                rows={[{ key: "row", cells: [humanise(label), ...(series ?? []).map((x: number) => naira(x))] }]} />
            )))}
            {(d.limitations ?? []).map((l: string) => <p key={l} className="text-xs text-muted">· {l}</p>)}
          </>
        );
      }}</Load>
    </>
  );
}

function ForecastReport() {
  const q = useQuery("platformForecast");
  return (
    <Load q={q}>{(d: any) => {
      const multi = d.series_by_currency && Object.keys(d.series_by_currency).length > 1;
      return (
        <>
          <Card title="Predictive analysis" hint={d.explanation ?? ""}>
            {d.currency && d.forecast ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Next period won value" value={naira(d.forecast.next_period_won_value_run_rate)} sub={d.forecast.method} />
                <Stat label="Next period approved spend" value={naira(d.forecast.next_period_approved_spend_run_rate)} />
                <Stat label="Next period net proxy" value={naira(d.forecast.next_period_net_proxy)} />
              </div>
            ) : <Notice tone="warn">{d.explanation || "Not enough recorded data for a forecast yet."}</Notice>}
            <p className="mt-2 text-xs text-muted">Confidence: {d.confidence ?? "—"} · {d.sample_periods ?? 0} monthly period(s)</p>
          </Card>
          {multi && <Notice tone="warn">Records use more than one currency. Totals stay per currency, so no single forecast is shown.</Notice>}
          {!multi && (d.series ?? []).length > 0 && (
            <Table head={["Month", "Won value", "Approved spend", "Net proxy"]}
              rows={d.series.map((s: any) => ({ key: s.month, cells: [s.month, naira(s.won_value ?? 0), naira(s.approved_spend ?? 0), naira(s.net_proxy ?? 0)] }))} />
          )}
          {(d.limitations ?? []).map((l: string) => <p key={l} className="text-xs text-muted">· {l}</p>)}
        </>
      );
    }}</Load>
  );
}

function ExecutiveReport() {
  const q = useQuery("platform", { module: "Executive report" });
  const act = useAction();
  const [gen, setGen] = useState(false);
  return (
    <>
      <div className="flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setGen(true)}>Generate report</Button></div>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => <Table empty="No executive reports yet" head={["Report", "Period", "State"]} rows={d.items.map((r: any) => ({ key: r.id, cells: [r.name || "—", r.detail || "—", r.status ? <Status key="s" value={r.status} /> : "—"] }))} />}</Load>
      {gen && (
        <Modal title="Generate executive report" onClose={() => setGen(false)}>
          <Form busy={act.busy} disabled={act.uncertain} submitLabel="Generate" fields={[
            { name: "title", label: "Title", initial: "Executive intelligence report" },
            { name: "period_start", label: "From", type: "date", required: true, initial: daysAgo(90) },
            { name: "period_end", label: "To", type: "date", required: true, initial: isoDay(new Date()) },
          ]} onSubmit={async (v) => { if (await act.run("platformGenerateReport", v, "Report generated")) { setGen(false); void q.reload(); } }} />
        </Modal>
      )}
    </>
  );
}

function HealthReport() {
  const q = useQuery("platformHealth");
  return (
    <Load q={q}>{(d: any) => (
      <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {Object.entries(d.indicators ?? {}).map(([k, v]) => <Stat key={k} label={humanise(k)} value={v as number} />)}
        </div>
        {d.grade_note && <Notice>{d.grade_note}</Notice>}
        {d.data_as_of && <p className="text-xs text-muted">Data as of {when(d.data_as_of)}</p>}
      </>
    )}</Load>
  );
}

function Intelligence() {
  const q = useQuery("intelligence");
  return <Load q={q}>{(d: any) => d.findings.map((f: any, i: number) => <Card key={i} title={f.title} hint={`Based on: ${f.basis}`} />)}</Load>;
}

function Organisation() {
  const q = useQuery("blueprint");
  const act = useAction();
  return (
    <Load q={q}>{(d: any) => (
      <>
        <div className="flex items-center justify-between"><Status value={d.status} /><Button variant="primary" busy={act.busy} disabled={d.status === "needs_review"} onClick={async () => { if (await act.run("blueprintSubmit", {}, "Submitted for review")) void q.reload(); }}>Submit blueprint for review</Button></div>
        <div className="grid gap-3 md:grid-cols-3">{Object.entries(d.sections).map(([k, v]) => <Card key={k} title={k}><ul className="list-disc pl-4 text-sm">{(v as string[]).map((x) => <li key={x}>{x}</li>)}</ul></Card>)}</div>
      </>
    )}</Load>
  );
}

function Capabilities() {
  const q = useQuery("capabilities");
  return <Load q={q}>{(d: any) => <Table head={["Capability", "State", "Note"]} rows={d.items.map((c: any) => ({ key: c.name, cells: [c.name, <Status key="s" value={c.status} />, c.note ?? ""] }))} />}</Load>;
}

type TeamFlags = { backend: boolean; authentication: boolean; multiTenant: boolean; payments: boolean; research: boolean };

function AgentStudio() {
  const act = useAction();
  const q = useQuery("foundation");
  const [def, set] = useState({
    name: "Support desk team",
    brief: "Answer customer questions and escalate refunds.",
    kind: "saas" as "saas" | "website" | "internal-tool",
    backend: true,
    authentication: true,
    multiTenant: false,
    payments: false,
    research: false,
    preferredRoute: "repository" as "native" | "repository" | "scaffolder",
  });
  const toggle = (key: keyof TeamFlags) => set((d) => {
    const next = { ...d, [key]: !d[key] };
    if (key === "backend" && !next.backend) next.authentication = false;
    if (key === "authentication" && !next.authentication) next.multiTenant = false;
    if ((key === "authentication" || key === "multiTenant" || key === "payments") && next[key]) next.backend = true;
    return next;
  });
  const project = { name: def.name.trim(), brief: def.brief.trim(), kind: def.kind, backend: def.backend, authentication: def.authentication, multiTenant: def.multiTenant, payments: def.payments, research: def.research, preferredRoute: def.preferredRoute, agentNotes: {} };
  const valid = project.name.length >= 2 && project.brief.length >= 12 && project.brief.length <= 3000;
  const flags: [keyof TeamFlags, string][] = [["backend", "Backend"], ["authentication", "Sign-in"], ["multiTenant", "Multi-tenant"], ["payments", "Payments"], ["research", "Research"]];
  return (
    <Card title="Agent team design studio" hint="Design stage only. Saving creates a version for review; nothing is activated.">
      <div className="space-y-3">
        <Field label="Definition name"><input className="field" value={def.name} onChange={(e) => set({ ...def, name: e.target.value })} /></Field>
        <Field label="Project brief"><textarea className="field" rows={4} value={def.brief} onChange={(e) => set({ ...def, brief: e.target.value })} /><span className="mt-1 block text-xs text-muted">JD builds the team from these choices. Use at least 12 characters.</span></Field>
        <fieldset><legend className="mb-1 text-sm font-medium">Project kind</legend><div className="flex flex-wrap gap-2">{([["saas", "SaaS"], ["website", "Website"], ["internal-tool", "Internal tool"]] as const).map(([id, label]) => <Button key={id} size="sm" aria-pressed={def.kind === id} variant={def.kind === id ? "dark" : "secondary"} onClick={() => set({ ...def, kind: id })}>{label}</Button>)}</div></fieldset>
        <fieldset><legend className="mb-1 text-sm font-medium">What the project needs</legend><div className="flex flex-wrap gap-2">{flags.map(([key, label]) => { const locked = (key !== "backend" && key !== "research" && !def.backend) || (key === "multiTenant" && !def.authentication); return <Button key={key} size="sm" aria-pressed={def[key]} disabled={locked} variant={def[key] ? "dark" : "secondary"} onClick={() => toggle(key)}>{label}</Button>; })}</div><p className="mt-1 text-xs text-muted">Sign-in, tenants and payments need a backend. Tenants need sign-in.</p></fieldset>
        <Field label="Development route"><Select aria-label="Development route" value={def.preferredRoute} onChange={(v) => set({ ...def, preferredRoute: v as typeof def.preferredRoute })} options={[{ value: "native", label: "Native isolated coding" }, { value: "repository", label: "Repository-based development" }, { value: "scaffolder", label: "External scaffolding integration" }]} /></Field>
        {!valid && <p className="text-xs text-muted">Add a definition name and a project brief of at least 12 characters to save.</p>}
        <div className="flex gap-2"><Button icon={Download} onClick={() => download("agent-definition.json", JSON.stringify(project, null, 2), "application/json")}>Export JSON</Button><Button variant="primary" busy={act.busy} disabled={!valid} onClick={async () => { const r = await act.run("foundationSave", { kind: "saas", expectedVersion: 0, project }, "Team design saved for review"); if (r?.receipt) void q.reload(); }}>Save version</Button></div>
      </div>
    </Card>
  );
}

function Foundation() {
  const q = useQuery("foundation");
  const act = useAction();
  const [dna, setDna] = useState({ name: "", industry: "general", description: "", customers: "", geography: "", goals: "", constraints: "" });
  const toList = (text: string) => text.split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
  const valid = dna.name.trim().length >= 2 && dna.description.trim().length >= 12 && dna.customers.trim().length >= 3 && dna.geography.trim().length >= 2;
  return (
    <>
      <Card title="Business DNA" hint="Preview, save a version, or restore an old one as a new draft. No automatic activation.">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business name"><input className="field" value={dna.name} onChange={(e) => setDna({ ...dna, name: e.target.value })} /></Field>
            <Field label="Industry"><Select aria-label="Industry" value={dna.industry} onChange={(v) => setDna({ ...dna, industry: v })} options={[{ value: "general", label: "General" }, { value: "retail", label: "Retail" }, { value: "logistics", label: "Logistics" }, { value: "education", label: "Education" }, { value: "services", label: "Services" }, { value: "software", label: "Software" }]} /></Field>
          </div>
          <Field label="Description"><textarea className="field" rows={3} value={dna.description} onChange={(e) => setDna({ ...dna, description: e.target.value })} placeholder="What the business does. At least 12 characters." /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customers"><input className="field" value={dna.customers} onChange={(e) => setDna({ ...dna, customers: e.target.value })} placeholder="Who you serve" /></Field>
            <Field label="Geography"><input className="field" value={dna.geography} onChange={(e) => setDna({ ...dna, geography: e.target.value })} placeholder="Where you operate" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Goals (one per line)"><textarea className="field" rows={3} value={dna.goals} onChange={(e) => setDna({ ...dna, goals: e.target.value })} /></Field>
            <Field label="Constraints (one per line)"><textarea className="field" rows={3} value={dna.constraints} onChange={(e) => setDna({ ...dna, constraints: e.target.value })} /></Field>
          </div>
          <Button variant="primary" busy={act.busy} disabled={!valid} onClick={async () => {
            const payload = { name: dna.name.trim(), industry: dna.industry, description: dna.description.trim(), customers: dna.customers.trim(), geography: dna.geography.trim(), goals: toList(dna.goals), constraints: toList(dna.constraints) };
            const r = await act.run("foundationSave", { kind: "business", expectedVersion: 0, dna: payload }, "Business DNA saved for review");
            if (r?.receipt) { setDna({ name: "", industry: "general", description: "", customers: "", geography: "", goals: "", constraints: "" }); void q.reload(); }
          }}>Save version</Button>
        </div>
      </Card>
      <Load q={q}>{(d: any) => (
        <Card title="Saved foundation documents" hint="Saved versions wait for review. Nothing is activated.">
          <Table empty="No saved versions" head={["Kind", "Title", "Version", "Saved"]} rows={(d.items ?? []).map((v: any) => ({ key: v.id, cells: [v.kind === "business" ? "Business DNA" : v.kind === "saas_agent_team_design" ? "Agent team design" : v.kind, v.title, `v${v.currentVersion}`, when(v.createdAt)] }))} />
        </Card>
      )}</Load>
      <Card title="Workforce catalogue"><ul className="grid gap-1 text-sm sm:grid-cols-3">{SPECIALISTS.map(([id, n]) => <li key={id}>{n}</li>)}</ul></Card>
      <Card title="Billing policy"><p className="text-sm text-muted">Platform subscription and employee usage are separate ledgers. Employee active time is shadow-recorded and not payable.</p></Card>
    </>
  );
}

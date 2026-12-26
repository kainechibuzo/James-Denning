import { useState } from "react";
import { Download, Plus, RefreshCw } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { DEPARTMENTS, PRIORITIES, SPECIALISTS, roleName } from "../config/catalogues";
import { Button, Card, Confirm, Field, Form, Load, Modal, Notice, Page, Stat, Status, Table, Tabs, UncertainBanner, download, humanise, when } from "../ui/kit";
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
                <Field label="Assignee"><select className="field" value={t.assignee} onChange={(e) => move("taskAssign", { id: t.id, assignee: e.target.value })}><option value="">Unassigned</option>{d.members.map((m: string) => <option key={m}>{m}</option>)}</select></Field>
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
  return (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <div className="flex justify-end"><Button icon={RefreshCw} onClick={q.reload}>Refresh</Button></div>
      <Load q={q}>{(d: any) => (
        <Table empty="No runs recorded" head={["Run", "Status", "Attempts", "Started"]} rows={d.items.map((r: any) => ({
          key: r.id, cells: [r.title, <Status key="s" value={r.status} />, r.attempts, when(r.createdAt)],
          detail: (
            <div className="space-y-2">
              <ol className="list-decimal pl-5 text-sm">{r.steps?.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>
              {role !== "manager" && r.status === "failed" && <Button size="sm" onClick={() => setRetry(r)}>Review retry</Button>}
              {["queued", "running", "retry_wait"].includes(r.status) && <Button size="sm" variant="danger" onClick={async () => { if (await act.run("jobCancel", { jobId: r.id }, "Cancellation requested")) void q.reload(); }}>Cancel</Button>}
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
  const [activate, setActivate] = useState<any>();
  const save = async (op: "workflowSave" | "workflowSubmit", p: object, m: string) => { const r = await act.run(op, p, m); if (r) await q.reload(); return r; };
  const problems = (w: any) => [!w.name?.trim() && "Name is required", w.steps.split("\n").filter((s: string) => s.trim()).length < 2 && "Add at least two steps"].filter(Boolean);
  return (
    <>
      <Notice tone="warn">Workflow execution is disabled. You can draft, version, submit for review and activate an approved version.</Notice>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <div className="flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setEdit({ name: "", steps: "" })}>New workflow</Button></div>
      <Load q={q}>{(d: any) => d.items.map((w: any) => (
        <Card key={w.id} title={`${w.name} · v${w.version}`} actions={<Status value={w.status} />}>
          <ol className="flex flex-wrap items-center gap-2 text-sm">{w.steps.map((s: string, i: number) => <li key={i} className="rounded-xl border border-line px-3 py-1.5"><span className="mr-2 font-mono text-[10px] text-muted">{i + 1}</span>{s}</li>)}</ol>
          <div className="mt-3 flex gap-2"><Button size="sm" onClick={() => setEdit({ ...w, steps: w.steps.join("\n") })}>Edit as new version</Button><Button size="sm" disabled={w.status === "needs_review"} onClick={() => save("workflowSubmit", { id: w.id }, "Submitted for review")}>Submit for review</Button><Button size="sm" onClick={() => setActivate(w)}>Activate</Button></div>
        </Card>
      ))}</Load>
      {edit && (
        <Modal title={edit.id ? "New version" : "New workflow"} onClose={() => setEdit(undefined)}>
          <Field label="Name"><input className="field" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Steps, one per line"><textarea className="field" rows={6} value={edit.steps} onChange={(e) => setEdit({ ...edit, steps: e.target.value })} /></Field>
          {problems(edit).map((p) => <p key={String(p)} className="text-xs text-bad">{p}</p>)}
          <Button variant="primary" busy={act.busy} disabled={!!problems(edit).length} onClick={async () => { if (await save("workflowSave", { id: edit.id ?? null, name: edit.name, steps: edit.steps.split("\n").filter((s: string) => s.trim()) }, "Version saved")) setEdit(undefined); }}>Save version</Button>
        </Modal>
      )}
      {activate && <Modal title="Activate version" onClose={() => setActivate(undefined)}><Form submitLabel="Activate" busy={act.busy} fields={[{ name: "approvalId", label: "Approval id", required: true, hint: "Issued when a reviewer approves this version." }]} onSubmit={async (v) => { if (await act.run("workflowActivate", { id: activate.id, version: activate.version, ...v }, "Activated")) { setActivate(undefined); void q.reload(); } }} /></Modal>}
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
function Platform() {
  const [module, setModule] = useState("CRM");
  const q = useQuery("platform", { module });
  const act = useAction();
  const [adding, setAdding] = useState(false);
  const report = REPORTS.includes(module);
  return (
    <>
      <div className="flex flex-wrap gap-1">{[...MODULES, ...REPORTS].map((m) => <Button key={m} size="sm" variant={m === module ? "dark" : "secondary"} onClick={() => setModule(m)}>{m}</Button>)}</div>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      {!report && <div className="flex justify-end"><Button icon={Plus} onClick={() => setAdding(true)}>Add record</Button></div>}
      <Load q={q}>{(d: any) => <Table empty={report ? "Not enough recorded data for this report" : `No ${module} records`} head={["Name", "Detail", "Status"]} rows={d.items.map((r: any) => ({ key: r.id, cells: [r.name, r.detail, <Status key="s" value={r.status} />] }))} />}</Load>
      {adding && <Modal title={`Add · ${module}`} onClose={() => setAdding(false)}><Form busy={act.busy} fields={[{ name: "name", label: "Name", required: true }, { name: "detail", label: "Detail or amount", type: "textarea" }]} onSubmit={async (v) => { if (await act.run("platformCreate", { module, ...v }, "Saved")) { setAdding(false); void q.reload(); } }} /></Modal>}
    </>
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

function AgentStudio() {
  const act = useAction();
  const [def, set] = useState({ name: "Support desk team", purpose: "Answer customer questions and escalate refunds.", agents: ["business_advisor", "quality_assurance"], brief: "Project-specific brief" });
  return (
    <Card title="Agent team design studio" hint="Design stage only. Saving creates a version for review; nothing is activated.">
      <div className="space-y-3">
        <Field label="Definition name"><input className="field" value={def.name} onChange={(e) => set({ ...def, name: e.target.value })} /></Field>
        <Field label="Purpose"><textarea className="field" rows={2} value={def.purpose} onChange={(e) => set({ ...def, purpose: e.target.value })} /></Field>
        <fieldset><legend className="mb-1 text-sm font-medium">Team</legend><div className="flex flex-wrap gap-2">{SPECIALISTS.map(([id]) => { const on = def.agents.includes(id); return <Button key={id} size="sm" aria-pressed={on} variant={on ? "dark" : "secondary"} onClick={() => set({ ...def, agents: on ? def.agents.filter((a) => a !== id) : [...def.agents, id] })}>{roleName(id)}</Button>; })}</div></fieldset>
        <Field label="Project-specific brief"><textarea className="field" rows={4} value={def.brief} onChange={(e) => set({ ...def, brief: e.target.value })} /></Field>
        <div className="flex gap-2"><Button icon={Download} onClick={() => download("agent-definition.json", JSON.stringify(def, null, 2), "application/json")}>Export JSON</Button><Button variant="primary" busy={act.busy} disabled={!def.name || !def.agents.length} onClick={() => act.run("foundationSave", { kind: "SaaS team definition", content: JSON.stringify(def) }, "Version saved for review")}>Save version</Button></div>
      </div>
    </Card>
  );
}

function Foundation() {
  const q = useQuery("foundation");
  const act = useAction();
  const [content, setContent] = useState("");
  return (
    <>
      <Card title="Business DNA" hint="Preview, save a version, or restore an old one as a new draft. No automatic activation.">
        <textarea className="field" rows={5} aria-label="Business DNA" placeholder="Customers, promise, constraints, what you will never do…" value={content} onChange={(e) => setContent(e.target.value)} />
        <Button variant="primary" className="mt-2" busy={act.busy} disabled={!content.trim()} onClick={async () => { if (await act.run("foundationSave", { kind: "Business DNA", content }, "Version saved")) { setContent(""); void q.reload(); } }}>Save version</Button>
      </Card>
      <Load q={q}>{(d: any) => (
        <>
          <Table empty="No saved versions" head={["Kind", "Version", "State", "Saved"]} rows={d.versions.map((v: any) => ({ key: v.id, cells: [v.kind, `v${v.version}`, <Status key="s" value={v.status} />, when(v.createdAt)], detail: <><p className="whitespace-pre-wrap text-sm">{v.content}</p><Button size="sm" className="mt-2" onClick={() => setContent(v.content)}>Restore as new draft</Button></> }))} />
          <Card title="Workforce catalogue"><p className="text-sm text-muted">{d.departments.join(" · ")}</p><ul className="mt-2 grid gap-1 text-sm sm:grid-cols-3">{SPECIALISTS.map(([id, n]) => <li key={id}>{n}</li>)}</ul></Card>
          <Card title="Billing policy"><p className="text-sm text-muted">Platform subscription and employee usage are separate ledgers. Employee active time is shadow-recorded and not payable.</p></Card>
        </>
      )}</Load>
    </>
  );
}

import { useEffect, useState } from "react";
import { ExternalLink, Plus, Send } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { Button, Card, Confirm, Empty, Form, Load, Meter, Modal, Notice, Page, Status, Table, Tabs, UncertainBanner, humanise, when } from "../ui/kit";

const STAGES = ["new", "screening", "interview", "offer", "rejected"];

export function Hiring({ embedded }: { embedded?: boolean }) {
  const q = useQuery("hiring");
  const act = useAction();
  const { preview } = useApp();
  const [tab, setTab] = useState("roles");
  const [role, setRole] = useState<any>();
  const [del, setDel] = useState<any>();
  const [open, setOpen] = useState<string>();
  const [convert, setConvert] = useState<any>();
  const [quota, setQuota] = useState<any>();
  const [end, setEnd] = useState<any>();
  const [text, setText] = useState("");
  const reload = q.reload;
  useEffect(() => { if (!open && tab !== "hires") return; const t = setInterval(() => void reload(), 30000); return () => clearInterval(t); }, [open, tab, reload]);
  const run = async (...a: Parameters<typeof act.run>) => { const r = await act.run(...a); if (r) await q.reload(); return r; };
  // Preview data lives in this tab, so it navigates in place; live vacancies open in a new tab.
  const openPublic = (slug: string) => {
    if (!preview) { window.open(`/apply/${slug}`, "_blank", "noopener"); return; }
    history.pushState({}, "", `/apply/${slug}`);
    dispatchEvent(new PopStateEvent("popstate"));
  };

  const body = (
    <Load q={q}>{(d: any) => {
      if (d.enabled === false) return <Empty title="Hiring is turned off">Enable the hiring module in workspace settings.</Empty>;
      const app = d.applications.find((a: any) => a.id === open);
      const title = (id: string) => d.roles.find((r: any) => r.id === id)?.title ?? "Removed role";
      return (
        <div className="space-y-4">
          <Tabs value={tab} onChange={setTab} tabs={[["roles", "Roles"], ["apps", "Applications", d.applications.filter((a: any) => a.status === "new").length], ["hires", "Hires & quota"]]} />
          <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
          {tab === "roles" && (
            <>
              <div className="flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setRole({})}>New role</Button></div>
              {d.roles.map((r: any) => (
                <Card key={r.id} title={r.title} hint={`${r.summary} · ${r.priceRange}`} actions={<Status value={r.published ? "published" : "draft"} />}>
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => setRole(r)}>Edit</Button>
                      <Button size="sm" variant="dark" onClick={() => run("roleSave", { ...r, published: !r.published }, r.published ? "Unpublished" : "Published")}>{r.published ? "Unpublish" : "Approve and publish"}</Button>
                      {r.published && <Button size="sm" icon={ExternalLink} onClick={() => openPublic(r.slug)}>/apply/{r.slug}</Button>}
                      <Button size="sm" variant="danger" disabled={d.applications.some((a: any) => a.roleId === r.id)} onClick={() => setDel(r)}>Delete</Button>
                    </div>
                    <p className="text-xs text-muted">{r.description}</p>
                  </div>
                </Card>
              ))}
              {!d.roles.length && <Empty title="No roles" />}
            </>
          )}
          {tab === "apps" && <Table empty="No applications" head={["Candidate", "Role", "Asking", "State"]} rows={d.applications.map((a: any) => ({ key: a.id, cells: [<button key="n" className="font-medium underline underline-offset-4" onClick={() => setOpen(a.id)}>{a.name}</button>, title(a.roleId), a.price, <Status key="s" value={a.status} />] }))} />}
          {tab === "hires" && (d.hires.length ? d.hires.map((h: any) => (
            <Card key={h.id} title={h.name} hint={`${title(h.roleId)} · ${h.quota.metric} per ${h.quota.period} (${h.quota.method})`} actions={<Status value={h.status} />}>
              <div className="space-y-3">
                <Meter label={`${h.quota.metric} (${h.quota.unit})`} used={h.progress} max={Number(h.quota.target)} />
                {h.entries.length > 0 && (
                  <ul className="text-xs text-muted">
                    {h.entries.map((e: any, i: number) => <li key={i}>+{e.value} {e.note} · {when(e.at)}</li>)}
                  </ul>
                )}
                {h.status === "active" && <div className="flex gap-2"><Button size="sm" onClick={() => setQuota(h)}>Add progress</Button><Button size="sm" variant="danger" onClick={() => setEnd(h)}>End hire</Button></div>}
              </div>
            </Card>
          )) : <Empty title="No hires yet">Convert an applicant to set a quota.</Empty>)}

          {app && (
            <Modal title={app.name} drawer onClose={() => setOpen(undefined)} wide>
              <div className="space-y-4">
                <div>
                  <p className="text-sm font-medium">{app.email} · {app.phone}</p>
                  <p className="text-sm text-muted mt-1">{app.qualifications}</p>
                  <p className="font-mono text-sm mt-2">{app.price}</p>
                </div>
                {app.status === "hired" ? (
                  <Status value="hired" />
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-muted">Pipeline stage</p>
                    <div className="flex flex-wrap gap-1">{STAGES.map((s) => <Button key={s} size="sm" variant={app.status === s ? "dark" : "secondary"} onClick={() => run("appUpdate", { id: app.id, status: s })}>{humanise(s)}</Button>)}<Button size="sm" variant="primary" onClick={() => setConvert(app)}>Convert to hire</Button></div>
                  </div>
                )}
                <div className="space-y-2 border-t border-line pt-3">
                  {app.messages.map((m: any, i: number) => <div key={i} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.from === "owner" ? "ml-auto bg-ink text-bg" : "bg-sunken"}`}>{m.text}<span className="block text-[10px] opacity-60">{when(m.at)}</span></div>)}
                </div>
                <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await run("appMessage", { id: app.id, text }))) setText(""); }}><input className="field" aria-label="Message candidate" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message candidate" /><Button type="submit" variant="primary" icon={Send} busy={act.busy}>Send</Button></form>
              </div>
            </Modal>
          )}
          {role && (
            <Modal title={role.id ? "Edit role" : "New role"} onClose={() => setRole(undefined)} wide>
              <Form busy={act.busy} fields={[
                { name: "title", label: "Title", type: "text", required: true, initial: role.title ?? "", hint: "Job title" },
                { name: "summary", label: "Summary", type: "text", required: true, initial: role.summary ?? "", hint: "One-line description" },
                { name: "description", label: "Description", type: "textarea", required: true, initial: role.description ?? "", hint: "Detailed role description" },
                { name: "expectations", label: "Expectations", type: "textarea", initial: role.expectations ?? "", hint: "What the candidate should expect" },
                { name: "priceRange", label: "Price range", type: "text", initial: role.priceRange ?? "", hint: "e.g., ₦120k – ₦180k / month" },
                { name: "priceNote", label: "Price note", type: "text", initial: role.priceNote ?? "", hint: "Optional pricing notes" }
              ]}
                onSubmit={async (v) => { if (await run("roleSave", { ...role, ...v }, "Role saved")) setRole(undefined); }} />
            </Modal>
          )}
          {convert && (
            <Modal title={`Hire ${convert.name}`} onClose={() => setConvert(undefined)} wide>
              <Notice tone="warn">Hiring is a human decision. Submitting records your approval.</Notice>
              <div className="space-y-4">
                <Form busy={act.busy} fields={[
                  { name: "metric", label: "Metric", required: true, hint: "What to measure (e.g., Sales, Tasks completed, Revenue)", initial: "" },
                  { name: "unit", label: "Unit", required: true, hint: "Unit of measurement (e.g., ₦, count, hours, %)", initial: "count" },
                  { name: "target", label: "Target", type: "number", required: true, hint: "Target value per period", initial: "0" },
                  { name: "period", label: "Period", type: "select", required: true, options: ["weekly", "monthly", "quarterly", "custom"], hint: "How often the target resets", initial: "monthly" },
                  { name: "method", label: "Measure method", type: "select", required: true, options: ["manual_count", "sum", "latest_value"], hint: "How progress is calculated (manual entry, sum of entries, or latest value)", initial: "manual_count" },
                  { name: "start", label: "Start date (optional)", type: "date", hint: "For custom periods only" },
                  { name: "end", label: "End date (optional)", type: "date", hint: "For custom periods only" }
                ]}
                  submitLabel="Approve hire"
                  onSubmit={async (v) => { if (await run("hireConvert", { applicationId: convert.id, ...v }, "Hire recorded")) { setConvert(undefined); setOpen(undefined); setTab("hires"); } }} />
              </div>
            </Modal>
          )}
          {quota && (
            <Modal title="Add progress" onClose={() => setQuota(undefined)}>
              <Form busy={act.busy} fields={[
                { name: "value", label: "Value", type: "number", required: true, hint: "Amount to add to progress" },
                { name: "note", label: "Note", hint: "Optional description of this entry" }
              ]} onSubmit={async (v) => { if (await run("quotaEntry", { id: quota.id, value: Number(v.value), note: v.note }, "Recorded")) setQuota(undefined); }} />
            </Modal>
          )}
          {del && <Confirm title="Delete role?" danger confirmLabel="Delete" busy={act.busy} body={del.title} onClose={() => setDel(undefined)} onConfirm={async () => { await run("roleDelete", { id: del.id }, "Deleted"); setDel(undefined); }} />}
          {end && <Confirm title={`End ${end.name}'s hire?`} danger confirmLabel="End hire" busy={act.busy} body="History is kept." onClose={() => setEnd(undefined)} onConfirm={async () => { await run("hireEnd", { id: end.id }, "Hire ended"); setEnd(undefined); }} />}
        </div>
      );
    }}</Load>
  );
  return embedded ? body : <Page eyebrow="People" title="Recruitment" intro="Vacancies, applicants and quota." wide>{body}</Page>;
}

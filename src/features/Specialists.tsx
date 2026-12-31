import { useState } from "react";
import { FileDown, MessageSquare, Pause, Play, Plus, Square, UserPlus } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { CADENCES, SPECIALISTS, roleName } from "../config/catalogues";
import { Button, Card, Confirm, Empty, Field, Form, Load, Modal, Notice, Page, Stepper, STAGES, Status, Tabs, UncertainBanner, when } from "../ui/kit";
import { Select } from "../ui/Select";
import { textPdf } from "../utils/pdf";

export function Specialists() {
  const { role, go, preview } = useApp();
  const [tab, setTab] = useState("team");
  const [hiring, setHiring] = useState<string>();
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(8);
  const runs = useQuery("runs");
  const act = useAction();
  const [report, setReport] = useState<any>();
  const [stop, setStop] = useState<any>();
  const [addWork, setAddWork] = useState<any>();
  const canHire = role === "admin" || role === "owner";
  const control = async (hire: { id: string; requestId?: string | null }, command: string, extra: object = {}) => { const r = await act.run("hireControl", { id: hire.id, hireId: hire.id, requestId: hire.requestId ?? hire.id, command, ...extra }, "Request recorded"); if (r) await runs.reload(); return r; };

  return (
    <Page eyebrow="AI workforce" title="Specialists" intro="Nine roles. Each hire is quoted first and runs only after approval." wide
      actions={runs.data && <span className="rounded-full border border-line px-3 py-1.5 font-mono text-xs">{runs.data.credits} work credits · <button className="underline" onClick={() => go("billing")}>top up</button></span>}>
      <Tabs value={tab} onChange={setTab} tabs={[["team", "Hire"], ["runs", "Runs & plans", runs.data?.items.filter((r: any) => ["queued", "running"].includes(r.status)).length], ["control", "Workforce control"], ["registry", "Agent registry"]]} />
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await runs.reload(); act.clearUncertain(); }} />

      {tab === "team" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SPECIALISTS.map(([id, name, blurb], i) => (
            <Card key={id} className="flex flex-col">
              <span className="font-mono text-[11px] text-muted">0{i + 1}</span>
              <h3 className="mt-6 font-display text-3xl leading-none">{name}</h3>
              <p className="mt-2 flex-1 text-sm text-muted">{blurb}</p>
              <Button className="mt-4 self-start" icon={UserPlus} disabled={!canHire} onClick={() => setHiring(id)}>{canHire ? "Hire" : "Owner or admin only"}</Button>
            </Card>
          ))}
        </div>
      )}

      {tab === "runs" && (
        <>
          <div className="flex gap-1">{[["all", "All"], ["plan", "Plans"], ["run", "Single runs"]].map(([k, l]) => <Button key={k} size="sm" variant={filter === k ? "dark" : "secondary"} onClick={() => setFilter(k)}>{l}</Button>)}</div>
          <Load q={runs}>{(d: any) => {
            const items = d.items.filter((r: any) => filter === "all" || r.kind === filter);
            return (
              <div className="space-y-3">
                {items.slice(0, limit).map((r: any) => (
                  <Card key={r.id}>
                    <div className="flex flex-wrap items-center gap-2"><Status value={r.status} /><h3 className="font-semibold">{roleName(r.role)}</h3><span className="text-xs text-muted">{r.kind === "plan" ? `Plan · ${r.cadence.replace("_", " ")} · ${r.delivered}/${r.max} delivered` : "Single run"} · {when(r.createdAt)}</span></div>
                    <p className="mt-1 text-sm">{r.brief}</p>
                    {r.reason && <div className="mt-2"><Notice tone={/standby|idle|waiting/i.test(r.reason) ? "info" : /credit|limit|quota/i.test(r.reason) ? "warn" : "info"} action={/credit/i.test(r.reason) && <Button size="sm" onClick={() => go("billing")}>Top up</Button>}>{r.reason}</Notice></div>}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {r.report && <><Button size="sm" onClick={async () => { const x = await act.run("runReport", { id: r.id }); if (x) setReport(x); }}>Open report</Button>
                        <Button size="sm" icon={FileDown} onClick={async () => { const x = await act.run("runReport", { id: r.id }); if (x) textPdf(`report-${r.id}.pdf`, x.title, x.body); }}>PDF</Button></>}
                      <Button size="sm" variant="ghost" icon={MessageSquare} onClick={() => go("jd-chat", { prompt: `About the ${roleName(r.role)} work: “${r.brief}” — ` })}>Discuss in chat</Button>
                      {canHire && r.kind === "plan" && r.status !== "cancelled" && (
                        <>
                          {r.status === "paused" ? <Button size="sm" icon={Play} onClick={() => control(r, "resume")}>Resume</Button> : <Button size="sm" icon={Pause} onClick={() => control(r, "pause")}>Pause</Button>}
                          <Button size="sm" icon={Plus} onClick={() => setAddWork(r)}>Add work</Button>
                          <Button size="sm" variant="danger" icon={Square} onClick={() => setStop(r)}>Stop</Button>
                        </>
                      )}
                      {canHire && r.status === "failed" && <Button size="sm" onClick={() => setHiring(r.role)}>Hire again</Button>}
                    </div>
                  </Card>
                ))}
                {!items.length && <Empty title="No runs yet" />}
                {items.length > limit && <Button onClick={() => setLimit(limit + 8)}>Load more</Button>}
              </div>
            );
          }}</Load>
        </>
      )}
      {tab === "control" && <Control />}
      {tab === "registry" && <Registry />}

      {hiring && <Hire role={hiring} onClose={() => setHiring(undefined)} onDone={() => { setHiring(undefined); setTab("runs"); void runs.reload(); }} />}
      {report && <Modal title={report.title} wide onClose={() => setReport(undefined)}>
        {preview && <Notice tone="warn">Sample report.</Notice>}
        <p className="whitespace-pre-wrap text-sm">{report.body}</p>
        <Button icon={FileDown} onClick={() => textPdf("report.pdf", report.title, report.body)}>Download PDF</Button>
      </Modal>}
      {stop && <Confirm title="Stop this plan?" danger confirmLabel="Stop plan" busy={act.busy} body="No further reports will be produced. Delivered reports remain." onClose={() => setStop(undefined)} onConfirm={async () => { if (await control(stop, "stop")) setStop(undefined); }} />}
      {addWork && <Modal title="Add work" onClose={() => setAddWork(undefined)}><Form fields={[{ name: "item", label: "Work item", type: "textarea", required: true }]} busy={act.busy} onSubmit={async (v) => { if (await control(addWork, "add_work", v)) setAddWork(undefined); }} /></Modal>}
    </Page>
  );
}

function Hire({ role, onClose, onDone }: { role: string; onClose: () => void; onDone: () => void }) {
  const biz = useQuery("bizList");
  const act = useAction();
  const { go, preview } = useApp();
  const [v, set] = useState({ brief: "", cadence: "once", cap: 1, days: 7, businessId: "", work: "" });
  const [quote, setQuote] = useState<any>();
  const [dispatchError, setDispatchError] = useState<string>();
  const change = (p: Partial<typeof v>) => { set({ ...v, ...p }); setQuote(undefined); };
  const payload = { role, ...v, items: v.work.split("\n").filter((x) => x.trim()).length };
  const isContinuous = v.cadence === "continuous";
  const approveHire = async () => {
    const r = await act.run("hire", { ...payload, rounds: quote.rounds, roundSeconds: quote.roundSeconds, dailyCapSeconds: quote.dailyCapSeconds, endsAt: quote.endsAt, rateMinorPerHour: quote.rateMinorPerHour }, "Hire approved and queued");
    if (!r) return;
    if (r.dispatchError) { setDispatchError(r.dispatchError); }
    else if (r.round?.outcome !== "dispatched") {
      const why = r.round?.reason;
      setDispatchError(why === "credit_low"
        ? "First round not started: not enough work credits. Top up in Billing and the plan will start automatically."
        : `First round not started: ${why ?? "unknown reason"}. Pause the hire, then resume it to retry.`);
    }
    else { onDone(); }
  };
  return (
    <Modal title={`Hire · ${roleName(role)}`} onClose={onClose} wide>
      <Stepper steps={STAGES} activeIndex={0} />
      {isContinuous && !preview && <Notice tone="warn">Continuous hiring requires the server to be enabled. If you see an error, contact your administrator to enable this feature.</Notice>}
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await act.run("hireQuote", payload); if (r) setQuote(r); }}>
        <Field label="Brief" hint="Describe what you need the specialist to do (20-2,000 characters)"><textarea className="field" rows={3} required value={v.brief} onChange={(e) => change({ brief: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cadence" hint={isContinuous && !preview ? "Continuous hiring generates a work plan and runs back-to-back" : undefined}><Select aria-label="Cadence" value={v.cadence} onChange={(value) => change({ cadence: value })} options={CADENCES.map(([k, l]) => ({ value: k, label: l }))} /></Field>
          <Field label="Business scope" hint="Which business this work applies to"><Select aria-label="Business scope" value={v.businessId} onChange={(value) => change({ businessId: value })} options={[{ value: "", label: "Whole workspace" }, ...(biz.data?.items ?? []).map((b: any) => ({ value: b.id, label: b.name }))]} /></Field>
          {v.cadence !== "once" && <>
            <Field label="Reports per day (cap)" hint="Maximum reports per day (1-4)"><input className="field" type="number" min={1} max={4} value={v.cap} onChange={(e) => change({ cap: Math.max(1, Number(e.target.value)) })} /></Field>
            <Field label="Duration (days)" hint="How long the hire runs (1-90 days)"><input className="field" type="number" min={1} max={90} value={v.days} onChange={(e) => change({ days: Math.max(1, Number(e.target.value)) })} /></Field>
          </>}
        </div>
        <Field label="Numbered work items (optional)" hint="One per line. Leave empty for the role's standard deliverables."><textarea className="field" rows={3} value={v.work} onChange={(e) => change({ work: e.target.value })} /></Field>
        {!quote && <Button type="submit" variant="dark" busy={act.busy}>Get quote</Button>}
      </form>
      {quote && (
        <div className="space-y-3 rounded-2xl border border-line p-4">
          <p className="font-display text-3xl">Up to {quote.rounds} round{quote.rounds === 1 ? "" : "s"}</p>
          <p className="text-sm text-muted">1 credit per delivered report.{quote.credits != null ? ` You have ${quote.credits}.` : ""}</p>
          {quote.plan?.length > 0 && <ol className="list-decimal pl-5 text-sm">{quote.plan.map((s: string) => <li key={s}>{s}</li>)}</ol>}
          <UncertainBanner show={act.uncertain} onReadBack={() => { onDone(); }} />
          {quote.sufficient ? <Button variant="primary" busy={act.busy} disabled={act.uncertain} onClick={approveHire}>Approve hire</Button>
            : <Notice tone="warn" action={<Button size="sm" onClick={() => go("billing")}>Top up</Button>}>Not enough work credits.</Notice>}
        </div>
      )}
      {act.error && <Notice tone="bad">{act.error}</Notice>}
      {dispatchError && <Notice tone="bad">{dispatchError}</Notice>}
    </Modal>
  );
}

function Control() {
  const q = useQuery("workforce");
  const act = useAction();
  const { role } = useApp();
  const admin = role === "admin" || role === "owner";
  const run = async (p: object) => { if (await act.run("workforceControl", p, "Recorded")) void q.reload(); };
  return (
    <>
      <Notice>Approved employee instances, their teams, ceilings and shadow usage. Shadow time is measured, not billed.</Notice>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => d.items.length ? d.items.map((w: any) => (
        <Card key={w.id} title={w.name} hint={`${w.team} · ${w.shadowMinutes} shadow minutes`} actions={<Status value={w.status} />}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2">Budget ceiling<input className="field w-24" type="number" min={0} defaultValue={w.ceiling} disabled={!admin} onBlur={(e) => Number(e.target.value) !== w.ceiling && run({ id: w.id, ceiling: Number(e.target.value) })} /></label>
            {admin && <><Button size="sm" onClick={() => run({ id: w.id, command: w.status === "paused" ? "resume" : "pause" })}>{w.status === "paused" ? "Resume" : "Pause"}</Button><Button size="sm" variant="danger" onClick={() => run({ id: w.id, command: "request_cancel" })}>Request cancellation</Button></>}
          </div>
        </Card>
      )) : <Empty title="No employee instances" />}</Load>
    </>
  );
}

function Registry() {
  const q = useQuery("registry");
  const act = useAction();
  const { role } = useApp();
  const admin = role === "admin" || role === "owner";
  const [grant, setGrant] = useState<any>();
  const apply = async (id: string, g: boolean) => { if (await act.run("registryControl", { id, grant: g }, g ? "Authority granted" : "Authority revoked")) { setGrant(undefined); void q.reload(); } };
  return (
    <Load q={q}>{(d: any) => (
      <div className="space-y-3">
        {d.items.map((a: any) => (
          <Card key={a.id} title={`${a.name} · v${a.version}`} hint={`Evaluation evidence: ${a.evaluation}`} actions={<><Status value={a.review} /><Status value={a.authority} label={`Authority ${a.authority}`} /></>}>
            {admin && (a.authority === "active" ? <Button size="sm" variant="danger" onClick={() => apply(a.id, false)}>Revoke authority</Button> : <Button size="sm" disabled={a.review !== "approved"} onClick={() => setGrant(a)}>Grant execution authority</Button>)}
          </Card>
        ))}
        {grant && <Confirm title="Grant execution authority?" confirmLabel="Grant" busy={act.busy} body={`${grant.name} v${grant.version} will be allowed to execute. Versions are immutable.`} onClose={() => setGrant(undefined)} onConfirm={() => apply(grant.id, true)} />}
      </div>
    )}</Load>
  );
}

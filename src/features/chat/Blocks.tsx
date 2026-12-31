/** Structured response protocol + visual_workspace. Unknown types are ignored, counts bounded, text never becomes HTML. */
import { useState } from "react";
import { motion } from "motion/react";
import { Activity, ArrowRight, Building2, Check, ChevronDown, CircleHelp, FileCheck2, Plug, ShieldAlert, UserPlus } from "lucide-react";
import { useAction, useApp } from "../../data/context";
import { roleName } from "../../config/catalogues";
import { Button, Notice, Status, Stepper, STAGES, UncertainBanner, humanise, when } from "../../ui/kit";
import { Select } from "../../ui/Select";
import { cn } from "../../utils/cn";
import { RichText } from "./RichText";

export type Answer = (blockId: string, text: string) => void;
const list = (v: unknown, max = 30): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const str = (v: unknown, max = 600) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "");

const draftKey = (ws: string, id: string) => `jd-draft:${ws}:${id}`;
function useDraft<T>(id: string, initial: T) {
  const { workspace } = useApp();
  const key = draftKey(workspace.id, id);
  const [v, set] = useState<T>(() => { try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return initial; } });
  return [v, (next: T) => { set(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked */ } }] as const;
}

export function Blocks({ blocks, onAnswer, answered, busy }: { blocks: unknown; onAnswer: Answer; answered: Set<string>; busy: boolean }) {
  return (
    <>
      {list(blocks, 12).map((b, i) => {
        const done = answered.has(b?.id);
        switch (b?.type) {
          case "message": return b.callout ? <Notice key={i} title={str(b.title, 120)}>{str(b.text, 4000)}</Notice> : <RichText key={i} text={str(b.text, 8000)} />;
          case "result":
          case "status": return <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3 text-sm"><Status value={str(b.status, 30)} /><span className="font-medium">{str(b.title, 200)}</span><span className="text-muted">{str(b.detail)}</span></div>;
          case "choice": return <Choice key={i} b={b} done={done} busy={busy} onAnswer={onAnswer} />;
          case "form": return <FormBlock key={i} b={b} done={done} busy={busy} onAnswer={onAnswer} />;
          case "connector_prompt": return <ConnectorPrompt key={i} b={b} />;
          case "approval": return <Approval key={i} b={b} />;
          case "launch": return <Launch key={i} b={b} />;
          case "hire_quote": return <HireQuote key={i} b={b} />;
          default: return null;
        }
      })}
    </>
  );
}

function Choice({ b, done, busy, onAnswer }: { b: any; done: boolean; busy: boolean; onAnswer: Answer }) {
  const [sel, setSel] = useDraft<string[]>(b.id, []);
  const [custom, setCustom] = useDraft<string>(`${b.id}:custom`, "");
  const opts = list(b.options, 12).map((o) => (typeof o === "string" ? { value: o, title: o } : o));
  const toggle = (v: string) => setSel(b.multiple ? (sel.includes(v) ? sel.filter((x) => x !== v) : [...sel, v]) : [v]);
  const answer = [...sel, custom.trim()].filter(Boolean);
  return (
    <fieldset className="rounded-2xl border border-line bg-surface p-3" disabled={done || busy}>
      <legend className="px-1 text-sm font-semibold">{str(b.prompt ?? b.title, 300)}{b.multiple && <span className="font-normal text-muted"> · pick any</span>}</legend>
      {b.style === "select" ? (
        <Select aria-label={str(b.prompt, 100)} value={sel[0] ?? ""} onChange={(value) => setSel(value ? [value] : [])} disabled={done || busy} options={[{ value: "", label: "Choose…" }, ...opts.map((o) => ({ value: String(o.value ?? ""), label: str(o.title, 120) }))]} />
      ) : (
        <div className={cn("grid gap-2", opts.length > 2 && "md:grid-cols-3")}>
          {opts.map((o) => {
            const on = sel.includes(o.value);
            return (
              <button type="button" key={o.value} aria-pressed={on} onClick={() => toggle(o.value)}
                className={cn("relative flex flex-col rounded-xl border p-3 text-left text-sm transition", on ? "border-ink bg-sunken shadow-[3px_3px_0_var(--ink)]" : "border-line hover:border-ink")}>
                {o.recommended && <span className="mb-1 self-start rounded-full bg-ink px-2 text-[10px] font-bold uppercase text-bg">Recommended</span>}
                <span className="flex justify-between gap-2 font-semibold">{str(o.title, 120)}{on && <Check size={15} />}</span>
                {o.subtitle && <span className="text-xs text-muted">{str(o.subtitle, 160)}</span>}
                {o.description && <span className="mt-1 text-xs">{str(o.description)}</span>}
                {!!o.highlights && <ul className="mt-2 list-disc pl-4 text-xs">{list(o.highlights, 5).map((h) => <li key={h}>{str(h, 120)}</li>)}</ul>}
                {!!(o.members) && <span className="mt-2 text-xs">Team: {list(o.members, 9).map((m) => roleName(str(m))).join(", ")}</span>}
                {(o.time || o.cost) && <span className="mt-auto pt-2 font-mono text-[11px] text-muted">{[o.time, o.cost].filter(Boolean).join(" · ")}</span>}
              </button>
            );
          })}
        </div>
      )}
      {done ? <p className="mt-2 flex items-center gap-1 text-xs text-ok"><Check size={13} />Answer sent</p> : (
        <div className="mt-2 flex flex-wrap gap-2">
          {b.allowCustom !== false && <input className="field min-w-40 flex-1" aria-label="Your own answer" placeholder="Or write your own" value={custom} onChange={(e) => setCustom(e.target.value)} />}
          <Button variant="dark" disabled={!answer.length || busy} onClick={() => onAnswer(b.id, answer.join("; "))}>Send answer <ArrowRight size={14} /></Button>
        </div>
      )}
    </fieldset>
  );
}

function FormBlock({ b, done, busy, onAnswer }: { b: any; done: boolean; busy: boolean; onAnswer: Answer }) {
  const [v, set] = useDraft<Record<string, string>>(b.id, {});
  const [error, setError] = useState("");
  const fields = list(b.fields, 20);
  const submit = () => {
    if (fields.some((f) => f.required && !v[f.name])) { setError("Fill in the required fields before submitting."); return; }
    setError("");
    onAnswer(b.id, fields.filter((f) => v[f.name]).map((f) => `${str(f.label, 100)}: ${v[f.name]}`).join("\n") || "No details provided");
  };
  return (
    <form className="rounded-2xl border border-line bg-surface p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <fieldset disabled={done || busy} className="space-y-2">
        <legend className="mb-2 font-semibold">{str(b.title, 200)}</legend>
        {fields.map((f) => {
          const common = { className: "field", required: !!f.required, value: v[f.name] ?? "", onChange: (e: React.ChangeEvent<any>) => { set({ ...v, [f.name]: e.target.value }); setError(""); } };
          return (
            <label key={str(f.name)} className="block text-sm"><span className="mb-1 block">{str(f.label, 100)}{f.required && <span className="text-ink"> *</span>}</span>
              {f.type === "textarea" ? <textarea rows={2} {...common} />
                : f.type === "select" ? <Select className="w-full" aria-label={str(f.label, 100)} value={v[f.name] ?? ""} onChange={(value) => { set({ ...v, [f.name]: value }); setError(""); }} disabled={done || busy} options={[{ value: "", label: "Choose…" }, ...list(f.options).map((o) => ({ value: str(o), label: str(o) }))]} />
                : <input type={f.type === "number" ? "number" : "text"} {...common} />}
            </label>
          );
        })}
        {error && <p role="alert" className="text-xs text-bad">{error}</p>}
        {done ? <p className="flex items-center gap-1 text-xs text-ok"><Check size={13} />Submitted</p> : <Button type="submit" variant="dark" disabled={busy}>Submit</Button>}
      </fieldset>
    </form>
  );
}

function ConnectorPrompt({ b }: { b: any }) {
  const { go, role, can } = useApp();
  const allowed = role === "admin" || role === "owner" || (role === "manager" && can("action:configure_settings"));
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line p-4 text-sm">
      <Plug size={20} className="text-ink" />
      <div className="min-w-0 flex-1"><p className="font-semibold">Connect {str(b.provider, 80)}</p><p className="text-muted">{str(b.reason)} Not connected until the server confirms it.</p></div>
      {allowed && role !== "manager" ? <Button variant="dark" onClick={() => go("settings", { tab: "connect" })}>Open JD Connect</Button> : <span className="text-xs text-muted">Ask an owner or admin</span>}
    </div>
  );
}

function Approval({ b }: { b: any }) {
  const { role } = useApp();
  const act = useAction();
  const [decision, setDecision] = useState<string>();
  const decide = async (approve: boolean) => { const r = await act.run("approvalDecide", { id: b.approvalId, approve }); if (r) setDecision(r.status ?? (approve ? "approved" : "declined")); };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-3 rounded-2xl border-2 border-warn/50 p-4"
    >
      <p className="flex items-center gap-2 font-semibold"><ShieldAlert size={18} className="text-warn" />Approval required: {str(b.provider, 60)} · <code className="font-mono text-sm">{str(b.tool, 80)}</code></p>
      <pre className="overflow-x-auto rounded-xl bg-sunken p-3 font-mono text-xs">{JSON.stringify(b.args, null, 2)}</pre>
      {b.note && <p className="text-xs text-muted">{str(b.note)}</p>}
      <UncertainBanner show={act.uncertain} onReadBack={act.clearUncertain} />

      {!decision && (role === "admin" || role === "owner") ? (
        <div className="flex gap-2">
          <motion.button
            initial={{ opacity: 1 }}
            animate={{ opacity: decision ? 0 : 1 }}
            transition={{ duration: 0.2 }}
            className="bg-ink text-bg hover:opacity-90"
            disabled={act.busy || act.uncertain}
            onClick={() => decide(true)}
          >
            {decision ? "Signed" : "Approve and execute"}
          </motion.button>
          <motion.button
            initial={{ opacity: 1 }}
            animate={{ opacity: decision ? 0 : 1 }}
            transition={{ duration: 0.2 }}
            disabled={act.busy || act.uncertain}
            onClick={() => decide(false)}
          >
            Decline
          </motion.button>
        </div>
      ) : decision ? (
        <>
          <Status value={decision} />
          <div className="flex items-center gap-2 mt-2">
            <motion.path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M5 13l4 4L19 7"
              strokeWidth="3"
              stroke="currentColor"
              fill="none"
              initial={{ strokeDasharray: "60", strokeDashoffset: "60" }}
              animate={{ strokeDashoffset: "0" }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
            />
            <span className="text-xs text-ok font-medium">Verified</span>
          </div>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, delay: 0.4 }}
            className="mt-3 flex items-start gap-2 px-3 py-2 rounded-xl border border-ok/20 bg-ok/5"
          >
            <span className="text-xs text-muted">Verification evidence recorded</span>
          </motion.div>
        </>
      ) : (
        <p className="text-xs text-muted">Waiting for an owner or admin.</p>
      )}
      {act.error && <Notice tone="bad">{act.error}</Notice>}
    </motion.div>
  );
}

function HireQuote({ b }: { b: any }) {
  const { role, go } = useApp();
  const act = useAction();
  const [local, setState] = useDraft<"" | "queued" | "declined">(b.id, "");
  const [showInfo, setShowInfo] = useState(false);
  // A status recorded by the server wins over what this browser remembers.
  const state = b.status === "approved" || b.status === "queued" ? "queued" : b.status === "declined" ? "declined" : local;

  return (
    <motion.div
      layout
      className={showInfo
        ? "space-y-4 rounded-2xl border-2 border-ink bg-surface p-6"
        : "space-y-3 rounded-2xl border border-line bg-surface p-4"
      }
    >
      {showInfo ? (
        <>
          <div className="flex items-start gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-sunken text-ink"><UserPlus size={18} /></span>
            <div className="min-w-0"><p className="font-semibold">{roleName(str(b.role))}</p><p className="text-sm text-muted">“{str(b.task, 400)}”</p><p className="mt-1 font-mono text-xs">{Number(b.credits) || 1} work credit · charged only if a report is delivered</p></div>
          </div>
          <div className="rounded-xl border border-line bg-sunken p-4">
            <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted">Specialist work notebook</p>
            <ul className="space-y-2 text-sm">
              <li className="flex items-start gap-2">
                <Check size={14} className="mt-0.5 shrink-0 text-ok" />
                <span className="min-w-0">Role: {roleName(str(b.role))}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check size={14} className="mt-0.5 shrink-0 text-ok" />
                <span className="min-w-0">Task: {str(b.task, 400)}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check size={14} className="mt-0.5 shrink-0 text-ok" />
                <span className="min-w-0">Status: {state}</span>
              </li>
              <li className="flex items-start gap-2">
                <Check size={14} className="mt-0.5 shrink-0 text-ok" />
                <span className="min-w-0">Credits: {Number(b.credits) || 1} work credit</span>
              </li>
            </ul>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowInfo(false)}>Back to conversation</Button>
            <Button variant="primary" size="sm" onClick={() => go("businesses")}>Continue to your site</Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-sunken text-ink"><UserPlus size={18} /></span>
            <div className="min-w-0"><p className="font-semibold">{roleName(str(b.role))}</p><p className="text-sm text-muted">“{str(b.task, 400)}”</p><p className="mt-1 font-mono text-xs">{Number(b.credits) || 1} work credit · charged only if a report is delivered</p></div>
          </div>
          <Stepper steps={STAGES} activeIndex={STAGES.indexOf(state === "queued" ? "approved" : "proposed")} />
          <UncertainBanner show={act.uncertain} onReadBack={() => { act.clearUncertain(); }} />
          {state === "queued" ? <Button size="sm" onClick={() => setShowInfo(true)}>Info</Button>
            : state === "declined" ? <p className="text-xs text-muted">Declined. Nothing was started.</p>
            : role === "admin" || role === "owner" ? (
              <div className="flex gap-2">
                <Button variant="primary" busy={act.busy} disabled={act.uncertain} onClick={async () => { if (await act.run("proposalApprove", { proposalId: b.id, role: b.role, task: b.task }, "Assignment approved and queued")) setState("queued"); }}>Approve and launch</Button>
                <Button disabled={act.busy || act.uncertain} onClick={async () => { if (await act.run("proposalDecline", { proposalId: b.id })) setState("declined"); }}>Decline</Button>
              </div>
            ) : <p className="text-xs text-muted">Only an owner or admin can approve a hire.</p>}
        </>
      )}
    </motion.div>
  );
}

function Launch({ b }: { b: any }) {
  const { go } = useApp();
  return (
    <div className="rounded-2xl bg-rail p-5 text-rail-ink">
      <p className="font-mono text-[10px] uppercase tracking-widest text-rail-muted">Saved · not launched</p>
      <h4 className="font-display text-3xl">{str(b.title, 120)}</h4>
      <ul className="my-3 space-y-1 text-sm">{list(b.items, 10).map((i) => <li key={i} className="flex gap-2"><Check size={15} className="mt-0.5" />{str(i, 200)}</li>)}</ul>
      <Button variant="secondary" icon={Building2} onClick={() => go("businesses", { id: b.businessId })}>Open business</Button>
    </div>
  );
}

const WS_TYPES = ["checklist", "workflow", "question", "timeline", "departments", "evidence"];
const wsStatus = (s: unknown) => {
  const value = str(s, 30).trim().toLowerCase().replace(/\s+/g, "_");
  return ({ needs_review: "blocked", complete: "completed", in_progress: "running", pending: "pending", failed: "failed", blocked: "blocked", completed: "completed", running: "running", queued: "queued", awaiting_approval: "awaiting_approval" } as Record<string, string>)[value] ?? value;
};
const plainDetail = (raw: unknown) => {
  const text = str(raw, 300).trim();
  const recorded = text.match(/^Recorded\s+(\d{4}-\d{2}-\d{2}T\S+)$/i);
  if (recorded) { const date = new Date(recorded[1]); return Number.isFinite(date.getTime()) ? `Recorded ${when(recorded[1])}` : ""; }
  if (/^(Failure details recorded|Needs administrator review)$/i.test(text)) return "";
  return text;
};
const wsEvents = (b: any) => list(b.events ?? b.items, 25)
  .map((event) => ({ title: str(event?.title ?? event?.label, 200).trim(), detail: plainDetail(event?.detail), status: wsStatus(event?.status) }))
  .filter((event) => event.title);
const wsEvidence = (b: any) => {
  const items = list(b.items, 30).map((item) => ({
    label: str(item?.label ?? item?.title, 200).trim(),
    detail: plainDetail(item?.detail),
    status: wsStatus(item?.status),
  })).filter((item) => item.label);
  const specific = items.filter((item) => !/^Workspace activity recorded$/i.test(item.label));
  const source = specific.length ? specific : items.slice(0, 1);
  const seen = new Set<string>();
  return source.filter((item) => {
    const key = item.label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function VisualWorkspace({ data }: { data: any }) {
  const blocks = list(data?.blocks, 8).filter((b) => WS_TYPES.includes(b?.type)).filter((b) => b.type === "timeline" ? wsEvents(b).length > 0 : b.type === "evidence" ? wsEvidence(b).length > 0 : true);
  if (!blocks.length) return null;
  return <div className="grid gap-3 md:grid-cols-2">{blocks.map((b, i) => <WsBlock key={i} b={b} />)}</div>;
}

function WsBlock({ b }: { b: any }) {
  const { can, role } = useApp();
  const act = useAction();
  const [confirmed, setConfirmed] = useState<Record<string, string>>({});
  const canTransition = role === "admin" || can("page:jd-operations");
  const status = (s: unknown) => (s ? <Status value={wsStatus(s)} label={humanise(wsStatus(s))} /> : null);

  if (b.type === "timeline") {
    const events = wsEvents(b);
    return (
      <details className="group rounded-2xl border border-line bg-surface md:col-span-2">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium marker:hidden [&::-webkit-details-marker]:hidden">
          <Activity size={15} className="text-muted" /><span>Activity details</span>
          <span className="text-xs text-muted">· {events.length} {events.length === 1 ? "step" : "steps"}</span>
          <ChevronDown size={15} className="ml-auto text-muted transition group-open:rotate-180" />
        </summary>
        <ol className="space-y-2 border-t border-line px-4 py-3">
          {events.map((event, i) => (
            <li key={i} className="flex flex-wrap items-start gap-2 text-sm">
              <span className="min-w-0 flex-1"><span className="font-medium">{event.title}</span>{event.detail && <span className="block text-xs text-muted">{event.detail}</span>}</span>
              {!["completed", "pending"].includes(event.status) && status(event.status)}
            </li>
          ))}
        </ol>
      </details>
    );
  }
  if (b.type === "evidence") {
    const items = wsEvidence(b);
    return (
      <details className="group rounded-2xl border border-line bg-surface md:col-span-2">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium marker:hidden [&::-webkit-details-marker]:hidden">
          <FileCheck2 size={15} className="text-muted" /><span>Execution records</span>
          <span className="text-xs text-muted">· {items.length} {items.length === 1 ? "item" : "items"}</span>
          <ChevronDown size={15} className="ml-auto text-muted transition group-open:rotate-180" />
        </summary>
        <ul className="space-y-2 border-t border-line px-4 py-3">
          {items.map((item, i) => (
            <li key={i} className="flex flex-wrap items-start gap-2 text-sm">
              <span className="min-w-0 flex-1"><span className="font-medium">{item.label}</span>{item.detail && <span className="block text-xs text-muted">{item.detail}</span>}</span>
              {["failed", "blocked"].includes(item.status) && status(item.status)}
            </li>
          ))}
        </ul>
      </details>
    );
  }

  const items = list(b.items ?? b.steps ?? b.options, 25);
  return (
    <section className={cn("rounded-2xl border border-line bg-surface p-4", (b.type === "workflow" || b.type === "checklist") && "md:col-span-2")}>
      <h4 className="mb-2 text-sm font-semibold">{str(b.title, 120) || humanise(b.type)}</h4>
      {b.type === "workflow" ? (
        <ol className="flex flex-wrap items-stretch gap-2">{items.map((it, i) => <li key={i} className="flex items-center gap-2">{i > 0 && <ArrowRight size={14} className="text-muted" />}<div className="rounded-xl border border-line p-2 text-sm"><p className="mb-1 font-medium">{str(it.title ?? it.label, 120)}</p>{status(it.status)}</div></li>)}</ol>
      ) : (
        <ul className={cn("space-y-2", b.type === "checklist" && "divide-y divide-line")}>
          {items.map((it, i) => {
            const current = confirmed[it.id] ?? it.status;
            const label = str(b.type === "departments" ? it.name ?? it.label : it.title ?? it.label, 200);
            const detail = str(b.type === "departments" ? it.detail : it.description ?? it.detail, 300);
            return (
              <li key={i} className={cn("flex flex-wrap items-center gap-2 text-sm", b.type === "checklist" && "pt-2 first:pt-0")}>
                {b.type === "checklist" && (
                  <input type="checkbox" className="size-4 accent-[var(--accent)]" aria-label={`Complete ${str(label, 100)}`} checked={current === "completed"}
                    disabled={!canTransition || !it.id || current === "completed" || current === "awaiting_approval" || act.busy || act.uncertain}
                    onChange={async () => {
                      // Server rules decide which transition is valid; the box only ticks once confirmed.
                      if (current === "pending" || current === "queued") { if (!(await act.run("taskTransition", { id: it.id, to: "in_progress" }))) return; setConfirmed((c) => ({ ...c, [it.id]: "running" })); }
                      if (await act.run("taskTransition", { id: it.id, to: "completed" }, "Task completion confirmed")) setConfirmed((c) => ({ ...c, [it.id]: "completed" }));
                    }} />
                )}
                {b.type === "question" && <CircleHelp size={15} className="text-muted" />}
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{label}</span>
                  {it.metric && <span className="ml-1 text-xs text-muted">· {str(it.metric, 80)}</span>}
                  {detail && <span className="block text-xs text-muted">{detail}</span>}
                </span>
                {b.type !== "departments" && status(current)}
              </li>
            );
          })}
        </ul>
      )}
      <UncertainBanner show={act.uncertain} onReadBack={act.clearUncertain} />
    </section>
  );
}

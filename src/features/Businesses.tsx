import { useState } from "react";
import { ArrowLeft, Building2, Plus, Trash2 } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { INDUSTRY_PRESETS } from "../config/catalogues";
import { Button, Card, Empty, Form, IconButton, Load, Modal, Page, Status, Tabs, Toggle, UncertainBanner } from "../ui/kit";
import { Select } from "../ui/Select";
import EdgeGlow from "../ui/EdgeGlow";
import { ScopedChat } from "./chat/ScopedChat";
import { Projects } from "./Work";
import { Cloud } from "./cloud/Cloud";
import { Outreach } from "./cloud/Outreach";

export function Businesses() {
  const { nav, workspace, go } = useApp();
  const q = useQuery("bizList");
  const act = useAction();
  const [open, setOpen] = useState<string | undefined>(nav.params.id);
  const [creating, setCreating] = useState(false);
  const biz = q.data?.items.find((b: any) => b.id === open);
  if (biz) return <BusinessWorkspace biz={biz} reload={q.reload} onBack={() => setOpen(undefined)} />;
  return (
    <Page eyebrow="Portfolio" title="Businesses" intro="Each venture keeps its own chats, projects, memory, data and settings."
      actions={<><Button onClick={() => go("jd-chat", { prompt: "Give me business ideas I can start" })}>Ask JD for ideas</Button><Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Register business</Button></>}>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <EdgeGlow>
        <Card><div className="flex items-center gap-3"><Building2 className="text-ink" /><div className="min-w-0 flex-1"><p className="font-semibold">{workspace.name}</p><p className="text-sm text-muted">Current workspace</p></div><Status value="active" /></div></Card>
      </EdgeGlow>
      <Load q={q}>{(d: any) => d.items.length ? (
        <div className="grid gap-3 sm:grid-cols-2">{d.items.map((b: any) => (
          <EdgeGlow key={b.id}>
            <button onClick={() => setOpen(b.id)} className="rounded-2xl border border-line bg-surface p-5 text-left transition hover:-translate-y-0.5 hover:border-ink hover:shadow-[4px_4px_0_var(--ink)]">
              <Status value={b.status} /><h3 className="mt-3 font-display text-3xl leading-none">{b.name}</h3><p className="mt-2 text-sm text-muted">{b.summary}</p><p className="mt-3 text-xs text-muted">Owner: {b.owner}</p>
            </button>
          </EdgeGlow>
        ))}</div>
      ) : <Empty icon={Building2} title="No businesses registered" />}</Load>
      {creating && (
        <Modal title="Register business" onClose={() => setCreating(false)}>
          <Form submitLabel="Save business" busy={act.busy} disabled={act.uncertain}
            fields={[{ name: "name", label: "Name", required: true }, { name: "industry", label: "Industry", type: "select", required: true, options: INDUSTRY_PRESETS.map(([a, b]) => [a, b] as [string, string]) }, { name: "summary", label: "Summary", type: "textarea" }]}
            onSubmit={async (v) => { if (await act.run("bizCreate", v, "Business saved")) { setCreating(false); void q.reload(); } }} />
        </Modal>
      )}
    </Page>
  );
}

function BusinessWorkspace({ biz, reload, onBack }: { biz: any; reload: () => Promise<void>; onBack: () => void }) {
  const [tab, setTab] = useState("chat");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-4 pt-3">
        <div className="flex items-center gap-2"><IconButton icon={ArrowLeft} label="All businesses" onClick={onBack} /><h1 className="font-display text-3xl">{biz.name}</h1><Status value={biz.status} /></div>
        <div className="mt-2"><Tabs value={tab} onChange={setTab} tabs={[["chat", "Chat"], ["projects", "Projects"], ["memory", "Memory"], ["cloud", "JD Cloud"], ["outreach", "Outreach"], ["settings", "Settings"]]} /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "chat" ? <ScopedChat scope="business" scopeId={biz.id} suggestions={["What should we do this week?", "Draft a launch plan", "Hire research on our market"]} />
          : <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
              {tab === "projects" && <Projects businessId={biz.id} embedded />}
              {tab === "memory" && <Memory businessId={biz.id} />}
              {tab === "cloud" && <Cloud businessId={biz.id} businessName={biz.name} />}
              {tab === "outreach" && <Outreach businessId={biz.id} />}
              {tab === "settings" && <BizSettings biz={biz} reload={reload} />}
            </div>}
      </div>
    </div>
  );
}

function Memory({ businessId }: { businessId: string }) {
  const q = useQuery("memList", { businessId });
  const act = useAction();
  const [fact, setFact] = useState("");
  return (
    <Card title="Business memory" hint="Facts JD may use when working on this business.">
      <form className="mb-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (fact.trim() && (await act.run("memSave", { businessId, fact: fact.trim() }, "Fact saved"))) { setFact(""); void q.reload(); } }}>
        <input className="field" aria-label="New fact" placeholder="e.g. We never deliver on Sundays" value={fact} onChange={(e) => setFact(e.target.value)} />
        <Button type="submit" variant="dark" busy={act.busy} disabled={act.uncertain}>Save</Button>
      </form>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => (
        <ul className="divide-y divide-line">
          {d.items.map((m: any) => (
            <li key={m.id} className="flex items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1">{m.fact}</span>
              <span className="rounded-full bg-sunken px-2 text-[11px] text-muted">{m.scope === "workspace" ? "Shared by workspace" : "This business"}</span>
              {m.scope !== "workspace" && <IconButton icon={Trash2} label="Forget" onClick={async () => { if (await act.run("memForget", { id: m.id, businessId }, "Forgotten")) void q.reload(); }} />}
            </li>
          ))}
          {!d.items.length && <li className="py-3 text-sm text-muted">Nothing saved.</li>}
        </ul>
      )}</Load>
    </Card>
  );
}

function BizSettings({ biz, reload }: { biz: any; reload: () => Promise<void> }) {
  const act = useAction();
  const [s, set] = useState<any>(biz.settings);
  if (!s) return <Empty title="Settings were not returned by the server">Editable defaults are not substituted.</Empty>;
  const select = (key: string, label: string, opts: [string, string][]) => (
    <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span><Select aria-label={label} value={String(s[key] ?? "")} onChange={(value) => set({ ...s, [key]: value })} options={opts.map(([value, text]) => ({ value, label: text }))} /></label>
  );
  return (
    <Card title="Business settings">
      <div className="max-w-md space-y-3">
        {select("execution_mode", "Default execution mode", [["ask", "Ask"], ["plan", "Plan"], ["execute", "Execute"]])}
        {select("response_style", "Preferred response style", [["concise", "Concise"], ["balanced", "Balanced"], ["detailed", "Detailed"]])}
        {select("approval_mode", "Approval mode", [["always_ask", "Ask before every consequential action"], ["policy", "Follow workspace autonomy policy"]])}
        <div className="flex items-center justify-between text-sm"><span>Use business memory</span><Toggle label="Use business memory" checked={s.business_memory} onChange={(v) => set({ ...s, business_memory: v })} /></div>
        <label className="block text-sm"><span className="mb-1 block font-medium">Tone and voice</span><input className="field" value={s.tone} onChange={(e) => set({ ...s, tone: e.target.value })} /></label>
        <label className="block text-sm"><span className="mb-1 block font-medium">Preferred model (optional)</span><input className="field" placeholder="Server default" value={s.model} onChange={(e) => set({ ...s, model: e.target.value })} /></label>
        <Button variant="primary" busy={act.busy} disabled={act.uncertain} onClick={async () => { if (await act.run("bizSettings", { businessId: biz.id, settings: s }, "Settings saved")) void reload(); }}>Save settings</Button>
        <UncertainBanner show={act.uncertain} onReadBack={async () => { await reload(); act.clearUncertain(); }} />
      </div>
    </Card>
  );
}

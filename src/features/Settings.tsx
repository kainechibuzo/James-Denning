import { useState } from "react";
import { useAction, useApp, useQuery } from "../data/context";
import { SUPABASE_URL } from "../data/client";
import { INDUSTRY_PRESETS } from "../config/catalogues";
import { Button, Card, Field, Form, Load, Notice, Page, Tabs, Toggle, UncertainBanner, humanise } from "../ui/kit";
import { Select } from "../ui/Select";
import { Connectors } from "./Connectors";

export function SettingsView() {
  const { nav, role } = useApp();
  const [tab, setTab] = useState<string>(nav.params.tab ?? "workspace");
  const q = useQuery("settings");
  return (
    <Page eyebrow="Workspace" title="Settings" wide={tab === "connect"}>
      <Tabs value={tab} onChange={setTab} tabs={[["workspace", "Workspace"], ["organisation", "Organisation"], ["autonomy", "Autonomy"], ["connect", "JD Connect"], ["security", "Security"], ["about", "About"]]} />
      {tab === "connect" ? <Connectors />
        : tab === "about" ? <About />
        /* Loader fails explicitly: no editable defaults stand in for unread settings. */
        : <Load q={q}>{(d: any) => <Editor key={tab} tab={tab} initial={d} reload={q.reload} editable={role === "admin" || role === "owner"} />}</Load>}
    </Page>
  );
}

function Editor({ tab, initial, reload, editable }: { tab: string; initial: any; reload: () => void; editable: boolean }) {
  const [s, set] = useState(initial);
  const act = useAction();
  const { toast } = useApp();
  const save = async (patch: object) => { if (await act.run("settingsSave", patch, "Settings saved")) reload(); };
  const input = (k: string, label: string) => <Field label={label}><input className="field" value={s[k] ?? ""} onChange={(e) => set({ ...s, [k]: e.target.value })} /></Field>;
  const pick = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, s[k]]));
  return (
    <fieldset disabled={!editable} className="space-y-4">
      <UncertainBanner show={act.uncertain} onReadBack={() => { reload(); act.clearUncertain(); }} />
      {tab === "workspace" && (
        <Card title="Workspace profile">
          <div className="space-y-3">
            <Field label="Organisation type"><Select aria-label="Organisation type" value={s.industry} onChange={(value) => set({ ...s, industry: value })} options={INDUSTRY_PRESETS.map(([k, l]) => ({ value: k, label: l }))} /></Field>
            <p className="text-sm font-medium">Optional modules</p>
            {Object.entries(s.modules ?? {}).map(([k, on]) => <div key={k} className="flex items-center justify-between text-sm"><span>{humanise(k)}</span><Toggle label={humanise(k)} checked={!!on} onChange={(v) => set({ ...s, modules: { ...s.modules, [k]: v } })} /></div>)}
            <Button variant="primary" busy={act.busy} onClick={() => save(pick("industry", "modules"))}>Save profile</Button>
          </div>
        </Card>
      )}
      {tab === "organisation" && (
        <Card title="Organisation information">
          <div className="space-y-3">
            <div className="flex items-center gap-4">
              {s.logo ? <img src={s.logo} alt="Organisation logo" className="size-16 rounded-xl border border-line object-contain" /> : <div className="grid size-16 place-items-center rounded-xl bg-sunken text-xs text-muted">No logo</div>}
              <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload logo" className="text-sm" onChange={(e) => {
                const f = e.target.files?.[0]; if (!f) return;
                if (f.size > 500_000) return toast("Logo must be under 500 KB.", "bad");
                const r = new FileReader(); r.onload = () => set((x: any) => ({ ...x, logo: r.result })); r.readAsDataURL(f);
              }} />
              {s.logo && <Button size="sm" variant="ghost" onClick={() => set({ ...s, logo: "" })}>Remove</Button>}
            </div>
            {input("orgName", "Name")}{input("address", "Address")}{input("phone", "Phone")}{input("motto", "Motto")}
            <Button variant="primary" busy={act.busy} onClick={() => save(pick("orgName", "address", "phone", "motto", "logo"))}>Save information</Button>
          </div>
        </Card>
      )}
      {tab === "autonomy" && (
        <Card title="Agent autonomy" hint="Consequential, external and destructive actions always require a human.">
          <div className="space-y-2">
            {[["suggest_only", "Suggest only", "JD proposes. People carry out."], ["approve_consequential", "Approve consequential", "JD performs safe internal work and asks before anything that matters."], ["approve_all", "Approve everything", "Every change waits for approval."]].map(([k, l, d]) => (
              <label key={k} className="flex cursor-pointer gap-3 rounded-xl border border-line p-3 has-checked:border-ink has-checked:bg-sunken">
                <input type="radio" name="autonomy" className="mt-1 accent-[var(--accent)]" checked={s.autonomy === k} onChange={() => set({ ...s, autonomy: k })} />
                <span><span className="block font-semibold">{l}</span><span className="text-sm text-muted">{d}</span></span>
              </label>
            ))}
            <Button variant="primary" busy={act.busy} onClick={() => save(pick("autonomy"))}>Save policy</Button>
          </div>
        </Card>
      )}
      {tab === "security" && (
        <Card title="Inactivity sign-out" hint="Warning appears one minute before. Admin sessions are exempt.">
          <div className="max-w-xs space-y-3">
            <Field label="Minutes (0 disables)"><input type="number" min={0} max={240} className="field" value={s.inactivity} onChange={(e) => set({ ...s, inactivity: Math.max(0, Number(e.target.value)) })} /></Field>
            {s.inactivity === 0 && <Notice tone="warn">Sessions will not expire from inactivity.</Notice>}
            <Button variant="primary" busy={act.busy} onClick={() => save({ inactivity: s.inactivity })}>Save</Button>
          </div>
        </Card>
      )}
    </fieldset>
  );
}

function About() {
  const { preview } = useApp();
  const rows = [["App", "JAMES-DENNING web"], ["Version", "1.0.0"], ["Database", "Supabase PostgreSQL with Row Level Security"], ["Project", preview ? "Not configured (design preview)" : SUPABASE_URL ?? "—"]];
  return <Card title="About"><dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all">{v}</dd></div>)}</dl></Card>;
}

export function OrgCreate() {
  const act = useAction();
  const { go, nav, refreshSession, toast } = useApp();
  const [preset, setPreset] = useState<string>(nav.params.preset ?? "");
  const [done, setDone] = useState<string>();
  const details = nav.route === "org-create-details";
  return (
    <Page eyebrow={`Step ${details ? 2 : 1} of 2`} title="Register an organisation">
      {done ? <Notice tone="ok" title={`${done} registered`} action={<Button size="sm" onClick={() => go("jd-chat")}>Open workspace</Button>}>It is saved and selected as your active workspace. Use the workspace menu to switch between your organisations.</Notice>
        : !details ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">{INDUSTRY_PRESETS.map(([k, l]) => <button key={k} aria-pressed={preset === k} onClick={() => setPreset(k)} className={`rounded-2xl border p-5 text-left font-display text-2xl ${preset === k ? "border-ink bg-sunken" : "border-line bg-surface"}`}>{l}</button>)}</div>
            <Button variant="primary" disabled={!preset} onClick={() => go("org-create-details", { preset })}>Continue</Button>
          </>
        ) : (
          <Card title="Workspace details" hint={`Preset: ${preset || "general"}`}>
            <Form submitLabel="Create organisation" busy={act.busy} disabled={act.uncertain} fields={[{ name: "name", label: "Organisation name", required: true }, { name: "address", label: "Address" }, { name: "phone", label: "Phone" }]}
              onSubmit={async (v) => {
                if (!(await act.run("orgCreate", { ...v, industry: preset || "general" }))) return;
                try { await refreshSession(); setDone(v.name); }
                catch (error) { toast(error instanceof Error ? error.message : "Organisation created, but the workspace list could not be refreshed.", "bad"); }
              }} />
            {act.uncertain && <Notice tone="warn">Outcome unknown. Reload and check the workspace switcher before trying again.</Notice>}
            <Button variant="ghost" onClick={() => go("org-create")}>Back</Button>
          </Card>
        )}
    </Page>
  );
}

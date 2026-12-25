import { useState } from "react";
import { Download, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { PERMISSIONS, type RouteId } from "../config/access";
import { Button, Card, Confirm, Empty, Field, Load, Page, Stat, Status, Table, Toggle, UncertainBanner, download, humanise, toCsv, when } from "../ui/kit";

export function AdminDashboard() {
  const { go, workspace } = useApp();
  const ops = useQuery("overview"), billing = useQuery("billing"), hiring = useQuery("hiring"), skills = useQuery("skills"), mail = useQuery("mail");
  const v = (x: any) => (x === undefined ? "—" : x);
  const tiles: [RouteId, string, any, string][] = [
    ["jd-operations", "Open tasks", v(ops.data?.counts["Open tasks"]), "Operations"],
    ["jd-skills", "Skills to review", v(skills.data?.items.filter((s: any) => s.status === "needs_review").length), "Catalogue"],
    ["hiring", "New applications", v(hiring.data?.applications.filter((a: any) => a.status === "new").length), "Recruitment"],
    ["billing", "Work credits", v(billing.data?.credits), "Billing"],
    ["mail-logs", "Failed emails", v(mail.data?.items.filter((m: any) => m.status === "failed").length), "Email logs"],
  ];
  return (
    <Page eyebrow="Admin" title={workspace.name} intro="A dash means the source could not be read — not zero." wide>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{tiles.map(([r, l, val, sub]) => <Stat key={l} label={l} value={val} sub={sub} onClick={() => go(r)} />)}</div>
      <Card title="Shortcuts"><div className="flex flex-wrap gap-2">{(["permissions", "settings", "notifications", "admin-tools", "audit-log", "org-create"] as RouteId[]).map((r) => <Button key={r} onClick={() => go(r)}>{humanise(r)}</Button>)}</div></Card>
    </Page>
  );
}

export function MailLogs() {
  const q = useQuery("mail");
  const act = useAction();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [age, setAge] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [purge, setPurge] = useState(30);
  const [confirm, setConfirm] = useState<{ payload: object; text: string }>();
  return (
    <Page eyebrow="Delivery" title="Email logs" wide>
      <div className="flex flex-wrap gap-2">
        <input className="field max-w-56" placeholder="Search recipient, subject, batch" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="field w-36" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option></select>
        <select className="field w-36" aria-label="Age" value={age} onChange={(e) => setAge(Number(e.target.value))}><option value={0}>Any age</option><option value={1}>Last day</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option></select>
        {picked.length > 0 && <Button variant="danger" icon={Trash2} onClick={() => setConfirm({ payload: { ids: picked }, text: `Delete ${picked.length} log(s)?` })}>Delete {picked.length}</Button>}
        <span className="ml-auto flex items-center gap-2 text-sm">Older than<input className="field w-20" type="number" min={1} aria-label="Days" value={purge} onChange={(e) => setPurge(Number(e.target.value))} />days<Button variant="danger" onClick={() => setConfirm({ payload: { olderThanDays: purge }, text: `Purge logs older than ${purge} days?` })}>Purge</Button></span>
      </div>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => {
        const items = d.items.filter((m: any) => (!search || `${m.to} ${m.subject} ${m.batch}`.toLowerCase().includes(search.toLowerCase())) && (!status || m.status === status) && (!age || Date.now() - new Date(m.at).getTime() < age * 864e5));
        const batches = [...new Set(items.filter((m: any) => m.status === "failed").map((m: any) => m.batch))] as string[];
        return (
          <>
            {batches.map((b) => <Button key={b} size="sm" icon={RotateCcw} onClick={() => setConfirm({ payload: { retry: b }, text: `Retry failed emails in “${b}”? This sends external messages.` })}>Retry batch {b}</Button>)}
            <Table empty="No matching emails" head={["Recipient", "Subject", "Batch", "State", "Sent", "Select"]} rows={items.map((m: any) => ({
              key: m.id, detail: <p className="text-sm">{m.body}</p>,
              cells: [m.to, m.subject, m.batch, <Status key="s" value={m.status} />, when(m.at), <input key="c" type="checkbox" aria-label={`Select ${m.to}`} className="size-4" checked={picked.includes(m.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setPicked(e.target.checked ? [...picked, m.id] : picked.filter((x) => x !== m.id))} />],
            }))} />
          </>
        );
      }}</Load>
      {confirm && <Confirm title="Please confirm" danger busy={act.busy} body={confirm.text} onClose={() => setConfirm(undefined)} onConfirm={async () => {
        const p = confirm.payload as any;
        const r = p.retry ? await act.run("mailRetry", { batch: p.retry }, "Retry requested") : await act.run("mailDelete", p, "Deleted");
        if (r) { setPicked([]); void q.reload(); }
        setConfirm(undefined);
      }} />}
    </Page>
  );
}

export function Notifications() {
  const q = useQuery("notifications");
  return <Page eyebrow="Alerts" title="Notifications" intro="Admin alerts and the scheduled activity digest."><Load q={q}>{(d: any) => <NotifyForm initial={d} reload={q.reload} />}</Load></Page>;
}

function NotifyForm({ initial, reload }: { initial: any; reload: () => void }) {
  const [s, set] = useState(initial);
  const act = useAction();
  const toggle = (k: string, label: string) => <div className="flex items-center justify-between text-sm"><span>{label}</span><Toggle label={label} checked={!!s[k]} onChange={(v) => set({ ...s, [k]: v })} /></div>;
  const input = (k: string, label: string, type = "text") => <Field label={label}><input className="field" type={type} value={s[k]} onChange={(e) => set({ ...s, [k]: type === "number" ? Number(e.target.value) : e.target.value })} /></Field>;
  return (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={() => { reload(); act.clearUncertain(); }} />
      <Card title="Admin alerts">
        <div className="space-y-3">{input("emails", "Alert email(s), comma separated")}{input("threshold", "Failed-login threshold", "number")}{toggle("role_change", "Role changes")}{toggle("failed_logins", "Failed logins")}
          <Button onClick={() => act.run("notificationsTest", {}, "Test sent")}>Send test</Button></div>
      </Card>
      <Card title="Scheduled digest" hint={s.lastSent ? `Last sent ${when(s.lastSent)}` : "Never sent"}>
        <div className="space-y-3">
          {toggle("digest", "Enabled")}{input("recipient", "Recipient", "email")}{input("hour", "Hour (UTC, 0–23)", "number")}
          <Field label="Frequency"><select className="field" value={s.frequency} onChange={(e) => set({ ...s, frequency: e.target.value })}><option value="daily">Daily</option><option value="weekly">Weekly</option></select></Field>
          {s.frequency === "weekly" && <Field label="Day of week"><select className="field" value={s.day} onChange={(e) => set({ ...s, day: e.target.value })}>{["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d) => <option key={d} value={d}>{humanise(d)}</option>)}</select></Field>}
          {toggle("logins", "Include logins")}{toggle("staff", "Include staff and role changes")}{toggle("settings", "Include settings changes")}
          <Button onClick={() => act.run("notificationsTest", { digest: true }, "Digest triggered")}>Trigger now</Button>
        </div>
      </Card>
      <Button variant="primary" busy={act.busy} disabled={act.uncertain || s.hour < 0 || s.hour > 23} onClick={() => act.run("notificationsSave", s, "Notification settings saved")}>Save changes</Button>
    </>
  );
}

export function Permissions() {
  const q = useQuery("permissions");
  const act = useAction();
  const [reset, setReset] = useState<string>();
  const set = async (payload: object) => { if (await act.run("permissionSet", payload, "Permission change recorded")) await q.reload(); };
  return (
    <Page eyebrow="Access" title="Permissions" intro="Admin has full access implicitly. The server enforces these; hiding a button is not security." wide>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => (
        <>
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left"><th className="p-3">Permission</th>{["owner", "manager"].map((r) => <th key={r} className="p-3 text-center capitalize">{r}<Button size="sm" variant="ghost" className="ml-1" icon={RefreshCw} aria-label={`Reset ${r}`} onClick={() => setReset(r)}>Reset</Button></th>)}</tr></thead>
              <tbody>
                {PERMISSIONS.map(([key, label]) => (
                  <tr key={key} className="border-b border-line last:border-0">
                    <th scope="row" className="p-3 text-left font-normal">{label}<span className="block font-mono text-[11px] text-muted">{key}</span></th>
                    {["owner", "manager"].map((r) => <td key={r} className="p-3 text-center"><Toggle label={`${label} for ${r}`} checked={!!d.roles[r]?.[key]} disabled={act.busy || act.uncertain} onChange={(value) => set({ role: r, key, value })} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Card title="Change history">{d.log.length ? <ul className="divide-y divide-line text-sm">{d.log.map((l: any, i: number) => <li key={i} className="flex justify-between py-2"><span>{l.text}</span><span className="text-muted">{when(l.at)}</span></li>)}</ul> : <p className="text-sm text-muted">No changes recorded.</p>}</Card>
        </>
      )}</Load>
      {reset && <Confirm title={`Reset ${reset} to defaults?`} danger busy={act.busy} body={reset === "owner" ? "Owners have no default grants. All owner access will be removed." : "Managers return to chat and operations only."} onClose={() => setReset(undefined)} onConfirm={async () => { await set({ role: reset, reset: true }); setReset(undefined); }} />}
    </Page>
  );
}

export function AuditLog() {
  const q = useQuery("audit");
  const [f, set] = useState({ search: "", action: "", entity: "", actor: "", from: "", to: "" });
  const [page, setPage] = useState(0);
  const change = (p: object) => { set({ ...f, ...p }); setPage(0); };
  return (
    <Page eyebrow="Evidence" title="Audit trail" wide>
      <Load q={q}>{(d: any) => {
        const items = d.items.filter((a: any) =>
          (!f.search || JSON.stringify(a).toLowerCase().includes(f.search.toLowerCase())) && (!f.action || a.action === f.action) && (!f.entity || a.entity === f.entity) && (!f.actor || a.actor === f.actor) &&
          (!f.from || a.at.slice(0, 10) >= f.from) && (!f.to || a.at.slice(0, 10) <= f.to));
        const select = (k: "action" | "entity" | "actor", label: string) => <select className="field w-40" aria-label={label} value={f[k]} onChange={(e) => change({ [k]: e.target.value })}><option value="">{label}: all</option>{[...new Set<string>(d.items.map((a: any) => a[k]))].map((v) => <option key={v}>{v}</option>)}</select>;
        return (
          <>
            <div className="flex flex-wrap gap-2">
              <input className="field max-w-52" placeholder="Search" aria-label="Search" value={f.search} onChange={(e) => change({ search: e.target.value })} />
              {select("action", "Action")}{select("entity", "Entity")}{select("actor", "Actor")}
              <input type="date" className="field w-40" aria-label="From date" value={f.from} onChange={(e) => change({ from: e.target.value })} />
              <input type="date" className="field w-40" aria-label="To date" value={f.to} onChange={(e) => change({ to: e.target.value })} />
              <Button icon={Download} onClick={() => download("audit.csv", toCsv([["at", "actor", "action", "entity", "old", "new"], ...items.map((a: any) => [a.at, a.actor, a.action, a.entity, JSON.stringify(a.old), JSON.stringify(a.new)])]), "text/csv")}>Export CSV</Button>
            </div>
            {items.length ? <Table head={["Action", "Entity", "Actor", "When"]} rows={items.slice(page * 50, page * 50 + 50).map((a: any) => ({
              key: a.id, cells: [<span key="a" className="font-mono text-xs">{a.action}</span>, a.entity, a.actor, when(a.at)],
              detail: <div className="grid gap-2 sm:grid-cols-2">{[["Before", a.old], ["After", a.new]].map(([l, v]) => <div key={l as string}><p className="text-xs font-semibold">{l as string}</p><pre className="overflow-x-auto rounded-lg bg-surface p-2 font-mono text-xs">{JSON.stringify(v, null, 2)}</pre></div>)}</div>,
            }))} /> : <Empty title="No matching entries" />}
            <div className="flex items-center justify-between text-xs text-muted"><span>{items.length} entries</span><span className="flex gap-2"><Button size="sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" disabled={(page + 1) * 50 >= items.length} onClick={() => setPage(page + 1)}>Next</Button></span></div>
          </>
        );
      }}</Load>
    </Page>
  );
}

const TOOLS = [
  ["recheck_usage", "Recalculate usage counters", "Re-reads recorded usage. Changes no balances."],
  ["expire_approvals", "Expire stale approvals", "Closes approvals past their 15-minute window."],
  ["release_leases", "Release stuck job leases", "Returns abandoned jobs to the queue for review."],
];
export function AdminTools() {
  const act = useAction();
  const { go } = useApp();
  const [tool, setTool] = useState<string[]>();
  return (
    <Page eyebrow="Maintenance" title="Admin tools" actions={<Button onClick={() => go("audit-log")}>Open audit trail</Button>}>
      {TOOLS.map((t) => <Card key={t[0]} title={t[1]} hint={t[2]} actions={<Button onClick={() => setTool(t)}>Run</Button>} />)}
      {tool && <Confirm title={`${tool[1]}?`} confirmLabel="Run" typed="RUN" busy={act.busy} body={tool[2]} onClose={() => setTool(undefined)} onConfirm={async () => { await act.run("maintenance", { task: tool[0] }, "Request recorded"); setTool(undefined); }} />}
    </Page>
  );
}

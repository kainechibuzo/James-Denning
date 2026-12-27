import { useState } from "react";
import { Plug } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { Button, Card, Confirm, Empty, Field, Form, Load, Modal, Notice, Status, UncertainBanner, humanise, when } from "../ui/kit";
import { Select } from "../ui/Select";

const GUIDE: Record<string, string> = {
  "API key": "Create a restricted key with the provider. It is encrypted server-side and never returned to the browser.",
  "Sign-in": "You will be sent to the provider to approve access, then returned here.",
  "MCP gateway": "Connects through a managed, HTTPS-only MCP server on an exact host allowlist.",
  "Public access": "Limited public data only. No account needed.",
  "Not yet available": "Listed for planning. It cannot be connected yet.",
};

export function Connectors() {
  const q = useQuery("connectors");
  const approvals = useQuery("approvals");
  const act = useAction();
  const { role } = useApp();
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [setup, setSetup] = useState("");
  const [sort, setSort] = useState("name");
  const [open, setOpen] = useState<string>();
  const [grant, setGrant] = useState<{ level: string; expires: string }>({ level: "read_only", expires: "" });
  const [decide, setDecide] = useState<{ a: any; approve: boolean }>();
  const [disconnect, setDisconnect] = useState<any>();
  const run = async (...a: Parameters<typeof act.run>) => { const r = await act.run(...a); await Promise.all([q.reload(), approvals.reload()]); return r; };
  return (
    <div className="space-y-4">
      <Notice>Default access is read-only. Writes and destructive tools still need approval. Connection state is shown only after the server confirms it.</Notice>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); await approvals.reload(); act.clearUncertain(); }} />
      <Card title="Approval queue" hint="Exact arguments. Requests expire after 15 minutes.">
        <Load q={approvals}>{(d: any) => d.items.length ? d.items.map((a: any) => (
          <div key={a.id} className="border-b border-line py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2 text-sm"><strong>{a.provider}</strong><code className="font-mono text-xs">{a.tool}</code><Status value={a.status} /><span className="text-xs text-muted">{a.status === "pending" ? "Expires" : "Expired/decided"} {when(a.expires)}</span></div>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-sunken p-2 font-mono text-xs">{JSON.stringify(a.args, null, 2)}</pre>
            {a.status === "pending" && <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" onClick={() => setDecide({ a, approve: true })}>Approve and execute</Button><Button size="sm" onClick={() => setDecide({ a, approve: false })}>Decline</Button></div>}
          </div>
        )) : <p className="text-sm text-muted">Nothing waiting.</p>}</Load>
      </Card>
      <Load q={q}>{(d: any) => {
        const items = d.items.filter((c: any) => c.name.toLowerCase().includes(search.toLowerCase()) && (!area || c.area === area) && (!setup || c.setup === setup)).sort((a: any, b: any) => String(a[sort]).localeCompare(String(b[sort])));
        const c = d.items.find((x: any) => x.id === open);
        const sel = (label: string, value: string, set: (v: string) => void, key: string) => (
          <Select className="w-44" aria-label={label} value={value} onChange={set} options={[{ value: "", label: `${label}: all` }, ...[...new Set<string>(d.items.map((x: any) => x[key]))].map((v) => ({ value: v, label: v }))]} />
        );
        return (
          <>
            <div className="flex flex-wrap gap-2">
              <input className="field max-w-52" placeholder="Search services" aria-label="Search services" value={search} onChange={(e) => setSearch(e.target.value)} />
              {sel("Area", area, setArea, "area")}{sel("Setup", setup, setSetup, "setup")}
              <Select className="w-36" aria-label="Sort" value={sort} onChange={setSort} options={[{ value: "name", label: "Sort: name" }, { value: "area", label: "Sort: area" }, { value: "status", label: "Sort: status" }]} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((x: any) => (
                <button key={x.id} onClick={() => { setOpen(x.id); setGrant({ level: x.grant, expires: "" }); }} className="rounded-2xl border border-line bg-surface p-4 text-left hover:border-ink">
                  <span className="flex items-center gap-2 font-semibold"><Plug size={15} />{x.name}</span>
                  <span className="mt-1 block text-xs text-muted">{x.area} · {x.setup}</span>
                  <span className="mt-2 block"><Status value={x.status} /></span>
                </button>
              ))}
            </div>
            {!items.length && <Empty title="No services match" />}
            {c && (
              <Modal title={c.name} drawer onClose={() => setOpen(undefined)}>
                <Status value={c.status} />
                <p className="text-sm text-muted">{GUIDE[c.setup] ?? c.guide}</p>
                {c.status !== "connected" ? (c.setup !== "Not yet available" && (
                  <Form submitLabel="Connect" busy={act.busy}
                    fields={c.setup === "API key" ? [{ name: "token", label: "API key or token", type: "password", required: true }] : c.setup === "MCP gateway" ? [{ name: "url", label: "HTTPS server URL", required: true }, { name: "token", label: "Bearer token", type: "password" }] : []}
                    onSubmit={async (v) => { if (v.url && !/^https:\/\//i.test(v.url)) v.url = ""; const r = await run("connectorConnect", { id: c.id, providerId: c.providerId, ...v }); if (r?.authorization_url?.startsWith("https://")) location.assign(r.authorization_url); }} />
                )) : (
                  <>
                    <Field label="Permission grant"><Select aria-label="Permission grant" value={grant.level} onChange={(value) => setGrant({ ...grant, level: value })} options={["read_only", "read_write", ...(role === "owner" || role === "admin" ? ["full_control"] : [])].map((l) => ({ value: l, label: `${humanise(l)}${l === "full_control" && role !== "owner" && role !== "admin" ? " (owner/admin only)" : ""}`, disabled: l === "full_control" && role !== "owner" && role !== "admin" }))} /></Field>
                    <Field label="Expires (optional)"><input type="date" className="field" min={new Date().toISOString().slice(0, 10)} value={grant.expires} onChange={(e) => setGrant({ ...grant, expires: e.target.value })} /></Field>
                    <div className="flex gap-2"><Button variant="primary" busy={act.busy} onClick={() => run("connectorGrant", { id: c.id, ...grant }, "Grant saved")}>Save grant</Button><Button onClick={() => run("connectorRevoke", { id: c.id, serverId: c.id }, "Revoked")}>Revoke</Button><Button variant="danger" onClick={() => setDisconnect(c)}>Disconnect</Button></div>
                  </>
                )}
                {act.error && <Notice tone="bad">{act.error}</Notice>}
              </Modal>
            )}
          </>
        );
      }}</Load>
      {decide && <Confirm title={decide.approve ? "Approve and execute?" : "Decline request?"} confirmLabel={decide.approve ? "Execute" : "Decline"} busy={act.busy} body={<>{decide.a.provider} · {decide.a.tool}<pre className="mt-2 rounded-lg bg-sunken p-2 text-xs">{JSON.stringify(decide.a.args, null, 2)}</pre></>} onClose={() => setDecide(undefined)} onConfirm={async () => { await run("approvalDecide", { id: decide.a.id, approve: decide.approve }, "Decision recorded"); setDecide(undefined); }} />}
      {disconnect && <Confirm title={`Disconnect ${disconnect.name}?`} danger confirmLabel="Disconnect" busy={act.busy} body="Stored tokens are removed server-side." onClose={() => setDisconnect(undefined)} onConfirm={async () => { await run("connectorDisconnect", { id: disconnect.id }, "Disconnected"); setDisconnect(undefined); setOpen(undefined); }} />}
    </div>
  );
}

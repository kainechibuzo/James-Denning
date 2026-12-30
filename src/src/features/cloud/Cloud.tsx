import { useState } from "react";
import { Ban, Download, Pencil, Plus, Table2, Trash2, Upload, X } from "lucide-react";
import { useAction, useApp, useQuery } from "../../data/context";
import { CLOUD_LIMITS, CLOUD_PLANS, COLUMN_TYPES } from "../../config/catalogues";
import { Button, Card, Confirm, Empty, Field, Form, IconButton, Load, Meter, Modal, Notice, Table, UncertainBanner, download, humanise, toCsv, when, type FieldSpec } from "../../ui/kit";
import { Select } from "../../ui/Select";
import { parseCsv } from "../../utils/csv";
import { cn } from "../../utils/cn";

const fieldFor = (c: { name: string; type: string; options?: string[] }, initial: any): FieldSpec => ({
  name: c.name, label: humanise(c.name), initial: initial ?? (c.type === "boolean" || c.type === "checkbox" ? false : ""),
  type: c.type === "boolean" || c.type === "checkbox" ? "checkbox" : c.type === "long_text" ? "textarea" : c.type === "number" || c.type === "date" || c.type === "email" ? (c.type as any) : c.type === "select" || c.type === "choice" ? "select" : c.name === "status" || c.name === "lawful_basis" ? "select" : "text",
  options: Array.isArray(c.options) && c.options.length ? c.options : c.name === "status" ? ["new", "contacted", "customer", "opted_out"] : c.name === "lawful_basis" ? ["consent", "contract", "legitimate_interest"] : undefined,
});

export function Cloud({ businessId, businessName }: { businessId: string; businessName: string }) {
  const q = useQuery("cloudGet", { businessId });
  const act = useAction();
  const { role, invoke, toast } = useApp();
  const [tableId, setTableId] = useState("");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  // Wait for the overview so the rows query always uses a real table id.
  const tableTid = tableId || q.data?.tables?.[0]?.id || "";
  const rows = useQuery("rowsList", { businessId, tableId: tableTid, page, search }, Boolean(tableTid));
  const [editing, setEditing] = useState<any>();
  const [removing, setRemoving] = useState<any>();
  const [newTable, setNewTable] = useState(false);
  const [importing, setImporting] = useState<{ head: string[]; data: string[][]; map: string[] }>();
  const [optEmail, setOptEmail] = useState("");
  const boss = role === "admin" || role === "owner";
  const refresh = async () => { await Promise.all([rows.reload(), q.reload()]); };

  const allRows = async (tid: string) => {
    const out: any[] = [];
    for (let p = 0; p < 4100; p++) { const r = await invoke("rowsList", { businessId, tableId: tid, page: p, search: "" }); const rows = r.rows ?? []; out.push(...rows); if (!rows.length || out.length >= (r.total ?? 0)) break; }
    return out;
  };

  return (
    <Load q={q}>{(d: any) => {
      const table = d.tables.find((t: any) => t.id === tableTid) ?? d.tables[0];
      if (!table) return <Empty icon={Table2} title="No tables yet">Create a table to start collecting rows.</Empty>;
      const plan = CLOUD_PLANS.find((p) => p.key === d.plan) ?? CLOUD_PLANS[0];
      const totalRows = d.tables.reduce((s: number, t: any) => s + t.count, 0);
      const exportCsv = async () => { try { const r = await allRows(table.id); download(`${table.name}.csv`, toCsv([table.columns.map((c: any) => c.name), ...r.map((x) => table.columns.map((c: any) => x[c.name]))]), "text/csv"); } catch (e) { toast((e as Error).message, "bad"); } };
      const exportJson = async () => { try { const tables = []; for (const t of d.tables) tables.push({ ...t, rows: await allRows(t.id) }); download(`${businessName}.json`, JSON.stringify({ tables, optOuts: d.optOuts }, null, 2), "application/json"); } catch (e) { toast((e as Error).message, "bad"); } };
      return (
        <div className="space-y-4">
          <UncertainBanner show={act.uncertain} onReadBack={async () => { await refresh(); act.clearUncertain(); }} />
          <Card title={`Usage · ${plan.name} plan`}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Meter label="Tables" used={d.tables.length} max={plan.tables} />
              <Meter label="Rows" used={totalRows} max={plan.rows} />
              <p className="font-mono text-xs text-muted">Client rows {d.tables.find((t: any) => t.systemKey === "contacts" || t.id === "contacts")?.count ?? 0}<br />Emails (30d) {d.usage?.emails30d ?? "—"} · Searches (24h) {d.usage?.searches24h ?? "—"} · Opt-outs {(d.optOuts ?? []).length}</p>
            </div>
          </Card>
          <div className="flex flex-wrap items-center gap-2">
            {d.tables.map((t: any) => <Button key={t.id} size="sm" variant={t.id === table.id ? "dark" : "secondary"} onClick={() => { setTableId(t.id); setPage(0); setSearch(""); }}>{t.name} · {t.count}</Button>)}
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => setNewTable(true)}>New table</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input className="field max-w-56" aria-label="Search rows" placeholder="Search rows" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
            <Button icon={Plus} variant="primary" onClick={() => setEditing({})}>Add row</Button>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-medium focus-within:outline-2">
              <Upload size={15} />Import CSV
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
                const [head, ...data] = parseCsv(await f.text());
                if (!head || !data.length) return toast("That file has no data rows.", "bad");
                setImporting({ head, data, map: head.map((h) => table.columns.find((c: any) => c.name.toLowerCase() === h.trim().toLowerCase().replace(/ /g, "_"))?.name ?? "") });
              }} />
            </label>
            <Button icon={Download} onClick={exportCsv}>CSV</Button>
            <Button icon={Download} onClick={exportJson}>Full JSON</Button>
          </div>
          <Load q={rows}>{(r: any) => (
            <>
              <Table empty={search ? "No rows match" : "This table is empty"} head={[...table.columns.slice(0, 5).map((c: any) => humanise(c.name)), ""]}
                rows={r.rows.map((row: any) => ({ key: row.id, cells: [
                  ...table.columns.slice(0, 5).map((c: any) => <span key={c.name} className="block max-w-48 truncate">{typeof row[c.name] === "boolean" ? (row[c.name] ? "Yes" : "No") : row[c.name]}{c.type === "email" && d.optOuts.includes(String(row[c.name]).toLowerCase()) && <Ban size={12} className="ml-1 inline text-bad" aria-label="Opted out" />}</span>),
                  <div key="a" className="flex justify-end"><IconButton icon={Pencil} label="Edit row" onClick={() => setEditing(row)} /><IconButton icon={Trash2} label="Delete row" onClick={() => setRemoving(row)} /></div>,
                ] }))} />
              <div className="flex items-center justify-between text-xs text-muted"><span>{r.total} rows</span><span className="flex gap-2"><Button size="sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" disabled={(page + 1) * 25 >= r.total} onClick={() => setPage(page + 1)}>Next</Button></span></div>
            </>
          )}</Load>

          <Card title="Opt-out list" hint="Survives imports and edits. Only an explicit re-opt-in removes an address.">
            <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act.run("optOut", { businessId, email: optEmail, optedOut: true }, "Opt-out recorded")) { setOptEmail(""); void q.reload(); } }}>
              <input className="field" type="email" required aria-label="Email to opt out" placeholder="email@example.com" value={optEmail} onChange={(e) => setOptEmail(e.target.value)} /><Button type="submit" busy={act.busy}>Add</Button>
            </form>
            <ul className="mt-2 flex flex-wrap gap-2">{d.optOuts.map((o: string) => <li key={o} className="flex items-center gap-1 rounded-full bg-sunken py-0.5 pl-3 text-xs">{o}<IconButton icon={X} size={12} className="size-6" label={`Re-opt-in ${o}`} onClick={async () => { if (confirm(`Re-opt-in ${o}? Only do this if they asked.`) && (await act.run("optOut", { businessId, email: o, optedOut: false }, "Re-opted in"))) void q.reload(); }} /></li>)}</ul>
          </Card>

          <Card title="Cloud plan" hint={`Fixed limits: ${CLOUD_LIMITS.columns} columns per table, ${CLOUD_LIMITS.rowBytes / 1024} KB per row, ${CLOUD_LIMITS.rowsPerSave} rows per save.`}>
            {d.quote && <Notice tone="warn" title={`Quote for ${humanise(d.quote.plan)} — expires ${when(d.quote.expires)}`} action={boss && <span className="flex gap-2"><Button size="sm" variant="primary" onClick={async () => { if (await act.run("cloudDecide", { businessId, quoteId: d.quote.id, approve: true }, "Plan approved")) void q.reload(); }}>Approve</Button><Button size="sm" onClick={async () => { if (await act.run("cloudDecide", { businessId, quoteId: d.quote.id, approve: false }, "Quote declined")) void q.reload(); }}>Decline</Button></span>}>A quote is not a charge. Charging is release-gated.</Notice>}
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {CLOUD_PLANS.map((p) => (
                <div key={p.key} className={cn("rounded-xl border p-3 text-sm", p.key === d.plan ? "border-ink" : "border-line")}>
                  <p className="font-display text-2xl">{p.name}</p><p className="text-muted">{p.tables} tables · {p.rows.toLocaleString()} rows</p>
                  {p.key === d.plan ? <p className="mt-2 text-xs font-semibold">Current</p> : <Button size="sm" className="mt-2" disabled={!boss || (p.key === "free" && (totalRows > p.rows || d.tables.length > p.tables))} onClick={async () => { if (p.key === "free" ? await act.run("cloudCancel", { businessId }, "Switched to Free plan") : await act.run("cloudQuote", { businessId, plan: p.key }, "Quote requested")) void q.reload(); }}>{p.key === "free" ? "Switch to Free" : "Request quote"}</Button>}
                </div>
              ))}
            </div>
          </Card>

          {editing && (
            <Modal title={editing.id ? "Edit row" : "Add row"} onClose={() => setEditing(undefined)}>
              <Form busy={act.busy} disabled={act.uncertain} fields={table.columns.map((c: any) => fieldFor(c, editing[c.name]))}
                onSubmit={async (v) => {
                  if (new Blob([JSON.stringify(v)]).size > CLOUD_LIMITS.rowBytes) return toast("That row is over 8 KB.", "bad");
                  const row: Record<string, any> = { ...v, id: editing.id };
                  table.columns.forEach((c: any) => { if (c.type === "number" && v[c.name] !== "") row[c.name] = Number(v[c.name]); });
                  if (await act.run("rowsSave", { businessId, tableId: table.id, rows: [row] }, "Row saved")) { setEditing(undefined); void refresh(); }
                }} />
            </Modal>
          )}
          {removing && <Confirm title="Delete row?" danger confirmLabel="Delete" busy={act.busy} body="This cannot be undone. Opt-outs are kept." onClose={() => setRemoving(undefined)} onConfirm={async () => { if (await act.run("rowsDelete", { businessId, tableId: table.id, ids: [removing.id] }, "Row deleted")) { setRemoving(undefined); void refresh(); } }} />}
          {newTable && <NewTable onClose={() => setNewTable(false)} busy={act.busy} onSave={async (name, columns) => { const r = await act.run("cloudTableSave", { businessId, name, columns }, "Table created"); if (r) { setNewTable(false); await q.reload(); if (r.id) setTableId(r.id); } }} />}
          {importing && (
            <Modal title="Map CSV columns" onClose={() => setImporting(undefined)}>
              <p className="text-sm text-muted">{importing.data.length} rows found. {table.id === "contacts" && "Contacts are de-duplicated by email or phone."}</p>
              {importing.head.map((h, i) => (
                <Field key={i} label={`${h} → column`}><Select aria-label={`${h} → column`} value={importing.map[i] ?? ""} onChange={(value) => setImporting({ ...importing, map: importing.map.map((m, j) => (j === i ? value : m)) })} options={[{ value: "", label: "Skip" }, ...table.columns.map((c: any) => ({ value: c.name, label: humanise(c.name) }))]} /></Field>
              ))}
              <Button variant="primary" busy={act.busy} disabled={act.uncertain || !importing.map.some(Boolean)} onClick={async () => {
                const mapped = importing.data.map((r) => Object.fromEntries(importing.map.flatMap((col, i) => (col && r[i] !== "" && r[i] !== undefined ? [[col, r[i]]] : []))));
                for (let i = 0; i < mapped.length; i += CLOUD_LIMITS.rowsPerSave) {
                  if (!(await act.run("rowsSave", { businessId, tableId: table.id, rows: mapped.slice(i, i + CLOUD_LIMITS.rowsPerSave) }))) { void refresh(); return; }
                }
                toast(`Imported ${mapped.length} rows`, "ok"); setImporting(undefined); void refresh();
              }}>Import {importing.data.length} rows</Button>
            </Modal>
          )}
        </div>
      );
    }}</Load>
  );
}

function NewTable({ onClose, onSave, busy }: { onClose: () => void; onSave: (n: string, c: { name: string; type: string }[]) => void; busy: boolean }) {
  const [name, setName] = useState("");
  const [cols, setCols] = useState([{ name: "name", type: "text" }]);
  const set = (i: number, p: object) => setCols(cols.map((c, j) => (j === i ? { ...c, ...p } : c)));
  return (
    <Modal title="New table" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(name, cols.map((c) => ({ ...c, name: c.name.trim().toLowerCase().replace(/\s+/g, "_") }))); }}>
        <Field label="Table name"><input className="field" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {cols.map((c, i) => (
          <div key={i} className="flex gap-2">
            <input className="field" required aria-label={`Column ${i + 1} name`} placeholder="Column name" value={c.name} onChange={(e) => set(i, { name: e.target.value })} />
            <Select className="w-36 shrink-0" aria-label={`Column ${i + 1} type`} value={c.type} onChange={(value) => set(i, { type: value })} options={COLUMN_TYPES.map((t) => ({ value: t, label: t === "boolean" ? "Yes / no" : humanise(t) }))} />
            <IconButton icon={X} label="Remove column" disabled={cols.length === 1} onClick={() => setCols(cols.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div className="flex justify-between"><Button size="sm" icon={Plus} disabled={cols.length >= CLOUD_LIMITS.columns} onClick={() => setCols([...cols, { name: "", type: "text" }])}>Column</Button><Button type="submit" variant="primary" busy={busy}>Create table</Button></div>
      </form>
    </Modal>
  );
}

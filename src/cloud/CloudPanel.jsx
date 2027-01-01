import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Download, FileUp, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { callJd } from "./cloud-client.mjs";
import { CloudPlan } from "./CloudPlan.jsx";
import {
  CLOUD_LIMITS, COLUMN_TYPES, CONTACT_LABELS, cellText, downloadText, draftColumns, exportFileName,
  mapHeaders, parseCsv, rowsFromCsv, toCsv,
} from "./cloud-data.mjs";
import "./cloud.css";

const PAGE = 50;
const plural = (n, word) => `${Number(n || 0).toLocaleString("en-GB")} ${word}${Number(n) === 1 ? "" : "s"}`;

/** A modal built on <dialog>: focus stays inside, Escape closes unless busy. */
function Modal({ title, onClose, busy = false, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    const previous = document.activeElement;
    if (typeof node?.showModal === "function" && !node.open) node.showModal();
    return () => { if (node?.open) node.close(); if (previous?.isConnected) previous.focus?.(); };
  }, []);
  const id = useRef(`jd-cloud-modal-${Math.random().toString(36).slice(2)}`).current;
  return (
    <dialog ref={ref} className={"jd-cloud-dialog" + (wide ? " is-wide" : "")} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="jd-cloud-dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="jd-cloud-icon" aria-label="Close" onClick={onClose} disabled={busy}><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="jd-cloud-dialog-body">{children}</div>
    </dialog>
  );
}

function FieldInput({ column, value, onChange }) {
  const id = `jd-cloud-field-${column.key}`;
  const common = { id, value: value ?? "", onChange: (event) => onChange(event.target.value) };
  let control;
  if (column.type === "long_text") control = <textarea rows={4} maxLength={4000} {...common} />;
  else if (column.type === "select") {
    control = (
      <select {...common}>
        <option value="">Not set</option>
        {(column.options || []).map((option) => <option key={option} value={option}>{CONTACT_LABELS[option] || option}</option>)}
      </select>
    );
  } else if (column.type === "checkbox") {
    control = (
      <select id={id} value={value === true ? "yes" : value === false ? "no" : ""} onChange={(event) => onChange(event.target.value === "yes" ? true : event.target.value === "no" ? false : "")}>
        <option value="">Not set</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    );
  } else {
    const type = { date: "date", email: "email", phone: "tel", url: "url" }[column.type] || "text";
    control = <input type={type} inputMode={column.type === "number" ? "decimal" : undefined} maxLength={500} {...common} />;
  }
  return <label className="jd-cloud-field" htmlFor={id}>{column.label}{control}</label>;
}

function RowDialog({ table, row, business, onClose, onSaved }) {
  const isContacts = table.system_key === "contacts";
  const [values, setValues] = useState(() => ({ ...(row?.data || (isContacts ? { status: "new" } : {})) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const optedOut = isContacts && row?.data?.status === "opted_out";
  const run = async (task) => {
    setBusy(true); setError("");
    try { await task(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };
  const save = (event) => {
    event.preventDefault();
    void run(async () => {
      const data = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== null && value !== undefined));
      const result = await callJd({ action: "cloud.rows.save", businessId: business.id, tableId: table.id, rows: [{ ...(row ? { id: row.id } : {}), data }] });
      if (result.skipped?.length) throw new Error(result.skipped[0].reason);
      onSaved(row ? "Saved." : "Added.");
    });
  };
  const remove = () => void run(async () => {
    await callJd({ action: "cloud.rows.delete", businessId: business.id, tableId: table.id, ids: [row.id], confirm: true });
    onSaved("Deleted.");
  });
  const optOut = (removeOptOut) => void run(async () => {
    await callJd({ action: "cloud.optout", businessId: business.id, addresses: [row.data.email], reason: "owner", remove: removeOptOut, confirm: removeOptOut });
    onSaved(removeOptOut ? "They can be emailed again." : "Opted out: JD will never email them.");
  });
  return (
    <Modal title={row ? `Edit ${isContacts ? "contact" : "row"}` : `Add ${isContacts ? "a contact" : "a row"}`} onClose={onClose} busy={busy}>
      <form className="jd-cloud-form" onSubmit={save}>
        {optedOut && <p className="jd-cloud-callout">This person opted out of emails, so JD will not email them. That stays true however the contact is edited or imported.</p>}
        <div className="jd-cloud-fields">
          {table.columns.map((column) => (
            <FieldInput key={column.key} column={column} value={values[column.key]} onChange={(value) => setValues((current) => ({ ...current, [column.key]: value }))} />
          ))}
        </div>
        {error && <p className="jd-cloud-error" role="alert">{error}</p>}
        <div className="jd-cloud-actions">
          {row && !confirmDelete && <button type="button" className="jd-cloud-button is-quiet" onClick={() => setConfirmDelete(true)} disabled={busy}><Trash2 size={14} aria-hidden="true" /> Delete</button>}
          {row && confirmDelete && <button type="button" className="jd-cloud-button is-danger" onClick={remove} disabled={busy}>Delete for good</button>}
          {isContacts && row?.data?.email && !optedOut && <button type="button" className="jd-cloud-button is-quiet" onClick={() => optOut(false)} disabled={busy}>Opt out of emails</button>}
          {optedOut && <button type="button" className="jd-cloud-button is-quiet" onClick={() => optOut(true)} disabled={busy}>They asked to hear from us again</button>}
          <span className="jd-cloud-spacer" />
          <button type="button" className="jd-cloud-button is-quiet" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="jd-cloud-button is-primary" disabled={busy} aria-busy={busy ? "true" : undefined}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}

function TableDialog({ table, business, onClose, onSaved }) {
  const isSystem = Boolean(table?.system_key);
  const [name, setName] = useState(table?.name || "");
  const [description, setDescription] = useState(table?.description || "");
  const [drafts, setDrafts] = useState(() => (table?.columns || [{ label: "Name", type: "text" }]).map((column) => ({ ...column, options: (column.options || []).join(", ") })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const update = (index, patch) => setDrafts((current) => current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));
  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const saved = await callJd({ action: "cloud.table.save", businessId: business.id, tableId: table?.id || null, name, description, columns: isSystem ? undefined : draftColumns(drafts) });
      onSaved(saved.table, table ? "Table saved." : "Table created.");
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError("");
    try {
      await callJd({ action: "cloud.table.delete", businessId: business.id, tableId: table.id, confirm: true });
      onSaved(null, "Table deleted.");
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={table ? `Edit ${table.name}` : "New table"} onClose={onClose} busy={busy} wide>
      <form className="jd-cloud-form" onSubmit={save}>
        {!isSystem && <label className="jd-cloud-field">Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required placeholder="Orders" /></label>}
        <label className="jd-cloud-field">Description<input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={300} placeholder="What this table keeps track of" /></label>
        {isSystem ? (
          <p className="jd-cloud-note">Contacts keeps its columns, so JD's agents and outreach always know where names, emails and opt-outs are.</p>
        ) : (
          <fieldset className="jd-cloud-columns">
            <legend>Columns <span className="jd-cloud-muted">({drafts.length} of {CLOUD_LIMITS.columns})</span></legend>
            {drafts.map((draft, index) => (
              <div key={index} className="jd-cloud-column-row">
                <label className="jd-cloud-field">Column name<input value={draft.label} onChange={(event) => update(index, { label: event.target.value })} maxLength={60} required /></label>
                <label className="jd-cloud-field">Type
                  <select value={draft.type} onChange={(event) => update(index, { type: event.target.value })} disabled={Boolean(draft.key)}>
                    {COLUMN_TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
                  </select>
                </label>
                {draft.type === "select" && <label className="jd-cloud-field">Choices, separated by commas<input value={draft.options} onChange={(event) => update(index, { options: event.target.value })} required /></label>}
                <button type="button" className="jd-cloud-icon" aria-label={`Remove column ${draft.label || index + 1}`} onClick={() => setDrafts((current) => current.filter((_, i) => i !== index))} disabled={drafts.length <= 1}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
            ))}
            <button type="button" className="jd-cloud-button is-quiet" onClick={() => setDrafts((current) => [...current, { label: "", type: "text", key: "" }])} disabled={drafts.length >= CLOUD_LIMITS.columns}><Plus size={14} aria-hidden="true" /> Add column</button>
            <p className="jd-cloud-note">A column's type is fixed once saved. Removing a column hides its values; it does not delete them.</p>
          </fieldset>
        )}
        {error && <p className="jd-cloud-error" role="alert">{error}</p>}
        <div className="jd-cloud-actions">
          {table && !isSystem && !confirmDelete && <button type="button" className="jd-cloud-button is-quiet" onClick={() => setConfirmDelete(true)} disabled={busy}><Trash2 size={14} aria-hidden="true" /> Delete table</button>}
          {table && !isSystem && confirmDelete && <button type="button" className="jd-cloud-button is-danger" onClick={() => void remove()} disabled={busy}>Delete {table.name} and its {plural(table.row_count, "row")}</button>}
          <span className="jd-cloud-spacer" />
          <button type="button" className="jd-cloud-button is-quiet" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="jd-cloud-button is-primary" disabled={busy} aria-busy={busy ? "true" : undefined}>{busy ? "Saving…" : table ? "Save table" : "Create table"}</button>
        </div>
      </form>
    </Modal>
  );
}

function ImportDialog({ table, business, onClose, onImported }) {
  const [records, setRecords] = useState(null);
  const [mapping, setMapping] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const load = (text) => {
    setError(""); setResult(null);
    const parsed = parseCsv(text);
    if (parsed.length < 2) { setRecords(null); setError("The file needs a header row and at least one row of data."); return; }
    setMapping(mapHeaders(parsed[0], table.columns));
    setRecords(parsed.slice(1));
  };
  const rows = records ? rowsFromCsv(records, mapping) : [];
  const run = async () => {
    setBusy(true); setError("");
    const total = { inserted: 0, updated: 0, skipped: [] };
    try {
      for (let start = 0; start < rows.length; start += CLOUD_LIMITS.rowsPerSave) {
        const chunk = rows.slice(start, start + CLOUD_LIMITS.rowsPerSave);
        const saved = await callJd({ action: "cloud.rows.save", businessId: business.id, tableId: table.id, source: "import", rows: chunk.map((data) => ({ data })) }, { timeoutMs: 45000 });
        total.inserted += saved.inserted || 0;
        total.updated += saved.updated || 0;
        for (const skip of saved.skipped || []) total.skipped.push({ row: start + skip.index, reason: skip.reason });
      }
      setResult(total);
      onImported();
    } catch (failure) {
      setError(`${failure.message}${total.inserted + total.updated ? ` (${total.inserted + total.updated} rows were saved before this)` : ""}`);
    } finally { setBusy(false); }
  };
  return (
    <Modal title={`Import into ${table.name}`} onClose={onClose} busy={busy} wide>
      <div className="jd-cloud-form">
        <label className="jd-cloud-field">CSV file
          <input type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void file.text().then(load); }} />
        </label>
        <label className="jd-cloud-field">Or paste CSV text
          <textarea rows={4} placeholder={"Name,Email,Organisation\nNgozi Eze,ngozi@shipco.ng,ShipCo"} onChange={(event) => event.target.value.trim() && load(event.target.value)} />
        </label>
        {records && (
          <fieldset className="jd-cloud-columns">
            <legend>Match each CSV column</legend>
            {mapping.map((map, index) => (
              <label key={index} className="jd-cloud-field jd-cloud-map">{map.header || `Column ${index + 1}`}
                <select value={map.key || ""} onChange={(event) => setMapping((current) => current.map((item, i) => (i === index ? { ...item, key: event.target.value || null } : item)))}>
                  <option value="">Skip this column</option>
                  {table.columns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}
                </select>
              </label>
            ))}
            <p className="jd-cloud-note">{plural(rows.length, "row")} ready to import{table.system_key === "contacts" ? ". Contacts with the same email or phone are merged, and anyone who opted out stays opted out." : "."}</p>
          </fieldset>
        )}
        {error && <p className="jd-cloud-error" role="alert">{error}</p>}
        {result && (
          <div className="jd-cloud-note" role="status">
            <p>Imported: {result.inserted} new, {result.updated} updated{result.skipped.length ? `, ${result.skipped.length} skipped` : ""}.</p>
            {result.skipped.length > 0 && <ul>{result.skipped.slice(0, 8).map((skip) => <li key={skip.row}>Row {skip.row}: {skip.reason}</li>)}</ul>}
          </div>
        )}
        <div className="jd-cloud-actions">
          <span className="jd-cloud-spacer" />
          <button type="button" className="jd-cloud-button is-quiet" onClick={onClose} disabled={busy}>{result ? "Done" : "Cancel"}</button>
          {!result && <button type="button" className="jd-cloud-button is-primary" onClick={() => void run()} disabled={busy || !rows.length} aria-busy={busy ? "true" : undefined}>{busy ? "Importing…" : `Import ${plural(rows.length, "row")}`}</button>}
        </div>
      </div>
    </Modal>
  );
}

function TableView({ table, business, onChanged, onEditTable, rowLimit = CLOUD_LIMITS.rows }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async (offset = 0) => {
    const ticket = ++latest.current;
    setLoading(true); setError("");
    try {
      const page = await callJd({ action: "cloud.rows.list", businessId: business.id, tableId: table.id, search: query || undefined, limit: PAGE, offset });
      if (ticket !== latest.current) return;
      setRows((current) => (offset ? [...current, ...page.rows] : page.rows));
      setTotal(page.total);
    } catch (failure) {
      if (ticket === latest.current) setError(failure.message);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [business.id, table.id, query]);
  useEffect(() => { void load(0); }, [load]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const exportCsv = async () => {
    setExporting(true); setNotice("");
    try {
      const all = [];
      // Up to the business's plan limit (Scale holds 100,000 rows).
      const cap = Math.max(Number(rowLimit) || 0, table.row_count || 0, 1000);
      for (let offset = 0; offset < cap; offset += 1000) {
        const page = await callJd({ action: "cloud.rows.list", businessId: business.id, tableId: table.id, limit: 1000, offset }, { timeoutMs: 30000 });
        all.push(...page.rows.map((row) => row.data));
        if (all.length >= page.total || !page.rows.length) break;
      }
      downloadText(toCsv(table.columns, all), exportFileName([business.name, table.name]));
      setNotice(`Exported ${plural(all.length, "row")}.`);
    } catch (failure) { setNotice(failure.message); } finally { setExporting(false); }
  };
  const after = (message) => { setEditing(null); setNotice(message); void load(0); onChanged(); };
  const shown = table.columns.slice(0, 8);

  return (
    <section className="jd-cloud-table" aria-labelledby="jd-cloud-table-title">
      <div className="jd-cloud-table-head">
        <div>
          <h2 id="jd-cloud-table-title">{table.name}</h2>
          <p className="jd-cloud-muted">{table.description || (table.system_key ? "People and organisations." : "")} {plural(table.row_count, "row")}.</p>
        </div>
        <div className="jd-cloud-toolbar">
          <button type="button" className="jd-cloud-button is-primary" onClick={() => setEditing({})}><Plus size={14} aria-hidden="true" /> {table.system_key ? "Add contact" : "Add row"}</button>
          <button type="button" className="jd-cloud-button" onClick={() => setImporting(true)}><FileUp size={14} aria-hidden="true" /> Import CSV</button>
          <button type="button" className="jd-cloud-button" onClick={() => void exportCsv()} disabled={exporting || !table.row_count} aria-busy={exporting ? "true" : undefined}><Download size={14} aria-hidden="true" /> {exporting ? "Exporting…" : "Export CSV"}</button>
          <button type="button" className="jd-cloud-button is-quiet" onClick={onEditTable}><Pencil size={14} aria-hidden="true" /> {table.system_key ? "Details" : "Edit table"}</button>
        </div>
      </div>
      <label className="jd-cloud-search">
        <Search size={15} aria-hidden="true" />
        <span className="jd-cloud-sr">Search {table.name}</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${table.name.toLowerCase()}`} />
      </label>
      {notice && <p className="jd-cloud-note" role="status">{notice}</p>}
      {error && <p className="jd-cloud-error" role="alert">{error} <button type="button" className="jd-cloud-link" onClick={() => void load(0)}>Retry</button></p>}
      {!error && !loading && rows.length === 0 ? (
        <p className="jd-cloud-empty">{query ? "Nothing matches that search." : table.system_key ? "No contacts yet. Add one, import a CSV, or save prospects from an Outreach report." : "No rows yet. Add one or import a CSV."}</p>
      ) : (
        <div className="jd-cloud-scroll">
          <table>
            <thead><tr>{shown.map((column) => <th key={column.key} scope="col">{column.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={row.data?.status === "opted_out" ? "is-muted" : undefined}>
                  {shown.map((column, index) => (
                    <td key={column.key}>
                      {index === 0 ? (
                        <button type="button" className="jd-cloud-link" onClick={() => setEditing(row)}>{cellText(column, row.data?.[column.key]) || "(no name)"}</button>
                      ) : cellText(column, row.data?.[column.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {loading && <p className="jd-cloud-note" role="status">Loading…</p>}
      {!loading && rows.length < total && <button type="button" className="jd-cloud-button is-quiet" onClick={() => void load(rows.length)}>Show more ({total - rows.length} left)</button>}
      {editing && <RowDialog table={table} business={business} row={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={after} />}
      {importing && <ImportDialog table={table} business={business} onClose={() => setImporting(false)} onImported={() => { void load(0); onChanged(); }} />}
    </section>
  );
}

/**
 * JD Cloud for one business: its Contacts and the tables the owner designs,
 * with import, export and the usage of its allowances. JD's agents read and
 * write the same data; everything can be exported at any time.
 */
export function CloudPanel({ business, onClose, role = null }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [tableDialog, setTableDialog] = useState(null);
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);

  const refresh = useCallback(async () => {
    setError("");
    try {
      const data = await callJd({ action: "cloud.overview", businessId: business.id });
      setOverview(data);
      setSelected((current) => (current && data.tables.some((table) => table.id === current) ? current : data.tables[0]?.id || null));
    } catch (failure) {
      setError(failure.code === "backend_not_applied" ? "JD Cloud is waiting for its database update on this server. Nothing is lost; it opens once the update is applied." : failure.message);
    }
  }, [business.id]);
  useEffect(() => { void refresh(); }, [refresh]);

  const exportAll = async () => {
    setExporting(true); setNotice("");
    try {
      const data = await callJd({ action: "cloud.export", businessId: business.id }, { timeoutMs: 60000 });
      downloadText(JSON.stringify(data, null, 2), exportFileName([business.name, "everything"], "json"), "application/json");
      setNotice("Exported everything this business keeps in JD Cloud.");
    } catch (failure) { setNotice(failure.message); } finally { setExporting(false); }
  };

  const table = overview?.tables.find((item) => item.id === selected) || null;
  const usage = overview?.usage;
  return (
    <section className="jd-cloud" aria-labelledby="jd-cloud-title">
      <header className="jd-cloud-header">
        <button type="button" className="jd-cloud-button is-quiet" onClick={onClose}><ChevronLeft size={15} aria-hidden="true" /> Chats</button>
        <div className="jd-cloud-title">
          <p className="jd-hub-eyebrow">JD CLOUD</p>
          <h1 id="jd-cloud-title">{business.name}'s data</h1>
          <p className="jd-cloud-muted">Contacts and the tables you design. JD's agents read and update them, and you can export everything at any time.</p>
        </div>
        <div className="jd-cloud-toolbar">
          <button type="button" className="jd-cloud-button" onClick={() => setTableDialog({})} disabled={!overview || usage?.tables >= usage?.table_limit}><Plus size={14} aria-hidden="true" /> New table</button>
          <button type="button" className="jd-cloud-button" onClick={() => void exportAll()} disabled={!overview || exporting} aria-busy={exporting ? "true" : undefined}><Download size={14} aria-hidden="true" /> {exporting ? "Exporting…" : "Export everything"}</button>
        </div>
      </header>
      {usage && (
        <ul className="jd-cloud-usage" aria-label="Usage">
          <li><strong>{Number(usage.rows).toLocaleString("en-GB")}</strong> of {Number(usage.row_limit).toLocaleString("en-GB")} rows</li>
          <li><strong>{usage.tables}</strong> of {usage.table_limit} tables</li>
          <li><strong>{usage.searches_24h}</strong> web {usage.searches_24h === 1 ? "search" : "searches"} in 24 hours</li>
          <li><strong>{usage.emails_sent_30d}</strong> outreach {usage.emails_sent_30d === 1 ? "email" : "emails"} in 30 days</li>
          <li><strong>{usage.opted_out}</strong> opted out</li>
        </ul>
      )}
      {overview?.plan && <CloudPlan overview={overview} role={role} onChanged={(message) => { if (message) setNotice(message); void refresh(); }} />}
      {notice && <p className="jd-cloud-note" role="status">{notice}</p>}
      {error && <p className="jd-cloud-error" role="alert">{error} <button type="button" className="jd-cloud-link" onClick={() => void refresh()}>Retry</button></p>}
      {!overview && !error && <p className="jd-cloud-note" role="status">Opening JD Cloud…</p>}
      {overview && (
        <div className="jd-cloud-grid">
          <nav className="jd-cloud-tables" aria-label="Tables">
            <ul>
              {overview.tables.map((item) => (
                <li key={item.id}>
                  <button type="button" className={"jd-cloud-table-button" + (item.id === selected ? " is-active" : "")} aria-current={item.id === selected ? "true" : undefined} onClick={() => setSelected(item.id)}>
                    <span>{item.name}</span><small>{Number(item.row_count).toLocaleString("en-GB")}</small>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          {table && <TableView key={table.id} table={table} business={business} rowLimit={usage?.row_limit} onChanged={() => void refresh()} onEditTable={() => setTableDialog(table)} />}
        </div>
      )}
      {tableDialog && (
        <TableDialog table={tableDialog.id ? tableDialog : null} business={business} onClose={() => setTableDialog(null)}
          onSaved={(saved, message) => { setTableDialog(null); setNotice(message); if (saved?.id) setSelected(saved.id); void refresh(); }} />
      )}
    </section>
  );
}

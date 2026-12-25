// JD-236 — Capability Directory: the unified registry, resolved server-side
// from real configuration and workspace evidence. Loading, backend-pending,
// error and empty states are explicit; nothing is shown as available without
// recorded evidence. Workspace overrides (owner/admin) are saved through the
// same authenticated service and confirmed by reloading the registry.
import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Ban, CheckCircle2, Clock3, RefreshCw, ShieldCheck } from "lucide-react";
import { db } from "../supabaseClient.js";

const styles = {
  card: { background: "var(--jd-card,#fff)", border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 16, padding: 18, color: "var(--jd-ink,#22252b)" },
  muted: { color: "var(--jd-muted,#60616b)" },
  chip: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 10, fontWeight: 750, padding: "3px 9px", borderRadius: 20, border: "1px solid var(--jd-border,#e7e9ed)", background: "var(--jd-soft,#f5f2eb)" },
  opChip: { fontSize: 10, padding: "3px 8px", borderRadius: 7, background: "var(--jd-chip,#f2f3f5)", color: "var(--jd-text-soft)" },
  input: { border: "1px solid var(--jd-border,#dfe2e7)", borderRadius: 9, padding: "8px 10px", fontSize: 12, background: "var(--jd-input,#fff)", color: "inherit", width: "100%" },
  button: { border: 0, borderRadius: 9, padding: "8px 12px", background: "var(--jd-text)", color: "var(--jd-card)", fontWeight: 700, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" },
  secondary: { border: "1px solid var(--jd-border,#dfe2e7)", borderRadius: 9, padding: "8px 12px", background: "transparent", color: "inherit", fontWeight: 650, fontSize: 12, cursor: "pointer" },
};

const KIND_LABELS = {
  model: "AI models", coding_agent: "Coding agents (external runners)", mcp_server: "MCP servers",
  connector: "Connected apps", browser: "Browser automation", research: "Research",
  document: "Documents", media: "Image & video generation", communications: "Communications",
  data: "Data analysis", workforce: "AI workforce", skills: "Skills", billing: "Billing",
};
const KIND_ORDER = Object.keys(KIND_LABELS);

const STATUS_META = {
  available: { label: "Available — evidence recorded", color: "var(--jd-success,#1f7a3d)", Icon: CheckCircle2 },
  unverified: { label: "Configured — not live-verified", color: "#9a6a00", Icon: Clock3 },
  unavailable: { label: "Unavailable — not configured", color: "#b3261e", Icon: AlertCircle },
  disabled: { label: "Disabled by this workspace", color: "var(--jd-muted,#60616b)", Icon: Ban },
};
const OVERRIDE_STATUSES = ["available", "unverified", "unavailable", "disabled"];

async function defaultLoadRegistry() {
  const { data, error } = await db.getCapabilityRegistry();
  if (error) throw new Error(error.message || "Capability registry request failed.");
  return data;
}
async function defaultSetOverride(capabilityId, status, reason) {
  const { data, error } = await db.setCapabilityOverride(capabilityId, status, reason);
  if (error) throw new Error(error.message || "Override could not be saved.");
  return data;
}

export function CapabilityDirectory({ canAdminister = false, loadRegistry = defaultLoadRegistry, setOverride = defaultSetOverride }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [drafts, setDrafts] = useState({});

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setReport(await loadRegistry()); }
    catch (e) { setReport(null); setError(e?.message || "Capability registry could not be loaded."); }
    finally { setLoading(false); }
  }, [loadRegistry]);
  useEffect(() => { load(); }, [load]);

  const save = async (cap) => {
    const draft = drafts[cap.id] || {};
    if (!draft.confirm) { setDrafts((d) => ({ ...d, [cap.id]: { ...draft, confirm: true, error: "" } })); return; }
    setBusyId(cap.id); setNotice("");
    try {
      await setOverride(cap.id, draft.status || cap.status, draft.reason || "");
      setDrafts((d) => ({ ...d, [cap.id]: { status: "", reason: "", confirm: false, error: "" } }));
      setNotice(`Override saved for ${cap.label}. The registry below has been reloaded to show the confirmed state.`);
      await load();
    } catch (e) {
      setDrafts((d) => ({ ...d, [cap.id]: { ...draft, confirm: false, error: e?.message || "The override could not be saved. Nothing was confirmed." } }));
    } finally { setBusyId(""); }
  };

  const capabilities = report?.capabilities || [];
  const summary = report?.summary || {};
  const groups = KIND_ORDER.map((kind) => ({ kind, items: capabilities.filter((c) => c.kind === kind) })).filter((g) => g.items.length);

  return (
    <section style={styles.card} aria-label="Capability directory">
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <ShieldCheck size={18} />
        <h2 style={{ fontSize: 16, margin: 0 }}>Capability directory</h2>
        <span style={{ ...styles.muted, fontSize: 11 }}>What JD can delegate, resolved from this deployment's real configuration and records</span>
        <button type="button" style={{ ...styles.secondary, marginLeft: "auto" }} onClick={load} disabled={loading}><RefreshCw size={13} /> {loading ? "Loading" : "Refresh"}</button>
      </div>
      <p style={{ fontSize: 12, ...styles.muted, marginTop: 8 }}>
        “Available” means configured <b>and</b> backed by recorded live evidence. “Configured — not live-verified” must not be promised as working.
        “Unavailable” entries name the exact missing configuration — JD does not advertise them as operational.
      </p>

      {report?.migration_pending && (
        <p role="status" style={{ fontSize: 12, border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 9, padding: 10, background: "var(--jd-soft,#f5f2eb)" }}>
          Workspace overrides cannot be saved yet because the JD-236 database migration has not been applied to this project.
          Statuses below still reflect live configuration and records; only the saved-override layer is pending.
        </p>
      )}
      {notice && <p role="status" style={{ fontSize: 12, border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 9, padding: 10, background: "var(--jd-soft,#f5f2eb)" }}>{notice}</p>}

      {loading && <p style={{ fontSize: 12, ...styles.muted }} role="status">Loading capability registry…</p>}
      {!!error && !loading && (
        <div role="alert" style={{ border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 9, padding: 12, fontSize: 12 }}>
          <b>Capability registry could not be loaded.</b> {error} If the JD-236 backend has not been deployed yet, this directory stays
          empty until the reviewed functions release runs — no capabilities are being claimed in the meantime.{" "}
          <button type="button" style={styles.secondary} onClick={load}>Retry</button>
        </div>
      )}
      {!loading && !error && !capabilities.length && <p style={{ fontSize: 12, ...styles.muted }} role="status">No capabilities were returned for this workspace.</p>}

      {!!capabilities.length && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "10px 0 14px" }}>
            {OVERRIDE_STATUSES.map((s) => { const M = STATUS_META[s]; return <span key={s} style={styles.chip}><M.Icon size={12} color={M.color} />{M.label}: <b>{summary[s] ?? capabilities.filter((c) => c.status === s).length}</b></span>; })}
          </div>
          <div style={{ display: "grid", gap: 18 }}>
            {groups.map(({ kind, items }) => (
              <div key={kind}>
                <h3 style={{ fontSize: 13, margin: "0 0 8px" }}>{KIND_LABELS[kind] || kind}</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 10 }}>
                  {items.map((cap) => {
                    const meta = STATUS_META[cap.status] || STATUS_META.unverified;
                    const draft = drafts[cap.id] || {};
                    return (
                      <article key={cap.id} style={{ border: "1px solid var(--jd-border,#eee)", borderRadius: 12, padding: 13, display: "grid", gap: 8, alignContent: "start" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                          <div><b style={{ fontSize: 13 }}>{cap.label}</b><div style={{ fontSize: 10, ...styles.muted }}>{cap.provider}</div></div>
                          <span style={{ ...styles.chip, whiteSpace: "nowrap" }}><meta.Icon size={12} color={meta.color} /><span style={{ color: meta.color }}>{meta.label}</span></span>
                        </div>
                        <p style={{ fontSize: 11, ...styles.muted, margin: 0 }}>{cap.summary}</p>
                        {!!cap.operations?.length && <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{cap.operations.map((op) => <span key={op} style={styles.opChip}>{op.replaceAll("_", " ")}</span>)}</div>}
                        {!!cap.permissions?.approval_required_for?.length && <div style={{ fontSize: 11 }}><b>Approval needed:</b> {cap.permissions.approval_required_for.join("; ")}</div>}
                        <div style={{ fontSize: 11, ...styles.muted }}>Execution: {String(cap.execution?.mode || "").replaceAll("_", " ")} · timeout {cap.execution?.timeout_seconds ?? "?"}s · up to {cap.execution?.max_attempts ?? "?"} attempt(s)</div>
                        {cap.evidence_ref && <div style={{ fontSize: 11, color: "var(--jd-success,#1f7a3d)" }}><CheckCircle2 size={12} /> Evidence: {cap.evidence_ref}</div>}
                        {cap.status === "unavailable" && cap.blocker && <div style={{ fontSize: 11, color: "#b3261e" }}><b>Blocker:</b> {cap.blocker}</div>}
                        {!cap.blocker && cap.reason && <div style={{ fontSize: 11, ...styles.muted }}>{cap.reason}</div>}
                        {cap.override && <div style={{ fontSize: 11 }}><b>Workspace override:</b> {cap.override.status}{cap.override.reason ? ` — ${cap.override.reason}` : ""}</div>}
                        {canAdminister && !report?.migration_pending && (
                          <div style={{ display: "grid", gap: 6, borderTop: "1px solid var(--jd-border,#eee)", paddingTop: 9 }}>
                            <label style={{ fontSize: 11, fontWeight: 650 }}>Workspace status
                              <select aria-label={`Workspace status for ${cap.label}`} style={styles.input} value={draft.status || cap.status}
                                onChange={(e) => setDrafts((d) => ({ ...d, [cap.id]: { ...draft, status: e.target.value, confirm: false, error: "" } }))}>
                                {OVERRIDE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </label>
                            <label style={{ fontSize: 11, fontWeight: 650 }}>Reason (kept in the audit trail)
                              <input style={styles.input} value={draft.reason || ""} maxLength={500} placeholder="Why this status applies to this workspace"
                                onChange={(e) => setDrafts((d) => ({ ...d, [cap.id]: { ...draft, reason: e.target.value, confirm: false, error: "" } }))} />
                            </label>
                            <div>
                              <button type="button" style={draft.confirm ? { ...styles.button, background: "#b3261e", color: "#fff" } : styles.button}
                                disabled={busyId === cap.id} onClick={() => save(cap)}>
                                {busyId === cap.id ? "Saving…" : draft.confirm ? "Confirm save override" : "Save workspace override"}
                              </button>
                              {draft.confirm && <span style={{ fontSize: 11, ...styles.muted, marginLeft: 8 }}>Selecting again records this override and writes an audit event.</span>}
                            </div>
                            {draft.error && <div role="alert" style={{ fontSize: 11, color: "#b3261e" }}>{draft.error}</div>}
                          </div>
                        )}
                        {canAdminister && report?.migration_pending && <div style={{ fontSize: 11, ...styles.muted }}>Overrides become saveable once the JD-236 migration is applied.</div>}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {report?.status_policy && <p style={{ fontSize: 10, ...styles.muted, whiteSpace: "pre-line", marginTop: 12 }}>{report.status_policy}</p>}
          {report?.generated_at && <p style={{ fontSize: 10, ...styles.muted }}>Resolved {new Date(report.generated_at).toLocaleString()} from server configuration and workspace records.</p>}
        </>
      )}
    </section>
  );
}

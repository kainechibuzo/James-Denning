// JD-236 — Executive brief: decisions, risks, department progress and
// verification state computed server-side from persisted workspace records.
// Every line traces to a record; empty sections say so plainly. The brief
// never approves, executes, spends or contacts anyone.
import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, BadgeCheck, Building2, Clock3, ListChecks, RefreshCw, ShieldAlert } from "lucide-react";
import { db } from "../supabaseClient.js";

const styles = {
  card: { background: "var(--jd-card,#fff)", border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 16, padding: 18, color: "var(--jd-ink,#22252b)" },
  muted: { color: "var(--jd-muted,#60616b)" },
  chip: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 10, fontWeight: 750, padding: "3px 9px", borderRadius: 20, border: "1px solid var(--jd-border,#e7e9ed)", background: "var(--jd-soft,#f5f2eb)", whiteSpace: "nowrap" },
  secondary: { border: "1px solid var(--jd-border,#dfe2e7)", borderRadius: 9, padding: "8px 12px", background: "transparent", color: "inherit", fontWeight: 650, fontSize: 12, cursor: "pointer" },
};

const VERDICT_META = {
  verified: { label: "Verified", color: "var(--jd-success,#1f7a3d)" },
  unverified_completion: { label: "Completed record — not independently verified", color: "#9a6a00" },
  failed: { label: "Failed", color: "#b3261e" },
  pending: { label: "Not completed", color: "var(--jd-muted,#60616b)" },
};

async function defaultLoadBrief() {
  const { data, error } = await db.getExecutiveBrief();
  if (error) throw new Error(error.message || "Executive brief request failed.");
  return data;
}

const shortId = (id) => (id ? String(id).slice(0, 8) : "");

export function ExecutiveBrief({ canView = true, loadBrief = defaultLoadBrief }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [brief, setBrief] = useState(null);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true); setError("");
    try { setBrief(await loadBrief()); }
    catch (e) { setBrief(null); setError(e?.message || "Executive brief could not be loaded."); }
    finally { setLoading(false); }
  }, [canView, loadBrief]);
  useEffect(() => { load(); }, [load]);

  if (!canView) return null;

  return (
    <section style={{ ...styles.card, marginBottom: 14 }} aria-label="Executive brief">
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <BadgeCheck size={18} />
        <h2 style={{ fontSize: 16, margin: 0 }}>Executive brief</h2>
        <span style={{ ...styles.muted, fontSize: 11 }}>Decisions, risks and verified outcomes from recorded workspace data</span>
        <button type="button" style={{ ...styles.secondary, marginLeft: "auto" }} onClick={load} disabled={loading}><RefreshCw size={13} /> {loading ? "Loading" : "Refresh"}</button>
      </div>

      {loading && <p style={{ fontSize: 12, ...styles.muted }} role="status">Loading executive brief…</p>}
      {!!error && !loading && (
        <div role="alert" style={{ border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 9, padding: 12, fontSize: 12, marginTop: 10 }}>
          <b>Executive brief could not be loaded.</b> {error} If the JD-236 backend has not been deployed yet, this panel stays
          empty until the reviewed functions release runs.{" "}
          <button type="button" style={styles.secondary} onClick={load}>Retry</button>
        </div>
      )}

      {!loading && brief && (
        <div style={{ marginTop: 10, display: "grid", gap: 14 }}>
          <p style={{ fontSize: 13, fontWeight: 650, margin: 0 }}>{brief.headline}</p>
          {brief.partial && (
            <p role="status" style={{ fontSize: 11, border: "1px solid var(--jd-border,#e7e9ed)", borderRadius: 9, padding: 9, background: "var(--jd-soft,#f5f2eb)", margin: 0 }}>
              Partial brief: some record groups could not be read ({(brief.read_errors || []).join(", ")}). Counts below cover only what was returned.
            </p>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span style={styles.chip}><ShieldAlert size={12} /> Pending approvals: <b>{brief.counts?.pending_approvals ?? 0}</b></span>
            <span style={styles.chip}><Clock3 size={12} /> Overdue tasks: <b>{brief.counts?.overdue_tasks ?? 0}</b></span>
            <span style={styles.chip}><ListChecks size={12} /> Blocked tasks: <b>{brief.counts?.blocked_tasks ?? 0}</b></span>
            <span style={styles.chip}>Paused hires: <b>{brief.counts?.paused_hires ?? 0}</b></span>
            <span style={styles.chip}>Recent failed runs: <b>{brief.counts?.failed_runs_recent ?? 0}</b></span>
          </div>

          <div>
            <h3 style={{ fontSize: 13, margin: "0 0 7px" }}>Decisions requiring a human</h3>
            {brief.decisions_required?.length ? (
              <div style={{ display: "grid", gap: 7 }}>
                {brief.decisions_required.map((d) => (
                  <div key={d.id} style={{ border: "1px solid var(--jd-border,#eee)", borderRadius: 10, padding: 10, fontSize: 12, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div><b>{d.title}</b><div style={{ ...styles.muted, fontSize: 11 }}>Risk {d.risk_level} · waiting {d.age_hours ?? "?"}h · ref {shortId(d.id)}</div></div>
                    {d.expired && <span style={{ ...styles.chip, color: "#b3261e" }}><AlertCircle size={12} /> Expired — re-request, do not execute</span>}
                  </div>
                ))}
              </div>
            ) : <p style={{ fontSize: 12, ...styles.muted, margin: 0 }}>No pending approvals recorded.</p>}
          </div>

          <div>
            <h3 style={{ fontSize: 13, margin: "0 0 7px" }}>Risks &amp; blockers</h3>
            {brief.risks?.length ? (
              <div style={{ display: "grid", gap: 7 }}>
                {brief.risks.map((r, i) => (
                  <div key={`${r.kind}-${r.source_ref || i}`} style={{ border: "1px solid var(--jd-border,#eee)", borderRadius: 10, padding: 10, fontSize: 12 }}>
                    <b>{r.label}</b><div style={{ ...styles.muted, fontSize: 11 }}>{r.detail} <span>· source {r.source}{r.source_ref ? ` · ${shortId(r.source_ref)}` : ""}</span></div>
                  </div>
                ))}
              </div>
            ) : <p style={{ fontSize: 12, ...styles.muted, margin: 0 }}>No risks found in the records returned.</p>}
          </div>

          <div>
            <h3 style={{ fontSize: 13, margin: "0 0 7px" }}><Building2 size={13} /> Department progress</h3>
            {brief.department_progress?.length ? (
              <div style={{ display: "grid", gap: 6 }}>
                {brief.department_progress.map((d) => (
                  <div key={d.department} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, borderTop: "1px solid var(--jd-border,#eee)", paddingTop: 7 }}>
                    <span><b>{d.department}</b></span>
                    <span style={styles.muted}>{d.open} open · {d.completed} completed · <span style={{ color: d.overdue ? "#b3261e" : undefined, fontWeight: d.overdue ? 700 : 400 }}>{d.overdue} overdue</span> · {d.blocked} blocked</span>
                  </div>
                ))}
              </div>
            ) : <p style={{ fontSize: 12, ...styles.muted, margin: 0 }}>No tasks recorded by department yet.</p>}
            {!!brief.departments?.length && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {brief.departments.map((d) => <span key={d.id} style={styles.chip}>{d.name}: {d.kpi_count} KPI(s) defined{d.kpi_names?.length ? ` (${d.kpi_names.join(", ")})` : ""}</span>)}
              </div>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: 13, margin: "0 0 7px" }}>Recent completions — verification</h3>
            {brief.verification?.length ? (
              <div style={{ display: "grid", gap: 7 }}>
                {brief.verification.map((v) => { const meta = VERDICT_META[v.verdict] || VERDICT_META.pending; return (
                  <div key={v.run_id} style={{ border: "1px solid var(--jd-border,#eee)", borderRadius: 10, padding: 10, fontSize: 12, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div>Run <b>{shortId(v.run_id)}</b> · {v.status}<div style={{ ...styles.muted, fontSize: 11 }}>{v.reason}</div></div>
                    <span style={{ ...styles.chip, color: meta.color }}>{meta.label}</span>
                  </div> ); })}
              </div>
            ) : <p style={{ fontSize: 12, ...styles.muted, margin: 0 }}>No recent completed runs recorded.</p>}
          </div>

          <div>
            <h3 style={{ fontSize: 13, margin: "0 0 7px" }}>Recommended next actions</h3>
            <ol style={{ fontSize: 12, margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
              {(brief.next_actions || []).map((a, i) => <li key={i}>{a.label}</li>)}
            </ol>
          </div>

          {!!brief.limits?.length && <div style={{ fontSize: 10, ...styles.muted, display: "grid", gap: 2 }}>{brief.limits.map((l, i) => <span key={i}>{l}</span>)}</div>}
          {brief.generated_at && <p style={{ fontSize: 10, ...styles.muted, margin: 0 }}>Generated {new Date(brief.generated_at).toLocaleString()} from recorded workspace state. This panel does not approve, execute, spend or send anything.</p>}
        </div>
      )}
    </section>
  );
}

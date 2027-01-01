import React, { useRef, useState } from "react";
import { callJd } from "./cloud-client.mjs";
import { CloudPlanQuote } from "./CloudPlanQuote.jsx";
import {
  CLOUD_FREE_PLAN, CLOUD_PLAN_CHARGING_ENABLED, cloudPlanLimits, cloudPlanPrice, findCloudPlan, nextCloudPlan, quotablePlans,
} from "../../supabase/functions/_shared/jd-cloud-plans.mjs";

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0")}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);

/** Whether this business has used up its plan's tables or rows. */
export function atCloudLimit(usage) {
  if (!usage) return false;
  return Number(usage.tables) >= Number(usage.table_limit) || Number(usage.rows) >= Number(usage.row_limit);
}

/**
 * The business's JD Cloud plan: what it is, what it holds, and a quote for a
 * bigger plan, approved like specialist time. Older servers send no plan, and
 * then nothing shows.
 */
export function CloudPlan({ overview, role, onChanged }) {
  const plan = overview?.plan;
  const usage = overview?.usage;
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [confirmFree, setConfirmFree] = useState(false);
  const requests = useRef(new Map());
  if (!plan || !findCloudPlan(plan.key)) return null;
  const open = quote || (overview.quote?.status === "awaiting_approval" ? overview.quote : null);
  const full = atCloudLimit(usage);
  const next = nextCloudPlan(plan.key);
  const canDecide = ["owner", "admin"].includes(role);
  const choices = quotablePlans(plan.key).filter((entry) => entry.amountMinor > Number(plan.amount_minor || 0));

  const ask = async (key) => {
    setBusy(key); setError("");
    // A retry of the same request returns the same quote.
    if (!requests.current.has(key)) requests.current.set(key, newId());
    try {
      const result = await callJd({ action: "cloud.plan.quote", businessId: overview.business.id, requestId: requests.current.get(key), plan: key, source: full ? "limit" : "cloud" },
        { fallback: "JD couldn't prepare the quote. Nothing was changed." });
      if (!result?.quote?.quote_id) throw new Error("JD couldn't prepare the quote. Nothing was changed.");
      requests.current.delete(key);
      setQuote(result.quote);
    } catch (failure) {
      setError(failure?.message || "JD couldn't prepare the quote. Nothing was changed.");
    } finally {
      setBusy("");
    }
  };
  const backToFree = async () => {
    setBusy("free"); setError("");
    try {
      const result = await callJd({ action: "cloud.plan.cancel", businessId: overview.business.id, confirm: true }, { fallback: "JD couldn't change the plan. Nothing was changed." });
      setConfirmFree(false);
      if (result?.changed) onChanged?.("This business is on the Free plan now.");
    } catch (failure) {
      setError(failure?.message || "JD couldn't change the plan. Nothing was changed.");
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="jd-cloud-plan" aria-labelledby="jd-cloud-plan-title">
      <div className="jd-cloud-plan-line">
        <div>
          <h2 id="jd-cloud-plan-title">JD Cloud {plan.name} plan</h2>
          <p className="jd-cloud-muted">
            {cloudPlanLimits(plan)} · {cloudPlanPrice(plan)}
            {Number(plan.amount_minor) > 0 && !CLOUD_PLAN_CHARGING_ENABLED ? " (not charged yet)" : ""}
          </p>
        </div>
        {!open && choices.length > 0 && (
          <div className="jd-cloud-plan-actions">
            {choices.map((entry) => (
              <button key={entry.key} type="button" className={"jd-cloud-button" + (next?.key === entry.key ? (full ? " is-primary" : "") : " is-quiet")} disabled={Boolean(busy)}
                aria-busy={busy === entry.key ? "true" : undefined} onClick={() => void ask(entry.key)}>
                {busy === entry.key ? "Preparing…" : `Quote ${entry.name}: ${cloudPlanPrice(entry)}`}
              </button>
            ))}
          </div>
        )}
      </div>
      {full && !open && next && (
        <p className="jd-cloud-note" role="status">
          This business has used its {plan.name} plan's {Number(usage.tables) >= Number(usage.table_limit) ? "tables" : "rows"}. {next.name} holds {cloudPlanLimits(next)} for {cloudPlanPrice(next)}.
        </p>
      )}
      {open && (
        <CloudPlanQuote key={open.quote_id} quote={open} charging={CLOUD_PLAN_CHARGING_ENABLED} title={`Quote: JD Cloud ${open.plan_name || "plan"}`}
          onDecided={(receipt) => { setQuote(null); onChanged?.(receipt.status === "approved" ? `${overview.business.name} is on JD Cloud ${receipt.plan_name} now.` : "Quote declined. Nothing changed."); }} />
      )}
      {canDecide && Number(plan.amount_minor) > 0 && !open && (
        confirmFree ? (
          <div className="jd-cloud-plan-confirm" role="group" aria-label="Switch back to Free">
            <p className="jd-cloud-muted">Free holds {cloudPlanLimits(CLOUD_FREE_PLAN)}. JD switches only if this business's data fits; nothing is deleted.</p>
            <div className="jd-cloud-plan-actions">
              <button type="button" className="jd-cloud-button" disabled={Boolean(busy)} onClick={() => void backToFree()}>{busy === "free" ? "Switching…" : "Switch to Free"}</button>
              <button type="button" className="jd-cloud-button is-quiet" disabled={Boolean(busy)} onClick={() => setConfirmFree(false)}>Keep {plan.name}</button>
            </div>
          </div>
        ) : (
          <button type="button" className="jd-cloud-link" onClick={() => setConfirmFree(true)}>Switch back to Free</button>
        )
      )}
      {error && <p className="jd-cloud-error" role="alert">{error}</p>}
    </section>
  );
}

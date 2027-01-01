import React, { useState } from "react";
import { callJd } from "./cloud-client.mjs";
import { QUOTE_STATUS_TEXT, cloudChargingNote, quoteFigures, quoteUsage } from "../chat/launch-cards.mjs";

const expiry = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

/**
 * A JD Cloud plan quote, shown like a specialist quote: the plan, its monthly
 * price and limits, what the business uses now, then Approve or Decline for
 * an owner or admin. The database made the quote from its own price list and
 * checks the decision again, so the figures here are only what it returned.
 */
export function CloudPlanQuote({ quote: initial, charging = false, onDecided, title }) {
  const [quote, setQuote] = useState(initial);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!quote) return null;
  const open = quote.status === "awaiting_approval";
  const decide = async (decision) => {
    setBusy(decision); setError("");
    try {
      const result = await callJd({ action: decision === "approve" ? "cloud.plan.approve" : "cloud.plan.decline", businessId: quote.business_id, quoteId: quote.quote_id, confirm: true },
        { fallback: "JD couldn't record your decision. Nothing was changed." });
      const receipt = result.receipt && typeof result.receipt === "object" ? result.receipt : null;
      if (!receipt || (decision === "approve" && receipt.status !== "approved")) throw new Error("JD couldn't confirm the result. Reload before trying again.");
      setQuote(receipt);
      onDecided?.(receipt);
    } catch (failure) {
      setError(failure?.message || "JD couldn't record your decision. Nothing was changed.");
    } finally {
      setBusy("");
    }
  };
  const name = quote.plan_name || "JD Cloud";
  const heading = title || `JD Cloud ${name}${quote.business_name ? ` for ${quote.business_name}` : ""}: your quote`;
  return (
    <section className="jd-specialist-hub jd-specialist-offer jd-cloud-quote" aria-label={`JD Cloud ${name} quote`}>
      <div className="jd-agent-quote">
        <strong>{heading}</strong>
        <div className="jd-agent-quote-figures">
          {quoteFigures(quote).map((figure) => <span key={figure}>{figure}</span>)}
          {open && expiry(quote.expires_at) && <span>Valid until {expiry(quote.expires_at)}</span>}
        </div>
        <p className="jd-agent-quote-note">{quoteUsage(quote)} {open ? cloudChargingNote(charging) : ""}</p>
        {open && quote.fits === false && (
          <p className="jd-agent-quote-blocked" role="status">This business keeps more than the {name} plan holds, so it can't switch to it. Choose a bigger plan.</p>
        )}
        {open && quote.can_decide === true && (
          <div className="jd-agent-recommendation-actions jd-specialist-actions">
            <button type="button" className="jd-specialist-primary-btn" disabled={Boolean(busy) || quote.fits === false} onClick={() => void decide("approve")} aria-busy={busy === "approve" ? "true" : undefined}>
              {busy === "approve" ? "Approving…" : `Approve ${name}`}
            </button>
            <button type="button" className="jd-specialist-ghost-btn" disabled={Boolean(busy)} onClick={() => void decide("decline")}>
              Decline
            </button>
          </div>
        )}
        {open && quote.can_decide !== true && <p className="jd-specialist-status" role="status">A workspace owner or admin can approve this quote.</p>}
        {!open && QUOTE_STATUS_TEXT[quote.status] && (
          <p className="jd-specialist-status" role="status">
            {quote.status === "approved" ? `Approved. ${quote.business_name || "This business"} is on JD Cloud ${name} now.` : QUOTE_STATUS_TEXT[quote.status]}
          </p>
        )}
        {error && <p className="jd-response-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}

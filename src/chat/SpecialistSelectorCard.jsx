import React, { useState } from "react";
import { Box, ChevronDown, Clock3 } from "lucide-react";
import { formatMinorAsNaira } from "../lib/currency-display.mjs";
import { BILLING_RELEASE, MONTHLY_INCLUDED_WORK_CREDITS, WORK_CREDITS_PER_ROUND } from "../config/billing.mjs";
import { openBilling } from "../lib/navigation-events.mjs";
import {
  SPECIALISTS,
  SPECIALIST_OFFER_SUMMARY,
  SPECIALIST_WORK_SECONDS_MAX,
  formatSingleAgentEstimate,
  recommendSpecialistTeams,
  specialistQuoteTask,
} from "./agent-recommendations.mjs";

// Plain-language reasons a server quote cannot run yet.
const BLOCK_REASONS = {
  subscription_required: "a Builder plan is needed to run specialists",
  subscription_expired: "your plan or trial has ended. Renew it in Billing to run specialists",
  subscription_not_eligible: "your current plan doesn't include specialists",
  workspace_time_ceiling_exceeded: "this is more time than your workspace limit allows. Pick a shorter time",
  workspace_time_capacity_unavailable: "another specialist is using your workspace time right now. Try again shortly",
};

const roleLabel = (role) => {
  const spec = SPECIALISTS.find((entry) => entry.id === role);
  return spec ? spec.displayLabel : String(role || "specialist").replaceAll("_", " ");
};

/**
 * Optional "go deeper" offer shown under JD's answer. JD has already delivered
 * the work; this offers one independent specialist pass with a server-verified
 * quote and a one-tap approval. Teams are only suggested as a planning prompt.
 */
export function SpecialistSelectorCard({
  item,
  recommendation,
  duration = 1800,
  onDurationChange,
  proposal,
  onRequestQuote,
  onDecideProposal,
  onLaunchApproved,
  onCoordinateTeam,
  onDismiss,
  disabled = false,
}) {
  const [selectedAgentId, setSelectedAgentId] = useState(recommendation?.id || "research_analyst");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const agent = SPECIALISTS.find((entry) => entry.id === selectedAgentId) || SPECIALISTS[0];
  const estimate = formatSingleAgentEstimate(duration);
  const team = recommendation?.mode === "team"
    ? recommendSpecialistTeams(recommendation?.task || "", recommendation?.id).find((entry) => entry.recommended)
    : null;
  const blockedAttempt = item?.toolEvents?.some((event) => event.name === "delegate_to_specialist_agent");
  // Trying a failed approved run again: same specialist, task and time, with
  // a fresh quote (the old approval was used up by the run that failed).
  const retry = recommendation?.retry === true;
  const specialistStarted = item?.toolEvents?.some((event) => event.name === "delegate_to_specialist_agent" && ["started", "running", "completed", "failed"].includes(event.status));
  const optionsId = `jd-specialist-options-${item?.id || "offer"}`;
  // The time chosen is a spending cap, not how long the specialist works: its
  // work stops after about 75 seconds (specialistWorkLimitSeconds). The quote
  // once read "Up to 15 min" beside runs that took seconds.
  const capNote = `This is a cap, not working time: the specialist's work stops after about ${SPECIALIST_WORK_SECONDS_MAX} seconds, and ${BILLING_RELEASE.agenticTimeChargingEnabled
    ? "you're charged only for the time it uses."
    : "only the time it uses counts. Specialist time isn't charged yet."}`;
  // Per-report pricing: one report uses one work credit when the ledger is
  // live; older servers still quote prepaid Naira. Quotes from before
  // per-report pricing keep the hourly figures above.
  const reportPriced = (quote) => quote?.pricing_policy === "specialist-report-v1";
  const workCredit = (quote) => quote?.work_credit || null;
  const workCreditShort = (quote) => {
    if (!workCredit(quote) || quote.work_credit_charging_enabled !== true) return false;
    const remaining = Number(quote.work_credit.included_remaining || 0) + Number(quote.work_credit.purchased_available || 0);
    return remaining < WORK_CREDITS_PER_ROUND;
  };
  const reportNote = (quote, minutes) => {
    const cap = `The ${minutes}-minute cap only limits how long it may run; its work stops after about ${SPECIALIST_WORK_SECONDS_MAX} seconds.`;
    if (workCredit(quote)) {
      return quote.work_credit_charging_enabled === true
        ? `This report uses ${WORK_CREDITS_PER_ROUND} work credit from your included monthly allowance, then any extra rounds you have bought. Taken only when the report arrives. ${cap}`
        : `This report uses ${WORK_CREDITS_PER_ROUND} work credit. Builder includes ${MONTHLY_INCLUDED_WORK_CREDITS} rounds each month. Specialist charging is switched off, so nothing is taken. ${cap}`;
    }
    const price = formatMinorAsNaira(quote.estimated_amount_minor, quote.currency);
    return quote.charging_enabled === true
      ? `One report, one price. Approving holds ${price} from your specialist credit; it's taken only when the report arrives, and released if it doesn't. ${cap}`
      : `One report, one price: ${price}, and only if the report arrives. Specialist work isn't charged yet, so nothing is taken. ${cap}`;
  };

  // The brief names what the selected specialist adds plus the user's
  // objective and context, so switching specialist re-aims the same request.
  // A retry with the same specialist reuses the exact task it was approved for.
  const requestQuote = () => onRequestQuote?.({
    id: agent.id,
    name: agent.name,
    task: retry && recommendation?.exactTask && agent.id === recommendation.id ? recommendation.exactTask : specialistQuoteTask(agent.id, recommendation),
    seconds: duration,
  });

  if (proposal?.proposal_id) {
    // Settlement bills at most the allocated time, so that is the cap shown.
    const minutes = Math.round(Number(proposal.allocated_seconds || 0) / 60);
    const label = roleLabel(proposal.role || agent.id);
    const perReport = reportPriced(proposal);
    // With charging on, approval needs a free work credit (or, on an older
    // server, the report's Naira price). Approve stays available: after a
    // top-up the server checks again.
    const short = perReport && (workCreditShort(proposal) || (!workCredit(proposal) && proposal.charging_enabled === true && proposal.credit_sufficient === false));
    return (
      <section className="jd-specialist-hub jd-specialist-offer" aria-label={`${label} quote`}>
        <div className="jd-agent-quote">
          <strong>{label}: your quote</strong>
          {perReport ? (
            <div className="jd-agent-quote-figures">
              <span>{workCredit(proposal) ? `${WORK_CREDITS_PER_ROUND} work credit for this report` : `${formatMinorAsNaira(proposal.estimated_amount_minor, proposal.currency)} for this report`}</span>
              <span>{minutes} min cap</span>
              {workCredit(proposal) && proposal.work_credit_charging_enabled === true && (
                <span>{Number(proposal.work_credit.included_remaining || 0) + Number(proposal.work_credit.purchased_available || 0)} work credits free</span>
              )}
              {!workCredit(proposal) && proposal.charging_enabled === true && Number.isFinite(Number(proposal.credit_available_minor)) && (
                <span>{formatMinorAsNaira(proposal.credit_available_minor, "NGN")} credit free</span>
              )}
            </div>
          ) : (
            <div className="jd-agent-quote-figures">
              <span>{formatMinorAsNaira(proposal.rate_minor_per_hour, proposal.currency)} / hour</span>
              <span>{minutes} min cap</span>
              <span>At most {formatMinorAsNaira(proposal.estimated_amount_minor, proposal.currency)}</span>
            </div>
          )}
          <p className="jd-agent-quote-note">{perReport ? reportNote(proposal, minutes) : capNote}</p>
          {short && proposal.status === "awaiting_approval" && (
            <p className="jd-agent-quote-blocked" role="status">
              {workCredit(proposal) ? "Not enough work credits for this report." : "Not enough specialist credit for this report."}{" "}
              <button type="button" className="jd-specialist-link-btn is-inline" onClick={openBilling}>Top up in Billing</button>
              , then come back and approve it.
            </p>
          )}
          {proposal.status === "quote_only" && (
            <p className="jd-agent-quote-blocked" role="status">
              This can't run yet: {BLOCK_REASONS[proposal.authorization_block_reason] || "the workspace isn't set up to run specialists yet"}.
            </p>
          )}
          {proposal.status === "awaiting_approval" && (
            <div className="jd-agent-recommendation-actions jd-specialist-actions">
              <button
                type="button"
                className="jd-specialist-primary-btn"
                disabled={proposal.decisionLoading}
                onClick={() => onDecideProposal?.(proposal, "approve")}
              >
                {proposal.decisionLoading ? "Starting…" : "Approve & run"}
              </button>
              <button
                type="button"
                className="jd-specialist-ghost-btn"
                disabled={proposal.decisionLoading}
                onClick={() => onDecideProposal?.(proposal, "decline")}
              >
                Decline
              </button>
            </div>
          )}
          {proposal.status === "approved" && (
            <div className="jd-agent-recommendation-actions jd-specialist-actions">
              <button
                type="button"
                className="jd-specialist-primary-btn"
                disabled={proposal.launching}
                onClick={() => onLaunchApproved?.(proposal)}
              >
                {proposal.launching ? "Starting…" : "Run approved specialist"}
              </button>
            </div>
          )}
          {proposal.status === "submitted" && <p className="jd-specialist-status" role="status">Approved. The {label} is on it, and the report will appear in this chat.</p>}
          {proposal.status === "declined" && <p className="jd-specialist-status" role="status">No problem. Nothing was started.</p>}
          {proposal.error && <p className="jd-response-error" role="alert">{proposal.error}</p>}
        </div>
      </section>
    );
  }

  return (
    <section className="jd-specialist-hub jd-specialist-offer" aria-label={retry ? "Try the specialist again" : "Optional specialist deep-dive"}>
      <div className="jd-specialist-offer-head">
        <span className="jd-specialist-offer-badge" aria-hidden="true">{agent.shortCode}</span>
        <div className="jd-specialist-offer-copy">
          {retry ? (
            <>
              <h3>Try the {agent.displayLabel} again</h3>
              <p>
                {specialistStarted
                  ? "The last run stopped before it finished. "
                  : "The last run stopped before the specialist started, so no specialist time was used. "}
                Get a new quote to run the same task again.
              </p>
            </>
          ) : (
            <>
              <h3>Go deeper with a {agent.displayLabel}</h3>
              <p>
                {blockedAttempt ? "JD needs your OK before a specialist starts. " : ""}
                An independent second pass on this request: {SPECIALIST_OFFER_SUMMARY[agent.id] || agent.whenToCall.toLowerCase()}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="jd-specialist-offer-meta">
        <span><Clock3 size={13} aria-hidden="true" /> {estimate.estTimeLabel} cap</span>
        <span><Box size={13} aria-hidden="true" /> {WORK_CREDITS_PER_ROUND} work credit a report</span>
      </div>

      {proposal?.loading && <p className="jd-specialist-status" role="status">Checking the exact price…</p>}
      {proposal?.error && !proposal?.proposal_id && <p className="jd-response-error" role="alert">{proposal.error}</p>}

      <div className="jd-agent-recommendation-actions jd-specialist-actions">
        <button type="button" className="jd-specialist-primary-btn" disabled={disabled || proposal?.loading} onClick={requestQuote}>
          {retry ? "Get a new quote" : "Get exact quote"}
        </button>
        <button type="button" className="jd-specialist-ghost-btn" disabled={disabled} onClick={onDismiss}>
          No thanks
        </button>
        <button
          type="button"
          className="jd-specialist-link-btn"
          aria-expanded={optionsOpen}
          aria-controls={optionsId}
          disabled={disabled}
          onClick={() => setOptionsOpen((open) => !open)}
        >
          Change specialist or time <ChevronDown size={13} aria-hidden="true" />
        </button>
      </div>

      {optionsOpen && (
        <div className="jd-specialist-offer-options" id={optionsId}>
          <label className="jd-specialist-offer-field">
            <span>Specialist</span>
            <select
              aria-label="Choose single specialist agent"
              value={selectedAgentId}
              disabled={disabled}
              onChange={(event) => setSelectedAgentId(event.target.value)}
            >
              {SPECIALISTS.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.displayLabel}</option>
              ))}
            </select>
          </label>
          <label className="jd-specialist-offer-field">
            <span>Time cap</span>
            <select
              aria-label="Time cap"
              value={duration}
              disabled={disabled}
              onChange={(event) => onDurationChange?.(Number(event.target.value))}
            >
              <option value={900}>15 minutes</option>
              <option value={1800}>30 minutes</option>
              <option value={3600}>1 hour</option>
              <option value={7200}>2 hours</option>
            </select>
          </label>
          {team && onCoordinateTeam && (
            <button type="button" className="jd-specialist-link-btn is-team" disabled={disabled} onClick={() => onCoordinateTeam(team)}>
              Bigger job? Plan it with the {team.title}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

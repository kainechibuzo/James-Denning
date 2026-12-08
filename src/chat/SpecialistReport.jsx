import React from "react";
import { renderMessageContent } from "./chat-renderers.jsx";
import { formatSpecialistTime, specialistCostText, specialistCoverageText } from "./agent-recommendations.mjs";

const known = (value) => value != null && value !== "" && Number.isFinite(Number(value));

/**
 * A specialist's full report in the chat. It uses the roster name and badge
 * from the quote and the Specialists page, and an honest footer: how much of
 * the approved brief the report covers, what the specialist could do, the
 * time it used and what that comes to (specialist time isn't charged while
 * charging is switched off).
 */
export function SpecialistReport({ agent, usage = null, onOpenPreview = null }) {
  const seconds = known(usage?.elapsed_seconds) ? usage.elapsed_seconds : agent.seconds;
  const cost = specialistCostText({
    amountMinor: known(usage?.actual_amount_minor) ? usage.actual_amount_minor : agent.amountMinor,
    currency: usage?.currency || agent.currency || "NGN",
    ...(typeof usage?.charging_enabled === "boolean" ? { chargingEnabled: usage.charging_enabled } : {}),
  });
  const facts = [
    specialistCoverageText(agent.coverage),
    agent.scope === "reasoning_only_no_tools" ? "Reasoning only: no outside research and no actions taken" : "Scope recorded by JD",
    known(seconds) ? `${formatSpecialistTime(seconds)} of specialist time` : "",
    cost,
  ].filter(Boolean);
  return (
    <section className="jd-agent-deliverable" aria-label={`Report from the ${agent.label}`}>
      <div className="jd-agent-deliverable-head">
        <span className="jd-agent-avatar" aria-hidden="true">{agent.shortCode}</span>
        <span><strong>{agent.label}</strong><small>{agent.part || "Specialist report"}</small></span>
        {onOpenPreview && <button type="button" className="jd-chip" style={{ marginLeft: "auto" }} onClick={() => onOpenPreview()}>Preview</button>}
      </div>
      <div className="jd-agent-deliverable-body">{renderMessageContent(agent.report)}</div>
      <div className="jd-agent-deliverable-foot">{facts.join(" · ")}</div>
    </section>
  );
}

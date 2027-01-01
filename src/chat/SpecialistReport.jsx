import React, { Suspense, lazy, useState } from "react";
import { Download } from "lucide-react";
import { renderMessageContent } from "./chat-renderers.jsx";
import { formatSpecialistTime, specialistCostText, specialistCoverageText, specialistScopeText } from "./agent-recommendations.mjs";

const known = (value) => value != null && value !== "" && Number.isFinite(Number(value));
// The Outreach agent's send-and-share panel loads only under its reports.
const OutreachKit = lazy(() => import("../outreach/OutreachKit.jsx").then((module) => ({ default: module.OutreachKit })));

/**
 * A specialist's full report in the chat. It uses the roster name and badge
 * from the quote and the Specialists page, and an honest footer: how much of
 * the approved brief the report covers, what the specialist could do, the
 * time it used and what that comes to (specialist time isn't charged while
 * charging is switched off). The report downloads as a PDF; the PDF writer
 * loads only then.
 */
export function SpecialistReport({ agent, usage = null, onOpenPreview = null, businessId = null, businesses = null }) {
  const [download, setDownload] = useState("idle");
  const seconds = known(usage?.elapsed_seconds) ? usage.elapsed_seconds : agent.seconds;
  const cost = specialistCostText({
    amountMinor: known(usage?.actual_amount_minor) ? usage.actual_amount_minor : agent.amountMinor,
    currency: usage?.currency || agent.currency || "NGN",
    pricing: agent.pricing,
    ...(typeof usage?.charging_enabled === "boolean" ? { chargingEnabled: usage.charging_enabled } : typeof agent.chargingEnabled === "boolean" ? { chargingEnabled: agent.chargingEnabled } : {}),
  });
  const facts = [
    specialistCoverageText(agent.coverage),
    specialistScopeText(agent) || "Scope recorded by JD",
    known(seconds) ? `${formatSpecialistTime(seconds)} of specialist time` : "",
    cost,
  ].filter(Boolean);
  const save = async () => {
    setDownload("busy");
    try {
      const { downloadChatReport } = await import("../specialists/run-report-download.mjs");
      await downloadChatReport(agent, usage);
      setDownload("idle");
    } catch {
      setDownload("failed");
    }
  };
  return (
    <section className="jd-agent-deliverable" aria-label={`Report from the ${agent.label}`}>
      <div className="jd-agent-deliverable-head">
        <span className="jd-agent-avatar" aria-hidden="true">{agent.shortCode}</span>
        <span><strong>{agent.label}</strong><small>{agent.part || "Specialist report"}</small></span>
        <span className="jd-agent-deliverable-tools">
          <button type="button" className="jd-chip" onClick={save} disabled={download === "busy"} aria-busy={download === "busy" ? "true" : undefined}
            aria-label={`Download PDF of the report from the ${agent.label}`}>
            <Download size={13} aria-hidden="true" /> {download === "busy" ? "Preparing…" : "Download PDF"}
          </button>
          {onOpenPreview && <button type="button" className="jd-chip" onClick={() => onOpenPreview()}>Preview</button>}
        </span>
      </div>
      <div className="jd-agent-deliverable-body">{renderMessageContent(agent.report)}</div>
      {agent.sources?.length > 0 && (
        <details className="jd-agent-sources">
          <summary>Sources ({agent.sources.length})</summary>
          <ol>
            {agent.sources.map((source) => (
              <li key={source.n} value={source.n}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
              </li>
            ))}
          </ol>
        </details>
      )}
      {agent.roleId === "outreach_specialist" && (
        <Suspense fallback={<p className="jd-agent-deliverable-foot" role="status">Loading the outreach kit…</p>}>
          <OutreachKit agent={agent} businessId={businessId} businesses={businesses} />
        </Suspense>
      )}
      <div className="jd-agent-deliverable-foot">{facts.join(" · ")}</div>
      {download === "failed" && <p className="jd-agent-deliverable-error" role="alert">The PDF couldn't be made. Try again.</p>}
    </section>
  );
}

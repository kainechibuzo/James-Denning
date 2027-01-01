// A specialist or team run's report as a document to download: what the PDF
// shows (the run's facts, the brief it worked from, the report itself and a
// plain note on how it was made) and the file's name. Built from the run's
// job status (execution.job.status: the same record the chat restores a
// report from) or from a report already open in a chat.
// Pure functions; no network.
import { extractAgentDeliverables, formatSpecialistTime, specialistCostText, specialistCoverageText, specialistScopeText } from "../chat/agent-recommendations.mjs";

export const NO_REPORT_MESSAGE = "This run didn't return a report to download. Open its chat for what it did.";

export class ReportUnavailableError extends Error {
  constructor(message = NO_REPORT_MESSAGE) {
    super(message);
    this.name = "ReportUnavailableError";
  }
}

const known = (value) => value != null && value !== "" && Number.isFinite(Number(value));
const text = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * The brief as the owner wrote it. A hire's rounds wrap it with the round,
 * the plan, or the previous report (for continuity); a team card's lead
 * specialist carries the team's name in front.
 */
export function approvedBrief(value) {
  const brief = text(value).replace(/\r\n?/g, "\n");
  const continuous = brief.match(/^Continuous work, (?:part \d+ of \d+: [^\n]*|final review of \d+ parts\.)\nBrief: ([\s\S]*)$/);
  if (continuous) {
    const rest = continuous[1];
    const end = rest.lastIndexOf("\n\nThe plan");
    return (end >= 0 ? rest.slice(0, end) : rest).trim();
  }
  const standing = brief.match(/^Standing assignment, round \d+\. Brief: ([\s\S]*)$/);
  if (standing) {
    const rest = standing[1];
    const end = rest.indexOf("\n\nYour previous report, for continuity");
    return (end >= 0 ? rest.slice(0, end) : rest).trim();
  }
  return brief.replace(/^\[[^\]\n]+ — lead specialist [^\]\n]+\]\s*/, "").trim();
}

const plural = (count, word) => `${count.toLocaleString("en-GB")} ${word}${count === 1 ? "" : "s"}`;
const listOf = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const capitalise = (value) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : "");

/** What JD gave the specialist besides the brief, in words. */
export function contextLine(context) {
  if (!context || typeof context !== "object") return "";
  const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
  const parts = [];
  if (context.business === true) parts.push("the business profile");
  if (count(context.memory_items)) parts.push(plural(context.memory_items, "saved business fact"));
  if (count(context.conversation_messages)) parts.push(plural(context.conversation_messages, "chat message"));
  if (count(context.earlier_reports)) parts.push(plural(context.earlier_reports, "earlier report"));
  if (context.notes === true) parts.push("notes from JD");
  if (count(context.web_results)) parts.push(plural(context.web_results, "live web search result"));
  return parts.length ? capitalise(listOf(parts)) : "The brief alone";
}

/** "8 Dec 2026, 19:01 WAT" in the reader's time zone (or the one given). */
export function formatWhen(value, { timeZone } = {}) {
  const at = value instanceof Date ? value : new Date(value || NaN);
  if (Number.isNaN(at.getTime())) return "";
  try {
    return at.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short", ...(timeZone ? { timeZone } : {}) });
  } catch {
    return at.toISOString().slice(0, 16).replace("T", " ");
  }
}

const slug = (value) => String(value || "")
  .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** "market-research-analyst-part-3-of-6-2026-12-08.pdf": readable, ASCII, bounded. */
export function reportFileName(parts, when) {
  const at = when instanceof Date ? when : new Date(when || NaN);
  const day = Number.isNaN(at.getTime()) ? "" : at.toISOString().slice(0, 10);
  const name = parts.map(slug).filter(Boolean).join("-").slice(0, 80).replace(/-+$/, "") || "report";
  return `${name}${day ? `-${day}` : ""}.pdf`;
}

const reasoningNote = (label) => `Written by the ${label}, an AI specialist in James-Denning, from the brief and the context listed above. `
  + "It didn't browse the web, contact anyone or take any action, so check figures and facts, especially any marked \"(confirm)\", before relying on them.";
const generalNote = (label) => `Written by the ${label}, an AI specialist in James-Denning. Check figures and facts before relying on them.`;
const searchNote = (label) => `Written by the ${label}, an AI specialist in James-Denning, from the brief, the context listed above and live web search results (cited as [S1], [S2] and so on). `
  + "It didn't contact anyone or take any action. Search snippets are leads, not checked facts, so confirm figures and facts before relying on them.";

function parseResult(toolOutput) {
  try {
    const payload = typeof toolOutput === "string" ? JSON.parse(toolOutput) : toolOutput;
    return payload?.result || payload?.data?.result || {};
  } catch {
    return {};
  }
}

// Which part of a run a report title names, short enough for a file name.
const partForFile = (part) => (part || "").replace(/ \u00b7 .*$/, "");

/** The report with its numbered web sources listed at the end, as the report cites them. */
export function reportWithSources(report, sources) {
  const list = (Array.isArray(sources) ? sources : []).filter((item) => Number.isInteger(item?.n) && typeof item?.url === "string");
  if (!list.length) return report;
  return `${String(report || "").trimEnd()}\n\n## Sources\n${list.map((item) => `- [S${item.n}] ${String(item.title || item.url).replace(/\s+/g, " ").trim()}: ${item.url}`).join("\n")}`;
}

function specialistDocument({ agent, result, facts, subtitle, brief, now, when, filePart = "" }) {
  const originalBrief = approvedBrief(result.brief) || brief || "";
  const label = /\byou are the launch manager\b/i.test(originalBrief) ? "Launch Manager" : agent.label;
  const notes = [agent.scope === "reasoning_only_no_tools" ? reasoningNote(agent.label) : agent.scope === "reasoning_with_web_search" ? searchNote(agent.label) : generalNote(agent.label)];
  return {
    doc: {
      eyebrow: "Specialist report",
      title: label,
      subtitle,
      facts: facts.filter((fact) => fact[1]),
      briefLabel: "Brief",
      brief: originalBrief,
      body: reportWithSources(agent.report, agent.sources),
      notes,
      footer: [label, agent.part].filter(Boolean).join(" \u00b7 "),
      subject: "Specialist report",
    },
    fileName: reportFileName([label, partForFile(agent.part) || filePart], when || now),
  };
}

/**
 * A run on the Specialists page, from its job status.
 * @param {any} run a run from normaliseRuns (run-feed.mjs)
 * @param {any} status the execution.job.status response
 * @param {{ title?: string, source?: string, now?: Date, timeZone?: string, chargingEnabled?: boolean }} [options]
 */
export function runReportDocument(run, status, { title = "", source = "", now = new Date(), timeZone, chargingEnabled } = {}) {
  const when = (value) => formatWhen(value, { timeZone });
  if (run?.kind === "team_plan") {
    const content = text(status?.assistantMessage?.content);
    if (!content) throw new ReportUnavailableError();
    const name = title || run.teamName || "Specialist team";
    return {
      doc: {
        eyebrow: "Team plan",
        title: name,
        subtitle: source || "Team plan by JD",
        facts: [
          ["Business", run.businessName],
          ["Requested", when(run.createdAt)],
          ["Took", known(run.usedSeconds) && run.usedSeconds > 0 ? formatSpecialistTime(run.usedSeconds) : ""],
          ["Downloaded", when(now)],
        ].filter((fact) => fact[1]),
        briefLabel: "Asked",
        brief: run.task || "",
        body: content,
        notes: ["Written by JD, the James-Denning assistant, as a plan for the team named above. It didn't browse the web or take any action, so check figures and facts before relying on them."],
        footer: `${name} \u00b7 Team plan`,
        subject: "Team plan",
      },
      fileName: reportFileName([name, "team plan"], run.createdAt || now),
    };
  }
  const steps = (Array.isArray(status?.steps) ? status.steps : [])
    .filter((step) => step?.tool_key === "delegate_to_specialist_agent" && step?.status === "completed");
  // A run from before per-run approval is one step of its chat's run.
  const stepId = typeof run?.id === "string" && run.id.startsWith("s:") ? run.id.slice(2) : null;
  const candidates = stepId ? steps.filter((step) => step.id === stepId) : steps;
  for (const step of [...candidates].reverse()) {
    const toolOutput = step?.output_json?.tool_output;
    const [agent] = extractAgentDeliverables([{ name: "delegate_to_specialist_agent", status: "completed", toolOutput }]);
    if (!agent) continue;
    const result = parseResult(toolOutput);
    const charging = typeof status?.specialistUsage?.charging_enabled === "boolean" ? status.specialistUsage.charging_enabled : chargingEnabled;
    const seconds = known(agent.seconds) ? agent.seconds : known(run.usedSeconds) ? run.usedSeconds : null;
    const subtitle = agent.part
      || (run.kind === "hire_round" && run.roundNumber ? `Round ${run.roundNumber} of a standing hire`
        : run.kind === "team" ? (run.teamName ? `Lead specialist for the ${run.teamName}` : "Lead specialist for a team") : "Specialist report");
    const filePart = run.kind === "hire_round" && run.roundNumber ? `round ${run.roundNumber}` : run.kind === "team" ? "lead specialist" : "";
    return specialistDocument({
      agent, result, subtitle, brief: run.task, now, when: run.createdAt, filePart,
      facts: [
        ["Run", source],
        ["Business", run.businessName],
        ["Started", when(run.startedAt || run.createdAt)],
        ["Finished", when(run.completedAt)],
        ["Specialist time", seconds !== null ? formatSpecialistTime(seconds) : ""],
        ["Cost", specialistCostText({ amountMinor: agent.amountMinor, currency: agent.currency, pricing: agent.pricing, ...(typeof agent.chargingEnabled === "boolean" ? { chargingEnabled: agent.chargingEnabled } : typeof charging === "boolean" ? { chargingEnabled: charging } : {}) })],
        ["Covers", specialistCoverageText(agent.coverage)],
        ["Scope", specialistScopeText(agent)],
        ["Context", contextLine(result.context_supplied)],
        ["Downloaded", when(now)],
      ],
    });
  }
  throw new ReportUnavailableError();
}

/**
 * A report open in a chat (the SpecialistReport card): the same facts its
 * footer shows.
 * @param {any} agent from extractAgentDeliverables
 * @param {any} [usage] the run's live usage (jd_specialist_run_status)
 * @param {{ now?: Date, timeZone?: string }} [options]
 */
export function chatReportDocument(agent, usage = null, { now = new Date(), timeZone } = {}) {
  if (!agent || !text(agent.report)) throw new ReportUnavailableError();
  const seconds = known(usage?.elapsed_seconds) ? Number(usage.elapsed_seconds) : known(agent.seconds) ? agent.seconds : null;
  const cost = specialistCostText({
    amountMinor: known(usage?.actual_amount_minor) ? usage.actual_amount_minor : agent.amountMinor,
    currency: usage?.currency || agent.currency || "NGN",
    pricing: agent.pricing,
    ...(typeof usage?.charging_enabled === "boolean" ? { chargingEnabled: usage.charging_enabled } : typeof agent.chargingEnabled === "boolean" ? { chargingEnabled: agent.chargingEnabled } : {}),
  });
  return specialistDocument({
    agent, result: { brief: agent.brief }, subtitle: agent.part || "Specialist report", brief: "", now, when: now,
    facts: [
      ["Specialist time", seconds !== null ? formatSpecialistTime(seconds) : ""],
      ["Cost", cost],
      ["Covers", specialistCoverageText(agent.coverage)],
      ["Scope", specialistScopeText(agent)],
      ["Context", contextLine(agent.context)],
      ["Downloaded", formatWhen(now, { timeZone })],
    ],
  });
}

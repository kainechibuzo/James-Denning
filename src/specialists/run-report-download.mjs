// Saves a run's report as a PDF: a download on the web, the share sheet in
// the mobile app when the device offers one. Loaded only when someone asks
// for a report, so the PDF writer adds nothing to a page until then.
import { renderReportPdf } from "../lib/report-pdf.mjs";
import { shareOrDownload } from "../utils/platform.js";
import { chatReportDocument, runReportDocument } from "./run-report.mjs";

async function save({ doc, fileName }, now) {
  const bytes = renderReportPdf(doc, { now });
  await shareOrDownload(fileName, new Blob([bytes], { type: "application/pdf" }), "application/pdf");
  return fileName;
}

/**
 * A run on the Specialists page, from its job status (execution.job.status).
 * @param {any} run
 * @param {any} status
 * @param {{ title?: string, source?: string, chargingEnabled?: boolean }} [options]
 */
export function downloadRunReport(run, status, options = {}) {
  const now = new Date();
  return save(runReportDocument(run, status, { ...options, now }), now);
}

/** A report open in a chat. */
export function downloadChatReport(agent, usage = null) {
  const now = new Date();
  return save(chatReportDocument(agent, usage, { now }), now);
}

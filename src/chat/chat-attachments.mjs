/**
 * Pure helpers for composer attachments.
 *
 * The upload path itself lives in ChatHome.jsx and talks to jd-automation
 * (chat.attachment.prepare → signed URL → chat.attachment.confirm).
 * Until those backend pieces are deployed, the UI shows an honest
 * "backend not applied yet" state instead of pretending files were attached.
 */

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB — mirror of the documented server limit
export const MAX_ATTACHMENTS = 10;

const EXT_KINDS = {
  image: ["png", "jpg", "jpeg", "webp", "gif", "svg", "heic", "heif"],
  pdf: ["pdf"],
  sheet: ["csv", "xls", "xlsx", "ods", "tsv"],
  doc: ["doc", "docx", "odt", "rtf", "ppt", "pptx", "odp"],
  text: ["txt", "md", "markdown", "json", "log", "yaml", "yml", "xml", "html", "eml"],
  archive: ["zip", "tar", "gz"],
};

const ACCEPTED_EXTENSIONS = new Set(Object.values(EXT_KINDS).flat());

export function attachmentExtension(name) {
  const match = String(name || "").trim().toLowerCase().match(/\.([a-z0-9]{1,10})$/);
  return match ? match[1] : "";
}

/**
 * Validate a candidate file before upload. Returns { ok: true, kind }
 * or { ok: false, reason } — never throws.
 */
export function validateAttachmentFile({ name, size, type } = {}) {
  const extension = attachmentExtension(name);
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) return { ok: false, reason: "The file could not be read." };
  if (bytes === 0) return { ok: false, reason: "Empty files can't be attached." };
  if (bytes > MAX_ATTACHMENT_BYTES) return { ok: false, reason: "Files larger than 15 MB can't be attached." };
  if (!extension || !ACCEPTED_EXTENSIONS.has(extension)) {
    return { ok: false, reason: `\u201C.${extension || "?"}\u201D files aren't supported yet. Use images, PDF, Office, text or archive files.` };
  }
  return { ok: true, kind: attachmentKind(type, name), extension };
}

/** Classify an attachment for icon purposes — purely presentational. */
export function attachmentKind(mimeType, name) {
  const type = String(mimeType || "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf") return "pdf";
  if (type.includes("spreadsheet") || type.includes("csv") || type.includes("excel")) return "sheet";
  if (type.includes("word") || type.includes("presentation") || type.includes("powerpoint") || type.includes("officedocument")) return "doc";
  if (type.startsWith("text/") || type.includes("json") || type.includes("xml")) return "text";
  if (type.includes("zip") || type.includes("compressed") || type.includes("tar") || type.includes("gzip")) return "archive";
  // Fall back to the extension when the browser gives a generic MIME type.
  const extension = attachmentExtension(name);
  for (const [kind, extensions] of Object.entries(EXT_KINDS)) {
    if (extensions.includes(extension)) return kind;
  }
  return "file";
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(value < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Ids of attachments confirmed by the backend — the only ids submit() may reference. */
export function buildAttachmentIds(attachments) {
  return (Array.isArray(attachments) ? attachments : [])
    .filter((item) => item && item.status === "ready" && typeof item.attachmentId === "string" && item.attachmentId.length > 0)
    .map((item) => item.attachmentId)
    .slice(0, MAX_ATTACHMENTS);
}

/** True when any attachment is still uploading or failed — blocks send honesty. */
export function attachmentsBlocking(attachments) {
  return (Array.isArray(attachments) ? attachments : []).some((item) => item.status === "uploading" || item.status === "error");
}

/**
 * Detect the "backend not deployed yet" failure mode — unknown action / missing
 * function / unimplemented endpoint — so the UI can say so honestly instead of
 * showing a generic upload failure.
 */
export function isBackendUnavailableError(errorLike) {
  const message = String(errorLike?.message || errorLike?.error || errorLike || "").toLowerCase();
  if (!message) return false;
  if (message.includes("unknown action") || message.includes("unsupported action") || message.includes("not implemented") || message.includes("unrecognized action")) return true;
  if (message.includes("404") || message.includes("not found")) return true;
  if (message.includes("function not found") || message.includes("no function")) return true;
  return false;
}

export const ATTACHMENTS_BACKEND_NOTE =
  "Attachments aren\u2019t enabled on this server yet — ask your assistant to apply the pending migrations (chat attachments), then retry.";

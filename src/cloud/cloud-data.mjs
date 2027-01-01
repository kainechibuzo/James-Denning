// JD Cloud in the app: column types, CSV in and out, and the small rules the
// screens share (December 2026). Pure functions; no network. The database
// checks every value again, so these only help people get it right first time.

export const COLUMN_TYPES = Object.freeze([
  { id: "text", label: "Text" },
  { id: "long_text", label: "Long text" },
  { id: "number", label: "Number" },
  { id: "date", label: "Date" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "url", label: "Web address" },
  { id: "select", label: "Choice" },
  { id: "checkbox", label: "Yes / no" },
]);
// Fixed limits for every plan (columns, rows per save, choices). A business's
// table and row limits come from its JD Cloud plan (overview.usage); rows and
// tables here are only the fallback for an older server without plans.
export const CLOUD_LIMITS = Object.freeze({ rows: 10000, tables: 20, columns: 40, rowsPerSave: 500, choices: 30 });

/** Contact statuses and lawful bases, in plain words. */
export const CONTACT_LABELS = Object.freeze({
  new: "New", contacted: "Contacted", replied: "Replied", customer: "Customer", opted_out: "Opted out",
  consent: "Consent", legitimate_interest: "Legitimate interest", existing_customer: "Existing customer", not_recorded: "Not recorded",
});

/** A column key from its name: "Due date" → "due_date", unique among `taken`. */
export function columnKey(label, taken = []) {
  const base = String(label || "")
    .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "c_$1").slice(0, 36) || "column";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) if (!used.has(`${base}_${n}`)) return `${base}_${n}`;
  return `${base}_${Date.now() % 1000}`;
}

/** Columns from an editor's draft: keys derived from names, choices split by commas. */
export function draftColumns(drafts = []) {
  const taken = [];
  return drafts
    .filter((draft) => String(draft?.label || "").trim())
    .map((draft) => {
      const key = draft.key || columnKey(draft.label, taken);
      taken.push(key);
      const column = { key, label: String(draft.label).trim().slice(0, 60), type: draft.type || "text" };
      if (column.type === "select") {
        const options = (Array.isArray(draft.options) ? draft.options : String(draft.options || "").split(","))
          .map((option) => String(option).trim()).filter(Boolean);
        column.options = [...new Set(options)].slice(0, CLOUD_LIMITS.choices);
      }
      return column;
    });
}

/** A cell as text for tables and CSV. */
export function cellText(column, value) {
  if (value === undefined || value === null || value === "") return "";
  if (column?.type === "checkbox") return value === true ? "Yes" : value === false ? "No" : String(value);
  if (column?.type === "select" && Object.hasOwn(CONTACT_LABELS, value)) return CONTACT_LABELS[value];
  if (column?.type === "number" && typeof value === "number") return value.toLocaleString("en-NG", { maximumFractionDigits: 6 });
  return String(value);
}

/**
 * RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside
 * quotes, CRLF or LF rows, a leading byte-order mark. Blank lines are skipped.
 */
export function parseCsv(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"' && field === "") quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

const csvCell = (value) => {
  const text = String(value ?? "");
  // A leading =, +, - or @ would run as a formula in a spreadsheet: keep it text.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^[-+]?\d[\d,]*(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Rows as CSV with the columns' names as the header row. */
export function toCsv(columns = [], rows = []) {
  const lines = [columns.map((column) => csvCell(column.label)).join(",")];
  for (const row of rows) lines.push(columns.map((column) => csvCell(cellText({ ...column, type: column.type === "select" ? "text" : column.type }, row?.[column.key]))).join(","));
  return lines.join("\r\n") + "\r\n";
}

const norm = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const CONTACT_ALIASES = Object.freeze({
  name: ["fullname", "contactname", "contact"], email: ["emailaddress", "mail", "e-mail"], phone: ["phonenumber", "mobile", "telephone", "tel", "whatsapp"],
  company: ["organisation", "organization", "business", "companyname"], website: ["site", "url", "web"], role: ["title", "jobtitle", "position"],
});

/**
 * Which column each CSV header fills: by column name, key or a common alias.
 * Returns [{ header, index, key|null }].
 */
export function mapHeaders(headers = [], columns = []) {
  const used = new Set();
  return headers.map((header, index) => {
    const h = norm(header);
    const column = columns.find((col) => !used.has(col.key) && (norm(col.label) === h || norm(col.key) === h))
      || columns.find((col) => !used.has(col.key) && (CONTACT_ALIASES[col.key] || []).some((alias) => norm(alias) === h));
    if (column) used.add(column.key);
    return { header: String(header || "").trim(), index, key: column ? column.key : null };
  });
}

/** CSV rows as row data for the mapped columns (empty cells left out). */
export function rowsFromCsv(records = [], mapping = []) {
  return records.map((record) => {
    const data = {};
    for (const map of mapping) {
      if (!map.key) continue;
      const value = String(record[map.index] ?? "").trim();
      if (value) data[map.key] = value;
    }
    return data;
  }).filter((data) => Object.keys(data).length > 0);
}

/** "jd-cloud-naijahaul-logistics-contacts-2026-12-09.csv" */
export function exportFileName(parts = [], extension = "csv", when = new Date()) {
  const slug = parts.map((part) => String(part || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean).join("-").slice(0, 80) || "export";
  const day = when instanceof Date && !Number.isNaN(when.getTime()) ? when.toISOString().slice(0, 10) : "";
  return `jd-cloud-${slug}${day ? `-${day}` : ""}.${extension}`;
}

/** Offer text as a file download in the browser. */
export function downloadText(text, fileName, type = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A prospect from the Outreach kit as a Contacts row. */
export function prospectContact(prospect, sources = []) {
  const source = sources.find((item) => item.n === prospect?.source);
  const data = {
    name: prospect?.name || "",
    email: prospect?.email || "",
    phone: prospect?.phone || "",
    website: prospect?.website || "",
    city: prospect?.city || "",
    status: "new",
    basis: "legitimate_interest",
    source: source ? `Found by JD Outreach: ${source.url}`.slice(0, 500) : "Found by JD Outreach",
    notes: prospect?.why || "",
  };
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value));
}

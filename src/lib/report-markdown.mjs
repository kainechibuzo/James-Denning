// A report's Markdown, read the way the chat reads it (renderMessageContent
// in src/chat/chat-renderers.jsx) so a downloaded report shows what the chat
// showed: headings, paragraphs, bullet, numbered and task lists, tables,
// code, quotes, rules and maths. Where the chat loses something a document
// should keep, this keeps it: list nesting, the numbers a list was written
// with, column alignment, snake_case words and dollar amounts.
// Pure functions; no DOM.

const FENCE = /^(`{3,}|~~~)\s*([\w.+-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const LIST_ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TASK = /^\[([ xX])\]\s+(.+)$/;

/** Cells of a table row, with escaped pipes kept as text. */
export function splitTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim());
}

export function isTableDivider(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

const columnAlign = (cell) => {
  const value = cell.trim();
  if (value.startsWith(":") && value.endsWith(":")) return "center";
  if (value.endsWith(":")) return "right";
  return "left";
};

const indentWidth = (space) => [...space].reduce((width, char) => width + (char === "\t" ? 4 : 1), 0);

/**
 * Blocks: { type: "heading", level, text } | { type: "paragraph", text }
 * | { type: "list", items: [{ level, ordered, number, task, text }] }
 * | { type: "code", language, lines } | { type: "math", text }
 * | { type: "table", headers, rows, align } | { type: "quote", paragraphs } | { type: "rule" }
 * @param {unknown} source
 */
export function parseReportMarkdown(source) {
  const normalized = String(source ?? "").replace(/\r\n?/g, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/\u00a0/g, " ");
  const lines = normalized.replace(/\|\|\s*(?=\|?\s*:?-{3,})/g, "|\n|").split("\n");
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const trimmed = raw.trim();
    if (!trimmed) { flush(); continue; }
    const fence = trimmed.match(FENCE);
    if (fence) {
      flush();
      const code = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith(fence[1])) code.push(lines[index++].replace(/\t/g, "    ").replace(/\s+$/, ""));
      blocks.push({ type: "code", language: fence[2] || "", lines: code });
      continue;
    }
    if (trimmed === "$$") {
      flush();
      const math = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== "$$") math.push(lines[index++].trim());
      blocks.push({ type: "math", text: math.join("\n") });
      continue;
    }
    const heading = trimmed.match(HEADING);
    if (heading) {
      flush();
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^\s*\|?.+\|.+\|?\s*$/.test(trimmed) && index + 1 < lines.length && isTableDivider(lines[index + 1])) {
      flush();
      const headers = splitTableRow(trimmed);
      const align = splitTableRow(lines[index + 1]).map(columnAlign);
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].trim() && lines[index].includes("|")) rows.push(splitTableRow(lines[index++]));
      index -= 1;
      blocks.push({ type: "table", headers, rows: rows.map((row) => headers.map((_, column) => row[column] ?? "")), align: headers.map((_, column) => align[column] || "left") });
      continue;
    }
    if (RULE.test(trimmed)) { flush(); blocks.push({ type: "rule" }); continue; }
    const first = raw.match(LIST_ITEM);
    if (first) {
      flush();
      const items = [];
      const stack = [];
      while (index < lines.length) {
        const line = lines[index];
        const item = line.match(LIST_ITEM);
        if (item) {
          // Nesting follows indentation, whatever its width (2, 3 or 4 spaces).
          const indent = indentWidth(item[1]);
          while (stack.length && indent < stack[stack.length - 1]) stack.pop();
          if (!stack.length || indent > stack[stack.length - 1]) stack.push(indent);
          const ordered = /\d/.test(item[2]);
          const body = item[3].trim();
          const task = ordered ? null : body.match(TASK);
          items.push({ level: Math.min(stack.length - 1, 3), ordered, number: ordered ? Number.parseInt(item[2], 10) : null,
            task: task ? { done: task[1] !== " " } : null, text: task ? task[2] : body });
          index += 1;
          continue;
        }
        // An indented line straight after an item carries on that item.
        if (line.trim() && /^\s{2,}/.test(line) && items.length && !FENCE.test(line.trim())) {
          items[items.length - 1].text = `${items[items.length - 1].text} ${line.trim()}`.trim();
          index += 1;
          continue;
        }
        break;
      }
      index -= 1;
      blocks.push({ type: "list", items });
      continue;
    }
    if (trimmed.startsWith(">")) {
      flush();
      const paragraphs = [[]];
      while (index < lines.length && lines[index].trim().startsWith(">")) {
        const text = lines[index].trim().replace(/^>\s?/, "").trim();
        if (text) paragraphs[paragraphs.length - 1].push(text);
        else if (paragraphs[paragraphs.length - 1].length) paragraphs.push([]);
        index += 1;
      }
      index -= 1;
      const kept = paragraphs.filter((part) => part.length).map((part) => part.join(" "));
      if (kept.length) blocks.push({ type: "quote", paragraphs: kept });
      continue;
    }
    paragraph.push(trimmed);
  }
  flush();
  return blocks;
}

// The chat's inline tokens, with three changes for a document: underscores
// only emphasise whole words (so snake_case stays readable), a $...$ pair is
// maths only when it reads like maths (so "$5 and $10" stays money), and a
// bare link leaves trailing punctuation outside the link.
const INLINE = new RegExp([
  String.raw`\$\$[\s\S]+?\$\$`,
  String.raw`\$(?=[^\s$\d])[^$\n]*?[^\s$]\$(?!\d)`,
  String.raw`\$[^\s$\d]\$(?!\d)`,
  String.raw`\*\*[^*]+\*\*`,
  String.raw`(?<![A-Za-z0-9_])__[^_]+__(?![A-Za-z0-9_])`,
  String.raw`\*[^*\n]+\*`,
  String.raw`(?<![A-Za-z0-9_])_[^_\n]+_(?![A-Za-z0-9_])`,
  String.raw`~~[^~]+~~`,
  "`[^`]+`",
  String.raw`\[[^\]]+\]\(https?:\/\/[^\s)]+\)`,
  String.raw`https?:\/\/[^\s<>"')]+`,
].join("|"), "g");

/**
 * Inline runs: { text, bold?, italic?, strike?, code?, math?, href? }.
 * @param {unknown} value
 */
export function parseInline(value) {
  const text = String(value ?? "");
  const runs = [];
  const plain = (part) => { if (part) runs.push({ text: part }); };
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const part = match[0];
    plain(text.slice(last, match.index));
    last = match.index + part.length;
    if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) runs.push({ text: part.slice(2, -2).trim(), math: true });
    else if (part.startsWith("$")) runs.push({ text: part.slice(1, -1), math: true });
    else if (part.startsWith("**") || part.startsWith("__")) runs.push({ text: part.slice(2, -2), bold: true });
    else if (part.startsWith("*") || part.startsWith("_")) runs.push({ text: part.slice(1, -1), italic: true });
    else if (part.startsWith("~~")) runs.push({ text: part.slice(2, -2), strike: true });
    else if (part.startsWith("`")) runs.push({ text: part.slice(1, -1), code: true });
    else {
      const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) runs.push({ text: link[1], href: link[2] });
      else {
        const trail = part.match(/[.,;:!?]+$/)?.[0] || "";
        const href = trail ? part.slice(0, -trail.length) : part;
        runs.push({ text: href, href });
        plain(trail);
      }
    }
  }
  plain(text.slice(last));
  return runs;
}

/** The report as plain text: what a reader sees, without the marks. */
export function inlinePlainText(value) {
  return parseInline(value).map((run) => run.text).join("");
}

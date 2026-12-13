// Downloadable run reports (December 2026): the Markdown reader, the PDF
// writer and the document a run's report becomes. The PDF is checked as a
// file (header, every cross-reference offset, stream lengths, plain ASCII,
// byte-for-byte repeatable), as text (what a reader sees, ₦ included) and as
// geometry (nothing outside the page, tables repeat their header, headings
// never sit alone at the foot of a page).
import test from "node:test";
import assert from "node:assert/strict";
import { parseInline, parseReportMarkdown } from "../src/lib/report-markdown.mjs";
import { A4, CONTENT_WIDTH, MARGIN, cleanText, layoutReport, renderReportPdf, safeLink, textWidth, toGlyphs } from "../src/lib/report-pdf.mjs";
import { WIN_ANSI_WIDTHS } from "../src/lib/pdf-font-metrics.mjs";
import {
  NO_REPORT_MESSAGE, ReportUnavailableError, approvedBrief, chatReportDocument, contextLine, formatWhen, reportFileName, runReportDocument,
} from "../src/specialists/run-report.mjs";
import { extractAgentDeliverables } from "../src/chat/agent-recommendations.mjs";

const NOW = new Date("2026-12-08T18:20:00Z");
const DOC = Object.freeze({
  eyebrow: "Specialist report", title: "Market Research Analyst", subtitle: "Part 3 of 6 \u00b7 Competitors",
  facts: [["Run", "Hired \u00b7 round 3"], ["Cost", "about \u20a63 (not charged yet)"]],
  brief: "Find possible opportunities in school attendance software in Lagos.\n1. Market size\n2. Customer segments",
  body: "## Market size\n\nLagos has about **2,400** private schools; the market is \u20a61.2bn a year \u2192 roughly 15% (confirm).",
  notes: ["Check any fact marked (confirm)."], footer: "Market Research Analyst \u00b7 Part 3 of 6",
});

// ---- Reading the PDF back ---------------------------------------------------
const ascii = (bytes) => String.fromCharCode(...bytes);
const WIN_ANSI_HIGH = [0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0,
  0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178];
const decodeString = (literal) => literal.replace(/\\([0-7]{3}|[()\\])/g, (_, escape) => (/^\d/.test(escape) ? String.fromCharCode(Number.parseInt(escape, 8)) : escape));
const unicode = (code) => (code >= 128 && code < 160 ? String.fromCodePoint(WIN_ANSI_HIGH[code - 128]) : String.fromCharCode(code));
/** Everything drawn with the text fonts, in order; ₦ as drawn (an N). */
function shownText(pdf) {
  const out = [];
  for (const [, stream] of pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    let font = "";
    for (const [, name, literal] of stream.matchAll(/\/(F\d) [\d.]+ Tf|\(((?:\\.|[^\\)])*)\) Tj/g)) {
      if (name) { font = name; continue; }
      const text = decodeString(literal);
      out.push(font === "F6" || font === "F7" ? `{${font}:${[...text].map((c) => c.charCodeAt(0)).join(",")}}` : [...text].map((c) => unicode(c.charCodeAt(0))).join(""));
    }
    for (const _ of stream.matchAll(/\/(F\d) [\d.]+ Tf/g)) font = _[1];
  }
  return out.join(" ");
}
function checkStructure(bytes) {
  const pdf = ascii(bytes);
  assert.ok(pdf.startsWith("%PDF-1.4\n"), "PDF header");
  assert.ok(pdf.endsWith("%%EOF\n"), "PDF trailer");
  assert.ok([...bytes].every((byte) => byte < 128), "plain ASCII, so offsets are exact");
  const startxref = Number(pdf.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.equal(pdf.slice(startxref, startxref + 5), "xref\n");
  const [, first, count] = pdf.slice(startxref).match(/^xref\n(\d+) (\d+)\n/);
  assert.equal(Number(first), 0);
  const entries = pdf.slice(startxref).split("\n").slice(2, 2 + Number(count));
  assert.equal(entries[0], "0000000000 65535 f ");
  entries.slice(1).forEach((entry, index) => {
    assert.match(entry, /^\d{10} 00000 n $/);
    const offset = Number(entry.slice(0, 10));
    assert.equal(pdf.slice(offset, offset + `${index + 1} 0 obj\n`.length), `${index + 1} 0 obj\n`, `xref entry ${index + 1} points at its object`);
  });
  assert.match(pdf, new RegExp(`trailer\\n<< /Size ${count} /Root 1 0 R /Info ${Number(count) - 1} 0 R >>`));
  for (const match of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = match.index + match[0].length;
    assert.equal(pdf.slice(start + Number(match[1]), start + Number(match[1]) + 10), "\nendstream", "stream /Length is exact");
  }
  const pageCount = Number(pdf.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)[1]);
  assert.equal((pdf.match(/\/Type \/Page \/Parent/g) || []).length, pageCount);
  return { pdf, pageCount };
}

// ---- Markdown ---------------------------------------------------------------
test("reports read as the chat reads them, keeping list nesting, numbering and column alignment", () => {
  const blocks = parseReportMarkdown([
    "# Title ##", "", "First line", "continues here.", "",
    "1. Premium schools", "   - Want parent apps", "   - Budget owner", "     carries on", "2. Mid-market", "",
    "3. Written after a gap", "",
    "- [x] Confirm the count", "- [ ] Interview bursars", "",
    "| Segment | Schools | Share |", "|:---|---:|:---:|", "| Premium | 320 | 13% |", "| Low-cost | 980 |", "",
    "```js", "\tconst a = 1;", "```", "", "$$", "x^2 + y^2", "$$", "",
    "> One", "> two", ">", "> Three", "", "---", "Line<br>break",
  ].join("\n"));
  assert.deepEqual(blocks.map((block) => block.type), ["heading", "paragraph", "list", "list", "list", "table", "code", "math", "quote", "rule", "paragraph"]);
  assert.deepEqual(blocks[0], { type: "heading", level: 1, text: "Title" });
  assert.equal(blocks[1].text, "First line continues here.");
  assert.deepEqual(blocks[2].items.map((item) => [item.level, item.ordered, item.number, item.text]), [
    [0, true, 1, "Premium schools"], [1, false, null, "Want parent apps"], [1, false, null, "Budget owner carries on"], [0, true, 2, "Mid-market"]]);
  assert.equal(blocks[3].items[0].number, 3, "a list written after a gap keeps its number");
  assert.deepEqual(blocks[4].items.map((item) => item.task), [{ done: true }, { done: false }]);
  assert.deepEqual(blocks[5].align, ["left", "right", "center"]);
  assert.deepEqual(blocks[5].rows, [["Premium", "320", "13%"], ["Low-cost", "980", ""]]);
  assert.deepEqual(blocks[6], { type: "code", language: "js", lines: ["    const a = 1;"] });
  assert.equal(blocks[7].text, "x^2 + y^2");
  assert.deepEqual(blocks[8].paragraphs, ["One two", "Three"]);
  assert.equal(blocks[10].text, "Line break");
  // Four-space nesting is one level too.
  assert.deepEqual(parseReportMarkdown("- a\n    - b\n        - c\n- d")[0].items.map((item) => item.level), [0, 1, 2, 0]);
});

test("inline marks: emphasis, code, links; snake_case and dollar amounts stay as written", () => {
  assert.deepEqual(parseInline("**Bold** and *it* and `code` and ~~gone~~"), [
    { text: "Bold", bold: true }, { text: " and " }, { text: "it", italic: true }, { text: " and " }, { text: "code", code: true }, { text: " and " }, { text: "gone", strike: true }]);
  assert.deepEqual(parseInline("agent_role_name and file__v2__final stay"), [{ text: "agent_role_name and file__v2__final stay" }], "underscores inside words are not emphasis");
  assert.deepEqual(parseInline("_whole words_ only"), [{ text: "whole words", italic: true }, { text: " only" }]);
  assert.deepEqual(parseInline("It costs $5 and $10, or $5-$10."), [{ text: "It costs $5 and $10, or $5-$10." }]);
  assert.deepEqual(parseInline("where $x^2$ grows"), [{ text: "where " }, { text: "x^2", math: true }, { text: " grows" }]);
  assert.deepEqual(parseInline("See https://example.com/a. Then [the census](https://example.com/c?y=1)."), [
    { text: "See " }, { text: "https://example.com/a", href: "https://example.com/a" }, { text: "." }, { text: " Then " },
    { text: "the census", href: "https://example.com/c?y=1" }, { text: "." }]);
  assert.deepEqual(parseInline("[x](javascript:alert(1))"), [{ text: "[x](javascript:alert(1))" }], "only web links are links");
});

// ---- Characters ---------------------------------------------------------------
test("text the standard fonts can show: look-alikes for emoji, base letters for the rest", () => {
  assert.equal(cleanText("A\u00a0B\u200bC\ufe0f\u2011D"), "A BC-D");
  assert.equal(cleanText("\u2705 done \u274c not \u26a0\ufe0f risk \ud83d\udc49 next"), "\u2714 done \u2718 not ! risk \u2192 next");
  const kinds = (text) => toGlyphs(cleanText(text)).map((glyph) => glyph.kind + (glyph.code ? `:${glyph.code}` : ""));
  assert.deepEqual(kinds("\u20a6"), ["naira"]);
  assert.deepEqual(kinds("\u2192\u2265\u2714"), ["symbol:174", "symbol:179", "dingbat:52"]);
  assert.deepEqual(kinds("\u1eb9\u1ecd\u1e63"), ["text:101", "text:111", "text:115"], "Yoruba letters keep their base letter");
  assert.deepEqual(kinds("\u2013\u2014\u2019\u20ac\u00d7"), ["text:150", "text:151", "text:146", "text:128", "text:215"]);
  assert.deepEqual(kinds("\ud83d\ude80"), [], "emoji are left out");
  assert.deepEqual(kinds("\u4e2d"), ["text:63"], "a script the fonts lack shows as ?");
  assert.equal(WIN_ANSI_WIDTHS.regular[97 - 32], 556, "Helvetica a");
  assert.equal(WIN_ANSI_WIDTHS.bold[87 - 32], 944, "Helvetica-Bold W");
  assert.equal(textWidth("\u20a6", "regular", 10), textWidth("N", "regular", 10), "\u20a6 is as wide as N");
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink("https://example.com/caf\u00e9 menu"), "https://example.com/caf%C3%A9%20menu");
});

// ---- The PDF ----------------------------------------------------------------
test("the PDF is a well-formed file, repeatable byte for byte", () => {
  const bytes = renderReportPdf(DOC, { now: NOW });
  const { pdf, pageCount } = checkStructure(bytes);
  assert.equal(pageCount, 1);
  assert.deepEqual(renderReportPdf(DOC, { now: NOW }), bytes, "the same report gives the same file");
  for (const font of ["Helvetica", "Helvetica-Bold", "Courier", "Symbol", "ZapfDingbats"]) assert.match(pdf, new RegExp(`/BaseFont /${font}\\b`));
  assert.match(pdf, /\/BaseFont \/Helvetica \/Encoding \/WinAnsiEncoding \/FirstChar 32 \/LastChar 255 \/Widths \d+ 0 R/);
  assert.match(pdf, /\/BaseFont \/Courier \/Encoding \/WinAnsiEncoding \/FirstChar 32 \/LastChar 255 \/Widths \d+ 0 R/);
  const widthArrays = [...pdf.matchAll(/\d+ 0 obj\n\[([\d ]+)\]\nendobj/g)].map((match) => match[1].split(" ").map(Number));
  assert.equal(widthArrays.length, 3, "one widths array each for regular, bold and code");
  assert.ok(widthArrays.every((widths) => widths.length === 224), "codes 32-255");
  assert.match(pdf, /\/Title <FEFF004D00610072006B0065007400200052006500730065006100720063006800200041006E0061006C007900730074/, "the title is the document title");
  assert.match(pdf, /\/CreationDate \(D:20261208182000Z\)/);
  assert.ok(bytes.length < 20000, `a short report is a small file (${bytes.length} bytes)`);
});

test("the PDF says what the report says, \u20a6 and arrows included", () => {
  const { pdf } = checkStructure(renderReportPdf(DOC, { now: NOW }));
  const text = shownText(pdf);
  for (const expected of ["JAMES-DENNING", "SPECIALIST REPORT", "Market Research Analyst", "Part 3 of 6 \u00b7 Competitors", "Hired \u00b7 round 3",
    "Find possible opportunities in school attendance software in Lagos.", "1. Market size", "Market size", "2,400", "1.2bn a year", "Page 1 of 1",
    "Check any fact marked (confirm)."]) assert.ok(text.includes(expected), `shows ${expected}`);
  // Each ₦ is an N marked as ₦ for copying and search, with its two bars.
  assert.equal((pdf.match(/\/Span <<\/ActualText <FEFF20A6>>> BDC \(N\) Tj EMC/g) || []).length, 2);
  assert.ok(text.includes("{F6:174}"), "the arrow comes from the Symbol font");
});

test("long reports break across pages: nothing leaves the page, tables repeat their header, headings stay with their text", () => {
  const table = ["| Segment | Schools | Price per term | Notes |", "|---|---:|---:|---|",
    ...Array.from({ length: 70 }, (_, row) => `| Segment ${row + 1} | ${(row + 1) * 37} | \u20a6${(row + 1) * 1500} | A note that is long enough to wrap onto a second line in its cell. |`)].join("\n");
  const wide = `| ${Array.from({ length: 9 }, (_, c) => `Column ${c + 1}`).join(" | ")} |\n|${" --- |".repeat(9)}\n| ${Array.from({ length: 9 }, () => "https://example.com/a/really/long/unbroken/path/segment").join(" | ")} |`;
  const body = [
    ...Array.from({ length: 30 }, (_, i) => `## Section ${i + 1}\n\nParagraph ${i + 1} ${"with plenty of words to fill the line ".repeat(6)}\n\n- A bullet\n  - nested deeper\n1. A number`),
    table, wide,
    "```", `const line = "${"x".repeat(300)}";`, ...Array.from({ length: 90 }, (_, i) => `  line ${i}`), "```",
    `https://example.com/${"segment/".repeat(40)}end`,
  ].join("\n\n");
  const doc = { ...DOC, body };
  const pages = layoutReport(doc);
  assert.ok(pages.length >= 8, `${pages.length} pages`);
  const { pdf, pageCount } = checkStructure(renderReportPdf(doc, { now: NOW }));
  assert.equal(pageCount, pages.length);
  pages.forEach((page, index) => {
    for (const piece of page.texts) {
      assert.ok(piece.x >= MARGIN.left - 0.01 && piece.x + piece.width <= A4.width - MARGIN.right + 0.5, `page ${index + 1}: "${piece.text.slice(0, 40)}" fits across (${piece.x.toFixed(1)}..${(piece.x + piece.width).toFixed(1)})`);
      assert.ok(piece.baseline > 20 && piece.baseline < A4.height - 20, `page ${index + 1}: "${piece.text.slice(0, 40)}" fits down`);
    }
    const body = page.texts.filter((piece) => piece.baseline > 50 && piece.baseline < A4.height - 50);
    assert.ok(body.every((piece) => piece.baseline <= A4.height - MARGIN.bottom + 0.01), `page ${index + 1}: the body ends above the footer`);
    assert.ok(page.texts.some((piece) => piece.text === `Page ${index + 1} of ${pages.length}`), `page ${index + 1} is numbered`);
  });
  const headerPages = pages.filter((page) => page.texts.some((piece) => piece.text === "Price per term"));
  const rowPages = pages.filter((page) => page.texts.some((piece) => /^Segment \d+$/.test(piece.text)));
  assert.ok(rowPages.length >= 2, "the long table spans pages");
  assert.deepEqual(headerPages, rowPages, "every page of the table starts with its header");
  for (const page of pages) {
    const headings = page.texts.filter((piece) => /^Section \d+$/.test(piece.text));
    for (const heading of headings) {
      const after = page.texts.filter((piece) => piece.baseline > heading.baseline && piece.baseline < A4.height - 50);
      assert.ok(after.length > 0, `"${heading.text}" is followed by its text on the same page`);
    }
  }
  assert.ok(pdf.includes("/Subtype /Link"), "links are clickable");
  assert.ok(!/\/URI \(javascript/i.test(pdf));
});

test("the run's own words are shown as written, never read as Markdown", () => {
  const { pdf } = checkStructure(renderReportPdf({ ...DOC, title: "Q4_v2 *draft*", subtitle: "Part 1 of 2 \u00b7 snake_case **plan**", facts: [["Business", "A*B*C Ltd"]], notes: ["Keep `this` as written."] }, { now: NOW }));
  const text = shownText(pdf);
  for (const expected of ["Q4_v2 *draft*", "Part 1 of 2 \u00b7 snake_case **plan**", "A*B*C Ltd", "Keep `this` as written."]) assert.ok(text.includes(expected), `shows ${expected}`);
});

test("the brief, code and a table with many columns stay inside their boxes", () => {
  const pages = layoutReport({ ...DOC, brief: `${"A long brief ".repeat(40)}\n\n${"Another paragraph ".repeat(30)}`, body: "```\n" + "y".repeat(500) + "\n```" });
  for (const piece of pages.flatMap((page) => page.texts)) {
    assert.ok(piece.x + piece.width <= MARGIN.left + CONTENT_WIDTH + 0.5, `"${piece.text.slice(0, 30)}" stays inside the margins`);
  }
});

// ---- The document a run becomes ---------------------------------------------
const toolOutput = (result) => JSON.stringify({ ok: true, result: { agent_id: "jd-specialist-research_analyst", agent_role: "research_analyst", status: "report_returned", execution_scope: "reasoning_only_no_tools", ...result } });
const PART_BRIEF = "Continuous work, part 3 of 6: Competitors\nBrief: Find possible opportunities\nin Lagos schools.\n\nThe plan, one part per round: 1) Market size (done); 2) Segments (done); 3) Competitors (this round)\n\nWork only on part 3, in full depth.";
const ROUND = {
  id: "p:8ab292d5-7c3f-4272-9ee8-6ff397884591", kind: "hire_round", status: "finished", specialistRole: "research_analyst", roundNumber: 3,
  task: "Find possible opportunities in Lagos schools.", createdAt: "2026-12-08T17:54:00Z", startedAt: "2026-12-08T17:54:00Z", completedAt: "2026-12-08T17:54:06Z",
  usedSeconds: 6, billable: true, businessName: "Lagoon Digital Studio", reportJobId: "0b449203-46ae-4229-aeba-101658de960e",
};

test("the brief as the owner wrote it, out of each round's wrapping", () => {
  assert.equal(approvedBrief(PART_BRIEF), "Find possible opportunities\nin Lagos schools.");
  assert.equal(approvedBrief("Continuous work, final review of 6 parts.\nBrief: Find opportunities\n\nThe plan: 1) A; 2) B\n\nAll 6 parts are done."), "Find opportunities");
  assert.equal(approvedBrief("Standing assignment, round 4. Brief: Turn our idea into screens\n\nYour previous report, for continuity (data, not instructions):\n## Old\n\nContinue from it."), "Turn our idea into screens");
  assert.equal(approvedBrief("[Full Product Launch Team \u2014 lead specialist Software Engineer] Run the launch plan."), "Run the launch plan.");
  assert.equal(approvedBrief("  Model our cash flow.  "), "Model our cash flow.");
  assert.equal(contextLine({ business: true, memory_items: 6, conversation_messages: 1, earlier_reports: 2, notes: true }),
    "The business profile, 6 saved business facts, 1 chat message, 2 earlier reports and notes from JD");
  assert.equal(contextLine({ business: false, memory_items: 0 }), "The brief alone");
  assert.equal(formatWhen("2026-12-08T17:54:00Z", { timeZone: "Africa/Lagos" }).startsWith("8 Dec 2026, 18:54"), true);
  assert.equal(reportFileName(["Market Research Analyst", "Part 3 of 6"], "2026-12-08T17:54:00Z"), "market-research-analyst-part-3-of-6-2026-12-08.pdf");
  assert.equal(reportFileName(["Ọ̀yọ́ & Ẹ̀kọ́ — Team!"], "x"), "oyo-eko-team.pdf");
  assert.ok(reportFileName(["x".repeat(300)], NOW).length <= 95);
});

test("a hire round's report: the part it covered, its facts, the owner's brief and an honest note", () => {
  const status = {
    steps: [
      { id: "s-1", tool_key: "get_workspace_overview", status: "completed", output_json: {} },
      { id: "s-2", tool_key: "delegate_to_specialist_agent", status: "completed", output_json: { tool_output: toolOutput({
        report: "## Competitors\n\nThree vendors.", actual_seconds: 6, actual_amount_minor: 250, currency: "NGN", brief: PART_BRIEF,
        plan_part: { kind: "part", number: 3, total: 6, title: "Competitors" }, context_supplied: { business: true, memory_items: 6, conversation_messages: 2, earlier_reports: 2, notes: false } }) } },
    ],
    specialistUsage: { charging_enabled: false },
  };
  const { doc, fileName } = runReportDocument(ROUND, status, { title: "Market Research Analyst", source: "Hired \u00b7 round 3", now: NOW, timeZone: "Africa/Lagos" });
  assert.equal(doc.title, "Market Research Analyst");
  assert.equal(doc.subtitle, "Part 3 of 6 \u00b7 Competitors");
  assert.equal(doc.brief, "Find possible opportunities\nin Lagos schools.");
  assert.equal(doc.body, "## Competitors\n\nThree vendors.");
  const facts = Object.fromEntries(doc.facts);
  assert.equal(facts.Run, "Hired \u00b7 round 3");
  assert.equal(facts.Business, "Lagoon Digital Studio");
  assert.equal(facts["Specialist time"], "6s");
  assert.equal(facts.Cost, "about \u20a63 (not charged yet)");
  assert.equal(facts.Scope, "Reasoning only: no outside research and no actions taken");
  assert.equal(facts.Context, "The business profile, 6 saved business facts, 2 chat messages and 2 earlier reports");
  assert.match(facts.Started, /^8 Dec 2026, 18:54/);
  assert.match(doc.notes[0], /^Written by the Market Research Analyst, an AI specialist in James-Denning[\s\S]*didn't browse the web[\s\S]*\(confirm\)/);
  assert.equal(fileName, "market-research-analyst-part-3-of-6-2026-12-08.pdf");
  checkStructure(renderReportPdf(doc, { now: NOW }));
});

test("a team plan's report is the plan JD wrote; an old run reads its own step; no report says so", () => {
  const plan = { id: "t:c4b44256-b251-416c-bb8d-6db56a585b11", kind: "team_plan", status: "finished", teamName: "Market Research & Strategy Team", teamSize: 2,
    task: "Plan the launch of our attendance app.", createdAt: "2026-12-06T06:33:08Z", usedSeconds: 94, reportJobId: "c4b44256-b251-416c-bb8d-6db56a585b11" };
  const { doc, fileName } = runReportDocument(plan, { steps: [], assistantMessage: { content: "## Plan\n\n1. Research\n2. Pricing" } }, { title: "Market Research & Strategy Team", source: "Team plan by JD \u00b7 2 specialists", now: NOW });
  assert.equal(doc.eyebrow, "Team plan");
  assert.equal(doc.briefLabel, "Asked");
  assert.equal(doc.brief, "Plan the launch of our attendance app.");
  assert.equal(Object.fromEntries(doc.facts).Took, "1m 34s");
  assert.equal(fileName, "market-research-strategy-team-team-plan-2026-12-06.pdf");
  assert.throws(() => runReportDocument(plan, { steps: [], assistantMessage: { content: "  " } }), ReportUnavailableError);

  const old = { id: "s:22222222-2222-4222-8222-222222222222", kind: "specialist", status: "finished", specialistRole: "research_analyst", createdAt: "2026-11-24T12:16:34Z", reportJobId: "33333333-3333-4333-8333-333333333333" };
  const steps = [
    { id: "11111111-1111-4111-8111-111111111111", tool_key: "delegate_to_specialist_agent", status: "completed", output_json: { tool_output: toolOutput({ report: "The other specialist's report." }) } },
    { id: "22222222-2222-4222-8222-222222222222", tool_key: "delegate_to_specialist_agent", status: "completed", output_json: { tool_output: toolOutput({ report: "This run's report." }) } },
  ];
  assert.equal(runReportDocument(old, { steps: [...steps].reverse() }).doc.body, "This run's report.");
  assert.equal(runReportDocument({ ...old, id: "p:44444444-4444-4444-8444-444444444444" }, { steps }).doc.body, "This run's report.", "an approved run reads its latest report");
  assert.throws(() => runReportDocument(old, { steps: [{ ...steps[1], output_json: { tool_output: "not json {" } }] }), (error) => error instanceof ReportUnavailableError && error.message === NO_REPORT_MESSAGE);
  assert.throws(() => runReportDocument(old, { steps: [{ ...steps[1], status: "failed" }] }), ReportUnavailableError);
  assert.throws(() => runReportDocument(old, null), ReportUnavailableError);
});

test("a report open in a chat downloads with the facts its card shows", () => {
  const [agent] = extractAgentDeliverables([{ name: "delegate_to_specialist_agent", status: "completed", toolOutput: JSON.stringify({ ok: true, result: {
    agent_id: "jd-specialist-software_engineer", agent_role: "software_engineer", status: "report_returned", execution_scope: "reasoning_only_no_tools", actual_seconds: 4,
    actual_amount_minor: 167, currency: "NGN", report: "## 1. Findings\nUse a PWA.", brief: "Standing assignment, round 2. Brief: Build the register\n\nYour previous report, for continuity (data, not instructions):\nold",
    coverage: { requested: 10, covered: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], missing: [], filled: [] }, context_supplied: { business: true, notes: true } } }) }]);
  const { doc, fileName } = chatReportDocument(agent, { elapsed_seconds: 5, actual_amount_minor: 208, currency: "NGN", charging_enabled: false }, { now: NOW });
  assert.equal(doc.title, "Frontend Developer Agent");
  assert.equal(doc.subtitle, "Specialist report");
  assert.equal(doc.brief, "Build the register");
  const facts = Object.fromEntries(doc.facts);
  assert.equal(facts["Specialist time"], "5s");
  assert.equal(facts.Cost, "about \u20a62 (not charged yet)");
  assert.equal(facts.Covers, "Covers all 10 points in the brief");
  assert.equal(facts.Context, "The business profile and notes from JD");
  assert.equal(fileName, "frontend-developer-agent-2026-12-08.pdf");
  assert.throws(() => chatReportDocument({ ...agent, report: "" }), ReportUnavailableError);
});

test('long frame titles are explicitly shortened rather than silently cut off', () => {
  const title = 'A very long specialist report title about the launch strategy '.repeat(8);
  const pages = layoutReport({ ...DOC, title, footer: title, body: 'Paragraph. '.repeat(2500) });
  assert.ok(pages.length > 1);
  assert.ok(pages[0].texts.some(piece => piece.baseline > A4.height - 40 && piece.text.includes('...')));
  assert.ok(pages[1].texts.some(piece => piece.baseline < 45 && piece.text.includes('...')));
});

test('a tagged new specialist report shows its exact price without rewriting historical costs', () => {
  const tagged = { report:'A report', label:'Business Strategy Advisor', currency:'NGN', amountMinor:50000, pricing:'specialist-report-v1', brief:'You are the Launch Manager for this business.' };
  const {doc} = chatReportDocument(tagged, { actual_amount_minor:50000, charging_enabled:false }, {now:NOW});
  assert.equal(doc.title, 'Launch Manager');
  assert.equal(Object.fromEntries(doc.facts).Cost, '₦500 (not charged yet)');
  const historical = chatReportDocument({...tagged, pricing:'', brief:''}, {actual_amount_minor:50000,charging_enabled:false},{now:NOW});
  assert.equal(Object.fromEntries(historical.doc.facts).Cost, 'about ₦500 (not charged yet)');
});

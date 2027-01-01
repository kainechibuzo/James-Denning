// A report as a PDF, written without any library or embedded font: A4 pages
// set in the PDF standard fonts (Helvetica, Courier, with Symbol and
// ZapfDingbats for arrows, maths and ticks) from their published metrics, so
// a ten-page report is a few dozen kilobytes and opens anywhere.
//
// The standard fonts have no naira sign, so ₦ is drawn: an N with two bars,
// marked so that copying or searching the PDF still reads "₦". Letters the
// fonts lack keep their base letter (ẹ reads e); emoji are left out.
//
// renderReportPdf(document) returns the file's bytes; layoutReport(document)
// returns the laid-out pages, for checking. Pure functions; no DOM.
import { COURIER_WIDTH, DINGBAT_GLYPHS, SYMBOL_GLYPHS, WIN_ANSI_WIDTHS } from "./pdf-font-metrics.mjs";
import { parseInline, parseReportMarkdown } from "./report-markdown.mjs";

export const A4 = Object.freeze({ width: 595.28, height: 841.89 });
export const MARGIN = Object.freeze({ left: 56.69, right: 56.69, top: 64, bottom: 66 });
export const CONTENT_WIDTH = A4.width - MARGIN.left - MARGIN.right;
const BOTTOM = A4.height - MARGIN.bottom;

const COLORS = Object.freeze({
  ink: [0.133, 0.145, 0.169], // #22252B
  heading: [0.106, 0.118, 0.141], // #1B1E24
  navy: [0.118, 0.165, 0.322], // #1E2A52
  muted: [0.353, 0.365, 0.392], // #5A5D64: 6.6:1 on white
  link: [0.11, 0.29, 0.6], // #1C4A99
  rule: [0.784, 0.8, 0.839], // #C8CCD6
  tint: [0.953, 0.957, 0.969], // #F3F4F7
  header: [0.925, 0.933, 0.957], // #ECEEF4
  brass: [0.604, 0.482, 0.247], // #9A7B3F, bars only (never text)
});

const FONTS = Object.freeze({
  regular: { name: "F1", base: "Helvetica", widths: WIN_ANSI_WIDTHS.regular, cap: 718, encoded: true },
  bold: { name: "F2", base: "Helvetica-Bold", widths: WIN_ANSI_WIDTHS.bold, cap: 718, encoded: true },
  italic: { name: "F3", base: "Helvetica-Oblique", widths: WIN_ANSI_WIDTHS.regular, cap: 718, encoded: true },
  boldItalic: { name: "F4", base: "Helvetica-BoldOblique", widths: WIN_ANSI_WIDTHS.bold, cap: 718, encoded: true },
  code: { name: "F5", base: "Courier", widths: null, cap: 562, encoded: true },
  symbol: { name: "F6", base: "Symbol", widths: null, cap: 673, encoded: false },
  dingbats: { name: "F7", base: "ZapfDingbats", widths: null, cap: 692, encoded: false },
});
const DINGBAT_SCALE = 0.82;

// WinAnsiEncoding: ASCII, Latin-1, and the typographic marks at 128-159.
const WIN_ANSI = new Map();
for (let code = 32; code < 127; code += 1) WIN_ANSI.set(String.fromCharCode(code), code);
[0x20ac, null, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, null, 0x017d, null,
  null, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, null, 0x017e, 0x0178]
  .forEach((point, offset) => { if (point !== null) WIN_ANSI.set(String.fromCodePoint(point), 128 + offset); });
for (let code = 160; code < 256; code += 1) if (code !== 173) WIN_ANSI.set(String.fromCharCode(code), code);

// Look-alikes for characters the fonts lack, mostly the emoji and arrows
// that AI writing uses as bullets and ticks.
const LOOK_ALIKES = new Map(Object.entries({
  "\u2010": "-", "\u2011": "-", "\u2012": "\u2013", "\u2015": "\u2014", "\u2043": "-", "\u2027": "\u00b7", "\u2219": "\u00b7",
  "\u2705": "\u2714", "\u2611": "\u2714", "\u2612": "\u2718", "\u274c": "\u2718", "\u274e": "\u2718", "\u2716": "\u2718", "\u2715": "\u2717",
  "\u2610": "[ ]", "\u26a0": "!", "\u2757": "!", "\u2755": "!", "\u2753": "?", "\u2754": "?", "\u2b50": "\u2605", "\u2606": "\u2605",
  "\u27a1": "\u2192", "\u2b05": "\u2190", "\u2b06": "\u2191", "\u2b07": "\u2193", "\u279c": "\u2192", "\u2799": "\u2192", "\u27a4": "\u2192",
  "\u2b95": "\u2192", "\u{1f449}": "\u2192", "\u{1f448}": "\u2190", "\u25aa": "\u2022", "\u25ab": "\u2022", "\u25e6": "\u2022", "\u2023": "\u2022",
  "\u25cb": "\u2022", "\u{1f539}": "\u2022", "\u{1f538}": "\u2022", "\u{1f537}": "\u2022", "\u{1f536}": "\u2022",
}));
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff\ufe0e\ufe0f]/g;
const WIDE_SPACES = /[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g;

/** Text the fonts can show: look-alikes in, invisible marks out. */
export function cleanText(value) {
  return String(value ?? "").replace(INVISIBLE, "").replace(WIDE_SPACES, " ").replace(/[^\u0000-\u00ff]/gu, (char) => LOOK_ALIKES.get(char) ?? char);
}

/** Each character as a glyph: { kind: "text" | "symbol" | "dingbat" | "naira", code?, width? }. */
export function toGlyphs(text) {
  const glyphs = [];
  for (const char of String(text)) {
    if (char === "\u20a6") { glyphs.push({ kind: "naira" }); continue; }
    const code = WIN_ANSI.get(char);
    if (code !== undefined) { glyphs.push({ kind: "text", code }); continue; }
    const symbol = SYMBOL_GLYPHS[char];
    if (symbol) { glyphs.push({ kind: "symbol", code: symbol[0], width: symbol[1] }); continue; }
    const dingbat = DINGBAT_GLYPHS[char];
    if (dingbat) { glyphs.push({ kind: "dingbat", code: dingbat[0], width: dingbat[1] * DINGBAT_SCALE }); continue; }
    // Accented letters outside WinAnsi (ẹ, ọ, ṣ, ǹ) keep their base letter.
    const folded = char.normalize("NFKD").replace(/\p{M}/gu, "");
    if (folded && folded !== char && [...folded].every((part) => WIN_ANSI.has(part))) {
      for (const part of folded) glyphs.push({ kind: "text", code: WIN_ANSI.get(part) });
      continue;
    }
    if (/[\p{Extended_Pictographic}\p{M}\p{Cf}\p{Cc}]/u.test(char)) continue;
    glyphs.push({ kind: "text", code: 63 });
  }
  return glyphs;
}

const glyphUnits = (glyph, font) => {
  if (glyph.kind === "text") return font.widths ? font.widths[glyph.code - 32] : COURIER_WIDTH;
  if (glyph.kind === "naira") return font.widths ? font.widths[78 - 32] : COURIER_WIDTH;
  return glyph.width;
};
const widthOf = (glyphs, font, size) => glyphs.reduce((sum, glyph) => sum + glyphUnits(glyph, font), 0) * size / 1000;

/** The width of text in points, for one of the text fonts. */
export function textWidth(text, fontKey = "regular", size = 10) {
  return widthOf(toGlyphs(cleanText(text)), FONTS[fontKey], size);
}

const num = (value) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};
const rgb = (color) => color.map(num).join(" ");
const pdfString = (codes) => `(${codes.map((code) => {
  if (code === 40 || code === 41 || code === 92) return `\\${String.fromCharCode(code)}`;
  if (code < 32 || code > 126) return `\\${code.toString(8).padStart(3, "0")}`;
  return String.fromCharCode(code);
}).join("")})`;
const hex4 = (value) => value.toString(16).toUpperCase().padStart(4, "0");
const utf16 = (text) => `<FEFF${[...String(text)].map((char) => {
  const point = char.codePointAt(0);
  if (point <= 0xffff) return hex4(point);
  const value = point - 0x10000;
  return hex4(0xd800 + (value >> 10)) + hex4(0xdc00 + (value & 0x3ff));
}).join("")}>`;
const pdfDate = (date) => {
  const at = Number.isNaN(date?.getTime?.()) ? new Date(0) : date;
  const two = (value) => String(value).padStart(2, "0");
  return `D:${at.getUTCFullYear()}${two(at.getUTCMonth() + 1)}${two(at.getUTCDate())}${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}Z`;
};
/** Only http(s) links, written in plain ASCII. */
export function safeLink(href) {
  try {
    const url = new URL(String(href || ""));
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href.replace(/[^\x21-\x7e]/g, (char) => encodeURIComponent(char));
  } catch {
    return null;
  }
}

// Text styles: size and leading in points.
const BODY = Object.freeze({ size: 10.5, leading: 15.4, color: COLORS.ink });
const HEADINGS = Object.freeze([
  { size: 15, leading: 19.5, color: COLORS.navy, before: 15, after: 5 },
  { size: 12.5, leading: 17, color: COLORS.heading, before: 12, after: 4 },
  { size: 11, leading: 15.4, color: COLORS.heading, before: 10, after: 3 },
]);
const TABLE = Object.freeze({ size: 9, leading: 12.4, padX: 5, padY: 3.8, color: COLORS.ink });
const CODE = Object.freeze({ size: 8.6, leading: 11.8, pad: 8, color: COLORS.ink });
const LIST_INDENT = 16;
const MARKER_WIDTH = 20;

const fontKeyOf = (style) => (style.code ? "code" : style.bold && style.italic ? "boldItalic" : style.bold ? "bold" : style.italic ? "italic" : "regular");

/**
 * Inline runs as words and spaces, each word made of styled pieces (a word
 * can change style part-way: "**bold**ed").
 */
function atomize(runs, base) {
  const atoms = [];
  let word = null;
  const end = () => { if (word) atoms.push(word); word = null; };
  for (const run of runs) {
    const style = {
      bold: Boolean(base.bold || run.bold), italic: Boolean(base.italic || run.italic), code: Boolean(run.code || run.math),
      strike: Boolean(run.strike), href: run.href ? safeLink(run.href) : null,
      color: run.href && safeLink(run.href) ? COLORS.link : base.color,
    };
    const font = FONTS[fontKeyOf(style)];
    const size = style.code ? base.size * 0.92 : base.size;
    for (const piece of cleanText(run.text).replace(/\s/g, " ").split(/( +)/)) {
      if (!piece) continue;
      if (piece[0] === " ") {
        end();
        atoms.push({ type: "space", piece: { glyphs: [{ kind: "text", code: 32 }], font, size, style, width: widthOf([{ kind: "text", code: 32 }], font, size) } });
        continue;
      }
      const glyphs = toGlyphs(piece);
      if (!glyphs.length) continue;
      if (!word) word = { type: "word", pieces: [], width: 0 };
      const width = widthOf(glyphs, font, size);
      word.pieces.push({ glyphs, font, size, style, width });
      word.width += width;
    }
  }
  end();
  return atoms;
}

// Break points inside an over-long word (a link or a file path).
const SOFT_BREAK = new Set([47, 45, 95, 46, 63, 38, 61, 44]);

/** Lines of placed pieces ({ ...piece, x }) no wider than `width`. */
function wrap(atoms, width) {
  const lines = [];
  let line = { pieces: [], width: 0 };
  let space = null;
  const finish = () => { lines.push(line); line = { pieces: [], width: 0 }; space = null; };
  const place = (piece) => { line.pieces.push({ ...piece, x: line.width }); line.width += piece.width; };
  for (const atom of atoms) {
    if (atom.type === "space") { if (line.pieces.length) space = atom.piece; continue; }
    const gap = space ? space.width : 0;
    if (line.pieces.length && line.width + gap + atom.width > width + 0.01) finish();
    else if (space) place(space);
    space = null;
    if (atom.width <= width + 0.01) { for (const piece of atom.pieces) place(piece); continue; }
    for (const piece of atom.pieces) {
      let rest = piece.glyphs;
      while (rest.length) {
        const room = width - line.width;
        let count = 0;
        let used = 0;
        while (count < rest.length) {
          const next = glyphUnits(rest[count], piece.font) * piece.size / 1000;
          if (used + next > room + 0.01) break;
          used += next;
          count += 1;
        }
        if (count === 0) {
          if (line.pieces.length) { finish(); continue; }
          count = 1;
        } else if (count < rest.length) {
          let soft = count;
          while (soft > 1 && !(rest[soft - 1].kind === "text" && SOFT_BREAK.has(rest[soft - 1].code))) soft -= 1;
          if (soft > Math.max(1, count * 0.4)) count = soft;
        }
        const part = rest.slice(0, count);
        place({ ...piece, glyphs: part, width: widthOf(part, piece.font, piece.size) });
        rest = rest.slice(count);
        if (rest.length) finish();
      }
    }
  }
  if (line.pieces.length || !lines.length) lines.push(line);
  return lines;
}

/** Plain text of a laid-out line (for checks and the outline of a page). */
const lineText = (pieces) => pieces.map((piece) => piece.glyphs.map((glyph) => (glyph.kind === "naira" ? "\u20a6" : glyph.kind === "text" ? String.fromCharCode(glyph.code) : "\u25a1")).join("")).join("");

class Pages {
  constructor() {
    this.pages = [];
    this.addPage();
  }

  addPage() {
    this.page = { ops: [], links: [], texts: [] };
    this.pages.push(this.page);
    this.y = MARGIN.top;
  }

  get atTop() { return this.y <= MARGIN.top + 0.01; }

  /** Start a new page unless `height` still fits on this one. */
  ensure(height) {
    if (this.y + height > BOTTOM + 0.01 && !this.atTop) this.addPage();
  }

  gap(points) { if (!this.atTop) this.y += points; }

  fillRect(x, top, width, height, color, page = this.page) {
    page.ops.push(`${rgb(color)} rg ${num(x)} ${num(A4.height - top - height)} ${num(width)} ${num(height)} re f`);
  }

  line(x1, top1, x2, top2, color, thickness = 0.5, page = this.page) {
    page.ops.push(`${rgb(color)} RG ${num(thickness)} w ${num(x1)} ${num(A4.height - top1)} m ${num(x2)} ${num(A4.height - top2)} l S`);
  }

  /** Draw one laid-out line with its baseline `baseline` points from the top. */
  drawLine(line, x, baseline, { align = "left", width = 0, spacing = 0 } = {}) {
    const offset = align === "right" ? width - line.width : align === "center" ? (width - line.width) / 2 : 0;
    const y = A4.height - baseline;
    const text = ["BT"];
    // Naira bars, link underlines and strike lines, filled in their text's colour.
    const decorations = [];
    if (spacing) text.push(`${num(spacing)} Tc`);
    // Neighbouring pieces in the same style are written as one string.
    const merged = [];
    for (const piece of line.pieces) {
      const last = merged[merged.length - 1];
      if (last && last.font === piece.font && last.size === piece.size && last.style.color === piece.style.color && last.style.href === piece.style.href
        && last.style.strike === piece.style.strike && Math.abs(last.x + last.width - piece.x) < 0.01) {
        last.glyphs = [...last.glyphs, ...piece.glyphs];
        last.width += piece.width;
      } else merged.push({ ...piece, glyphs: [...piece.glyphs] });
    }
    for (const piece of merged) {
      const start = x + offset + piece.x;
      let cursor = start;
      const rects = [];
      const runs = [];
      for (const glyph of piece.glyphs) {
        const last = runs[runs.length - 1];
        if (last && last.kind === glyph.kind && glyph.kind !== "naira") last.glyphs.push(glyph);
        else runs.push({ kind: glyph.kind, glyphs: [glyph] });
      }
      text.push(`${rgb(piece.style.color)} rg`);
      for (const run of runs) {
        const font = run.kind === "symbol" ? FONTS.symbol : run.kind === "dingbat" ? FONTS.dingbats : piece.font;
        const size = run.kind === "dingbat" ? piece.size * DINGBAT_SCALE : piece.size;
        const advance = widthOf(run.glyphs, piece.font, piece.size);
        text.push(`/${font.name} ${num(size)} Tf 1 0 0 1 ${num(cursor)} ${num(y)} Tm`);
        if (run.kind === "naira") {
          // An N with two bars; copying or searching the PDF reads it as ₦.
          text.push(`/Span <</ActualText <FEFF20A6>>> BDC ${pdfString([78])} Tj EMC`);
          const cap = piece.font.cap * piece.size / 1000;
          const thick = piece.size * (piece.font === FONTS.bold || piece.font === FONTS.boldItalic ? 0.072 : 0.052);
          for (const level of [0.36, 0.6]) rects.push([cursor + advance * 0.04, y + cap * level - thick / 2, advance * 0.92, thick]);
        } else {
          text.push(`${pdfString(run.glyphs.map((glyph) => glyph.code))} Tj`);
        }
        cursor += advance + spacing * run.glyphs.length;
      }
      const drawn = cursor - start;
      if (piece.style.href) {
        rects.push([start, y - piece.size * 0.16, drawn, Math.max(0.5, piece.size * 0.05)]);
        const rect = [start, y - piece.size * 0.24, start + drawn, y + piece.size * 0.8];
        const previous = this.page.links[this.page.links.length - 1];
        if (previous && previous.href === piece.style.href && Math.abs(previous.rect[1] - rect[1]) < 0.01 && Math.abs(previous.rect[2] - rect[0]) < 4) previous.rect[2] = rect[2];
        else this.page.links.push({ href: piece.style.href, rect });
      }
      if (piece.style.strike) rects.push([start, y + piece.size * 0.28, drawn, Math.max(0.5, piece.size * 0.055)]);
      if (rects.length) decorations.push(`${rgb(piece.style.color)} rg ${rects.map((r) => `${r.map(num).join(" ")} re`).join(" ")} f`);
      this.page.texts.push({ text: lineText([piece]), x: start, baseline, width: drawn, size: piece.size, font: piece.font.base });
    }
    if (spacing) text.push("0 Tc");
    text.push("ET");
    this.page.ops.push(text.join(" "), ...decorations);
  }

  /** Wrapped text, line by line, breaking across pages. */
  paragraph(runs, style, { indent = 0, width = CONTENT_WIDTH - indent, align = "left" } = {}) {
    const lines = wrap(atomize(runs, style), width);
    for (const line of lines) {
      this.ensure(style.leading);
      this.drawLine(line, MARGIN.left + indent, this.y + baselineOffset(style), { align, width });
      this.y += style.leading;
    }
    return lines.length;
  }
}

const baselineOffset = (style) => style.leading / 2 + style.size * 0.35;

function renderHeading(pages, block, next) {
  const style = HEADINGS[block.level <= 2 ? 0 : block.level <= 4 ? 1 : 2];
  const runs = parseInline(block.text).map((run) => ({ ...run, bold: true }));
  const lines = wrap(atomize(runs, { ...style, bold: true }), CONTENT_WIDTH);
  pages.gap(style.before);
  // A heading never sits alone at the foot of a page.
  const following = next ? BODY.leading * 2 : 0;
  pages.ensure(lines.length * style.leading + following);
  for (const line of lines) {
    pages.drawLine(line, MARGIN.left, pages.y + baselineOffset(style));
    pages.y += style.leading;
  }
  pages.y += style.after;
}

function listMarkers(items) {
  const counters = [];
  return items.map((item) => {
    counters.length = item.level + 1;
    if (item.task) return { task: item.task };
    if (!item.ordered) { counters[item.level] = null; return { bullet: ["\u2022", "\u2013", "\u00b7", "\u00b7"][item.level] }; }
    const number = counters[item.level] ?? item.number ?? 1;
    counters[item.level] = number + 1;
    return { number: `${number}.` };
  });
}

function renderList(pages, block) {
  const markers = listMarkers(block.items);
  block.items.forEach((item, index) => {
    const x = MARGIN.left + item.level * LIST_INDENT;
    const textX = x + MARKER_WIDTH;
    const lines = wrap(atomize(parseInline(item.text), BODY), MARGIN.left + CONTENT_WIDTH - textX);
    lines.forEach((line, lineIndex) => {
      pages.ensure(BODY.leading);
      const baseline = pages.y + baselineOffset(BODY);
      if (lineIndex === 0) {
        const marker = markers[index];
        if (marker.task) {
          const size = 7.4;
          const top = baseline - BODY.size * 0.36 - size / 2 - 0.4;
          pages.page.ops.push(`${rgb(COLORS.muted)} RG 0.8 w ${num(x + 1)} ${num(A4.height - top - size)} ${num(size)} ${num(size)} re S`);
          if (marker.task.done) {
            const left = x + 1, bottom = A4.height - top - size;
            pages.page.ops.push(`${rgb(COLORS.navy)} RG 1.3 w 1 J 1 j ${num(left + 1.5)} ${num(bottom + 3.8)} m ${num(left + 3.1)} ${num(bottom + 2)} l ${num(left + 6.1)} ${num(bottom + 5.9)} l S 0 J 0 j`);
          }
        } else {
          const label = marker.number || marker.bullet;
          const style = marker.number ? { ...BODY, color: COLORS.ink } : { ...BODY, color: COLORS.muted };
          const markerLine = wrap(atomize([{ text: label }], style), MARKER_WIDTH)[0];
          pages.drawLine(markerLine, x, baseline, marker.number ? { align: "right", width: MARKER_WIDTH - 5 } : { align: "left", width: MARKER_WIDTH });
        }
      }
      pages.drawLine(line, textX, baseline);
      pages.y += BODY.leading;
    });
    pages.y += 2.6;
  });
}

/** Lines in a tinted box (code, maths, the brief): the box breaks with the page. */
function renderBoxed(pages, lines, { style, pad, fill, bar = null, barWidth = 2.5, indent = 0 }) {
  let index = 0;
  while (index < lines.length) {
    pages.ensure(pad * 2 + style.leading);
    const top = pages.y;
    const fits = Math.max(1, Math.floor((BOTTOM - top - pad * 2 + 0.01) / style.leading));
    const count = Math.min(lines.length - index, fits);
    const height = pad * 2 + count * style.leading;
    if (fill) pages.fillRect(MARGIN.left, top, CONTENT_WIDTH, height, fill);
    if (bar) pages.fillRect(MARGIN.left, top, barWidth, height, bar);
    for (let k = 0; k < count; k += 1) {
      pages.drawLine(lines[index + k], MARGIN.left + pad + indent, top + pad + k * style.leading + baselineOffset(style));
    }
    pages.y = top + height;
    index += count;
    if (index < lines.length) pages.addPage();
  }
}

function codeLines(texts, style) {
  const font = FONTS.code;
  const room = CONTENT_WIDTH - CODE.pad * 2;
  const lines = [];
  for (const raw of texts.length ? texts : [""]) {
    const glyphs = toGlyphs(cleanText(raw).replace(/\t/g, "    "));
    if (!glyphs.length) { lines.push({ pieces: [], width: 0 }); continue; }
    // Long lines wrap at the box edge; their indentation is kept.
    let part = [];
    let width = 0;
    const push = () => { lines.push({ pieces: [{ glyphs: part, font, size: style.size, style: { color: style.color }, width, x: 0 }], width }); part = []; width = 0; };
    for (const glyph of glyphs) {
      const next = glyphUnits(glyph, font) * style.size / 1000;
      if (part.length && width + next > room + 0.01) push();
      part.push(glyph);
      width += next;
    }
    push();
  }
  return lines;
}

function renderQuote(pages, block) {
  const style = { ...BODY, color: COLORS.muted, italic: true };
  const segments = [];
  block.paragraphs.forEach((text, index) => {
    if (index) pages.y += 4;
    const lines = wrap(atomize(parseInline(text), style), CONTENT_WIDTH - 14);
    for (const line of lines) {
      pages.ensure(style.leading);
      const last = segments[segments.length - 1];
      if (!last || last.page !== pages.page) segments.push({ page: pages.page, top: pages.y, bottom: pages.y });
      pages.drawLine(line, MARGIN.left + 14, pages.y + baselineOffset(style));
      pages.y += style.leading;
      segments[segments.length - 1].bottom = pages.y;
    }
  });
  for (const segment of segments) pages.fillRect(MARGIN.left + 1, segment.top + 2, 2.2, segment.bottom - segment.top - 4, COLORS.brass, segment.page);
}

function columnWidths(cells, count) {
  const min = new Array(count).fill(0);
  const max = new Array(count).fill(0);
  for (const row of cells) {
    row.forEach((atoms, column) => {
      let natural = 0;
      let longest = 0;
      for (const atom of atoms) {
        natural += atom.type === "space" ? atom.piece.width : atom.width;
        if (atom.type === "word") longest = Math.max(longest, atom.width);
      }
      max[column] = Math.max(max[column], natural + TABLE.padX * 2);
      min[column] = Math.max(min[column], Math.min(longest, CONTENT_WIDTH * 0.42) + TABLE.padX * 2);
    });
  }
  const floor = Math.min(30, CONTENT_WIDTH / count);
  for (let column = 0; column < count; column += 1) { min[column] = Math.max(min[column], floor); max[column] = Math.max(max[column], min[column]); }
  const sumMin = min.reduce((a, b) => a + b, 0);
  const sumMax = max.reduce((a, b) => a + b, 0);
  if (sumMax <= CONTENT_WIDTH) return max.map((width) => width * CONTENT_WIDTH / sumMax);
  if (sumMin >= CONTENT_WIDTH) return min.map((width) => width * CONTENT_WIDTH / sumMin);
  const share = (CONTENT_WIDTH - sumMin) / (sumMax - sumMin);
  return min.map((width, column) => width + (max[column] - width) * share);
}

function renderTable(pages, block) {
  const count = block.headers.length;
  if (!count) return;
  const headStyle = { ...TABLE, bold: true, color: COLORS.heading };
  const atomRows = [block.headers, ...block.rows].map((row, rowIndex) => row.map((cell) => atomize(parseInline(cell), rowIndex === 0 ? headStyle : TABLE)));
  const widths = columnWidths(atomRows, count);
  const lefts = widths.reduce((acc, width) => [...acc, acc[acc.length - 1] + width], [MARGIN.left]);
  const layoutRow = (atoms) => atoms.map((cell, column) => wrap(cell, widths[column] - TABLE.padX * 2));
  const maxLines = Math.max(1, Math.floor((BOTTOM - MARGIN.top - 80) / TABLE.leading));
  // A row taller than a page continues on the next one.
  const split = (cells) => {
    const tallest = Math.max(...cells.map((lines) => lines.length));
    if (tallest <= maxLines) return [cells];
    const parts = [];
    for (let start = 0; start < tallest; start += maxLines) parts.push(cells.map((lines) => lines.slice(start, start + maxLines)));
    return parts;
  };
  const head = layoutRow(atomRows[0]);
  const rows = atomRows.slice(1).flatMap((atoms) => split(layoutRow(atoms)));
  const heightOf = (cells) => Math.max(1, ...cells.map((lines) => lines.length)) * TABLE.leading + TABLE.padY * 2;
  const headHeight = heightOf(head);
  let segment = null;
  const close = () => {
    if (!segment) return;
    const { page, top, bottoms } = segment;
    const bottom = bottoms[bottoms.length - 1];
    for (const y of [top, ...bottoms]) pages.line(MARGIN.left, y, MARGIN.left + CONTENT_WIDTH, y, COLORS.rule, 0.6, page);
    for (const x of lefts) pages.line(x, top, x, bottom, COLORS.rule, 0.6, page);
    segment = null;
  };
  const drawRow = (cells, header) => {
    const height = heightOf(cells);
    const top = pages.y;
    if (header) pages.fillRect(MARGIN.left, top, CONTENT_WIDTH, height, COLORS.header);
    cells.forEach((lines, column) => {
      lines.forEach((line, lineIndex) => {
        pages.drawLine(line, lefts[column] + TABLE.padX, top + TABLE.padY + lineIndex * TABLE.leading + baselineOffset(TABLE),
          { align: block.align?.[column] || "left", width: widths[column] - TABLE.padX * 2 });
      });
    });
    pages.y = top + height;
    segment.bottoms.push(pages.y);
  };
  const open = () => {
    segment = { page: pages.page, top: pages.y, bottoms: [] };
    drawRow(head, true);
  };
  pages.ensure(headHeight + (rows[0] ? heightOf(rows[0]) : 0));
  open();
  for (const cells of rows) {
    if (pages.y + heightOf(cells) > BOTTOM + 0.01) {
      close();
      pages.addPage();
      open();
    }
    drawRow(cells, false);
  }
  close();
}

function renderBlocks(pages, blocks) {
  blocks.forEach((block, index) => {
    const next = blocks[index + 1];
    if (block.type === "heading") return renderHeading(pages, block, next);
    if (block.type === "paragraph") { pages.paragraph(parseInline(block.text), BODY); pages.y += 7; return undefined; }
    if (block.type === "list") { pages.gap(1); renderList(pages, block); pages.y += 5; return undefined; }
    if (block.type === "code" || block.type === "math") {
      pages.gap(2);
      renderBoxed(pages, codeLines(block.type === "code" ? block.lines : block.text.split("\n"), CODE), { style: CODE, pad: CODE.pad, fill: COLORS.tint });
      pages.y += 9;
      return undefined;
    }
    if (block.type === "table") { pages.gap(2); renderTable(pages, block); pages.y += 10; return undefined; }
    if (block.type === "quote") { pages.gap(2); renderQuote(pages, block); pages.y += 8; return undefined; }
    if (block.type === "rule") {
      pages.ensure(18);
      pages.gap(5);
      pages.line(MARGIN.left, pages.y, MARGIN.left + CONTENT_WIDTH, pages.y, COLORS.rule, 0.75);
      pages.y += 11;
    }
    return undefined;
  });
}

function renderFacts(pages, facts) {
  const labelWidth = 112;
  const label = { size: 7.6, leading: 13.4, color: COLORS.muted, bold: true };
  const value = { size: 9.8, leading: 13.4, color: COLORS.ink };
  for (const [name, text] of facts) {
    const valueLines = wrap(atomize([{ text: String(text) }], value), CONTENT_WIDTH - labelWidth);
    const nameLine = wrap(atomize([{ text: String(name).toUpperCase() }], label), labelWidth - 8)[0];
    valueLines.forEach((line, index) => {
      pages.ensure(value.leading);
      const baseline = pages.y + baselineOffset(value);
      if (index === 0) pages.drawLine(nameLine, MARGIN.left, baseline, { spacing: 0.5 });
      pages.drawLine(line, MARGIN.left + labelWidth, baseline);
      pages.y += value.leading;
    });
    pages.y += 2.4;
  }
}

function renderTitle(pages, doc) {
  const brand = { size: 8, leading: 10, color: COLORS.navy, bold: true };
  const eyebrow = { size: 8, leading: 10, color: COLORS.muted, bold: true };
  const brandLine = wrap(atomize([{ text: "JAMES-DENNING" }], brand), CONTENT_WIDTH)[0];
  const eyebrowText = String(doc.eyebrow || "Report").toUpperCase();
  const eyebrowLine = wrap(atomize([{ text: eyebrowText }], eyebrow), CONTENT_WIDTH / 2)[0];
  pages.drawLine(brandLine, MARGIN.left, 42, { spacing: 1.6 });
  const eyebrowWidth = eyebrowLine.width + 1.2 * glyphCount(eyebrowLine);
  pages.drawLine(eyebrowLine, MARGIN.left + CONTENT_WIDTH - eyebrowWidth, 42, { spacing: 1.2 });
  pages.line(MARGIN.left, 50, MARGIN.left + CONTENT_WIDTH, 50, COLORS.navy, 0.9);
  pages.y = 70;
  // The run's own words (names, part titles, facts) are shown as written, never read as Markdown.
  pages.paragraph([{ text: String(doc.title || "Report"), bold: true }], { size: 21, leading: 25.5, color: COLORS.navy, bold: true });
  if (doc.subtitle) pages.paragraph([{ text: String(doc.subtitle) }], { size: 12, leading: 16.5, color: COLORS.muted });
  pages.y += 14;
  const facts = (doc.facts || []).filter((fact) => Array.isArray(fact) && fact[1]);
  if (facts.length) { renderFacts(pages, facts); pages.y += 10; }
  if (doc.brief) {
    const heading = { size: 10.5, leading: 14, color: COLORS.heading, bold: true };
    pages.ensure(heading.leading + 40);
    pages.paragraph([{ text: doc.briefLabel || "Brief", bold: true }], heading);
    pages.y += 4;
    const style = { size: 9.8, leading: 14.2, color: COLORS.ink };
    const lines = String(doc.brief).replace(/\r\n?/g, "\n").split("\n").flatMap((text) => (text.trim()
      ? wrap(atomize([{ text: text.trim() }], style), CONTENT_WIDTH - 22)
      : [{ pieces: [], width: 0 }]));
    while (lines.length && !lines[lines.length - 1].pieces.length) lines.pop();
    renderBoxed(pages, lines, { style, pad: 9, fill: COLORS.tint, bar: COLORS.navy, indent: 4 });
    pages.y += 14;
  }
  pages.ensure(40);
  pages.line(MARGIN.left, pages.y, MARGIN.left + CONTENT_WIDTH, pages.y, COLORS.rule, 0.75);
  pages.y += 8;
}

const glyphCount = (line) => line.pieces.reduce((sum, piece) => sum + piece.glyphs.length, 0);

function renderNotes(pages, notes) {
  const kept = (notes || []).filter((note) => typeof note === "string" && note.trim());
  if (!kept.length) return;
  pages.ensure(40);
  pages.gap(10);
  pages.line(MARGIN.left, pages.y, MARGIN.left + CONTENT_WIDTH, pages.y, COLORS.rule, 0.6);
  pages.y += 8;
  for (const note of kept) {
    pages.paragraph([{ text: note }], { size: 8.6, leading: 12.6, color: COLORS.muted });
    pages.y += 3;
  }
}

// Fit frame labels on one line without silently truncating the title.
function frameLine(text, options, width) {
  const layout = (value) => wrap(atomize([{ text: value }], options), width);
  if (layout(text).length <= 1) return layout(text)[0];
  const chars = Array.from(text);
  while (chars.length && layout(`${chars.join("").trimEnd()}...`).length > 1) chars.pop();
  return layout(`${chars.join("").trimEnd()}...`)[0];
}

function renderFrame(pages, doc) {
  const total = pages.pages.length;
  const small = { size: 7.8, leading: 10, color: COLORS.muted };
  pages.pages.forEach((page, index) => {
    const current = pages.page;
    pages.page = page;
    const pageLine = wrap(atomize([{ text: `Page ${index + 1} of ${total}` }], small), CONTENT_WIDTH)[0];
    const footerText = `James-Denning \u00b7 ${doc.footer || doc.title || "Report"}`;
    const footerLine = frameLine(footerText, small, CONTENT_WIDTH - pageLine.width - 24);
    pages.line(MARGIN.left, A4.height - 46, MARGIN.left + CONTENT_WIDTH, A4.height - 46, COLORS.rule, 0.5);
    pages.drawLine(footerLine, MARGIN.left, A4.height - 32);
    pages.drawLine(pageLine, MARGIN.left + CONTENT_WIDTH - pageLine.width, A4.height - 32);
    if (index > 0) {
      const headLine = frameLine(doc.title || "Report", small, CONTENT_WIDTH * 0.6);
      const kind = frameLine(doc.eyebrow || "", small, CONTENT_WIDTH * 0.35);
      pages.drawLine(headLine, MARGIN.left, 38);
      if (kind.pieces.length) pages.drawLine(kind, MARGIN.left + CONTENT_WIDTH - kind.width, 38);
      pages.line(MARGIN.left, 46, MARGIN.left + CONTENT_WIDTH, 46, COLORS.rule, 0.5);
    }
    pages.page = current;
  });
}

/**
 * Lay a report out on A4 pages.
 * @param {{ eyebrow?: string, title: string, subtitle?: string, facts?: Array<[string, string]>, brief?: string,
 *   briefLabel?: string, body: string, notes?: string[], footer?: string }} doc
 */
export function layoutReport(doc) {
  const pages = new Pages();
  renderTitle(pages, doc);
  renderBlocks(pages, parseReportMarkdown(String(doc.body ?? "").slice(0, 200000)));
  renderNotes(pages, doc.notes);
  renderFrame(pages, doc);
  return pages.pages;
}

/**
 * The report as PDF bytes (plain ASCII, so byte offsets are string offsets).
 * @param {Parameters<typeof layoutReport>[0] & { documentTitle?: string, subject?: string }} doc
 * @param {{ now?: Date }} [options]
 */
export function renderReportPdf(doc, { now = new Date() } = {}) {
  const pages = layoutReport(doc);
  const fontKeys = Object.keys(FONTS);
  const objects = [];
  const fontIds = Object.fromEntries(fontKeys.map((key, index) => [key, 3 + index]));
  // Every viewer spaces the text fonts exactly as laid out, even one that
  // has to stand in a different typeface for Helvetica or Courier.
  const widthIds = { regular: 3 + fontKeys.length, bold: 4 + fontKeys.length, code: 5 + fontKeys.length };
  objects[widthIds.regular] = `[${WIN_ANSI_WIDTHS.regular.join(" ")}]`;
  objects[widthIds.bold] = `[${WIN_ANSI_WIDTHS.bold.join(" ")}]`;
  objects[widthIds.code] = `[${new Array(224).fill(COURIER_WIDTH).join(" ")}]`;
  let next = 6 + fontKeys.length;
  const pageIds = pages.map(() => { const id = next; next += 2; return id; });
  const linkIds = pages.map((page) => page.links.map(() => next++));
  const infoId = next;
  const fontResources = fontKeys.map((key) => `/${FONTS[key].name} ${fontIds[key]} 0 R`).join(" ");

  objects[1] = "<< /Type /Catalog /Pages 2 0 R /Lang (en-GB) /ViewerPreferences << /DisplayDocTitle true >> >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  for (const key of fontKeys) {
    const font = FONTS[key];
    const widths = !font.encoded ? null : font === FONTS.code ? widthIds.code : font.widths === WIN_ANSI_WIDTHS.bold ? widthIds.bold : widthIds.regular;
    objects[fontIds[key]] = `<< /Type /Font /Subtype /Type1 /BaseFont /${font.base}${font.encoded ? " /Encoding /WinAnsiEncoding" : ""}`
      + `${widths ? ` /FirstChar 32 /LastChar 255 /Widths ${widths} 0 R` : ""} >>`;
  }
  pages.forEach((page, index) => {
    const id = pageIds[index];
    const annots = linkIds[index].length ? ` /Annots [${linkIds[index].map((link) => `${link} 0 R`).join(" ")}]` : "";
    objects[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << ${fontResources} >> /ProcSet [/PDF /Text] >> /Contents ${id + 1} 0 R${annots} >>`;
    const content = page.ops.join("\n");
    objects[id + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    page.links.forEach((link, linkIndex) => {
      const uri = pdfString([...link.href].map((char) => char.charCodeAt(0)));
      objects[linkIds[index][linkIndex]] = `<< /Type /Annot /Subtype /Link /Rect [${link.rect.map(num).join(" ")}] /Border [0 0 0] /A << /Type /Action /S /URI /URI ${uri} >> >>`;
    });
  });
  const title = doc.documentTitle || [doc.title, doc.subtitle].filter(Boolean).join(" \u2014 ") || "Report";
  objects[infoId] = `<< /Title ${utf16(title)} /Author ${utf16("James-Denning")} /Subject ${utf16(doc.subject || doc.eyebrow || "Report")} /Creator (James-Denning) /Producer (James-Denning report writer) /CreationDate (${pdfDate(now)}) >>`;

  let out = "%PDF-1.4\n";
  const offsets = [];
  for (let id = 1; id <= infoId; id += 1) {
    offsets.push(out.length);
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${infoId + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let index = 0; index < out.length; index += 1) bytes[index] = out.charCodeAt(index) & 0x7f;
  return bytes;
}

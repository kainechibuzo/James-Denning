/** Website projects: several small files (HTML, CSS, JS) edited in the Code
 * editor, compiled into one page for the live preview and exportable as a ZIP. */
export type SiteFile = { path: string; content: string };
export type SiteProject = { id?: string; title: string; slug?: string; status?: string; url?: string | null; files: SiteFile[] };

export const STARTER_SITE: SiteProject = {
  title: "My Website",
  files: [
    { path: "index.html", content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Website</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header class="hero">
    <p class="eyebrow">Your business</p>
    <h1>Say what you sell in one clear line.</h1>
    <p class="lead">Tell the visitor who this is for and why it helps. Ask JD in chat to build the full website for you.</p>
    <a class="cta" href="#contact">Get started</a>
  </header>
  <main id="contact" class="section">
    <h2>Talk to us</h2>
    <form data-jd-form data-success="Thanks! We will get back to you.">
      <label>Name<input name="name" required></label>
      <label>Email<input name="email" type="email" required></label>
      <label>Message<textarea name="message" rows="4"></textarea></label>
      <button type="submit">Send</button>
    </form>
  </main>
  <script src="app.js"></script>
</body>
</html>` },
    { path: "styles.css", content: `:root { --ink: #14171a; --paper: #f6f3ec; --accent: #c2410c; --line: #e2dcd0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; color: var(--ink); background: var(--paper); line-height: 1.6; }
.hero { padding: 72px 24px; max-width: 880px; margin: 0 auto; }
.eyebrow { text-transform: uppercase; letter-spacing: .12em; font-size: 12px; color: var(--accent); font-weight: 700; }
h1 { font-size: clamp(34px, 5vw, 56px); line-height: 1.05; margin: 12px 0 16px; }
.lead { font-size: 18px; max-width: 620px; }
.cta { display: inline-block; margin-top: 12px; background: var(--ink); color: #fff; padding: 12px 20px; border-radius: 999px; text-decoration: none; }
.section { max-width: 880px; margin: 0 auto; padding: 24px; }
form { display: grid; gap: 12px; max-width: 480px; }
label { display: grid; gap: 4px; font-size: 14px; }
input, textarea { font: inherit; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: #fff; }
button { font: inherit; background: var(--accent); color: #fff; border: 0; padding: 12px 18px; border-radius: 10px; cursor: pointer; font-weight: 600; }` },
    { path: "app.js", content: `// Page interactions for My Website.\ndocument.querySelectorAll('a[href^="#"]').forEach(function (link) {\n  link.addEventListener("click", function (event) {\n    var target = document.querySelector(link.getAttribute("href"));\n    if (target) { event.preventDefault(); target.scrollIntoView({ behavior: "smooth" }); }\n  });\n});` },
  ],
};

/** Inline styles.css and app.js into index.html, the same way the published page is built. */
export function compileSitePreview(files: SiteFile[]): string {
  const list = Array.isArray(files) ? files : [];
  const find = (href: string) => {
    const clean = String(href || "").split(/[?#]/)[0].replace(/^\.?\//, "");
    return list.find((f) => f.path === clean) || list.find((f) => f.path.split("/").pop() === clean.split("/").pop()) || null;
  };
  const entry = find("index.html") || list.find((f) => /\.html?$/i.test(f.path));
  if (!entry) return "<!doctype html><html><body><p>Add an index.html page.</p></body></html>";
  let html = entry.content;
  const used = new Set<string>();
  html = html.replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, (tag) => {
    const m = tag.match(/href=["']([^"']+)["']/i);
    const f = m ? find(m[1]) : null;
    if (!f) return tag;
    used.add(f.path);
    return `<style>\n${f.content}\n</style>`;
  });
  html = html.replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi, (_tag, src: string) => {
    const f = find(src);
    if (!f) return "";
    used.add(f.path);
    return `<script>\n${f.content}\n</script>`;
  });
  for (const f of list) {
    if (used.has(f.path)) continue;
    if (/\.css$/i.test(f.path)) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `<style>\n${f.content}\n</style>\n</head>`) : `<style>\n${f.content}\n</style>\n${html}`;
    else if (/\.js$/i.test(f.path)) html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `<script>\n${f.content}\n</script>\n</body>`) : `${html}\n<script>\n${f.content}\n</script>`;
  }
  // Scripts may run, but the preview is isolated from the app and the network.
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; font-src data: https:; connect-src 'none'; frame-src 'none'; form-action 'none'">`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (head) => `${head}${csp}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (tag) => `${tag}<head>${csp}</head>`);
  return `<!doctype html><html><head>${csp}</head><body>${html}</body></html>`;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(data: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A standard ZIP file (no compression) holding the project files. */
export function buildZip(files: SiteFile[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const file of files) {
    const name = enc.encode(file.path);
    const data = enc.encode(file.content);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
    local.set(name, 30);
    parts.push(local, data);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    central.push(cd);
    offset += local.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const total = new Uint8Array(offset + cdSize + 22);
  let at = 0;
  for (const part of [...parts, ...central, eocd]) { total.set(part, at); at += part.length; }
  return total;
}

export function downloadZip(filename: string, files: SiteFile[]) {
  const blob = new Blob([buildZip(files) as unknown as BlobPart], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Website and code projects: several text files edited in the Code editor,
 * compiled into one page for the live preview, and exportable as a ZIP. */
export type SiteFile = { path: string; content: string };
export type SiteNote = { title: string; body: string };
export type SiteProject = { id?: string; title: string; slug?: string; status?: string; url?: string | null; files: SiteFile[]; notes?: SiteNote[] };

export const STARTER_SITE: SiteProject = {
  title: "My Website",
  notes: [{ title: "Start here", body: "This is a starter page. Ask JD in chat to build the full website for your business, or edit the files yourself. index.html is the page, styles.css holds the design and app.js holds the interactions." }],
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

export const REACT_STARTER_SITE: SiteProject = {
  title: "My React App",
  notes: [
    { title: "React + Vite", body: "Build a preview from the Build preview button. JD runs the project in an isolated worker; the browser never runs npm or project commands." },
    { title: "Components and styles", body: "src/App.tsx contains the interface, src/index.css contains Tailwind styles, and vite.config.ts enables React and Tailwind." },
    { title: "Supported UI packages", body: "The first worker release pins React, Vite, Tailwind, Lucide, and selected shadcn/Radix primitives. Unsupported packages fail with a visible build message." },
  ],
  files: [
    { path: "index.html", content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#f5f4ef" />
    <title>My React App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>` },
    { path: "package.json", content: JSON.stringify({
      name: "jd-react-app",
      private: true,
      version: "0.0.0",
      type: "module",
      scripts: { dev: "vite", build: "tsc --project tsconfig.json --noEmit && vite build", preview: "vite preview" },
      dependencies: {
        "@radix-ui/react-dialog": "1.3.8",
        "@radix-ui/react-dropdown-menu": "2.3.3",
        "@radix-ui/react-label": "2.1.23",
        "@radix-ui/react-slot": "1.5.6",
        "@radix-ui/react-tabs": "1.2.8",
        "class-variance-authority": "0.7.1",
        clsx: "2.1.1",
        "lucide-react": "1.96.0",
        react: "19.3.1",
        "react-dom": "19.3.1",
        "tailwind-merge": "3.4.0",
      },
      devDependencies: {
        "@tailwindcss/vite": "4.3.5",
        "@types/node": "22.19.17",
        "@types/react": "19.3.4",
        "@types/react-dom": "19.3.0",
        "@vitejs/plugin-react": "6.3.0",
        tailwindcss: "4.3.5",
        typescript: "7.1.2",
        vite: "8.4.6",
      },
    }, null, 2) },
    { path: "tsconfig.json", content: JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        useDefineForClassFields: true,
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        module: "ESNext",
        skipLibCheck: true,
        moduleResolution: "Bundler",
        allowImportingTsExtensions: true,
        resolveJsonModule: true,
        isolatedModules: true,
        noEmit: true,
        jsx: "react-jsx",
        strict: true,
        types: ["vite/client"],
      },
      include: ["src"],
    }, null, 2) },
    { path: "vite.config.ts", content: `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});` },
    { path: "src/main.tsx", content: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);` },
    { path: "src/App.tsx", content: `import { useState } from "react";
import { ArrowRight, Check, Code2 } from "lucide-react";

export default function App() {
  const [started, setStarted] = useState(false);

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <div className="max-w-3xl">
        <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-700">
          <Code2 aria-hidden className="size-4" />
          <span>React + TypeScript + Vite</span>
        </div>
        <h1 className="max-w-2xl text-5xl font-semibold tracking-tight text-stone-950 sm:text-7xl">
          A real app starts with a clear first screen.
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-8 text-stone-600">
          This is a working starter, not a finished business website. Ask JD to shape it around your product, audience, and the action visitors should take.
        </p>
        <button
          type="button"
          onClick={() => setStarted((value) => !value)}
          className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-xl bg-stone-950 px-5 py-3 font-medium text-white transition hover:bg-stone-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950"
        >
          {started ? <><Check aria-hidden className="size-4" /> First interaction works</> : <>Test the interaction <ArrowRight aria-hidden className="size-4" /></>}
        </button>
      </div>
    </main>
  );
}` },
    { path: "src/index.css", content: `@import "tailwindcss";

:root {
  font-family: Aptos, "Segoe UI", sans-serif;
  color: #1c1917;
  background: #f5f4ef;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
}

* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; min-height: 100vh; }
button { cursor: pointer; }
` },
  ],
};

export type SiteBuildProfile = "react-vite" | "next" | "nuxt" | "sveltekit" | "express";

export function siteBuildProfile(files: SiteFile[]): SiteBuildProfile | null {
  const manifestFile = files.find((file) => file.path.toLowerCase() === "package.json");
  if (!manifestFile) return null;
  let manifest: Record<string, unknown>;
  try { manifest = JSON.parse(manifestFile.content) as Record<string, unknown>; }
  catch { return null; }
  const dependencies = {
    ...(manifest.dependencies && typeof manifest.dependencies === "object" ? manifest.dependencies as Record<string, unknown> : {}),
    ...(manifest.devDependencies && typeof manifest.devDependencies === "object" ? manifest.devDependencies as Record<string, unknown> : {}),
  };
  if (typeof dependencies.next === "string" && dependencies.react && dependencies["react-dom"]) return "next";
  if (typeof dependencies.nuxt === "string" && dependencies.vue) return "nuxt";
  if (dependencies["@sveltejs/kit"] && dependencies["@sveltejs/adapter-node"] && dependencies.svelte) return "sveltekit";
  if (typeof dependencies.express === "string") return "express";
  const paths = new Set(files.map((file) => file.path.toLowerCase()));
  return paths.has("index.html")
    && paths.has("tsconfig.json")
    && files.some((file) => /^src\/main\.(tsx|jsx|ts|js)$/i.test(file.path))
    && files.some((file) => /^vite\.config\.(ts|mts|js|mjs)$/i.test(file.path))
    && dependencies.react
    && dependencies["react-dom"]
    && dependencies.vite
    ? "react-vite"
    : null;
}

export function isReactViteSite(files: SiteFile[]): boolean {
  return siteBuildProfile(files) === "react-vite";
}

export type LanguageInfo = { id: string; label: string };
const LANGUAGES: Array<[RegExp, LanguageInfo]> = [
  [/\.(html?|htm)$/i, { id: "html", label: "HTML" }],
  [/\.(css|scss|less)$/i, { id: "css", label: "CSS" }],
  [/\.(jsx)$/i, { id: "jsx", label: "JSX" }],
  [/\.(tsx)$/i, { id: "tsx", label: "TSX" }],
  [/\.(ts|mts|cts)$/i, { id: "ts", label: "TypeScript" }],
  [/\.(js|mjs|cjs)$/i, { id: "js", label: "JavaScript" }],
  [/\.json$/i, { id: "json", label: "JSON" }],
  [/\.(md|markdown)$/i, { id: "md", label: "Markdown" }],
  [/\.py$/i, { id: "py", label: "Python" }],
  [/\.sql$/i, { id: "sql", label: "SQL" }],
  [/\.ya?ml$/i, { id: "yaml", label: "YAML" }],
  [/\.(sh|bash|zsh)$/i, { id: "sh", label: "Shell" }],
  [/\.(xml|svg)$/i, { id: "xml", label: "XML" }],
  [/\.toml$/i, { id: "toml", label: "TOML" }],
  [/\.(java|kt)$/i, { id: "java", label: "Java" }],
  [/\.go$/i, { id: "go", label: "Go" }],
  [/\.(rb)$/i, { id: "rb", label: "Ruby" }],
  [/\.php$/i, { id: "php", label: "PHP" }],
  [/\.(c|h|cpp|cc|hpp)$/i, { id: "c", label: "C/C++" }],
  [/\.rs$/i, { id: "rs", label: "Rust" }],
  [/\.csv$/i, { id: "csv", label: "CSV" }],
  [/\.(txt|log|env|gitignore)$/i, { id: "txt", label: "Text" }],
];
export function languageFor(path: string): LanguageInfo {
  const hit = LANGUAGES.find(([re]) => re.test(String(path || "")));
  return hit ? hit[1] : { id: "txt", label: "Text" };
}

/** Generate a CSP nonce for preview scripts. */
export function makePreviewNonce(): string {
  const array = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(array);
  } else {
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 256);
  }
  return btoa(String.fromCharCode(...array)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Add a nonce attribute to every inline <script> tag in an HTML string. */
export function addNonceToScripts(html: string, nonce: string): string {
  return html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (tag, attrs, content) => {
      if (attrs.includes("nonce=")) return tag;
      const trimmed = attrs.trim();
      const suffix = trimmed ? ` ${trimmed}` : "";
      return `<script nonce="${nonce}"${suffix}>${content}</script>`;
    }
  );
}

/** Inline styles.css and app.js into index.html, the same way the published page is built. */
export function compileSitePreview(files: SiteFile[], nonce?: string): string {
  const list = Array.isArray(files) ? files : [];
  const find = (href: string) => {
    const clean = String(href || "").split(/[?#]/)[0].replace(/^\.?\//, "");
    return list.find((f) => f.path === clean) || list.find((f) => f.path.split("/").pop() === clean.split("/").pop()) || null;
  };
  const entry = find("index.html") || list.find((f) => /\.html?$/i.test(f.path));
  if (!entry) return "";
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
    const nonceAttr = nonce ? ` nonce="${nonce}"` : "";
    return `<script${nonceAttr}>\n${f.content}\n</script>`;
  });
  for (const f of list) {
    if (used.has(f.path)) continue;
    if (/\.css$/i.test(f.path)) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `<style>\n${f.content}\n</style>\n</head>`) : `<style>\n${f.content}\n</style>\n${html}`;
    else if (/\.js$/i.test(f.path)) {
      const nonceAttr = nonce ? ` nonce="${nonce}"` : "";
      const scriptTag = `<script${nonceAttr}>\n${f.content}\n</script>`;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${scriptTag}\n</body>`) : `${html}\n${scriptTag}`;
    }
  }
  // In the editor preview, give window.JDApp an in-memory stub shaped like the
  // real published SDK (tables, data methods and customer/auth methods).
  const appEntry = list.find((f) => String(f.path || "").toLowerCase() === "app.json");
  if (appEntry) {
    let appTables: Array<{ key: string; name: string; columns: string[] }> = [];
    let authEnabled = false;
    try {
      const parsed = JSON.parse(appEntry.content) as { auth?: unknown; tables?: unknown };
      const authObj = parsed?.auth && typeof parsed.auth === "object" ? parsed.auth as { enabled?: unknown } : null;
      authEnabled = parsed?.auth === true || authObj?.enabled === true;
      if (Array.isArray(parsed?.tables)) {
        appTables = parsed.tables.slice(0, 10).map((raw) => {
          const t = raw && typeof raw === "object" ? raw as { key?: unknown; name?: unknown; columns?: unknown; access?: unknown } : {};
          const columns = Array.isArray(t.columns) ? t.columns.map((c) => String(typeof c === "string" ? c : (c as { key?: unknown } | null)?.key || "").toLowerCase()).filter(Boolean) : [];
          const access = t.access && typeof t.access === "object" ? t.access as Record<string, unknown> : null;
          if (access && Object.values(access).some((v) => ["auth", "owner", "admin"].includes(String(v || "").toLowerCase()))) authEnabled = true;
          return { key: String(t.key || "").toLowerCase(), name: String(t.name || t.key || ""), columns };
        }).filter((t) => t.key);
      }
    } catch { /* invalid app.json is shown by the save/publish validation */ }
    const stubData = JSON.stringify({ tables: appTables, authEnabled }).replace(/</g, "\\u003c");
    const stub = `<script${nonce ? ` nonce="${nonce}"` : ""}>(function(){var data=${stubData};var tables=data.tables;var rows={};tables.forEach(function(t){rows[t.key]=[];});var user=null;var nextId=1;function tableRows(t){return rows[t]||null;}window.JDApp={ready:Promise.resolve(),slug:"preview",config:{slug:"preview",auth:{enabled:data.authEnabled,minPasswordLength:8}},tables:tables,list:async function(t){var list=tableRows(t);if(!list)throw new Error("Unknown table: "+t);return list.slice();},get:async function(t,id){var list=tableRows(t)||[];return list.find(function(r){return r.id===id;})||null;},add:async function(t,d){var list=tableRows(t);if(!list)throw new Error("Unknown table: "+t);var row=Object.assign({},d,{id:"preview-"+(nextId++)});list.push(row);return row;},update:async function(t,id,d){var list=tableRows(t)||[];var i=list.findIndex(function(r){return r.id===id;});if(i<0)throw new Error("Record not found.");list[i]=Object.assign({},list[i],d,{id:id});return list[i];},remove:async function(t,id){var list=tableRows(t)||[];var i=list.findIndex(function(r){return r.id===id;});if(i>=0)list.splice(i,1);return {ok:true};},auth:{signUp:async function(input){input=input||{};user={id:"preview-user",email:String(input.email||"preview@example.com"),name:String(input.name||"Preview user"),role:"customer"};return user;},signIn:async function(input){input=input||{};user={id:"preview-user",email:String(input.email||"preview@example.com"),name:"Preview user",role:"customer"};return user;},signInAdmin:async function(input){input=input||{};user={id:"preview-admin",email:String(input.email||"owner@example.com"),name:"Preview admin",role:"admin"};return user;},signOut:async function(){user=null;},currentUser:async function(){return user;},isAdmin:async function(){return Boolean(user&&user.role==="admin");}}};})();</script>`;
    html = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (h) => `${h}${stub}`) : `${stub}${html}`;
  }
  // Neutralise multi-page links in the preview so they do not navigate away.
  html = html.replace(/\?page=[A-Za-z0-9._/-]+/g, "#").replace(/data-jd-page="[^"]*"/g, "");

  // Ensure every inline script carries the nonce so it can execute under a nonce-based CSP.
  if (nonce) html = addNonceToScripts(html, nonce);

  // Scripts may run, but the preview is isolated from the app and the network.
  const cspNonce = nonce ? `'nonce-${nonce}'` : "'unsafe-inline'";
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${cspNonce}; style-src 'unsafe-inline'; img-src data: https:; font-src data: https:; connect-src 'none'; frame-src 'none'; form-action 'none'">`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (head) => `${head}${csp}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (tag) => `${tag}<head>${csp}</head>`);
  return `<!doctype html><html><head>${csp}</head><body>${html}</body></html>`;
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Small, safe Markdown preview for README and notes files. */
export function markdownPreview(markdown: string): string {
  const lines = String(markdown || "").split("\n");
  const out: string[] = [];
  let inCode = false;
  let inList = false;
  const inline = (line: string) => escapeHtml(line)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  for (const raw of lines) {
    if (/^```/.test(raw)) { if (inList) { out.push("</ul>"); inList = false; } inCode = !inCode; out.push(inCode ? "<pre><code>" : "</code></pre>"); continue; }
    if (inCode) { out.push(escapeHtml(raw)); continue; }
    const heading = raw.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { if (inList) { out.push("</ul>"); inList = false; } const n = heading[1].length; out.push(`<h${n}>${inline(heading[2])}</h${n}>`); continue; }
    const item = raw.match(/^\s*[-*]\s+(.*)$/);
    if (item) { if (!inList) { out.push("<ul>"); inList = true; } out.push(`<li>${inline(item[1])}</li>`); continue; }
    if (inList) { out.push("</ul>"); inList = false; }
    if (!raw.trim()) { out.push(""); continue; }
    out.push(`<p>${inline(raw)}</p>`);
  }
  if (inList) out.push("</ul>");
  if (inCode) out.push("</code></pre>");
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:ui-sans-serif,system-ui,sans-serif;max-width:760px;margin:0 auto;padding:28px;line-height:1.65;color:#14171a;background:#fff}h1,h2,h3{line-height:1.2}code{background:#f1efe9;padding:1px 5px;border-radius:5px;font-size:.9em}pre{background:#14171a;color:#f6f3ec;padding:14px;border-radius:10px;overflow:auto}pre code{background:none;padding:0}a{color:#c2410c}</style></head><body>${out.join("\n")}</body></html>`;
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

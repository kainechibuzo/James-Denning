// Shared rules for JD website and app projects: file limits, slug, the app
// manifest (app.json) and the compiler that turns a multi-file project into
// the pages served at /sites/<slug>. Only owner-authored project files are compiled.
import { hasModelControlTokens } from "./jd-model-text.mjs";

export const SITE_MAX_FILES = 12;
export const SITE_MAX_FILE_CHARS = 90000;
export const SITE_MAX_TOTAL_CHARS = 240000;
const PATH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/;
const KEY_RE = /^[a-z][a-z0-9_]{1,29}$/;

export function cleanSiteFiles(input) {
  if (!Array.isArray(input) || !input.length) return { error: "Add at least one file." };
  if (input.length > SITE_MAX_FILES) return { error: `Use at most ${SITE_MAX_FILES} files.` };
  const files = [];
  const seen = new Set();
  let total = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { error: "Each file needs a path and content." };
    const path = String(raw.path || "").trim().replace(/\\/g, "/").replace(/^\.?\//, "");
    if (!PATH_RE.test(path) || path.includes("..")) return { error: `Invalid file path: ${path || "(empty)"}` };
    if (seen.has(path.toLowerCase())) return { error: `Duplicate file path: ${path}` };
    seen.add(path.toLowerCase());
    const content = typeof raw.content === "string" ? raw.content : "";
    if (hasModelControlTokens(content)) return { error: `${path} contained raw model control tokens. Create the file again with clean code.` };
    if (content.length > SITE_MAX_FILE_CHARS) return { error: `${path} is too large (max ${SITE_MAX_FILE_CHARS} characters).` };
    total += content.length;
    if (total > SITE_MAX_TOTAL_CHARS) return { error: "The project is too large." };
    files.push({ path, content });
  }
  return { files };
}

export function siteSlugBase(title) {
  return String(title || "website").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "website";
}

/**
 * Validate app.json: the database tables and the server-side rules for a JD app.
 * Shape: { title, tables: [{ key, name, columns: [...], required: [...], unique: [[...]], statuses: [...], defaultStatus }] }
 * Rows live in JD Cloud tables (jd_cloud_tables / jd_cloud_rows) for the owner's workspace.
 */
export function cleanAppConfig(input) {
  let raw = input;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return { error: "app.json must be valid JSON." }; }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "app.json must be a JSON object with a tables list." };
  const tablesIn = Array.isArray(raw.tables) ? raw.tables.slice(0, 6) : [];
  if (!tablesIn.length) return { error: "app.json needs at least one table in tables." };
  const tables = [];
  const seen = new Set();
  for (const t of tablesIn) {
    const key = String(t?.key || "").trim().toLowerCase();
    if (!KEY_RE.test(key) || seen.has(key)) return { error: `app.json table key must be 2-30 lowercase letters, digits or _ (and unique): ${key || "(empty)"}` };
    seen.add(key);
    const name = String(t?.name || key).trim().slice(0, 60) || key;
    const colsIn = Array.isArray(t?.columns) ? t.columns.slice(0, 20) : [];
    const columns = [];
    for (const c of colsIn) {
      const col = String(typeof c === "string" ? c : c?.key || "").trim().toLowerCase();
      if (!KEY_RE.test(col)) return { error: `Invalid column name in app.json table ${key}: ${col || "(empty)"}` };
      if (!columns.includes(col)) columns.push(col);
    }
    if (!columns.length) return { error: `app.json table ${key} needs at least one column.` };
    const pick = (list) => (Array.isArray(list) ? list : []).map((c) => String(c || "").trim().toLowerCase()).filter((c) => columns.includes(c));
    const required = pick(t?.required);
    const statuses = (Array.isArray(t?.statuses) ? t.statuses : []).map((s) => String(s || "").trim().toLowerCase()).filter(Boolean).slice(0, 10);
    const unique = (Array.isArray(t?.unique) ? t.unique : []).map((g) => (Array.isArray(g) ? g : [g]).map((c) => String(c || "").trim().toLowerCase()).filter((c) => columns.includes(c))).filter((g) => g.length).slice(0, 4);
    const asked = String(t?.defaultStatus || t?.default_status || "").trim().toLowerCase();
    const table = { key, name, columns, required, unique };
    if (statuses.length) { table.statuses = statuses; table.defaultStatus = statuses.includes(asked) ? asked : statuses[0]; }
    tables.push(table);
  }
  return { config: { title: String(raw.title || "").trim().slice(0, 100), tables } };
}

/** Read and validate app.json from a project's files. Returns null when absent. */
export function appConfigFromFiles(files) {
  const entry = (Array.isArray(files) ? files : []).find((f) => f && String(f.path || "").toLowerCase() === "app.json");
  if (!entry) return { config: null };
  return cleanAppConfig(entry.content);
}

function appSdk(endpoint, slug, config) {
  const tableList = config.tables.map((t) => ({ key: t.key, name: t.name, columns: t.columns }));
  return `<script>(function(){var endpoint=${JSON.stringify(String(endpoint))},slug=${JSON.stringify(String(slug))};var tables=${JSON.stringify(tableList)};async function request(op,table,payload){var res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({action:"app",slug:slug,op:op,table:table},payload||{}))});var out={};try{out=await res.json();}catch(e){}if(!out||!out.ok){throw new Error((out&&out.error)||"Something went wrong. Please try again.");}return out;}window.JDApp={tables:tables,list:async function(table){return (await request("list",table)).rows||[];},add:async function(table,data){return (await request("add",table,{data:data})).row;},update:async function(table,id,data){return (await request("update",table,{id:id,data:data})).row;},remove:async function(table,id){return request("remove",table,{id:id});}};var handler=function(e){var a=e.target&&e.target.closest?e.target.closest("a[data-jd-page]"):null;if(!a)return;e.preventDefault();var page=a.getAttribute("data-jd-page");if(page&&window.parent&&window.parent!==window){window.parent.postMessage({type:"jd-site-page",page:page},"*");}};document.addEventListener("click",handler);})();</script>`;
}

function inlinePage(entryContent, list, find, endpoint, slug, sdk) {
  let html = entryContent;
  const used = new Set();
  html = html.replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, (tag) => {
    const m = tag.match(/href=["']([^"']+)["']/i);
    const f = m ? find(m[1]) : null;
    if (!f) return tag;
    used.add(f.path);
    return `<style>\n${f.content}\n</style>`;
  });
  html = html.replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi, (tag, src) => {
    const f = find(src);
    if (!f) return "";
    used.add(f.path);
    return `<script>\n${f.content}\n</script>`;
  });
  const extras = [];
  for (const f of list) {
    if (used.has(f.path) || /\.html?$/i.test(f.path) || /^app\.json$/i.test(f.path)) continue;
    if (/\.css$/i.test(f.path)) { if (!html.includes("<style")) extras.push(`<style>\n${f.content}\n</style>`); }
    else if (/\.js$/i.test(f.path) && !f.path.includes("node_modules")) extras.push(`<script>\n${f.content}\n</script>`);
  }
  if (extras.length) {
    const block = extras.join("\n");
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${block}\n</body>`) : `${html}\n${block}`;
  }
  // Internal page links navigate inside the published app instead of reloading.
  const rewriteLink = (href) => {
    const clean = String(href || "").replace(/^\.?\//, "");
    if (!/^[A-Za-z0-9._\/-]+\.html?$/i.test(clean)) return null;
    return clean;
  };
  html = html.replace(/href\s*=\s*"([^"]+)"/gi, (m, href) => {
    const clean = rewriteLink(href);
    if (!clean) return m;
    const hash = "";
    return `href="?page=${clean}" data-jd-page="${clean}"`;
  });
  html = html.replace(/href\s*=\s*'([^']+)'/gi, (m, href) => {
    const clean = rewriteLink(href);
    if (!clean) return m;
    return `href='?page=${clean}' data-jd-page='${clean}'`;
  });
  html = html.replace(/href\s*=\s*([^\s>"']+)/gi, (m, href) => {
    const clean = rewriteLink(href);
    if (!clean) return m;
    return `href=?page=${clean} data-jd-page=${clean}`;
  });
  if (sdk) html = /<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>/i, (tag) => `${tag}\n${sdk}`) : `${sdk}\n${html}`;
  if (endpoint && slug) {
    const handler = `<script>(function(){var endpoint=${JSON.stringify(String(endpoint))},slug=${JSON.stringify(String(slug))};document.querySelectorAll("form[data-jd-form],form[data-jd-lead]").forEach(function(form){form.addEventListener("submit",function(e){e.preventDefault();var data={};new FormData(form).forEach(function(v,k){if(typeof v==="string")data[k]=v.slice(0,500);});var btn=form.querySelector("[type=submit]");if(btn)btn.disabled=true;fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"lead",slug:slug,data:data})}).then(function(r){return r.json();}).then(function(j){var msg=form.getAttribute("data-success")||"Thanks! We received your message.";if(j&&j.ok){form.innerHTML='<p role="status" style="margin:0;font-weight:600">'+msg+'</p>';}else{if(btn)btn.disabled=false;}}).catch(function(){if(btn)btn.disabled=false;});});});})();</script>`;
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${handler}</body>`) : `${html}\n${handler}`;
  }
  return html;
}

/** Compile every .html page of a project. Returns { pages, app } (pages is empty when there is no HTML). */
export function compileSitePages(files, { endpoint = "", slug = "" } = {}) {
  const list = Array.isArray(files) ? files : [];
  const find = (href) => {
    const clean = String(href || "").split(/[?#]/)[0].replace(/^\.?\//, "");
    if (!clean) return null;
    return list.find((f) => f.path === clean) || list.find((f) => f.path.split("/").pop() === clean.split("/").pop()) || null;
  };
  const appCheck = appConfigFromFiles(list);
  const app = appCheck.error ? null : appCheck.config;
  const sdk = app && endpoint && slug ? appSdk(endpoint, slug, app) : "";
  const pages = {};
  for (const f of list) {
    if (!/\.html?$/i.test(f.path)) continue;
    pages[f.path] = inlinePage(f.content, list, find, endpoint, slug, sdk);
  }
  return { pages, app };
}

/** Compat: compiled entry page (index.html) only. */
export function compileSite(files, opts = {}) {
  const { pages } = compileSitePages(files, opts);
  return pages["index.html"] || Object.values(pages)[0] || "";
}

export const SITE_MAX_NOTES = 8;
/** Short notes from JD explaining the codebase to its owner. */
export function cleanSiteNotes(input) {
  const list = Array.isArray(input) ? input : [];
  const notes = [];
  for (const raw of list.slice(0, SITE_MAX_NOTES)) {
    const item = typeof raw === "string" ? { title: "", body: raw } : raw;
    if (!item || typeof item !== "object") continue;
    const title = String(item.title || "").trim().slice(0, 100);
    const body = String(item.body || item.content || "").trim().slice(0, 2500);
    if (hasModelControlTokens(title) || hasModelControlTokens(body)) {
      return { error: "The website notes contained raw model control tokens. Create the project again with clean notes." };
    }
    if (body) notes.push({ title, body });
  }
  return { notes };
}

// Shared rules for JD website and app projects: file limits, slug, the app
// manifest (app.json) and the compiler that turns a multi-file project into
// the pages served at /sites/<slug>. Only owner-authored project files are compiled.
import { hasModelControlTokens } from "./jd-model-text.mjs";
import { SITE_MAX_FILES, SITE_MAX_FILE_CHARS, SITE_MAX_TOTAL_CHARS } from "./jd-site-build-contract.mjs";

export { SITE_MAX_FILES, SITE_MAX_FILE_CHARS, SITE_MAX_TOTAL_CHARS };
export const SITE_MAX_APP_TABLES = 10;
export const SITE_MAX_APP_COLUMNS = 30;
export const APP_ACCESS_OPS = Object.freeze(["read", "create", "update", "delete"]);
export const APP_ACCESS_SCOPES = Object.freeze(["public", "auth", "owner", "admin", "none"]);
export const APP_ROW_VALUE_MAX = 1000;
const PATH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/;
const KEY_RE = /^[a-z][a-z0-9_]{1,29}$/;
const DEFAULT_ACCESS = Object.freeze({ read: "public", create: "public", update: "public", delete: "public" });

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

const PLACEHOLDER_MARKERS = [
  "lorem", "ipsum", "dolor sit amet", "consectetur", "placeholder",
  "placeholder text", "coming soon", "under construction", "dummy",
  "dummy data", "sample text", "example text", "feature one",
  "feature two", "your company", "widget", "foo", "bar", "baz", "test 123", "asdf",
  "qwerty", "this is a starter page", "welcome to our website",
  "starter template", "fake testimonial", "fake statistic",
  "fake guarantee", "placeholder brand", "sample brand", "todo",
  "fixme", "xxx",
];

const TEXT_EXT = /\.(html?|css|js|ts|md|txt|json)$/i;

/**
 * Reject project files that still contain obvious placeholder/garbage content.
 * Keeps the published site from ever being a template, wireframe or starter page.
 */
export function rejectPlaceholderContent(files) {
  const list = Array.isArray(files) ? files : [];
  for (const f of list) {
    const path = String(f?.path || "");
    if (!TEXT_EXT.test(path)) continue;
    const lowered = String(f?.content || "").toLowerCase();
    for (const marker of PLACEHOLDER_MARKERS) {
      if (lowered.includes(marker)) {
        return { error: `${path} contains placeholder or garbage content ("${marker}"). Replace it with real, finished copy for this business.` };
      }
    }
    // HTML files that are too short or use "..." to skip sections are incomplete.
    if (/\.html?$/i.test(path)) {
      const content = String(f?.content || "");
      if (content.length < 500) {
        return { error: `${path} is too short (${content.length} characters). A real website needs a complete HTML document with a head, body, styles and visible content — not a stub.` };
      }
      // Detect HTML where the AI elided content with "..." instead of writing it out.
      if (/>\s*\.\.\.\s*</.test(content) || />\s*\.\.\.\s*<\/[a-z]+>/i.test(content)) {
        return { error: `${path} uses "..." to skip sections. Write out the full HTML with real content; never elide with dots or comments.` };
      }
    }
  }
  return null;
}

export function siteSlugBase(title) {
  return String(title || "website").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "website";
}

function normaliseAppAccess(raw, tableKey) {
  if (raw === undefined || raw === null) return { access: { ...DEFAULT_ACCESS } };
  if (typeof raw === "string") {
    const scope = raw.trim().toLowerCase();
    if (!APP_ACCESS_SCOPES.includes(scope)) {
      return { error: `app.json table ${tableKey} access must be one of: ${APP_ACCESS_SCOPES.join(", ")}.` };
    }
    return { access: { read: scope, create: scope, update: scope, delete: scope } };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { error: `app.json table ${tableKey} access must be an object with read, create, update and delete scopes.` };
  }
  for (const key of Object.keys(raw)) {
    if (!APP_ACCESS_OPS.includes(String(key).toLowerCase())) {
      return { error: `app.json table ${tableKey} access only supports read, create, update and delete (got ${key}).` };
    }
  }
  const access = {};
  for (const op of APP_ACCESS_OPS) {
    const value = raw[op] === undefined ? "none" : String(raw[op]).trim().toLowerCase();
    if (!APP_ACCESS_SCOPES.includes(value)) {
      return { error: `app.json table ${tableKey} access.${op} must be one of: ${APP_ACCESS_SCOPES.join(", ")}.` };
    }
    access[op] = value;
  }
  return { access };
}

/**
 * Validate app.json: the database tables, access rules and optional customer
 * accounts for a JD app. Shape:
 * { title, auth: { enabled, minPasswordLength },
 *   tables: [{ key, name, columns, required, unique, statuses, defaultStatus,
 *              access: { read, create, update, delete } }] }
 * Access scopes: public, auth (any signed-in app user), owner (signed-in user
 * who owns the row), admin (workspace owner/admin/manager signed into the app),
 * or none. Rows live in JD Cloud tables scoped to the site.
 */
export function cleanAppConfig(input) {
  let raw = input;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return { error: "app.json must be valid JSON." }; }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "app.json must be a JSON object with a tables list." };
  if (!Array.isArray(raw.tables) || !raw.tables.length) return { error: "app.json needs at least one table in tables." };
  if (raw.tables.length > SITE_MAX_APP_TABLES) return { error: `app.json supports at most ${SITE_MAX_APP_TABLES} tables.` };
  const authInput = raw.auth;
  const authObj = authInput && typeof authInput === "object" && !Array.isArray(authInput) ? authInput : {};
  const authRequested = authInput === true || authObj.enabled === true;
  const minAsked = Number(authObj.minPasswordLength ?? authObj.min_password_length ?? 8);
  const minPasswordLength = Number.isFinite(minAsked) ? Math.min(128, Math.max(8, Math.trunc(minAsked))) : 8;
  const tables = [];
  const seen = new Set();
  let needsAuth = authRequested;
  for (const t of raw.tables) {
    const key = String(t?.key || "").trim().toLowerCase();
    if (!KEY_RE.test(key) || seen.has(key)) return { error: `app.json table key must be 2-30 lowercase letters, digits or _ (and unique): ${key || "(empty)"}` };
    seen.add(key);
    const name = String(t?.name || key).trim().slice(0, 60) || key;
    const colsIn = Array.isArray(t?.columns) ? t.columns : [];
    if (colsIn.length > SITE_MAX_APP_COLUMNS) return { error: `app.json table ${key} supports at most ${SITE_MAX_APP_COLUMNS} columns.` };
    const columns = [];
    for (const c of colsIn) {
      const col = String(typeof c === "string" ? c : c?.key || "").trim().toLowerCase();
      if (!KEY_RE.test(col)) return { error: `Invalid column name in app.json table ${key}: ${col || "(empty)"}` };
      if (!columns.includes(col)) columns.push(col);
    }
    if (!columns.length) return { error: `app.json table ${key} needs at least one column.` };
    const pick = (list) => (Array.isArray(list) ? list : []).map((c) => String(c || "").trim().toLowerCase()).filter((c) => columns.includes(c));
    const required = pick(t?.required);
    const statuses = (Array.isArray(t?.statuses) ? t.statuses : []).map((s) => String(s || "").trim().toLowerCase()).filter(Boolean).slice(0, 12);
    const unique = (Array.isArray(t?.unique) ? t.unique : []).map((g) => (Array.isArray(g) ? g : [g]).map((c) => String(c || "").trim().toLowerCase()).filter((c) => columns.includes(c))).filter((g) => g.length).slice(0, 4);
    const asked = String(t?.defaultStatus || t?.default_status || "").trim().toLowerCase();
    const accessCheck = normaliseAppAccess(t?.access, key);
    if (accessCheck.error) return { error: accessCheck.error };
    if (APP_ACCESS_OPS.some((op) => ["auth", "owner", "admin"].includes(accessCheck.access[op]))) needsAuth = true;
    const table = { key, name, columns, required, unique, access: accessCheck.access };
    if (statuses.length) { table.statuses = statuses; table.defaultStatus = statuses.includes(asked) ? asked : statuses[0]; }
    tables.push(table);
  }
  return {
    config: {
      title: String(raw.title || "").trim().slice(0, 100),
      auth: { enabled: needsAuth, minPasswordLength },
      tables,
    },
  };
}

/** Read and validate app.json from a project's files. Returns null when absent. */
export function appConfigFromFiles(files) {
  const entry = (Array.isArray(files) ? files : []).find((f) => f && String(f.path || "").toLowerCase() === "app.json");
  if (!entry) return { config: null };
  return cleanAppConfig(entry.content);
}

export function appTableAccess(table, op) {
  const key = String(op || "").toLowerCase();
  if (!APP_ACCESS_OPS.includes(key)) return "none";
  const access = table && typeof table === "object" ? table.access : null;
  if (access && typeof access === "object" && key in access) return String(access[key] || "none").toLowerCase();
  return "public";
}

export function appAccessAllowed(scope, { user = null, ownerId = null } = {}) {
  const clean = String(scope || "public").toLowerCase();
  if (clean === "public") return true;
  if (clean === "auth") return Boolean(user?.id);
  if (clean === "owner") return Boolean(user?.id && (user.role === "admin" || (ownerId && String(ownerId) === String(user.id))));
  if (clean === "admin") return user?.role === "admin";
  return false;
}

export function appCanCreate(scope, user = null) {
  const clean = String(scope || "public").toLowerCase();
  if (clean === "public") return true;
  if (clean === "auth" || clean === "owner") return Boolean(user?.id);
  if (clean === "admin") return user?.role === "admin";
  return false;
}

/**
 * Normalise a row against a table manifest. Non-admin writers cannot choose a
 * status on create and cannot change it on update, so order/booking states are
 * controlled by an admin.
 */
export function cleanAppRow(table, raw, { existing = null, isAdmin = false } = {}) {
  const columns = Array.isArray(table?.columns) ? table.columns : [];
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const previous = existing && typeof existing === "object" && !Array.isArray(existing) ? existing : null;
  const out = {};
  for (const col of columns) {
    const hasNew = Object.prototype.hasOwnProperty.call(source, col);
    const hasOld = previous && Object.prototype.hasOwnProperty.call(previous, col);
    const value = hasNew ? source[col] : hasOld ? previous[col] : "";
    out[col] = typeof value === "string" ? value.trim().slice(0, APP_ROW_VALUE_MAX) : (value == null ? "" : String(value).trim().slice(0, APP_ROW_VALUE_MAX));
  }
  const statuses = Array.isArray(table?.statuses) ? table.statuses : [];
  if (statuses.length && columns.includes("status")) {
    const allowed = new Set(statuses.map((s) => String(s || "").toLowerCase()));
    const fallback = String(table.defaultStatus || statuses[0] || "").toLowerCase();
    const asked = String(source.status ?? "").trim().toLowerCase();
    if (isAdmin) {
      out.status = allowed.has(asked) ? asked : (previous && allowed.has(String(previous.status || "").toLowerCase()) ? String(previous.status).toLowerCase() : fallback);
    } else if (previous) {
      const prev = String(previous.status || "").toLowerCase();
      out.status = allowed.has(prev) ? prev : fallback;
    } else {
      out.status = fallback;
    }
  }
  return out;
}

export function validateAppRow(table, data, existingRows = [], excludeId = null) {
  const columns = Array.isArray(table?.columns) ? table.columns : [];
  const required = Array.isArray(table?.required) ? table.required : [];
  for (const col of required) {
    if (!String(data?.[col] ?? "").trim()) return `Missing required field: ${col}`;
  }
  const groups = Array.isArray(table?.unique) ? table.unique : [];
  const rows = Array.isArray(existingRows) ? existingRows : [];
  for (const group of groups) {
    const cols = (Array.isArray(group) ? group : [group]).filter((col) => columns.includes(col));
    if (!cols.length) continue;
    const values = cols.map((col) => String(data?.[col] ?? ""));
    if (values.every((value) => !value.trim())) continue;
    const key = values.join("\u0001");
    const clash = rows.some((row) => {
      if (excludeId && row && String(row.id || "") === String(excludeId)) return false;
      const existing = row && typeof row === "object" && row.data && typeof row.data === "object" ? row.data : (row || {});
      return cols.map((col) => String(existing?.[col] ?? "")).join("\u0001") === key;
    });
    if (clash) return "That value already exists.";
  }
  return null;
}

/**
 * Make sure every app.json table has a matching JD Cloud table and that its
 * columns follow the current manifest. Used when publishing and by the app
 * runtime when a site has not been published through the latest code path.
 */
export async function ensureSiteAppTables(admin, { schoolId, siteId = null, slug, title = "App", businessId = null, config } = {}) {
  if (!config || !Array.isArray(config.tables) || !config.tables.length) return { businessId: businessId || null, tables: [] };
  let bizId = businessId ? String(businessId) : "";
  if (!bizId) {
    const { data: biz } = await admin.from("jd_businesses").select("id").eq("school_id", schoolId).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (biz?.id) bizId = String(biz.id);
    else {
      const { data: createdBiz, error: bizErr } = await admin.from("jd_businesses").insert({
        school_id: schoolId, name: String(title || "App").slice(0, 120), industry: "general", description: "", status: "active", pinned: false, settings: {}, created_via: "manual",
      }).select("id").single();
      if (bizErr || !createdBiz?.id) return { error: "Could not prepare the app's data store." };
      bizId = String(createdBiz.id);
    }
  }
  if (siteId && bizId && !businessId) {
    await admin.from("jd_sites").update({ business_id: bizId }).eq("id", siteId).eq("school_id", schoolId);
  }
  const tables = [];
  for (const t of config.tables) {
    const systemKey = `site_${slug}_${t.key}`;
    const columns = (t.columns || []).map((c) => ({ key: c, label: c, type: "text" }));
    const name = String(t.name || t.key).slice(0, 60);
    const { data: existing } = await admin.from("jd_cloud_tables").select("id,row_count,columns,name").eq("school_id", schoolId).eq("system_key", systemKey).maybeSingle();
    if (existing?.id) {
      const sameCols = JSON.stringify(Array.isArray(existing.columns) ? existing.columns : []) === JSON.stringify(columns);
      if (!sameCols || existing.name !== name) {
        const { error } = await admin.from("jd_cloud_tables").update({ name, columns, updated_at: new Date().toISOString() }).eq("id", existing.id);
        if (error) return { error: "Could not update the app's data tables." };
      }
      tables.push({ key: t.key, tableId: String(existing.id), systemKey });
      continue;
    }
    const { data: created, error } = await admin.from("jd_cloud_tables").insert({
      school_id: schoolId, business_id: bizId, system_key: systemKey, name, description: `App data for ${slug}`, columns, row_count: 0,
    }).select("id").single();
    if (created?.id) {
      tables.push({ key: t.key, tableId: String(created.id), systemKey });
      continue;
    }
    const { data: raced } = await admin.from("jd_cloud_tables").select("id").eq("school_id", schoolId).eq("system_key", systemKey).maybeSingle();
    if (raced?.id) tables.push({ key: t.key, tableId: String(raced.id), systemKey });
    else return { error: error ? "Could not prepare the app's data tables." : "Could not prepare the app's data tables." };
  }
  return { businessId: bizId, tables };
}

function appSdk(endpoint, slug, config) {
  const tableList = config.tables.map((t) => ({ key: t.key, name: t.name, columns: t.columns, access: t.access }));
  const auth = config.auth && typeof config.auth === "object" ? config.auth : { enabled: false, minPasswordLength: 8 };
  const sdkConfig = { slug: String(slug), auth: { enabled: Boolean(auth.enabled), minPasswordLength: Number(auth.minPasswordLength) || 8 } };
  const safe = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  return `<script>(function(){var endpoint=${safe(String(endpoint))},slug=${safe(String(slug))},tables=${safe(tableList)},config=${safe(sdkConfig)};var session="",seq=0,waiting={};var ready=(function(){if(!window.parent||window.parent===window)return Promise.resolve();return new Promise(function(resolve){var id=++seq;var timer=setTimeout(function(){if(waiting[id]){delete waiting[id];resolve(null);}},1200);waiting[id]=function(value){clearTimeout(timer);resolve(typeof value==="string"?value:null);};window.parent.postMessage({type:"jd-app-storage",id:id,op:"get",key:"session"},"*");});})().then(function(token){session=token||"";});window.addEventListener("message",function(e){if(e.source!==window.parent)return;var d=e.data;if(!d||d.type!=="jd-app-storage-result"||!waiting[d.id])return;var fn=waiting[d.id];delete waiting[d.id];fn(d.value);});function persist(value){session=value||"";if(window.parent&&window.parent!==window)window.parent.postMessage({type:"jd-app-storage",id:++seq,op:value?"set":"remove",key:"session",value:value||""},"*");}function api(action,op,table,payload,extra){return ready.then(function(){var body=Object.assign({action:action,slug:slug,op:op,session:session},payload||{},extra||{});if(table)body.table=table;return fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(function(res){return res.json().catch(function(){return {};}).then(function(out){if(!res.ok||!out||!out.ok){var err=new Error((out&&out.error)||"Something went wrong. Please try again.");err.status=res.status;err.code=out&&out.code;throw err;}return out;});});});}function appRequest(op,table,payload){return api("app",op,table,payload);}function authCall(op,payload,extra){return api("app-auth",op,null,payload,extra);}window.JDApp={ready:ready,slug:slug,config:config,tables:tables,list:function(table){return appRequest("list",table,{}).then(function(o){return o.rows||[];});},get:function(table,id){return appRequest("get",table,{id:id}).then(function(o){return o.row||null;});},add:function(table,data){return appRequest("add",table,{data:data}).then(function(o){return o.row;});},update:function(table,id,data){return appRequest("update",table,{id:id,data:data}).then(function(o){return o.row;});},remove:function(table,id){return appRequest("remove",table,{id:id}).then(function(o){return o;});},auth:{signUp:function(input){input=input||{};return authCall("signup",{email:input.email,password:input.password,name:input.name}).then(function(o){persist(o.session);return o.user;});},signIn:function(input){input=input||{};return authCall("signin",{email:input.email,password:input.password}).then(function(o){persist(o.session);return o.user;});},signInAdmin:function(input){input=input||{};return authCall("signin",{email:input.email,password:input.password},{admin:true}).then(function(o){persist(o.session);return o.user;});},signOut:function(){return authCall("signout",{}).catch(function(){}).then(function(){persist("");});},currentUser:function(){return ready.then(function(){if(!session)return null;return authCall("me",{}).then(function(o){return o.user||null;}).catch(function(err){if(err&&(err.status===401||err.code==="not_signed_in")){persist("");return null;}throw err;});});},isAdmin:function(){return window.JDApp.auth.currentUser().then(function(user){return Boolean(user&&user.role==="admin");});}}};var handler=function(e){var a=e.target&&e.target.closest?e.target.closest("a[data-jd-page]"):null;if(!a)return;e.preventDefault();var page=a.getAttribute("data-jd-page");if(page&&window.parent&&window.parent!==window){window.parent.postMessage({type:"jd-site-page",page:page},"*");}};document.addEventListener("click",handler);})();</script>`;
}

export function createAppSdkScript(endpoint, slug, config) {
  if (!config || !Array.isArray(config.tables)) return "";
  return appSdk(endpoint, slug, config);
}

export function createSiteLeadFormScript(endpoint, slug) {
  const safe = (value) => JSON.stringify(String(value)).replace(/</g, "\\u003c");
  return `<script>(function(){var endpoint=${safe(endpoint)},slug=${safe(slug)};document.addEventListener("submit",function(e){var form=e.target;if(!form||!form.matches||!form.matches("form[data-jd-form],form[data-jd-lead]"))return;e.preventDefault();var data={};new FormData(form).forEach(function(value,key){if(typeof value==="string"&&Object.keys(data).length<12)data[key]=value.slice(0,500);});var button=form.querySelector("[type=submit]");if(button)button.disabled=true;fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"lead",slug:slug,data:data})}).then(function(response){return response.json().then(function(body){if(!response.ok||!body||body.ok!==true)throw new Error("submit_failed");var message=document.createElement("p");message.setAttribute("role","status");message.textContent=form.getAttribute("data-success")||"Thanks! We received your message.";form.replaceChildren(message);});}).catch(function(){if(button)button.disabled=false;var status=form.querySelector("[role=status]");if(!status){status=document.createElement("p");status.setAttribute("role","alert");form.appendChild(status);}status.textContent="We could not send your message. Please try again.";});},true);})();</script>`;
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
    const handler = createSiteLeadFormScript(endpoint, slug);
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

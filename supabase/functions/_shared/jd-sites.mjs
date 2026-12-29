// Shared rules for JD website projects: file limits, slug and the static
// compiler that turns a multi-file project into the page served at
// /sites/<slug>. Only owner-authored project files are ever compiled.
export const SITE_MAX_FILES = 12;
export const SITE_MAX_FILE_CHARS = 90000;
export const SITE_MAX_TOTAL_CHARS = 240000;
const PATH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/;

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
    if (content.length > SITE_MAX_FILE_CHARS) return { error: `${path} is too large (max ${SITE_MAX_FILE_CHARS} characters).` };
    total += content.length;
    if (total > SITE_MAX_TOTAL_CHARS) return { error: "The website project is too large." };
    files.push({ path, content });
  }
  return { files };
}

export function siteSlugBase(title) {
  return String(title || "website").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "website";
}

/** Inline the project's stylesheets and scripts into its entry page. */
export function compileSite(files, { endpoint = "", slug = "" } = {}) {
  const list = Array.isArray(files) ? files : [];
  const find = (href) => {
    const clean = String(href || "").split(/[?#]/)[0].replace(/^\.?\//, "");
    if (!clean) return null;
    return list.find((f) => f.path === clean) || list.find((f) => f.path.split("/").pop() === clean.split("/").pop()) || null;
  };
  const entry = find("index.html") || list.find((f) => /\.html?$/i.test(f.path));
  if (!entry) return "";
  let html = entry.content;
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
  // Inline the standard styles.css / app.js even if the page never linked them.
  const extras = [];
  for (const f of list) {
    if (used.has(f.path)) continue;
    if (f.path === "styles.css" || /\.css$/i.test(f.path) && !html.includes(`<style`)) extras.push(`<style>\n${f.content}\n</style>`);
    else if (f.path === "app.js" || /\.js$/i.test(f.path) && !f.path.includes("node_modules")) extras.push(`<script>\n${f.content}\n</script>`);
  }
  if (extras.length) {
    const block = extras.join("\n");
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${block}\n</body>`) : `${html}\n${block}`;
  }
  if (endpoint && slug) {
    const endpointJson = JSON.stringify(String(endpoint));
    const slugJson = JSON.stringify(String(slug));
    const handler = `<script>(function(){var endpoint=${endpointJson},slug=${slugJson};document.querySelectorAll("form[data-jd-form],form[data-jd-lead]").forEach(function(form){form.addEventListener("submit",function(e){e.preventDefault();var data={};new FormData(form).forEach(function(v,k){if(typeof v==="string")data[k]=v.slice(0,500);});var btn=form.querySelector("[type=submit]");if(btn)btn.disabled=true;fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"lead",slug:slug,data:data})}).then(function(r){return r.json();}).then(function(j){var msg=form.getAttribute("data-success")||"Thanks! We received your message.";if(j&&j.ok){form.innerHTML='<p role="status" style="margin:0;font-weight:600">'+msg+'</p>';}else{if(btn)btn.disabled=false;}}).catch(function(){if(btn)btn.disabled=false;});});});})();</script>`;
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${handler}</body>`) : `${html}\n${handler}`;
  }
  return html;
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
    if (body) notes.push({ title, body });
  }
  return { notes };
}

// jd-site — JD website projects and their public pages.
// Public actions (no sign-in): "public" serves a published site; "lead" stores
// a form message from a published site in JD Cloud.
// Signed-in actions: "get", "save", "publish" for the caller's workspace.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cleanSiteFiles, cleanSiteNotes, compileSite, compileSitePages, siteSlugBase, cleanAppConfig, appConfigFromFiles } from "../_shared/jd-sites.mjs";
import { hasModelControlTokens } from "../_shared/jd-model-text.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const WRITE_ROLES = ["owner", "admin", "manager", "staff", "contractor"];
const PUBLISH_ROLES = ["owner", "admin", "manager"];

const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

async function actor(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (token.length < 20) return null;
  const auth = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error } = await auth.auth.getUser(token);
  if (error || !authData?.user) return null;
  const { data: profile } = await admin.from("profiles").select("id,school_id,role").eq("id", authData.user.id).maybeSingle();
  if (!profile?.school_id) return null;
  return { id: String(authData.user.id), schoolId: String(profile.school_id), role: String(profile.role || "viewer") };
}

async function limited(req: Request, action: string, max: number, seconds: number) {
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim().slice(0, 80);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|jd-site|${action}`));
  const key = Array.from(new Uint8Array(bytes)).map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data, error } = await admin.rpc("consume_public_endpoint_rate_limit", { p_bucket_key: key, p_limit: max, p_window_seconds: seconds });
  return !error && data === true;
}

const siteUrl = (slug: string) => `https://james-denning.com.ng/sites/${slug}`;
const shape = (row: any) => ({
  id: String(row.id), title: String(row.title || "My Website"), slug: String(row.slug),
  files: Array.isArray(row.files) ? row.files : [], notes: Array.isArray(row.notes) ? row.notes : [], status: String(row.status || "draft"),
  url: row.status === "published" ? siteUrl(String(row.slug)) : null,
  updatedAt: row.updated_at || null,
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const action = String(b.action || "");

  if (action === "public") {
    const slug = clean(b.slug, 80).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) return json({ ok: false, error: "not_found" }, 404);
    const pageReq = clean(b.page, 90);
    const safePage = /^[A-Za-z0-9._/-]+\.html?$/i.test(pageReq) ? pageReq : "index.html";
    const { data: site, error } = await admin.from("jd_sites").select("title,compiled_html,compiled_pages,status").eq("slug", slug).eq("status", "published").maybeSingle();
    if (error) return json({ ok: false, error: "lookup_failed" }, 500);
    if (!site) return json({ ok: false, error: "not_found" }, 404);
    let html = "";
    if (site.compiled_pages && typeof site.compiled_pages === "object") html = String(site.compiled_pages[safePage] || "");
    if (!html && typeof site.compiled_html === "string" && (safePage === "index.html" || safePage === "index.htm")) html = site.compiled_html;
    if (!html) return json({ ok: false, error: "not_found" }, 404);
    return json({ ok: true, site: { title: site.title, html } });
  }

  if (action === "lead") {
    if (!(await limited(req, "lead", 20, 3600))) return json({ ok: false, error: "rate_limited" }, 429);
    const slug = clean(b.slug, 80).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) return json({ ok: false, error: "not_found" }, 404);
    const { data: site } = await admin.from("jd_sites").select("id,school_id,business_id,status").eq("slug", slug).eq("status", "published").maybeSingle();
    if (!site) return json({ ok: false, error: "not_found" }, 404);
    const raw = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data as Record<string, unknown> : {};
    const data: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw).slice(0, 12)) {
      const k = key.trim().slice(0, 40);
      if (!/^[A-Za-z0-9_ -]+$/.test(k) || typeof value !== "string") continue;
      const v = value.trim().slice(0, 500);
      if (v) data[k] = v;
    }
    if (!Object.keys(data).length) return json({ ok: false, error: "empty_message" }, 400);
    const { error: leadErr } = await admin.from("jd_site_leads").insert({ school_id: site.school_id, site_id: site.id, business_id: site.business_id || null, data });
    if (leadErr) return json({ ok: false, error: "save_failed" }, 500);
    // Backend: save the lead in the business's JD Cloud table when one fits.
    if (site.business_id) {
      try {
        const { data: tables } = await admin.from("jd_cloud_tables").select("id,name,system_key,row_count").eq("school_id", site.school_id).eq("business_id", site.business_id).order("created_at", { ascending: true }).limit(40);
        const list = Array.isArray(tables) ? tables : [];
        const target = list.find((t: any) => t.system_key === "contacts") || list.find((t: any) => /lead|contact|customer|subscriber|waitlist|enquir|inquir/i.test(String(t.name || "")));
        if (target) {
          await admin.from("jd_cloud_rows").insert({ school_id: site.school_id, business_id: site.business_id, table_id: target.id, data, source: "manual", source_ref: `website:${slug}` });
          await admin.from("jd_cloud_tables").update({ row_count: Number(target.row_count || 0) + 1, updated_at: new Date().toISOString() }).eq("id", target.id);
        }
      } catch { /* the lead is saved either way */ }
    }
    return json({ ok: true });
  }

  if (action === "app") {
    if (!(await limited(req, "app", 120, 60))) return json({ ok: false, error: "rate_limited" }, 429);
    const slug = clean(b.slug, 80).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) return json({ ok: false, error: "not_found" }, 404);
    const { data: site } = await admin.from("jd_sites").select("id,title,school_id,business_id,status,app_config").eq("slug", slug).eq("status", "published").maybeSingle();
    if (!site || !site.app_config) return json({ ok: false, error: "not_found" }, 404);
    let businessId: string | null = site.business_id ? String(site.business_id) : null;
    if (!businessId) {
      const { data: biz } = await admin.from("jd_businesses").select("id").eq("school_id", site.school_id).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (biz?.id) businessId = String(biz.id);
      else {
        const { data: nb } = await admin.from("jd_businesses").insert({ school_id: site.school_id, name: String(site.title || "App"), industry: "general", description: "", status: "active", pinned: false, settings: {}, created_via: "manual" }).select("id").single();
        if (nb?.id) businessId = String(nb.id);
      }
    }
    if (!businessId) return json({ ok: false, error: "no_business" }, 500);
    const cfg = site.app_config as { tables?: any[] };
    const tables = Array.isArray(cfg.tables) ? cfg.tables : [];
    const tableKey = clean(b.table, 40).toLowerCase();
    const tcfg = tables.find((t: any) => String(t?.key || "").toLowerCase() === tableKey);
    if (!tcfg) return json({ ok: false, error: "unknown_table" }, 400);
    const columns: string[] = Array.isArray(tcfg.columns) ? tcfg.columns.map((c: any) => String(c).toLowerCase()) : [];
    const required: string[] = Array.isArray(tcfg.required) ? tcfg.required : [];
    const statuses: string[] = Array.isArray(tcfg.statuses) ? tcfg.statuses : [];
    const defaultStatus = String(tcfg.defaultStatus || (statuses[0] || ""));
    const uniqueGroups: string[][] = Array.isArray(tcfg.unique) ? tcfg.unique : [];
    const systemKey = `site_${slug}_${tableKey}`;
    let { data: cloudTable } = await admin.from("jd_cloud_tables").select("id,row_count").eq("school_id", site.school_id).eq("system_key", systemKey).maybeSingle();
    if (!cloudTable) {
      const cols = columns.map((c) => ({ key: c, label: c, type: "text" }));
      const { data: created } = await admin.from("jd_cloud_tables").insert({ school_id: site.school_id, business_id: businessId, system_key: systemKey, name: String(tcfg.name || tableKey), description: `App data for ${slug}`, columns: cols, row_count: 0 }).select("id,row_count").single();
      cloudTable = created;
    }
    if (!cloudTable?.id) return json({ ok: false, error: "table_create_failed" }, 500);
    const tableId = String(cloudTable.id);
    const op = String(b.op || "list").toLowerCase();
    const now = new Date().toISOString();
    const cleanData = (raw: any) => {
      const out: Record<string, string> = {};
      for (const c of columns) {
        const v = raw && Object.prototype.hasOwnProperty.call(raw, c) ? raw[c] : "";
        out[c] = typeof v === "string" ? v.trim().slice(0, 500) : (v == null ? "" : String(v).trim().slice(0, 500));
      }
      if (statuses.length && columns.includes("status")) {
        if (!statuses.includes(out.status)) out.status = defaultStatus || statuses[0] || out.status;
      }
      return out;
    };
    const validate = (d: Record<string, string>, existing: any[]) => {
      for (const r of required) if (!String(d[r] || "").trim()) return `Missing required field: ${r}`;
      for (const group of uniqueGroups) {
        const cols = group.filter((c) => columns.includes(c));
        if (!cols.length) continue;
        const key = cols.map((c) => d[c]).join("\u0001");
        if (existing.some((r: any) => cols.map((c) => String((r.data || {})[c] || "")).join("\u0001") === key)) return "That value already exists.";
      }
      return null;
    };
    if (op === "list") {
      const { data: rows } = await admin.from("jd_cloud_rows").select("id,data,created_at,updated_at").eq("table_id", tableId).order("created_at", { ascending: true }).limit(2000);
      const out = (rows || []).map((r: any) => ({ id: String(r.id), ...(r.data || {}), created_at: r.created_at, updated_at: r.updated_at }));
      return json({ ok: true, rows: out });
    }
    if (op === "add") {
      const { count } = await admin.from("jd_cloud_rows").select("id", { count: "exact", head: true }).eq("table_id", tableId);
      if ((count || 0) >= 2000) return json({ ok: false, error: "This table is full (2000 rows)." }, 400);
      const raw = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data : {};
      const d = cleanData(raw);
      const { data: existing } = await admin.from("jd_cloud_rows").select("data").eq("table_id", tableId);
      const err = validate(d, existing || []);
      if (err) return json({ ok: false, error: err }, 400);
      const { data: row, error: insErr } = await admin.from("jd_cloud_rows").insert({ school_id: site.school_id, business_id: businessId, table_id: tableId, data: d, source: "app", source_ref: `app:${slug}` }).select("id,data,created_at,updated_at").single();
      if (insErr || !row) return json({ ok: false, error: "Could not save the record." }, 500);
      await admin.from("jd_cloud_tables").update({ row_count: (count || 0) + 1, updated_at: now }).eq("id", tableId);
      return json({ ok: true, row: { id: String(row.id), ...(row.data || {}) } });
    }
    if (op === "update") {
      const id = clean(b.id, 80);
      if (!id) return json({ ok: false, error: "Missing record id." }, 400);
      const { data: existingRow } = await admin.from("jd_cloud_rows").select("id,data").eq("id", id).eq("table_id", tableId).maybeSingle();
      if (!existingRow) return json({ ok: false, error: "Record not found." }, 404);
      const raw = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data : {};
      const merged = { ...(existingRow.data || {}), ...raw };
      const d = cleanData(merged);
      const { data: others } = await admin.from("jd_cloud_rows").select("data").eq("table_id", tableId).neq("id", id);
      const err = validate(d, others || []);
      if (err) return json({ ok: false, error: err }, 400);
      const { data: row, error: upErr } = await admin.from("jd_cloud_rows").update({ data: d, updated_at: now }).eq("id", id).eq("table_id", tableId).select("id,data,updated_at").single();
      if (upErr || !row) return json({ ok: false, error: "Could not update the record." }, 500);
      return json({ ok: true, row: { id: String(row.id), ...(row.data || {}) } });
    }
    if (op === "remove") {
      const id = clean(b.id, 80);
      if (!id) return json({ ok: false, error: "Missing record id." }, 400);
      const { error: delErr } = await admin.from("jd_cloud_rows").delete().eq("id", id).eq("table_id", tableId);
      if (delErr) return json({ ok: false, error: "Could not delete the record." }, 500);
      const { count } = await admin.from("jd_cloud_rows").select("id", { count: "exact", head: true }).eq("table_id", tableId);
      await admin.from("jd_cloud_tables").update({ row_count: count || 0, updated_at: now }).eq("id", tableId);
      return json({ ok: true });
    }
    return json({ ok: false, error: "Unsupported app operation." }, 400);
  }

  // Signed-in actions below.
  const who = await actor(req);
  if (!who) return json({ ok: false, error: "Sign in to continue." }, 401);

  if (action === "get") {
    const id = clean(b.id, 60);
    let query = admin.from("jd_sites").select("id,title,slug,files,notes,status,published_at,updated_at").eq("school_id", who.schoolId);
    query = UUID.test(id) ? query.eq("id", id) : query.order("updated_at", { ascending: false });
    const { data: site, error } = await query.limit(1).maybeSingle();
    if (error) return json({ ok: false, error: "Could not load the website" }, 500);
    return json({ ok: true, site: site ? shape(site) : null });
  }

  if (action === "save") {
    if (!WRITE_ROLES.includes(who.role)) return json({ ok: false, error: "You do not have permission to edit the website." }, 403);
    const checked = cleanSiteFiles(b.files);
    if (checked.error) return json({ ok: false, error: checked.error }, 400);
    const title = clean(b.title, 120) || "My Website";
    if (hasModelControlTokens(title)) return json({ ok: false, error: "The website title contained raw model control tokens." }, 400);
    const checkedNotes = cleanSiteNotes(b.notes);
    if (checkedNotes.error) return json({ ok: false, error: checkedNotes.error }, 400);
    const notes = checkedNotes.notes;
    const id = clean(b.id, 60);
    const now = new Date().toISOString();
    if (UUID.test(id)) {
      const { data: existing } = await admin.from("jd_sites").select("id,slug,status").eq("id", id).eq("school_id", who.schoolId).maybeSingle();
      if (!existing) return json({ ok: false, error: "Website not found" }, 404);
      const { data: saved, error } = await admin.from("jd_sites").update({ title, files: checked.files, ...(b.notes !== undefined ? { notes } : {}), updated_at: now }).eq("id", id).eq("school_id", who.schoolId).select("id,title,slug,files,notes,status,published_at,updated_at").single();
      if (error || !saved) return json({ ok: false, error: "Could not save the website" }, 500);
      return json({ ok: true, site: shape(saved) });
    }
    let businessId: string | null = null;
    const { data: biz } = await admin.from("jd_businesses").select("id").eq("school_id", who.schoolId).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (biz?.id) businessId = String(biz.id);
    const base = siteSlugBase(title);
    let slug = base;
    for (let n = 2; n <= 80; n += 1) {
      const { data: clash } = await admin.from("jd_sites").select("id").eq("slug", slug).maybeSingle();
      if (!clash) break;
      slug = `${base}-${n}`;
    }
    const { data: created, error } = await admin.from("jd_sites").insert({ school_id: who.schoolId, business_id: businessId, title, slug, files: checked.files, notes, status: "draft", created_by: who.id, updated_at: now }).select("id,title,slug,files,notes,status,published_at,updated_at").single();
    if (error || !created) return json({ ok: false, error: "Could not save the website" }, 500);
    return json({ ok: true, site: shape(created) });
  }

  if (action === "publish") {
    if (!PUBLISH_ROLES.includes(who.role)) return json({ ok: false, error: "Ask an owner or manager to publish the website." }, 403);
    const id = clean(b.id, 60);
    if (!UUID.test(id)) return json({ ok: false, error: "Save the website first." }, 400);
    const { data: site } = await admin.from("jd_sites").select("id,title,slug,files,notes,status").eq("id", id).eq("school_id", who.schoolId).maybeSingle();
    if (!site) return json({ ok: false, error: "Website not found" }, 404);
    const appCheck = appConfigFromFiles(site.files);
    if (appCheck.error) return json({ ok: false, error: appCheck.error }, 400);
    const compiled = compileSitePages(site.files, { endpoint: `${url}/functions/v1/jd-site`, slug: site.slug });
    const html = compiled.pages["index.html"] || Object.values(compiled.pages)[0] || "";
    if (!html) return json({ ok: false, error: "Add an index.html page before publishing." }, 400);
    const now = new Date().toISOString();
    const { data: updated, error } = await admin.from("jd_sites").update({ compiled_html: html, compiled_pages: compiled.pages, app_config: compiled.app, status: "published", published_at: now, updated_at: now }).eq("id", id).eq("school_id", who.schoolId).select("id,title,slug,files,notes,status,published_at,updated_at").single();
    if (error || !updated) return json({ ok: false, error: "Could not publish the website" }, 500);
    return json({ ok: true, site: shape(updated) });
  }

  return json({ ok: false, error: "Unsupported action" }, 400);
});

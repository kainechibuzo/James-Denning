// jd-site — JD website projects and their public pages.
// Public actions (no sign-in): "public" serves a published site; "lead" stores
// a form message from a published site in JD Cloud; "app-auth" manages customer
// accounts for a published app; "app" reads and writes app data with access
// rules from app.json.
// Signed-in actions: "get", "save", "publish" for the caller's workspace.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  appAccessAllowed, appCanCreate, appConfigFromFiles, appTableAccess, cleanAppRow,
  cleanSiteFiles, cleanSiteNotes, compileSitePages, ensureSiteAppTables, siteSlugBase, validateAppRow,
} from "../_shared/jd-sites.mjs";
import {
  abortNodeSiteRuntime, activateNodeSiteRuntime, isReactViteProject,
  deactivateNodeSiteRuntime, requestNodeSiteRuntime, requestReactSiteBuild,
} from "../_shared/jd-site-build.mjs";
import { detectSiteProjectProfile } from "../_shared/jd-site-build-contract.mjs";
import { hasModelControlTokens } from "../_shared/jd-model-text.mjs";
import {
  createAppSessionToken, hashAppPassword, hashAppSessionToken, normaliseAppEmail, verifyAppPassword,
} from "../_shared/jd-site-auth.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const SESSION_RE = /^[0-9a-f]{64}$/;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const WRITE_ROLES = ["owner", "admin", "manager", "staff", "contractor"];
const PUBLISH_ROLES = ["owner", "admin", "manager"];
const WORKSPACE_ADMIN_ROLES = ["owner", "admin", "manager"];
const SESSION_DAYS = 30;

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
  runtimeUrl: typeof row.runtime_url === "string" ? row.runtime_url : null,
  url: row.status === "published" ? siteUrl(String(row.slug)) : null,
  updatedAt: row.updated_at || null,
  buildStatus: row.build_status || null,
  buildHtml: typeof row.build_html === "string" ? row.build_html : null,
  buildLogs: typeof row.build_logs === "string" ? row.build_logs : null,
});
function validRuntimeUrl(value: unknown) {
  try {
    const runtime = new URL(String(value || ""));
    const base = new URL(Deno.env.get("JD_SITE_RUNTIME_PUBLIC_BASE_URL") || "");
    const local = ["localhost", "127.0.0.1", "::1"].includes(base.hostname);
    if (runtime.protocol !== base.protocol || runtime.port !== base.port || (runtime.protocol !== "https:" && !(local && runtime.protocol === "http:")) || runtime.username || runtime.password || runtime.search || runtime.hash || !["", "/"].includes(runtime.pathname)) return null;
    const suffix = `.${base.hostname.toLowerCase()}`;
    if (!runtime.hostname.toLowerCase().endsWith(suffix)) return null;
    const label = runtime.hostname.slice(0, -suffix.length);
    if (!/^(?:p-[0-9a-f]{32}|[a-z0-9][a-z0-9-]{1,60})$/i.test(label)) return null;
    return runtime.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}
const appUserShape = (user: any) => ({
  id: String(user.id), email: String(user.email || ""), name: String(user.name || ""), role: String(user.role || "customer"),
});

async function appSession(site: any, body: Record<string, unknown>) {
  const token = typeof body.session === "string" ? body.session.trim() : "";
  if (!SESSION_RE.test(token)) return null;
  const tokenHash = await hashAppSessionToken(token);
  const now = new Date().toISOString();
  const { data: session } = await admin.from("jd_site_sessions")
    .select("id,user_id,expires_at").eq("site_id", site.id).eq("token_hash", tokenHash).gt("expires_at", now).maybeSingle();
  if (!session?.user_id) return null;
  const { data: user } = await admin.from("jd_site_users")
    .select("id,email,name,role").eq("id", session.user_id).eq("site_id", site.id).maybeSingle();
  if (!user?.id) return null;
  return appUserShape(user);
}

async function createAppSession(site: any, user: any) {
  const token = createAppSessionToken();
  const tokenHash = await hashAppSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await admin.from("jd_site_sessions").insert({ site_id: site.id, user_id: user.id, token_hash: tokenHash, expires_at: expiresAt });
  if (error) throw new Error("Could not start the session.");
  // Keep the table bounded; expired sessions are never accepted anyway.
  try { await admin.from("jd_site_sessions").delete().eq("site_id", site.id).lt("expires_at", new Date().toISOString()); } catch { /* cleanup is best effort */ }
  return { token, expiresAt };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const action = String(b.action || "");

  if (action === "public") {
    const slug = clean(b.slug, 80).toLowerCase();
    if (!SLUG_RE.test(slug)) return json({ ok: false, error: "not_found" }, 404);
    const pageReq = clean(b.page, 90);
    const safePage = /^[A-Za-z0-9._/-]+\.html?$/i.test(pageReq) ? pageReq : "index.html";
    const { data: site, error } = await admin.from("jd_sites").select("title,compiled_html,compiled_pages,status,runtime_url").eq("slug", slug).eq("status", "published").maybeSingle();
    if (error) return json({ ok: false, error: "lookup_failed" }, 500);
    if (!site) return json({ ok: false, error: "not_found" }, 404);
    if (site.runtime_url) {
      const runtimeUrl = validRuntimeUrl(site.runtime_url);
      if (!runtimeUrl) return json({ ok: false, error: "runtime_unavailable" }, 503);
      return json({ ok: true, site: { title: site.title, html: "", runtimeUrl } });
    }
    let html = "";
    if (site.compiled_pages && typeof site.compiled_pages === "object") html = String(site.compiled_pages[safePage] || "");
    if (!html && typeof site.compiled_html === "string" && (safePage === "index.html" || safePage === "index.htm")) html = site.compiled_html;
    if (!html) return json({ ok: false, error: "not_found" }, 404);
    return json({ ok: true, site: { title: site.title, html } });
  }

  if (action === "lead") {
    if (!(await limited(req, "lead", 20, 3600))) return json({ ok: false, error: "rate_limited" }, 429);
    const slug = clean(b.slug, 80).toLowerCase();
    if (!SLUG_RE.test(slug)) return json({ ok: false, error: "not_found" }, 404);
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

  if (action === "app-auth") {
    if (!(await limited(req, "app-auth", 30, 60))) return json({ ok: false, error: "Too many attempts. Please wait a minute and try again." }, 429);
    const slug = clean(b.slug, 80).toLowerCase();
    if (!SLUG_RE.test(slug)) return json({ ok: false, error: "not_found" }, 404);
    const { data: site, error: siteErr } = await admin.from("jd_sites").select("id,title,school_id,business_id,status,app_config").eq("slug", slug).eq("status", "published").maybeSingle();
    if (siteErr) return json({ ok: false, error: "lookup_failed" }, 500);
    if (!site || !site.app_config) return json({ ok: false, error: "not_found" }, 404);
    const cfg = site.app_config as { auth?: { enabled?: boolean; minPasswordLength?: number } };
    const authCfg = cfg.auth && typeof cfg.auth === "object" ? cfg.auth : { enabled: false, minPasswordLength: 8 };
    const op = String(b.op || "").toLowerCase();

    if (op === "me") {
      const user = await appSession(site, b);
      if (!user) return json({ ok: false, code: "not_signed_in", error: "Sign in to continue." }, 401);
      return json({ ok: true, user });
    }
    if (op === "signout") {
      const token = typeof b.session === "string" ? b.session.trim() : "";
      if (SESSION_RE.test(token)) {
        const tokenHash = await hashAppSessionToken(token);
        await admin.from("jd_site_sessions").delete().eq("site_id", site.id).eq("token_hash", tokenHash);
      }
      return json({ ok: true });
    }
    if (op === "signup") {
      if (!authCfg.enabled) return json({ ok: false, error: "Accounts are not enabled for this app." }, 400);
      const email = normaliseAppEmail(b.email);
      if (!email) return json({ ok: false, error: "Enter a valid email address." }, 400);
      const password = typeof b.password === "string" ? b.password : "";
      const minLength = Math.max(8, Number(authCfg.minPasswordLength) || 8);
      if (password.length < minLength) return json({ ok: false, error: `Use a password with at least ${minLength} characters.` }, 400);
      if (password.length > 200) return json({ ok: false, error: "That password is too long." }, 400);
      const name = clean(b.name, 80);
      const { data: existing } = await admin.from("jd_site_users").select("id").eq("site_id", site.id).eq("email", email).maybeSingle();
      if (existing) return json({ ok: false, error: "An account with this email already exists. Sign in instead." }, 409);
      const passwordHash = await hashAppPassword(password);
      const { data: created, error: createErr } = await admin.from("jd_site_users")
        .insert({ school_id: site.school_id, site_id: site.id, email, name, password_hash: passwordHash, role: "customer" })
        .select("id,email,name,role").single();
      if (createErr || !created) return json({ ok: false, error: "An account with this email already exists. Sign in instead." }, 409);
      try {
        const session = await createAppSession(site, created);
        return json({ ok: true, user: appUserShape(created), session: session.token, expires_at: session.expiresAt });
      } catch {
        return json({ ok: false, error: "Your account was created, but signing in failed. Please sign in." }, 500);
      }
    }
    if (op === "signin") {
      if (!authCfg.enabled) return json({ ok: false, error: "Accounts are not enabled for this app." }, 400);
      const email = normaliseAppEmail(b.email);
      const password = typeof b.password === "string" ? b.password : "";
      if (!email || !password) return json({ ok: false, error: "Enter your email and password." }, 400);
      if (b.admin === true) {
        const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: signed, error: signErr } = await authClient.auth.signInWithPassword({ email, password });
        if (signErr || !signed?.user) return json({ ok: false, error: "Email or password is incorrect." }, 401);
        const { data: profile } = await admin.from("profiles").select("id,school_id,role").eq("id", signed.user.id).maybeSingle();
        if (!profile || String(profile.school_id || "") !== String(site.school_id) || !WORKSPACE_ADMIN_ROLES.includes(String(profile.role || ""))) {
          return json({ ok: false, error: "This account cannot manage this app." }, 403);
        }
        let { data: appUser } = await admin.from("jd_site_users").select("id,email,name,role").eq("site_id", site.id).eq("email", email).maybeSingle();
        if (appUser?.id) {
          if (appUser.role !== "admin") {
            // Drop any customer sessions before granting admin so a customer
            // account created with this email cannot inherit admin access.
            await admin.from("jd_site_sessions").delete().eq("site_id", site.id).eq("user_id", appUser.id);
            const { data: upgraded } = await admin.from("jd_site_users")
              .update({ role: "admin", password_hash: null, updated_at: new Date().toISOString() })
              .eq("id", appUser.id).select("id,email,name,role").single();
            if (upgraded) appUser = upgraded;
          }
        } else {
          const name = clean(signed.user.user_metadata?.full_name || signed.user.user_metadata?.name || email.split("@")[0], 80);
          const { data: inserted, error: insertErr } = await admin.from("jd_site_users")
            .insert({ school_id: site.school_id, site_id: site.id, email, name, password_hash: null, role: "admin" })
            .select("id,email,name,role").single();
          if (insertErr || !inserted) return json({ ok: false, error: "Could not sign in. Please try again." }, 500);
          appUser = inserted;
        }
        const session = await createAppSession(site, appUser);
        return json({ ok: true, user: appUserShape(appUser), session: session.token, expires_at: session.expiresAt });
      }
      const { data: user } = await admin.from("jd_site_users")
        .select("id,email,name,role,password_hash").eq("site_id", site.id).eq("email", email).maybeSingle();
      const valid = user?.password_hash ? await verifyAppPassword(password, user.password_hash) : false;
      if (!user || !valid) return json({ ok: false, error: "Email or password is incorrect." }, 401);
      const session = await createAppSession(site, user);
      return json({ ok: true, user: appUserShape(user), session: session.token, expires_at: session.expiresAt });
    }
    return json({ ok: false, error: "Unsupported account action." }, 400);
  }

  if (action === "app") {
    if (!(await limited(req, "app", 120, 60))) return json({ ok: false, error: "Too many requests. Please wait a moment and try again." }, 429);
    const slug = clean(b.slug, 80).toLowerCase();
    if (!SLUG_RE.test(slug)) return json({ ok: false, error: "not_found" }, 404);
    const { data: site, error: siteErr } = await admin.from("jd_sites").select("id,title,school_id,business_id,status,app_config").eq("slug", slug).eq("status", "published").maybeSingle();
    if (siteErr) return json({ ok: false, error: "lookup_failed" }, 500);
    if (!site || !site.app_config) return json({ ok: false, error: "not_found" }, 404);
    const cfg = site.app_config as { tables?: any[]; auth?: { enabled?: boolean } };
    const tables = Array.isArray(cfg.tables) ? cfg.tables : [];
    const tableKey = clean(b.table, 40).toLowerCase();
    const tcfg = tables.find((t: any) => String(t?.key || "").toLowerCase() === tableKey);
    if (!tcfg) return json({ ok: false, error: "unknown_table" }, 400);
    const op = String(b.op || "list").toLowerCase();
    const accessOp = op === "add" ? "create" : op === "remove" ? "delete" : op;
    const readLike = op === "list" || op === "get";
    const scope = appTableAccess(tcfg, readLike ? "read" : accessOp);
    const user = await appSession(site, b);

    if (scope === "none") return json({ ok: false, error: "This action is not available." }, 403);
    if (scope === "admin" && user?.role !== "admin") {
      return json({ ok: false, code: "admin_required", error: user ? "This action is for the app admin." : "Sign in as the app admin to continue." }, user ? 403 : 401);
    }
    if ((scope === "auth" || scope === "owner") && !user?.id) {
      return json({ ok: false, code: "not_signed_in", error: "Sign in to continue." }, 401);
    }
    if (op === "add" && !appCanCreate(scope, user)) {
      if (!user) return json({ ok: false, code: "not_signed_in", error: "Sign in to continue." }, 401);
      return json({ ok: false, error: "You cannot add records to this table." }, 403);
    }

    // Make sure this table and its JD Cloud backing exist. Most requests reuse
    // the table published earlier and only compare its columns to the manifest.
    const systemKey = `site_${slug}_${tableKey}`;
    let businessId: string | null = site.business_id ? String(site.business_id) : null;
    let tableId = "";
    const expectedColumns = (Array.isArray(tcfg.columns) ? tcfg.columns : []).map((c: any) => ({ key: String(c), label: String(c), type: "text" }));
    const expectedName = String(tcfg.name || tableKey).slice(0, 60);
    if (businessId) {
      const { data: existingTable } = await admin.from("jd_cloud_tables").select("id,name,columns").eq("school_id", site.school_id).eq("system_key", systemKey).maybeSingle();
      if (existingTable?.id) {
        tableId = String(existingTable.id);
        if (existingTable.name !== expectedName || JSON.stringify(Array.isArray(existingTable.columns) ? existingTable.columns : []) !== JSON.stringify(expectedColumns)) {
          await admin.from("jd_cloud_tables").update({ name: expectedName, columns: expectedColumns, updated_at: new Date().toISOString() }).eq("id", tableId);
        }
      }
    }
    if (!tableId) {
      const ensured = await ensureSiteAppTables(admin, {
        schoolId: site.school_id, siteId: site.id, slug, title: site.title, businessId, config: cfg,
      });
      if (ensured.error) return json({ ok: false, error: ensured.error }, 500);
      businessId = ensured.businessId || businessId;
      const tableRef = ensured.tables.find((t: any) => t.key === tableKey);
      tableId = String(tableRef?.tableId || "");
    }
    if (!tableId || !businessId) return json({ ok: false, error: "table_create_failed" }, 500);
    const now = new Date().toISOString();
    const shapeRow = (r: any) => ({ ...(r.data || {}), id: String(r.id), created_at: r.created_at, updated_at: r.updated_at });
    const existingRows = async (excludeId: string | null = null) => {
      const { data } = await admin.from("jd_cloud_rows").select("id,data").eq("table_id", tableId);
      return (data || []).filter((r: any) => !excludeId || String(r.id) !== String(excludeId));
    };

    if (op === "list") {
      let query = admin.from("jd_cloud_rows").select("id,data,created_at,updated_at,owner_id").eq("table_id", tableId).order("created_at", { ascending: true }).limit(2000);
      if (scope === "owner" && user?.role !== "admin") query = query.eq("owner_id", user!.id);
      const { data: rows, error } = await query;
      if (error) return json({ ok: false, error: "Could not read the records." }, 500);
      return json({ ok: true, rows: (rows || []).map(shapeRow) });
    }

    if (op === "get") {
      const id = clean(b.id, 80);
      if (!id) return json({ ok: false, error: "Missing record id." }, 400);
      const { data: row } = await admin.from("jd_cloud_rows").select("id,data,created_at,updated_at,owner_id").eq("id", id).eq("table_id", tableId).maybeSingle();
      if (!row) return json({ ok: false, error: "Record not found." }, 404);
      if (!appAccessAllowed(scope, { user, ownerId: row.owner_id })) {
        return json({ ok: false, code: user ? "forbidden" : "not_signed_in", error: user ? "You cannot view this record." : "Sign in to continue." }, user ? 403 : 401);
      }
      return json({ ok: true, row: shapeRow(row) });
    }

    if (op === "add") {
      const { count } = await admin.from("jd_cloud_rows").select("id", { count: "exact", head: true }).eq("table_id", tableId);
      if ((count || 0) >= 2000) return json({ ok: false, error: "This table is full (2000 rows)." }, 400);
      const raw = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data : {};
      const isAdmin = user?.role === "admin";
      const cleaned = cleanAppRow(tcfg, raw, { isAdmin });
      const err = validateAppRow(tcfg, cleaned, await existingRows());
      if (err) return json({ ok: false, error: err }, 400);
      const { data: row, error: insErr } = await admin.from("jd_cloud_rows")
        .insert({ school_id: site.school_id, business_id: businessId, table_id: tableId, data: cleaned, owner_id: user?.id || null, source: "app", source_ref: `app:${slug}` })
        .select("id,data,created_at,updated_at").single();
      if (insErr || !row) return json({ ok: false, error: "Could not save the record." }, 500);
      const { count: rowCount } = await admin.from("jd_cloud_rows").select("id", { count: "exact", head: true }).eq("table_id", tableId);
      await admin.from("jd_cloud_tables").update({ row_count: rowCount || 0, updated_at: now }).eq("id", tableId);
      return json({ ok: true, row: shapeRow(row) });
    }

    if (op === "update") {
      const id = clean(b.id, 80);
      if (!id) return json({ ok: false, error: "Missing record id." }, 400);
      const { data: existingRow } = await admin.from("jd_cloud_rows").select("id,data,owner_id").eq("id", id).eq("table_id", tableId).maybeSingle();
      if (!existingRow) return json({ ok: false, error: "Record not found." }, 404);
      if (!appAccessAllowed(scope, { user, ownerId: existingRow.owner_id })) {
        return json({ ok: false, code: user ? "forbidden" : "not_signed_in", error: user ? "You cannot change this record." : "Sign in to continue." }, user ? 403 : 401);
      }
      const raw = b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data : {};
      const cleaned = cleanAppRow(tcfg, raw, { existing: existingRow.data || {}, isAdmin: user?.role === "admin" });
      const err = validateAppRow(tcfg, cleaned, await existingRows(id), id);
      if (err) return json({ ok: false, error: err }, 400);
      const { data: row, error: upErr } = await admin.from("jd_cloud_rows")
        .update({ data: cleaned, updated_at: now }).eq("id", id).eq("table_id", tableId).select("id,data,created_at,updated_at").single();
      if (upErr || !row) return json({ ok: false, error: "Could not update the record." }, 500);
      return json({ ok: true, row: shapeRow(row) });
    }

    if (op === "remove") {
      const id = clean(b.id, 80);
      if (!id) return json({ ok: false, error: "Missing record id." }, 400);
      const { data: existingRow } = await admin.from("jd_cloud_rows").select("id,owner_id").eq("id", id).eq("table_id", tableId).maybeSingle();
      if (!existingRow) return json({ ok: false, error: "Record not found." }, 404);
      if (!appAccessAllowed(scope, { user, ownerId: existingRow.owner_id })) {
        return json({ ok: false, code: user ? "forbidden" : "not_signed_in", error: user ? "You cannot delete this record." : "Sign in to continue." }, user ? 403 : 401);
      }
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
    let query = admin.from("jd_sites").select("id,title,slug,files,notes,status,runtime_url,runtime_profile,published_at,updated_at").eq("school_id", who.schoolId);
    query = UUID.test(id) ? query.eq("id", id) : query.order("updated_at", { ascending: false });
    const { data: site, error } = await query.limit(1).maybeSingle();
    if (error) return json({ ok: false, error: "Could not load the website" }, 500);
    return json({ ok: true, site: site ? shape(site) : null });
  }

  if (action === "save") {
    if (!WRITE_ROLES.includes(who.role)) return json({ ok: false, error: "You do not have permission to edit the website." }, 403);
    const checked = cleanSiteFiles(b.files);
    if (checked.error) return json({ ok: false, error: checked.error }, 400);
    const appCheck = appConfigFromFiles(checked.files);
    if (appCheck.error) return json({ ok: false, error: appCheck.error }, 400);
    const title = clean(b.title, 120) || "My Website";
    if (hasModelControlTokens(title)) return json({ ok: false, error: "The website title contained raw model control tokens." }, 400);
    const checkedNotes = cleanSiteNotes(b.notes);
    if (checkedNotes.error) return json({ ok: false, error: checkedNotes.error }, 400);
    const notes = checkedNotes.notes;
    const id = clean(b.id, 60);
    const now = new Date().toISOString();
    if (UUID.test(id)) {
      const { data: existing } = await admin.from("jd_sites").select("id,slug,status,runtime_url,runtime_profile").eq("id", id).eq("school_id", who.schoolId).maybeSingle();
      if (!existing) return json({ ok: false, error: "Website not found" }, 404);
      const { data: saved, error } = await admin.from("jd_sites").update({ title, files: checked.files, ...(b.notes !== undefined ? { notes } : {}), updated_at: now }).eq("id", id).eq("school_id", who.schoolId).select("id,title,slug,files,notes,status,runtime_url,runtime_profile,published_at,updated_at").single();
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
    const { data: created, error } = await admin.from("jd_sites").insert({ school_id: who.schoolId, business_id: businessId, title, slug, files: checked.files, notes, status: "draft", created_by: who.id, updated_at: now }).select("id,title,slug,files,notes,status,runtime_url,runtime_profile,published_at,updated_at").single();
    if (error || !created) return json({ ok: false, error: "Could not save the website" }, 500);
    return json({ ok: true, site: shape(created) });
  }

  if (action === "build") {
    if (!WRITE_ROLES.includes(who.role)) return json({ ok: false, error: "You do not have permission to build this website." }, 403);
    const id = clean(b.id, 60);
    if (!UUID.test(id)) return json({ ok: false, error: "Save the project before building it." }, 400);
    const { data: site } = await admin.from("jd_sites").select("id,slug,files").eq("id", id).eq("school_id", who.schoolId).maybeSingle();
    if (!site) return json({ ok: false, error: "Website not found" }, 404);
    const profile = detectSiteProjectProfile(site.files);
    if (profile === "react-vite") {
      const built = await requestReactSiteBuild(site.files, {
        siteId: String(site.id),
        workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
        workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
      });
      if (built.kind === "pending") {
        return json({ ok: true, build: { status: "pending", buildId: built.buildId, profile } });
      }
      if (!built.ok && built.kind === "build_failed") {
        return json({ ok: true, build: { status: "failed", error: built.error, logs: built.logs } });
      }
      if (!built.ok) return json({ ok: false, error: built.error }, built.kind === "invalid" ? 400 : 503);
      return json({ ok: true, build: { status: "completed", html: built.html, logs: built.logs, profile } });
    }
    const appCheck = appConfigFromFiles(site.files);
    if (appCheck.error) return json({ ok: false, error: appCheck.error }, 400);
    const built = await requestNodeSiteRuntime(site.files, {
      action: "preview",
      appConfig: appCheck.config,
      endpoint: `${url}/functions/v1/jd-site`,
      workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
      workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
    });
    if (!built.ok && built.kind === "build_failed") {
      return json({ ok: true, build: { status: "failed", error: built.error, logs: built.logs } });
    }
    if (!built.ok) return json({ ok: false, error: built.error }, built.kind === "invalid" ? 400 : 503);
    const previewUrl = validRuntimeUrl(built.runtimeUrl);
    if (!previewUrl) return json({ ok: false, error: "The preview runtime returned an invalid URL." }, 503);
    return json({ ok: true, build: { status: "completed", runtimeUrl: previewUrl, logs: built.logs, profile: built.profile } });
  }

  if (action === "publish") {
    if (!PUBLISH_ROLES.includes(who.role)) return json({ ok: false, error: "Ask an owner or manager to publish the website." }, 403);
    const id = clean(b.id, 60);
    if (!UUID.test(id)) return json({ ok: false, error: "Save the website first." }, 400);
    const { data: site } = await admin.from("jd_sites").select("id,title,slug,school_id,business_id,files,notes,status,runtime_url,runtime_profile,compiled_html,compiled_pages,app_config,published_at,updated_at").eq("id", id).eq("school_id", who.schoolId).maybeSingle();
    if (!site) return json({ ok: false, error: "Website not found" }, 404);
    const appCheck = appConfigFromFiles(site.files);
    if (appCheck.error) return json({ ok: false, error: appCheck.error }, 400);
    const profile = detectSiteProjectProfile(site.files);
    if (!profile && site.files.some((file: any) => String(file?.path || "").toLowerCase() === "package.json")) {
      return json({ ok: false, error: "This codebase does not match a supported runnable profile." }, 400);
    }
    if (profile && profile !== "react-vite") {
      if (appCheck.config) {
        const ensured = await ensureSiteAppTables(admin, {
          schoolId: who.schoolId, siteId: site.id, slug: site.slug, title: site.title, businessId: site.business_id || null, config: appCheck.config,
        });
        if (ensured.error) return json({ ok: false, error: ensured.error }, 500);
      }
      const prepared = await requestNodeSiteRuntime(site.files, {
        action: "prepare",
        siteId: String(site.id),
        slug: String(site.slug),
        appConfig: appCheck.config,
        endpoint: `${url}/functions/v1/jd-site`,
        workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
        workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
      });
      if (!prepared.ok) {
        return json({ ok: false, error: prepared.error, ...(prepared.kind === "build_failed" ? { logs: prepared.logs } : {}) }, prepared.kind === "build_failed" ? 422 : prepared.kind === "invalid" ? 400 : 503);
      }
      const runtimeUrl = validRuntimeUrl(prepared.runtimeUrl);
      if (!runtimeUrl || !prepared.runtimeId) {
        await abortNodeSiteRuntime({ runtimeId: prepared.runtimeId }, {
          workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
          workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
        });
        return json({ ok: false, error: "The runtime worker did not return a valid deployment." }, 503);
      }
      const now = new Date().toISOString();
      const { data: updated, error } = await admin.from("jd_sites").update({
        compiled_html: null,
        compiled_pages: {},
        app_config: appCheck.config,
        runtime_url: runtimeUrl,
        runtime_profile: profile,
        status: "published",
        published_at: now,
        updated_at: now,
      }).eq("id", id).eq("school_id", who.schoolId).select("id,title,slug,files,notes,status,runtime_url,runtime_profile,published_at,updated_at").single();
      if (error || !updated) {
        await abortNodeSiteRuntime({ runtimeId: prepared.runtimeId }, {
          workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
          workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
        });
        return json({ ok: false, error: "Could not publish the Node application." }, 500);
      }
      const workerOptions = {
        workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
        workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
      };
      const activated = await activateNodeSiteRuntime(
        { runtimeId: prepared.runtimeId, siteId: String(site.id), slug: String(site.slug) },
        workerOptions,
      );
      if (!activated.ok) {
        const { error: rollbackError } = await admin.from("jd_sites").update({
          compiled_html: site.compiled_html,
          compiled_pages: site.compiled_pages || {},
          app_config: site.app_config,
          runtime_url: site.runtime_url,
          runtime_profile: site.runtime_profile,
          status: site.status,
          published_at: site.published_at,
          updated_at: site.updated_at,
        }).eq("id", id).eq("school_id", who.schoolId);
        await abortNodeSiteRuntime({ runtimeId: prepared.runtimeId }, workerOptions);
        if (rollbackError) return json({ ok: false, error: "Runtime activation failed and the published site could not be restored. Contact support." }, 500);
        return json({ ok: false, error: "The Node application was built but could not be activated." }, 503);
      }
      return json({ ok: true, site: shape(updated) });
    }
    let filesToCompile = site.files;
    if (isReactViteProject(site.files)) {
      const built = await requestReactSiteBuild(site.files, {
        workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"),
        workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET"),
      });
      if (!built.ok) {
        return json({ ok: false, error: built.error, ...(built.kind === "build_failed" ? { logs: built.logs } : {}) }, built.kind === "build_failed" ? 422 : built.kind === "invalid" ? 400 : 503);
      }
      filesToCompile = [
        { path: "index.html", content: built.html },
        ...site.files.filter((file: any) => String(file?.path || "").toLowerCase() === "app.json"),
      ];
    }
    const compiled = compileSitePages(filesToCompile, { endpoint: `${url}/functions/v1/jd-site`, slug: site.slug });
    const html = compiled.pages["index.html"] || Object.values(compiled.pages)[0] || "";
    if (!html) return json({ ok: false, error: "Add an index.html page before publishing." }, 400);
    if (compiled.app) {
      const ensured = await ensureSiteAppTables(admin, {
        schoolId: who.schoolId, siteId: site.id, slug: site.slug, title: site.title, businessId: site.business_id || null, config: compiled.app,
      });
      if (ensured.error) return json({ ok: false, error: ensured.error }, 500);
    }
    const now = new Date().toISOString();
    const { data: updated, error } = await admin.from("jd_sites").update({ compiled_html: html, compiled_pages: compiled.pages, app_config: compiled.app, runtime_url: null, runtime_profile: null, status: "published", published_at: now, updated_at: now }).eq("id", id).eq("school_id", who.schoolId).select("id,title,slug,files,notes,status,runtime_url,runtime_profile,published_at,updated_at").single();
    if (error || !updated) return json({ ok: false, error: "Could not publish the website" }, 500);
    let runtimeCleanupWarning: string | undefined;
    if (site.runtime_url) {
      const deactivated = await deactivateNodeSiteRuntime(
        { siteId: String(site.id), slug: String(site.slug) },
        { workerUrl: Deno.env.get("JD_SITE_BUILD_WORKER_URL"), workerSecret: Deno.env.get("JD_SITE_BUILD_WORKER_SECRET") },
      );
      if (!deactivated.ok) runtimeCleanupWarning = "The published static site is live, but its previous Node runtime may need cleanup.";
    }
    return json({ ok: true, site: shape(updated), ...(runtimeCleanupWarning ? { warning: runtimeCleanupWarning } : {}) });
  }

  return json({ ok: false, error: "Unsupported action" }, 400);
});

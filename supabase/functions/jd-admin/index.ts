// jd-admin — workspace administration records that have no dedicated function:
// notification/digest settings, the notification inbox, outbound email logs,
// the audit trail, role permissions, workspace settings, maintenance tasks,
// conversation management, profile updates, organisation creation and the
// public-careers hiring marketplace (roles, applications, messages, hires,
// quota entries). Privileged reads/writes go through the service role after
// bearer-token authentication and an explicit role check — never the anon key.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const ADMIN_ROLES = ["owner", "admin"] as const;
const MANAGER_ROLES = ["owner", "admin", "manager"] as const;
const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const NOTIFY_KEY = "admin_notifications";
const NOTIFY_DEFAULTS = {
  emails: "", threshold: 5, role_change: true, failed_logins: true,
  digest: false, recipient: "", hour: 8, frequency: "daily", day: "monday",
  logins: true, staff: true, settings: true, lastSent: "",
};

// UI pipeline stages -> hiring_applications.status check constraint.
const APP_STAGE: Record<string, string> = {
  new: "new", screening: "reviewing", reviewing: "reviewing",
  interview: "negotiating", negotiating: "negotiating", offer: "negotiating",
  hired: "hired", rejected: "rejected", closed: "closed",
};
const APP_STATUS_REVERSE: Record<string, string> = {
  new: "new", reviewing: "screening", negotiating: "interview", hired: "hired", rejected: "rejected", closed: "closed",
};
const HIRE_PERIODS = ["weekly", "monthly", "quarterly", "custom"];
const HIRE_METHODS = ["manual_count", "sum", "latest_value"];
const PERMISSION_DEFAULTS: Record<string, string[]> = {
  owner: ["page:jd-chat", "page:jd-operations"],
  manager: ["page:jd-chat", "page:jd-operations"],
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Authentication required" }, 401);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !secret) return json({ error: "Admin service is not configured" }, 503);
  const auth = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authErr } = await auth.auth.getUser(token);
  if (authErr || !authData.user) return json({ error: "Invalid session" }, 401);
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileErr } = await admin.from("profiles").select("id,school_id,role,full_name").eq("id", authData.user.id).maybeSingle();
  if (profileErr || !profile?.school_id) return json({ error: "Your account is not linked to an organisation workspace" }, 403);
  const actorId = authData.user.id;
  const schoolId = profile.school_id;
  const role = String(profile.role || "");
  const needAdmin = () => ADMIN_ROLES.includes(role as any);
  const needManager = () => MANAGER_ROLES.includes(role as any);

  let payload: any;
  try { payload = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ error: "Invalid request object" }, 400);
  const action = String(payload.action || "");

  // Forward the caller's token to another edge function (send-email, send-email-batch).
  const callFunction = async (fn: string, body: unknown) => {
    const res = await fetch(`${url.replace(/\/$/, "")}/functions/v1/${fn}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };

  try {
    // ── Notification & digest settings ────────────────────────────────────
    if (action === "notifications.get") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const { data } = await admin.from("school_settings").select("value").eq("school_id", schoolId).eq("key", NOTIFY_KEY).maybeSingle();
      let stored: any = {};
      try { stored = data?.value ? JSON.parse(data.value) : {}; } catch { stored = {}; }
      return json({ settings: { ...NOTIFY_DEFAULTS, ...stored } });
    }
    if (action === "notifications.save") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const s = payload.settings && typeof payload.settings === "object" ? payload.settings : payload;
      const clean: any = {};
      for (const k of Object.keys(NOTIFY_DEFAULTS)) {
        if (k === "lastSent") continue;
        const v = (s as any)[k];
        if (v === undefined) continue;
        clean[k] = typeof NOTIFY_DEFAULTS[k as keyof typeof NOTIFY_DEFAULTS] === "boolean" ? v === true || v === "true" || v === "on"
          : typeof NOTIFY_DEFAULTS[k as keyof typeof NOTIFY_DEFAULTS] === "number" ? Number(v) || 0
          : text(v, k === "emails" || k === "recipient" ? 500 : 40);
      }
      if (clean.hour !== undefined) clean.hour = Math.min(23, Math.max(0, clean.hour));
      const { error } = await admin.from("school_settings").upsert({ school_id: schoolId, key: NOTIFY_KEY, value: JSON.stringify(clean), updated_at: new Date().toISOString() }, { onConflict: "school_id,key" });
      if (error) return json({ error: "Could not save notification settings" }, 500);
      return json({ saved: true });
    }
    if (action === "notifications.test") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const { data: row } = await admin.from("school_settings").select("value").eq("school_id", schoolId).eq("key", NOTIFY_KEY).maybeSingle();
      let s: any = {};
      try { s = row?.value ? JSON.parse(row.value) : {}; } catch { s = {}; }
      const digest = payload.digest === true;
      const to = text(s.recipient || s.emails?.split(",")[0] || "", 254);
      if (!isEmail(to)) return json({ error: "Set a recipient email in notification settings first." }, 400);
      const result = await callFunction("send-email", {
        to, subject: digest ? "JAMES-DENNING digest test" : "JAMES-DENNING alert test",
        html: `<p>This is a test ${digest ? "digest" : "alert"} from your JAMES-DENNING workspace.</p>`,
      });
      if (result.status >= 400 || result.data?.error) return json({ error: String(result.data?.error || "Test email could not be sent") }, result.status >= 400 ? result.status : 502);
      if (!digest) await admin.from("school_settings").upsert({ school_id: schoolId, key: NOTIFY_KEY, value: JSON.stringify({ ...NOTIFY_DEFAULTS, ...s, lastSent: new Date().toISOString() }), updated_at: new Date().toISOString() }, { onConflict: "school_id,key" });
      return json({ sent: true, to });
    }

    // ── Inbox (notifications table) ───────────────────────────────────────
    if (action === "inbox.list") {
      const { data, error } = await admin.from("notifications")
        .select("id,title,body,link_page,read_at,created_at")
        .eq("school_id", schoolId).in("recipient_id", [actorId, "admin"])
        .order("created_at", { ascending: false }).limit(50);
      if (error) return json({ error: "Could not load notifications" }, 500);
      return json({
        items: (data || []).map((n: any) => ({
          id: String(n.id), text: [n.title, n.body].filter(Boolean).join(" — ") || "Notification",
          at: n.created_at, read: !!n.read_at, route: n.link_page || null,
        })),
      });
    }
    if (action === "inbox.read") {
      let q = admin.from("notifications").update({ read_at: new Date().toISOString() }).eq("school_id", schoolId).is("read_at", null);
      q = payload.id ? q.eq("id", payload.id) : q.in("recipient_id", [actorId, "admin"]);
      const { error } = await q;
      if (error) return json({ error: "Could not update notifications" }, 500);
      return json({ read: true });
    }

    // ── Email logs (email_queue; admins only) ─────────────────────────────
    if (action === "mail.list") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const { data, error } = await admin.from("email_queue")
        .select("id,batch_id,to_email,subject,html,status,error_message,created_at,processed_at")
        .eq("school_id", schoolId).order("created_at", { ascending: false }).limit(200);
      if (error) return json({ error: "Could not load email logs" }, 500);
      return json({
        items: (data || []).map((m: any) => ({
          id: String(m.id), to: m.to_email, subject: m.subject || "", batch: m.batch_id,
          status: m.status === "sent" ? "sent" : m.status === "failed" ? "failed" : "queued",
          at: m.processed_at || m.created_at, body: typeof m.html === "string" ? m.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500) : "",
        })),
      });
    }
    if (action === "mail.delete") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      if (Array.isArray(payload.ids) && payload.ids.length) {
        const ids = payload.ids.map((v: any) => Number(v)).filter((n: number) => Number.isInteger(n));
        if (!ids.length) return json({ error: "No valid log ids" }, 400);
        const { error } = await admin.from("email_queue").delete().eq("school_id", schoolId).in("id", ids);
        if (error) return json({ error: "Could not delete logs" }, 500);
        return json({ deleted: ids.length });
      }
      const days = Math.min(3650, Math.max(1, Number(payload.olderThanDays) || 30));
      const cutoff = new Date(Date.now() - days * 864e5).toISOString();
      const { error } = await admin.from("email_queue").delete().eq("school_id", schoolId).lt("created_at", cutoff);
      if (error) return json({ error: "Could not purge logs" }, 500);
      return json({ purged: true });
    }
    if (action === "mail.retry") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const batch = text(payload.batch, 120);
      if (!batch) return json({ error: "batch is required" }, 400);
      const { data: reset, error } = await admin.from("email_queue")
        .update({ status: "pending", error_message: null, processed_at: null })
        .eq("school_id", schoolId).eq("batch_id", batch).eq("status", "failed").select("id");
      if (error) return json({ error: "Could not requeue the batch" }, 500);
      if (!reset?.length) return json({ error: "No failed emails in that batch" }, 404);
      // send-email-batch requires the caller's own token; forward it.
      const result = await callFunction("send-email-batch", { batch_id: batch, rate_per_min: 10 });
      return json({ retried: reset.length, dispatch: result.status < 400 ? "accepted" : String(result.data?.error || "dispatch failed") });
    }

    // ── Audit trail ───────────────────────────────────────────────────────
    if (action === "audit.list") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const [a, p] = await Promise.all([
        admin.from("admin_audit_log").select("id,action,entity_type,entity_name,entity_id,old_value,new_value,performed_by,performed_at").eq("school_id", schoolId).order("performed_at", { ascending: false }).limit(200),
        admin.from("permission_audit_log").select("id,action,target_role,page_id,old_value,new_value,admin_id,created_at").order("created_at", { ascending: false }).limit(100),
      ]);
      const items: any[] = [
        ...((a.data || []) as any[]).map((r) => ({
          id: `a${r.id}`, at: r.performed_at, actor: r.performed_by || "system",
          action: r.action, entity: [r.entity_type, r.entity_name || r.entity_id].filter(Boolean).join(" · ") || "workspace",
          old: r.old_value ?? null, new: r.new_value ?? null,
        })),
        ...((p.data || []) as any[]).map((r) => ({
          id: `p${r.id}`, at: r.created_at, actor: r.admin_id || "system",
          action: `permission.${r.action}`, entity: [r.target_role, r.page_id].filter(Boolean).join(" · ") || "permissions",
          old: r.old_value ?? null, new: r.new_value ?? null,
        })),
      ].sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 250);
      return json({ items });
    }

    // ── Role permissions ──────────────────────────────────────────────────
    if (action === "permissions.get") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const [rp, pa] = await Promise.all([
        admin.from("role_permissions").select("role,page_id,allowed").eq("school_id", schoolId),
        admin.from("permission_audit_log").select("action,target_role,page_id,new_value,created_at").order("created_at", { ascending: false }).limit(50),
      ]);
      if (rp.error) return json({ error: "Could not load permissions" }, 500);
      const roles: Record<string, Record<string, boolean>> = { owner: {}, manager: {} };
      for (const r of ["owner", "manager"]) for (const key of PERMISSION_DEFAULTS[r]) roles[r][key] = true;
      for (const r of (rp.data || []) as any[]) {
        if (r.role === "owner" || r.role === "manager") roles[r.role][r.page_id] = r.allowed === true;
      }
      return json({
        roles,
        log: ((pa.data || []) as any[]).map((l) => ({ text: `${l.action} ${l.target_role || ""} ${l.page_id || ""}`.trim(), at: l.created_at })),
      });
    }
    if (action === "permission.set") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const r = text(payload.role, 20);
      if (!["owner", "manager"].includes(r)) return json({ error: "Permissions can only be set for owner or manager" }, 400);
      if (payload.reset === true) {
        const defaults = PERMISSION_DEFAULTS;
        const { error } = await admin.from("role_permissions").delete().eq("school_id", schoolId).eq("role", r);
        if (error) return json({ error: "Could not reset permissions" }, 500);
        const rows = (defaults[r] || []).map((page_id) => ({ school_id: schoolId, role: r, page_id, allowed: true, updated_at: new Date().toISOString() }));
        if (rows.length) await admin.from("role_permissions").insert(rows);
        await admin.from("permission_audit_log").insert({ admin_id: actorId, action: "reset", target_role: r, new_value: "defaults" });
        return json({ saved: true });
      }
      const key = text(payload.key, 120);
      if (!key) return json({ error: "key is required" }, 400);
      const value = payload.value === true;
      const { error } = await admin.from("role_permissions").upsert(
        { school_id: schoolId, role: r, page_id: key, allowed: value, updated_at: new Date().toISOString() },
        { onConflict: "school_id,role,page_id" },
      );
      if (error) return json({ error: "Could not save permission" }, 500);
      await admin.from("permission_audit_log").insert({ admin_id: actorId, action: value ? "grant" : "revoke", target_role: r, page_id: key, new_value: String(value) });
      return json({ saved: true });
    }

    // ── Workspace settings (school_settings) ──────────────────────────────
    if (action === "settings.get") {
      const { data, error } = await admin.from("school_settings").select("key,value").eq("school_id", schoolId).limit(300);
      if (error) return json({ error: "Could not load settings" }, 500);
      const out: Record<string, any> = {};
      for (const r of (data || []) as any[]) {
        try { out[r.key] = typeof r.value === "string" && (r.value.startsWith("{") || r.value.startsWith("[")) ? JSON.parse(r.value) : r.value; }
        catch { out[r.key] = r.value; }
      }
      return json(out);
    }
    if (action === "settings.save") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const patch = payload.patch && typeof payload.patch === "object" ? payload.patch : payload;
      const rows = Object.entries(patch)
        .filter(([k]) => /^[a-z0-9_.-]{1,80}$/i.test(k) && k !== "action")
        .slice(0, 100)
        .map(([key, value]) => ({ school_id: schoolId, key, value: typeof value === "string" ? value : JSON.stringify(value), updated_at: new Date().toISOString() }));
      if (!rows.length) return json({ error: "Nothing to save" }, 400);
      const { error } = await admin.from("school_settings").upsert(rows, { onConflict: "school_id,key" });
      if (error) return json({ error: "Could not save settings" }, 500);
      await admin.from("admin_audit_log").insert({ school_id: schoolId, action: "settings.save", entity_type: "settings", performed_by: String(actorId), new_value: rows.map((r) => r.key).join(",") });
      return json({ saved: true });
    }

    // ── Maintenance tasks ─────────────────────────────────────────────────
    if (action === "maintenance.run") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const task = text(payload.task, 60);
      if (task === "expire_approvals") {
        const { error } = await admin.rpc("jd_expire_stale_approvals");
        if (error) return json({ error: "Could not expire stale approvals" }, 500);
        await admin.from("admin_audit_log").insert({ school_id: schoolId, action: "maintenance.expire_approvals", entity_type: "maintenance", performed_by: String(actorId) });
        return json({ ran: task });
      }
      return json({ error: `Unknown maintenance task "${task}"` }, 400);
    }

    // ── Operations overview (workspace-scoped counts) ─────────────────────
    if (action === "operations.overview") {
      if (!needManager()) return json({ error: "Manager access required" }, 403);
      const [openTasks, blocked, schedules, failedRuns, recentAudit] = await Promise.all([
        admin.from("jd_operational_tasks").select("id", { count: "exact", head: true }).eq("school_id", schoolId).in("status", ["queued", "in_progress", "blocked"]),
        admin.from("jd_operational_tasks").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("status", "blocked"),
        admin.from("jd_task_schedules").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("active", true),
        admin.from("jd_automation_runs").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("status", "failed"),
        admin.from("admin_audit_log").select("id,action,entity_type,performed_by,performed_at").eq("school_id", schoolId).order("performed_at", { ascending: false }).limit(10),
      ]);
      const errors = [openTasks.error, blocked.error, schedules.error, failedRuns.error].filter(Boolean);
      if (errors.length) return json({ error: "Could not load operations overview" }, 500);
      return json({
        counts: {
          "Open tasks": openTasks.count ?? 0,
          "Blocked": blocked.count ?? 0,
          "Schedules": schedules.count ?? 0,
          "Failed runs": failedRuns.count ?? 0,
        },
        recent: ((recentAudit.data || []) as any[]).map((r) => ({
          id: `a${r.id}`, action: r.action, actor: r.performed_by || "system", at: r.performed_at,
        })),
      });
    }

    // ── Conversation management (own conversations only) ──────────────────
    if (action === "conversation.update") {
      const id = text(payload.conversationId, 64);
      if (!uuid(id)) return json({ error: "conversationId is required" }, 400);
      const { data: conv } = await admin.from("jd_conversations").select("id,created_by,status").eq("id", id).eq("school_id", schoolId).maybeSingle();
      if (!conv || conv.created_by !== actorId) return json({ error: "Conversation not found" }, 404);
      if (payload.delete === true) {
        await admin.from("jd_messages").delete().eq("conversation_id", id).eq("school_id", schoolId);
        const { error } = await admin.from("jd_conversations").delete().eq("id", id).eq("school_id", schoolId);
        if (error) return json({ error: "Could not delete conversation" }, 500);
        return json({ deleted: true });
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof payload.title === "string" && payload.title.trim()) patch.title = payload.title.trim().slice(0, 200);
      if (payload.archive === true) patch.status = "archived";
      if (payload.archive === false) patch.status = "active";
      const { error } = await admin.from("jd_conversations").update(patch).eq("id", id).eq("school_id", schoolId);
      if (error) return json({ error: "Could not update conversation" }, 500);
      return json({ updated: true });
    }

    // ── Profile ───────────────────────────────────────────────────────────
    if (action === "profile.update") {
      const patch: Record<string, unknown> = {};
      if (typeof payload.name === "string" && payload.name.trim()) patch.full_name = payload.name.trim().slice(0, 120);
      if (typeof payload.phone === "string") patch.phone = payload.phone.trim().slice(0, 40);
      if (!Object.keys(patch).length) return json({ error: "Nothing to update" }, 400);
      const { error } = await admin.from("profiles").update(patch).eq("id", actorId);
      if (error) return json({ error: "Could not update profile" }, 500);
      return json({ updated: true });
    }

    // ── Organisation creation ─────────────────────────────────────────────
    if (action === "org.create") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const name = text(payload.name, 140);
      if (name.length < 2) return json({ error: "Organisation name is required" }, 400);
      const industry = text(payload.industry, 60) || "general";
      const { data: school, error } = await admin.from("schools").insert({
        name, address: text(payload.address, 300) || null, phone: text(payload.phone, 40) || null,
        admin_name: profile.full_name || null, admin_email: authData.user.email || null,
        industry_type: industry,
      }).select("id").single();
      if (error || !school) return json({ error: "Could not create organisation" }, 500);

      const rollbackOrg = async () => {
        await admin.from("workspace_memberships").delete().eq("school_id", school.id).eq("user_id", actorId);
        await admin.from("school_settings").delete().eq("school_id", school.id);
        await admin.from("schools").delete().eq("id", school.id);
      };

      const { error: memberErr } = await admin.from("workspace_memberships").upsert({
        user_id: actorId, school_id: school.id, role: "owner",
      }, { onConflict: "user_id,school_id" });
      if (memberErr) {
        await rollbackOrg();
        return json({ error: "Could not link the organisation to your account" }, 500);
      }

      const { error: settingsErr } = await admin.from("school_settings").upsert([
        { school_id: school.id, key: "workspace_type", value: "business" },
        { school_id: school.id, key: "industry", value: industry },
      ], { onConflict: "school_id,key" });
      if (settingsErr) {
        await rollbackOrg();
        return json({ error: "Could not finish organisation setup" }, 500);
      }

      const { error: switchErr } = await admin.from("profiles")
        .update({ school_id: school.id, role: "owner" }).eq("id", actorId);
      if (switchErr) {
        await rollbackOrg();
        return json({ error: "Organisation created but could not be activated" }, 500);
      }
      return json({ id: school.id, name, industry, role: "owner" });
    }

    // ── Hiring marketplace (hiring_roles / applications / messages / hires) ─
    if (action === "hiring.pipeline.get") {
      const [roles, apps, msgs, hires, entries] = await Promise.all([
        admin.from("hiring_roles").select("id,slug,title,summary,description,expectations,price_min,price_max,price_note,status,is_published,created_at,updated_at").eq("school_id", schoolId).order("created_at", { ascending: false }),
        admin.from("hiring_applications").select("id,role_id,applicant_name,applicant_email,applicant_phone,qualifications,asking_price,asking_price_note,status,created_at,updated_at").eq("school_id", schoolId).order("created_at", { ascending: false }).limit(300),
        admin.from("hiring_messages").select("id,application_id,sender,sender_name,body,created_at").eq("school_id", schoolId).order("id", { ascending: true }).limit(1000),
        admin.from("hires").select("id,application_id,role_id,hire_name,contact_email,status,quota_metric,quota_unit,quota_target,quota_period,quota_measure_method,quota_start,quota_end,created_at").eq("school_id", schoolId).order("created_at", { ascending: false }),
        admin.from("hire_quota_entries").select("id,hire_id,value,note,recorded_at").eq("school_id", schoolId).order("recorded_at", { ascending: false }).limit(1000),
      ]);
      if (roles.error || apps.error) return json({ error: "Could not load hiring records" }, 500);
      const byApp = new Map<string, any[]>();
      for (const m of (msgs.data || []) as any[]) {
        const list = byApp.get(String(m.application_id)) || [];
        list.push({ from: m.sender === "owner" ? "owner" : "candidate", text: m.body, at: m.created_at });
        byApp.set(String(m.application_id), list);
      }
      const byHire = new Map<string, any[]>();
      for (const e of (entries.data || []) as any[]) {
        const list = byHire.get(String(e.hire_id)) || [];
        list.push({ value: Number(e.value), note: e.note, at: e.recorded_at });
        byHire.set(String(e.hire_id), list);
      }
      const priceRange = (r: any) => {
        if (r.price_min != null && r.price_max != null) return `${r.price_min}–${r.price_max}`;
        if (r.price_min != null) return `from ${r.price_min}`;
        return "";
      };
      return json({
        enabled: true,
        roles: (roles.data || []).map((r: any) => ({
          id: String(r.id), slug: r.slug, title: r.title, summary: r.summary, description: r.description,
          expectations: r.expectations, priceRange: priceRange(r) || r.price_note || "", priceNote: r.price_note || "",
          published: r.is_published === true && r.status === "active", status: r.status,
        })),
        applications: (apps.data || []).map((a: any) => ({
          id: String(a.id), roleId: String(a.role_id), name: a.applicant_name, email: a.applicant_email,
          phone: a.applicant_phone, qualifications: a.qualifications,
          price: a.asking_price != null ? `${a.asking_price}${a.asking_price_note ? ` ${a.asking_price_note}` : ""}` : "",
          status: APP_STATUS_REVERSE[a.status] || a.status,
          messages: byApp.get(String(a.id)) || [],
        })),
        hires: (hires.data || []).map((h: any) => {
          const list = byHire.get(String(h.id)) || [];
          return {
            id: String(h.id), applicationId: String(h.application_id), roleId: String(h.role_id), name: h.hire_name,
            status: h.status,
            quota: { metric: h.quota_metric, unit: h.quota_unit, target: Number(h.quota_target), period: h.quota_period, method: h.quota_measure_method },
            progress: list.reduce((n: number, e: any) => n + (Number(e.value) || 0), 0),
            entries: list,
          };
        }),
      });
    }
    if (action === "hiring.role.save") {
      if (!needManager()) return json({ error: "Manager access required" }, 403);
      const id = payload.id != null && /^\d+$/.test(String(payload.id)) ? Number(payload.id) : null;
      const title = text(payload.title, 160);
      if (title.length < 2) return json({ error: "Role title is required" }, 400);
      const slugBase = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "role";
      const row: Record<string, unknown> = {
        school_id: schoolId, title, summary: text(payload.summary, 500), description: text(payload.description, 8000),
        expectations: text(payload.expectations, 4000), price_note: text(payload.priceNote || payload.priceRange, 200),
        status: "active", updated_at: new Date().toISOString(),
      };
      if (payload.published === true || payload.published === "true") { row.is_published = true; row.status = "active"; }
      else if (payload.published === false || payload.published === "false") row.is_published = false;
      if (id) {
        if (!payload.published) row.is_published = false; // explicit unpublish handled below
        const { data: existing } = await admin.from("hiring_roles").select("id,is_published").eq("id", id).eq("school_id", schoolId).maybeSingle();
        if (!existing) return json({ error: "Role not found" }, 404);
        if (payload.published !== undefined) row.is_published = payload.published === true || payload.published === "true";
        const { error } = await admin.from("hiring_roles").update(row).eq("id", id).eq("school_id", schoolId);
        if (error) return json({ error: "Could not save role" }, 500);
        return json({ id: String(id) });
      }
      let slug = slugBase, n = 1;
      for (;;) {
        const { data: clash } = await admin.from("hiring_roles").select("id").eq("slug", slug).maybeSingle();
        if (!clash) break;
        slug = `${slugBase}-${++n}`;
        if (n > 50) return json({ error: "Could not allocate a public slug" }, 500);
      }
      row.slug = slug; row.is_published = payload.published === true || payload.published === "true";
      const { data: created, error } = await admin.from("hiring_roles").insert(row).select("id").single();
      if (error || !created) return json({ error: "Could not create role" }, 500);
      return json({ id: String(created.id), slug });
    }
    if (action === "hiring.role.delete") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const id = Number(payload.id);
      if (!Number.isInteger(id)) return json({ error: "Role id is required" }, 400);
      const { count } = await admin.from("hiring_applications").select("id", { count: "exact", head: true }).eq("role_id", id).eq("school_id", schoolId);
      if (count) return json({ error: "This role has applications and cannot be deleted" }, 409);
      const { error } = await admin.from("hiring_roles").delete().eq("id", id).eq("school_id", schoolId);
      if (error) return json({ error: "Could not delete role" }, 500);
      return json({ deleted: true });
    }
    if (action === "hiring.app.update") {
      if (!needManager()) return json({ error: "Manager access required" }, 403);
      const id = Number(payload.id);
      const stage = APP_STAGE[text(payload.status, 30)];
      if (!Number.isInteger(id) || !stage) return json({ error: "Application id and a valid stage are required" }, 400);
      const { data: updated, error } = await admin.from("hiring_applications")
        .update({ status: stage, updated_at: new Date().toISOString() }).eq("id", id).eq("school_id", schoolId).select("id,status").maybeSingle();
      if (error || !updated) return json({ error: "Application not found" }, 404);
      return json({ updated: true, status: APP_STATUS_REVERSE[updated.status] || updated.status });
    }
    if (action === "hiring.app.message") {
      if (!needManager()) return json({ error: "Manager access required" }, 403);
      const appId = Number(payload.id ?? payload.applicationId);
      const body = text(payload.text ?? payload.body, 5000);
      if (!Number.isInteger(appId) || body.length < 1) return json({ error: "Application and message are required" }, 400);
      const { data: app } = await admin.from("hiring_applications").select("id").eq("id", appId).eq("school_id", schoolId).maybeSingle();
      if (!app) return json({ error: "Application not found" }, 404);
      const { error } = await admin.from("hiring_messages").insert({
        school_id: schoolId, application_id: appId, sender: "owner",
        sender_name: profile.full_name || "Workspace", body,
      });
      if (error) return json({ error: "Could not send message" }, 500);
      return json({ sent: true });
    }
    if (action === "hiring.hire.create") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const appId = Number(payload.applicationId);
      const metric = text(payload.metric, 160), unit = text(payload.unit, 60), method = text(payload.method, 30);
      const target = Number(payload.target);
      const period = text(payload.period, 20);
      if (!Number.isInteger(appId) || metric.length < 2 || !HIRE_PERIODS.includes(period) || !HIRE_METHODS.includes(method) || !Number.isFinite(target)) {
        return json({ error: "Application, metric, period, measure method and target are required" }, 400);
      }
      const { data: app } = await admin.from("hiring_applications")
        .select("id,role_id,applicant_name,applicant_email,status").eq("id", appId).eq("school_id", schoolId).maybeSingle();
      if (!app) return json({ error: "Application not found" }, 404);
      const { data: hire, error } = await admin.from("hires").insert({
        school_id: schoolId, application_id: appId, role_id: app.role_id, hire_name: app.applicant_name,
        contact_email: app.applicant_email || "", status: "active",
        quota_metric: metric, quota_unit: unit, quota_target: target, quota_period: period,
        quota_measure_method: method, quota_start: payload.start || null, quota_end: payload.end || null,
      }).select("id").single();
      if (error || !hire) return json({ error: "Could not record the hire" }, 500);
      await admin.from("hiring_applications").update({ status: "hired", updated_at: new Date().toISOString() }).eq("id", appId).eq("school_id", schoolId);
      await admin.from("hiring_messages").insert({
        school_id: schoolId, application_id: appId, sender: "owner",
        sender_name: profile.full_name || "Workspace", body: `Hire recorded: ${metric} — target ${target} per ${period}.`,
      });
      return json({ id: String(hire.id) });
    }
    if (action === "hiring.quota.add") {
      if (!needManager()) return json({ error: "Manager access required" }, 403);
      const hireId = Number(payload.id);
      const value = Number(payload.value);
      if (!Number.isInteger(hireId) || !Number.isFinite(value)) return json({ error: "Hire and a numeric value are required" }, 400);
      const { data: hire } = await admin.from("hires").select("id,status").eq("id", hireId).eq("school_id", schoolId).maybeSingle();
      if (!hire) return json({ error: "Hire not found" }, 404);
      const { error } = await admin.from("hire_quota_entries").insert({
        school_id: schoolId, hire_id: hireId, value, note: text(payload.note, 500), recorded_by: String(actorId),
      });
      if (error) return json({ error: "Could not record progress" }, 500);
      return json({ recorded: true });
    }
    if (action === "hiring.hire.end") {
      if (!needAdmin()) return json({ error: "Administrator access required" }, 403);
      const hireId = Number(payload.id);
      if (!Number.isInteger(hireId)) return json({ error: "Hire id is required" }, 400);
      const { error } = await admin.from("hires").update({ status: "ended", updated_at: new Date().toISOString() }).eq("id", hireId).eq("school_id", schoolId);
      if (error) return json({ error: "Could not end hire" }, 500);
      return json({ ended: true });
    }

    return json({ error: `Unsupported admin action "${action}"` }, 400);
  } catch (e) {
    console.error("[jd-admin]", action, e);
    return json({ error: "Admin service could not complete this request safely." }, 500);
  }
});

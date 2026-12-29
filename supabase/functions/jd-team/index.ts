// jd-team — Team room for a workspace: invites with roles, team chat, memos
// and bring-your-own agent keys. Only signed-in members of the workspace can call it.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const MANAGE_ROLES = ["owner", "admin"];
const INVITE_ROLES = ["admin", "manager", "staff", "finance", "hr", "contractor", "viewer"];
const PROVIDERS = ["openrouter", "nvidia_nim", "wekoya"];
const APP_ORIGIN = (Deno.env.get("JD_APP_ORIGIN") || "https://james-denning.com.ng").replace(/\/$/, "");

const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

async function actor(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (token.length < 20) return null;
  const auth = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error } = await auth.auth.getUser(token);
  if (error || !authData?.user) return null;
  const { data: profile } = await admin.from("profiles").select("id,school_id,role,full_name,email").eq("id", authData.user.id).maybeSingle();
  if (!profile?.school_id) return null;
  return {
    id: String(authData.user.id),
    schoolId: String(profile.school_id),
    role: String(profile.role || "viewer"),
    name: String(profile.full_name || profile.email || "Team member").slice(0, 80),
  };
}

const maskKey = (key: string) => (key.length > 8 ? `••••••••${key.slice(-4)}` : "••••••••");
const inviteShape = (row: any) => ({ id: String(row.id), email: String(row.email || ""), role: String(row.role || "staff"), status: String(row.status || "sent"), createdAt: row.created_at || null });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const action = String(b.action || "");
  const who = await actor(req);
  if (!who) return json({ ok: false, error: "Sign in to continue." }, 401);
  const canManage = MANAGE_ROLES.includes(who.role);

  if (action === "get") {
    const [membersRes, messagesRes, memosRes, invitesRes, keyRes] = await Promise.all([
      admin.from("workspace_memberships").select("user_id,role,created_at").eq("school_id", who.schoolId).limit(100),
      admin.from("jd_team_messages").select("id,author_id,author_name,body,created_at").eq("school_id", who.schoolId).order("created_at", { ascending: false }).limit(80),
      admin.from("jd_memos").select("id,title,body,created_by_name,created_at,updated_at").eq("school_id", who.schoolId).order("updated_at", { ascending: false }).limit(60),
      admin.from("jd_team_invites").select("id,email,role,status,created_at").eq("school_id", who.schoolId).order("created_at", { ascending: false }).limit(40),
      admin.from("jd_agent_keys").select("provider,api_key,model,base_url,updated_at").eq("school_id", who.schoolId).maybeSingle(),
    ]);
    const memberIds = (membersRes.data || []).map((m: any) => String(m.user_id));
    let profiles: any[] = [];
    if (memberIds.length) {
      const { data } = await admin.from("profiles").select("id,full_name,email,role").in("id", memberIds);
      profiles = data || [];
    }
    const profileById = new Map(profiles.map((p: any) => [String(p.id), p]));
    const members = (membersRes.data || []).map((m: any) => {
      const p = profileById.get(String(m.user_id)) || {};
      return { id: String(m.user_id), name: String(p.full_name || "Team member"), email: String(p.email || ""), role: String(p.role || m.role || "viewer"), isYou: String(m.user_id) === who.id };
    }).sort((x: any, y: any) => String(x.name).localeCompare(String(y.name)));
    const keyRow: any = keyRes.data;
    const key = keyRow
      ? { provider: String(keyRow.provider || "openrouter"), masked: maskKey(String(keyRow.api_key || "")), model: String(keyRow.model || ""), baseUrl: String(keyRow.base_url || ""), updatedAt: keyRow.updated_at || null }
      : null;
    return json({
      ok: true,
      canManage,
      you: { id: who.id, name: who.name, role: who.role },
      members,
      messages: (messagesRes.data || []).slice().reverse().map((m: any) => ({ id: String(m.id), authorId: String(m.author_id), authorName: String(m.author_name || "Team member"), body: String(m.body || ""), at: m.created_at || null, mine: String(m.author_id) === who.id })),
      memos: (memosRes.data || []).map((m: any) => ({ id: String(m.id), title: String(m.title || ""), body: String(m.body || ""), authorName: String(m.created_by_name || "Team member"), updatedAt: m.updated_at || m.created_at || null })),
      invites: (invitesRes.data || []).map(inviteShape),
      key,
    });
  }

  if (action === "message") {
    const body = clean(b.body, 2000);
    if (!body) return json({ ok: false, error: "Write a message first." }, 400);
    const recent = await admin.from("jd_team_messages").select("id", { count: "exact", head: true }).eq("school_id", who.schoolId).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((recent.count || 0) >= 120) return json({ ok: false, error: "The team chat is busy. Try again in a few minutes." }, 429);
    const { data, error } = await admin.from("jd_team_messages").insert({ school_id: who.schoolId, author_id: who.id, author_name: who.name, body }).select("id,author_id,author_name,body,created_at").single();
    if (error || !data) return json({ ok: false, error: "Could not send the message." }, 500);
    return json({ ok: true, message: { id: String(data.id), authorId: String(data.author_id), authorName: String(data.author_name), body: String(data.body), at: data.created_at, mine: true } });
  }

  if (action === "memoSave") {
    const title = clean(b.title, 140);
    const body = clean(b.body, 8000);
    if (!title) return json({ ok: false, error: "Add a memo title." }, 400);
    const id = clean(b.id, 60);
    const now = new Date().toISOString();
    if (UUID.test(id)) {
      const { data, error } = await admin.from("jd_memos").update({ title, body, updated_at: now }).eq("id", id).eq("school_id", who.schoolId).select("id,title,body,created_by_name,created_at,updated_at").maybeSingle();
      if (error || !data) return json({ ok: false, error: "Memo not found." }, 404);
      return json({ ok: true, memo: { id: String(data.id), title: data.title, body: data.body, authorName: String(data.created_by_name || who.name), updatedAt: data.updated_at } });
    }
    const { data, error } = await admin.from("jd_memos").insert({ school_id: who.schoolId, title, body, created_by: who.id, created_by_name: who.name, updated_at: now }).select("id,title,body,created_by_name,created_at,updated_at").single();
    if (error || !data) return json({ ok: false, error: "Could not save the memo." }, 500);
    return json({ ok: true, memo: { id: String(data.id), title: data.title, body: data.body, authorName: String(data.created_by_name || who.name), updatedAt: data.updated_at } });
  }

  if (action === "memoDelete") {
    const id = clean(b.id, 60);
    if (!UUID.test(id)) return json({ ok: false, error: "Memo not found." }, 404);
    const { data: memo } = await admin.from("jd_memos").select("created_by").eq("id", id).eq("school_id", who.schoolId).maybeSingle();
    if (!memo) return json({ ok: false, error: "Memo not found." }, 404);
    if (!canManage && String(memo.created_by || "") !== who.id) return json({ ok: false, error: "Only the author or an owner can delete this memo." }, 403);
    const { error } = await admin.from("jd_memos").delete().eq("id", id).eq("school_id", who.schoolId);
    if (error) return json({ ok: false, error: "Could not delete the memo." }, 500);
    return json({ ok: true });
  }

  if (action === "invite") {
    if (!canManage) return json({ ok: false, error: "Ask an owner or admin to invite people." }, 403);
    const email = clean(b.email, 160).toLowerCase();
    const role = clean(b.role, 20).toLowerCase();
    if (!EMAIL.test(email)) return json({ ok: false, error: "Enter a valid email address." }, 400);
    if (!INVITE_ROLES.includes(role)) return json({ ok: false, error: "Choose a valid role." }, 400);
    // Already a member of this workspace?
    const { data: existingProfile } = await admin.from("profiles").select("id,school_id").eq("email", email).maybeSingle();
    if (existingProfile && String(existingProfile.school_id) === who.schoolId) return json({ ok: false, error: "This person is already in your workspace." }, 409);
    let userId = "";
    let emailSent = false;
    let inviteLink = "";
    if (existingProfile?.id) {
      userId = String(existingProfile.id);
    } else {
      const invited = await admin.auth.admin.inviteUserByEmail(email, {
        data: { invited_workspace_id: who.schoolId, invited_role: role },
        redirectTo: `${APP_ORIGIN}/?invite=1`,
      });
      if (invited.data?.user?.id) {
        userId = String(invited.data.user.id);
        emailSent = true;
      } else {
        // Email delivery can fail (or the account can already exist). Create the
        // account quietly and return an invite link the owner can share.
        const created = await admin.auth.admin.createUser({ email, email_confirm: false, user_metadata: { invited_workspace_id: who.schoolId, invited_role: role } });
        if (created.data?.user?.id) {
          userId = String(created.data.user.id);
          const link = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: `${APP_ORIGIN}/?invite=1` } });
          inviteLink = String((link.data as any)?.properties?.action_link || "");
        }
      }
    }
    if (userId) {
      const { data: profile } = await admin.from("profiles").select("id,school_id,role,full_name").eq("id", userId).maybeSingle();
      if (!profile) {
        await admin.from("profiles").insert({ id: userId, email, full_name: email.split("@")[0].slice(0, 60), role, school_id: who.schoolId });
      } else if (!profile.school_id) {
        await admin.from("profiles").update({ school_id: who.schoolId, role }).eq("id", userId);
      }
      const { error: memberErr } = await admin.from("workspace_memberships").upsert({ user_id: userId, school_id: who.schoolId, role }, { onConflict: "user_id,school_id" });
      if (memberErr) return json({ ok: false, error: "Could not add the member. Try again." }, 500);
    }
    const { data: invite, error } = await admin.from("jd_team_invites").upsert({
      school_id: who.schoolId, email, role, status: userId ? (emailSent ? "sent" : "added") : "failed", invited_by: who.id,
    }, { onConflict: "school_id,email" }).select("id,email,role,status,created_at").single();
    if (error || !invite) return json({ ok: false, error: "Could not save the invite." }, 500);
    const message = userId
      ? (existingProfile?.id
        ? `${email} already has an account and was added as ${role}. They can pick this workspace after signing in.`
        : emailSent
          ? `Invite email sent to ${email} as ${role}.`
          : `Account created for ${email} as ${role}. Email delivery is not available, so share the invite link.`)
      : `Invite saved for ${email}, but the account could not be created here. Ask them to sign up with this email, then invite again.`;
    return json({ ok: true, invite: inviteShape(invite), emailSent, link: inviteLink || undefined, message });
  }

  if (action === "inviteCancel") {
    if (!canManage) return json({ ok: false, error: "Ask an owner or admin to change invites." }, 403);
    const id = clean(b.id, 60);
    if (!UUID.test(id)) return json({ ok: false, error: "Invite not found." }, 404);
    const { error } = await admin.from("jd_team_invites").delete().eq("id", id).eq("school_id", who.schoolId);
    if (error) return json({ ok: false, error: "Could not remove the invite." }, 500);
    return json({ ok: true });
  }

  if (action === "keySave") {
    if (!canManage) return json({ ok: false, error: "Ask an owner or admin to change the agent key." }, 403);
    const provider = clean(b.provider, 20).toLowerCase() || "openrouter";
    if (!PROVIDERS.includes(provider)) return json({ ok: false, error: "Choose a supported provider." }, 400);
    const apiKey = clean(b.apiKey, 300);
    if (apiKey.length < 12) return json({ ok: false, error: "Paste a full API key." }, 400);
    const model = clean(b.model, 80);
    const baseUrl = clean(b.baseUrl, 200);
    if (baseUrl && !/^https:\/\/[^\s]+$/i.test(baseUrl)) return json({ ok: false, error: "Base URL must start with https://" }, 400);
    const { error } = await admin.from("jd_agent_keys").upsert({ school_id: who.schoolId, provider, api_key: apiKey, model, base_url: baseUrl, updated_by: who.id, updated_at: new Date().toISOString() }, { onConflict: "school_id" });
    if (error) return json({ ok: false, error: "Could not save the key." }, 500);
    return json({ ok: true, key: { provider, masked: maskKey(apiKey), model, baseUrl } });
  }

  if (action === "keyDelete") {
    if (!canManage) return json({ ok: false, error: "Ask an owner or admin to change the agent key." }, 403);
    const { error } = await admin.from("jd_agent_keys").delete().eq("school_id", who.schoolId);
    if (error) return json({ ok: false, error: "Could not remove the key." }, 500);
    return json({ ok: true });
  }

  return json({ ok: false, error: "Unsupported action" }, 400);
});

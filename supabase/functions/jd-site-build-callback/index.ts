// jd-site-build-callback — receives build results from GitHub Actions
// and updates the jd_sites row with build_status, build_html, build_logs.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-jd-build-callback-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const url = Deno.env.get("SUPABASE_URL")!;
const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const CALLBACK_SECRET = Deno.env.get("JD_BUILD_CALLBACK_SECRET")!;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const provided = req.headers.get("x-jd-build-callback-secret") || "";
  if (!CALLBACK_SECRET || provided !== CALLBACK_SECRET) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let b: { siteId?: string; status?: string; html?: string; logs?: string };
  try { b = await req.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }

  const { siteId, status, html, logs } = b;
  if (!siteId || !status) return json({ ok: false, error: "missing siteId or status" }, 400);
  if (!["pending", "completed", "failed"].includes(status)) return json({ ok: false, error: "invalid status" }, 400);

  const updates: Record<string, unknown> = {
    build_status: status,
    build_updated_at: new Date().toISOString(),
  };
  if (typeof html === "string") updates.build_html = html;
  if (typeof logs === "string") updates.build_logs = logs.slice(0, 20000);

  const { error } = await admin.from("jd_sites").update(updates).eq("id", siteId);
  if (error) return json({ ok: false, error: "db_update_failed", detail: error.message }, 500);

  return json({ ok: true });
});

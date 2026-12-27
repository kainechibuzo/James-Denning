// JD Cloud (a business's own data in JD) and outreach email, for the
// jd-automation Edge Function.
//
// cloud.*     reads and writes a business's tables through the jd_cloud_*
//             database functions, which check the person, the business and
//             every value. Owners, admins and managers only.
// cloud.plan.* JD Cloud plans (Free, Growth, Scale; jd-cloud-plans.mjs): a
//             quote made by the database from its own price list, then an
//             owner's or admin's approval, like specialist time. Nothing is
//             charged while charging is off.
// outreach.*  sends an approved email batch through the person's own email
//             connector in JD Connect (Resend's send-batch-emails tool): the
//             database holds back anyone who opted out, JD Connect creates the
//             approval, the person approves it in the app, and only then is
//             anything sent. Contacts are marked once the send is confirmed.
//
// Nothing here sends email from JD's own domain, and nothing is sent without
// an approval resolved by a signed-in person.
import { OUTREACH_LIMITS, mergeFields, validEmail, withOptOut } from "./jd-outreach-kit.mjs";
import { CLOUD_PAID_PLANS, CLOUD_PLAN_CHARGING_ENABLED } from "./jd-cloud-plans.mjs";

type Json = (body: unknown, status?: number) => Response;
type Input = { payload: any; admin: any; profile: { id: string; school_id: string; role: string }; actorId: string; json: Json };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const CLOUD_ROLES = new Set(["owner", "admin", "manager"]);
export const EMAIL_SEND_TOOL = "send-batch-emails";
// JD Connect stores an approval's exact arguments with the tool's schema and
// refuses more than 40 KB in all. The emails themselves get 30 KB of that.
export const APPROVAL_ARGS_BUDGET = 30000;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Database errors as plain answers the app can show. */
function answer(json: Json, error: any, fallback: string) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  if (code === "PGRST202" || code === "42883" || code === "42P01" || /does not exist|Could not find the function/i.test(message)) {
    return json({ error: "JD Cloud is not switched on for this workspace yet.", code: "backend_not_applied" }, 503);
  }
  if (code === "42501") return json({ error: message || "You don't have access to this business's data.", code: "forbidden" }, 403);
  if (code === "54000") return json({ error: message, code: "limit_reached" }, 409);
  if (code === "40001") return json({ error: `${message.replace(/\.$/, "")}.`, code: "stale" }, 409);
  if (code === "P0002") return json({ error: "That quote isn't available any more. Ask for a new one.", code: "not_found" }, 404);
  if (code === "22023" || code === "23505" || code === "55000") return json({ error: message, code: "invalid" }, 400);
  return json({ error: fallback, code: "failed" }, 500);
}

async function call(admin: any, name: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(name, args);
  return { data, error };
}

export async function handleCloud({ payload, admin, profile, actorId, json }: Input): Promise<Response> {
  if (!CLOUD_ROLES.has(String(profile.role))) return json({ error: "JD Cloud is for workspace owners, admins and managers.", code: "forbidden" }, 403);
  const action = String(payload.action || "");
  const business = payload.businessId;
  if (!isUuid(business)) return json({ error: "Choose a business first.", code: "invalid" }, 400);
  const table = payload.tableId;
  try {
    if (action === "cloud.overview") {
      const { data, error } = await call(admin, "jd_cloud_overview", { p_actor: actorId, p_business: business });
      if (error) return answer(json, error, "Could not open this business's data.");
      // The overview RPC returns only the opt-out count; load the real addresses for the opt-out list.
      const { data: sup, error: supError } = await admin.from("jd_cloud_suppressions")
        .select("address").eq("business_id", business).eq("school_id", profile.school_id)
        .order("address", { ascending: true }).limit(2000);
      if (supError) return answer(json, supError, "Could not load this business's opt-out list.");
      return json({ ...(data || {}), optOuts: (sup || []).map((r: any) => String(r.address || "")).filter(Boolean) });
    }
    if (action === "cloud.table.save") {
      if (table !== null && table !== undefined && !isUuid(table)) return json({ error: "Unknown table.", code: "invalid" }, 400);
      const columns = Array.isArray(payload.columns) ? payload.columns.slice(0, 40) : null;
      const { data, error } = await call(admin, "jd_cloud_table_save", {
        p_actor: actorId, p_business: business, p_table: table || null,
        p_name: text(payload.name, 80), p_description: text(payload.description, 300), p_columns: columns,
      });
      return error ? answer(json, error, "Could not save the table.") : json({ table: data });
    }
    if (action === "cloud.table.delete") {
      if (!isUuid(table) || payload.confirm !== true) return json({ error: "Confirm which table to delete.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_cloud_table_delete", { p_actor: actorId, p_business: business, p_table: table });
      return error ? answer(json, error, "Could not delete the table.") : json(data);
    }
    if (action === "cloud.rows.list") {
      if (!isUuid(table)) return json({ error: "Unknown table.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_cloud_rows_list", {
        p_actor: actorId, p_business: business, p_table: table, p_search: text(payload.search, 100) || null,
        p_limit: Number.isInteger(payload.limit) ? payload.limit : 50, p_offset: Number.isInteger(payload.offset) ? payload.offset : 0,
      });
      return error ? answer(json, error, "Could not load the rows.") : json(data);
    }
    if (action === "cloud.rows.save") {
      if (!isUuid(table) || !Array.isArray(payload.rows) || !payload.rows.length || payload.rows.length > 500) {
        return json({ error: "Save between 1 and 500 rows at a time.", code: "invalid" }, 400);
      }
      const source = ["manual", "import"].includes(payload.source) ? payload.source : "manual";
      const { data, error } = await call(admin, "jd_cloud_rows_save", {
        p_actor: actorId, p_business: business, p_table: table, p_rows: payload.rows, p_source: source, p_source_ref: text(payload.sourceRef, 500) || null,
      });
      return error ? answer(json, error, "Could not save the rows.") : json(data);
    }
    if (action === "cloud.rows.delete") {
      const ids = Array.isArray(payload.ids) ? payload.ids.filter(isUuid).slice(0, 500) : [];
      if (!isUuid(table) || !ids.length || payload.confirm !== true) return json({ error: "Confirm which rows to delete.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_cloud_rows_delete", { p_actor: actorId, p_business: business, p_table: table, p_ids: ids });
      return error ? answer(json, error, "Could not delete the rows.") : json(data);
    }
    if (action === "cloud.export") {
      const { data, error } = await call(admin, "jd_cloud_export", { p_actor: actorId, p_business: business });
      return error ? answer(json, error, "Could not export this business's data.") : json(data);
    }
    if (action === "cloud.plan.quote") {
      if (!isUuid(payload.requestId)) return json({ error: "A request identifier is required.", code: "invalid" }, 400);
      if (!CLOUD_PAID_PLANS.some((plan) => plan.key === payload.plan)) return json({ error: "Choose the Growth or Scale plan.", code: "invalid" }, 400);
      const source = ["cloud", "chat", "limit"].includes(payload.source) ? payload.source : "cloud";
      const { data, error } = await call(admin, "jd_cloud_plan_quote", {
        p_actor: actorId, p_business: business, p_plan: payload.plan, p_request: payload.requestId, p_source: source,
      });
      return error ? answer(json, error, "Could not prepare the quote.") : json({ quote: data, charging: CLOUD_PLAN_CHARGING_ENABLED });
    }
    if (action === "cloud.plan.approve" || action === "cloud.plan.decline") {
      if (!["owner", "admin"].includes(String(profile.role))) {
        return json({ error: "Only a workspace owner or admin can approve or decline a JD Cloud plan.", code: "forbidden" }, 403);
      }
      if (!isUuid(payload.quoteId) || payload.confirm !== true) return json({ error: "Confirm which quote you're deciding.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_cloud_plan_decide", {
        p_actor: actorId, p_quote: payload.quoteId, p_decision: action === "cloud.plan.approve" ? "approve" : "decline",
      });
      if (error) return answer(json, error, "Could not record your decision. Nothing was changed.");
      if (!data || data.business_id !== business) return json({ error: "JD couldn't confirm the result. Reload before trying again.", code: "failed" }, 502);
      return json({ receipt: data, charging: CLOUD_PLAN_CHARGING_ENABLED });
    }
    if (action === "cloud.plan.cancel") {
      if (!["owner", "admin"].includes(String(profile.role))) {
        return json({ error: "Only a workspace owner or admin can change the JD Cloud plan.", code: "forbidden" }, 403);
      }
      if (payload.confirm !== true) return json({ error: "Confirm before switching back to Free.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_cloud_plan_cancel", { p_actor: actorId, p_business: business });
      return error ? answer(json, error, "Could not change the plan. Nothing was changed.") : json(data);
    }
    if (action === "cloud.optout") {
      const addresses = Array.isArray(payload.addresses) ? payload.addresses.map((value: unknown) => text(value, 254)).filter(Boolean).slice(0, 500) : [];
      if (!addresses.length) return json({ error: "Give the email addresses.", code: "invalid" }, 400);
      const remove = payload.remove === true;
      if (remove && payload.confirm !== true) return json({ error: "Confirm before allowing emails again.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_cloud_suppress", {
        p_actor: actorId, p_business: business, p_addresses: addresses,
        p_reason: ["unsubscribed", "bounced", "complaint", "owner"].includes(payload.reason) ? payload.reason : "owner", p_remove: remove,
      });
      return error ? answer(json, error, "Could not update the opt-out list.") : json(data);
    }
    return json({ error: "Unsupported JD Cloud action", code: "invalid" }, 400);
  } catch {
    return json({ error: "JD Cloud is unavailable right now. Try again.", code: "failed" }, 500);
  }
}

// ---------------------------------------------------------------------------
// Outreach email through the person's own email connector.
// ---------------------------------------------------------------------------

/** The person's connected email tool (Resend's batch send), or null. */
export async function findEmailConnector(admin: any, schoolId: string, actorId: string) {
  const { data: servers, error } = await admin.from("jd_connector_servers")
    .select("id,name,access_owner_user_id,status").eq("school_id", schoolId).eq("status", "connected").limit(200);
  if (error) throw new Error("Could not read connections");
  const visible = (servers || []).filter((server: any) => !server.access_owner_user_id || server.access_owner_user_id === actorId);
  if (!visible.length) return null;
  const { data: tools, error: toolError } = await admin.from("jd_connector_tools")
    .select("id,server_id,name").eq("school_id", schoolId).eq("name", EMAIL_SEND_TOOL).in("server_id", visible.map((server: any) => server.id)).limit(10);
  if (toolError) throw new Error("Could not read connection tools");
  const tool = (tools || [])[0];
  if (!tool) return null;
  const server = visible.find((item: any) => item.id === tool.server_id);
  return { toolId: String(tool.id), serverId: String(tool.server_id), serverName: String(server?.name || "Email") };
}

/** The most recent outreach kit saved by an Outreach Specialist run. */
async function latestOutreachKit(admin: any, schoolId: string) {
  const { data: steps, error } = await admin.from("jd_automation_steps")
    .select("run_id,output_json,completed_at").eq("school_id", schoolId)
    .order("completed_at", { ascending: false }).limit(40);
  if (error) return null;
  for (const s of steps || []) {
    try {
      const parsed = JSON.parse(String(s.output_json?.tool_output || ""));
      const kit = parsed?.result?.outreach_kit;
      if (kit && typeof kit === "object" && !Array.isArray(kit)) return { kit, runId: s.run_id, at: s.completed_at || null };
    } catch { /* not a specialist step */ }
  }
  return null;
}

/** "Ada at Firm <ada@firm.ng>" or "ada@firm.ng": the address, and the whole as given. */
export function parseSender(value: unknown): { address: string; display: string } | null {
  const raw = text(value, 200);
  const match = raw.match(/^\s*(?:"?([^"<>]{0,80})"?\s*)?<\s*([^<>\s]+)\s*>\s*$/);
  const address = (match ? match[2] : raw).toLowerCase();
  if (!validEmail(address)) return null;
  const name = (match?.[1] || "").replace(/[\r\n"<>]/g, "").trim();
  return { address, display: name ? `${name} <${address}>` : address };
}

const headerSafe = (value: string) => value.replace(/[\r\n<>",;]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

/** The arguments for one send-batch-emails call: one personalised email per recipient. */
export function buildEmailBatch({ batchId, from, replyTo, subject, body, business, recipients }: {
  batchId: string; from: string; replyTo: string; subject: string; body: string; business: string;
  recipients: Array<{ email: string; name?: string; company?: string }>;
}) {
  const unsubscribeTo = (parseSender(replyTo)?.address || parseSender(from)?.address || "").trim();
  return {
    emails: recipients.map((recipient) => {
      const person = { name: recipient.name || "", company: recipient.company || "", business };
      const name = headerSafe(recipient.name || "");
      return {
        from,
        to: [name ? `${name} <${recipient.email}>` : recipient.email],
        subject: mergeFields(subject, person).replace(/[\r\n]+/g, " ").slice(0, 200),
        text: withOptOut(mergeFields(body, person)),
        ...(replyTo ? { replyTo: [replyTo] } : {}),
        headers: { "List-Unsubscribe": `<mailto:${unsubscribeTo}?subject=unsubscribe>` },
        tags: [{ name: "jd_batch", value: batchId }],
      };
    }),
    idempotencyKey: `jd-outreach-${batchId}`,
  };
}

async function connectToolCall(toolId: string, args: Record<string, unknown>, actorId: string) {
  const base = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !service) throw new Error("JD Connect is not configured");
  const response = await fetch(base.replace(/\/$/, "") + "/functions/v1/jd-connect", {
    method: "POST",
    headers: { Authorization: "Bearer " + service, "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ action: "tools.call", toolId, arguments: args, internalActorId: actorId }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.error) throw new Error(String(result?.error || "JD Connect did not accept the request").slice(0, 240));
  return result;
}

export async function handleOutreach({ payload, admin, profile, actorId, json }: Input): Promise<Response> {
  if (!CLOUD_ROLES.has(String(profile.role))) return json({ error: "Outreach is for workspace owners, admins and managers.", code: "forbidden" }, 403);
  const action = String(payload.action || "");
  try {
    if (action === "outreach.email.status") {
      const connector = await findEmailConnector(admin, profile.school_id, actorId);
      return json({ connected: Boolean(connector), ...(connector ? { server: connector.serverName } : {}), tool: EMAIL_SEND_TOOL, batchLimit: OUTREACH_LIMITS.batch });
    }
    if (action === "outreach.email.prepare") {
      if (payload.confirm !== true) return json({ error: "Review the emails, then confirm.", code: "invalid" }, 400);
      if (!isUuid(payload.businessId)) return json({ error: "Choose the business these emails are for.", code: "invalid" }, 400);
      const sender = parseSender(payload.from);
      if (!sender) return json({ error: "Enter the address the emails come from, on your verified sending domain.", code: "invalid" }, 400);
      const replyTo = payload.replyTo ? parseSender(payload.replyTo) : null;
      if (payload.replyTo && !replyTo) return json({ error: "The reply-to address isn't a valid email address.", code: "invalid" }, 400);
      const subject = text(payload.subject, 150);
      const body = text(payload.body, 5000);
      if (subject.length < 3 || body.length < 20) return json({ error: "Write a subject and a message of at least 20 characters.", code: "invalid" }, 400);
      const recipients = Array.isArray(payload.recipients) ? payload.recipients.slice(0, OUTREACH_LIMITS.batch + 1) : [];
      if (!recipients.length || recipients.length > OUTREACH_LIMITS.batch) return json({ error: `Send to between 1 and ${OUTREACH_LIMITS.batch} people at a time.`, code: "invalid" }, 400);
      const connector = await findEmailConnector(admin, profile.school_id, actorId);
      if (!connector) return json({ error: "Connect your email service (Resend) first, then send.", code: "email_connector_missing" }, 409);
      const { data: biz } = await admin.from("jd_businesses").select("name").eq("id", payload.businessId).eq("school_id", profile.school_id).maybeSingle();
      // One approval holds the exact emails: check they fit before anything is recorded.
      const estimate = buildEmailBatch({
        batchId: "00000000-0000-4000-8000-000000000000", from: sender.display, replyTo: replyTo?.display || "", subject, body, business: String(biz?.name || ""),
        recipients: recipients.map((item: any) => ({ email: text(item?.email, 254), name: text(item?.name, 120), company: text(item?.company, 120) })),
      });
      const size = JSON.stringify(estimate).length;
      if (size > APPROVAL_ARGS_BUDGET) {
        const fit = Math.max(1, Math.floor(APPROVAL_ARGS_BUDGET / Math.ceil(size / recipients.length)));
        return json({ error: `These emails are too long to approve in one batch. Send to ${fit} ${fit === 1 ? "person" : "people"} at a time, or shorten the message. Nothing was sent.`, code: "batch_too_large", fit }, 413);
      }
      const prepared = await call(admin, "jd_outreach_batch_prepare", {
        p_actor: actorId, p_business: payload.businessId, p_run: isUuid(payload.runId) ? payload.runId : null, p_subject: subject,
        p_recipients: recipients.map((item: any) => ({ email: text(item?.email, 254), name: text(item?.name, 120), company: text(item?.company, 120) })),
        p_save_contacts: payload.saveContacts !== false,
      });
      if (prepared.error) return answer(json, prepared.error, "Could not prepare the emails.");
      const batchId = prepared.data?.batch_id;
      const blocked = Array.isArray(prepared.data?.blocked) ? prepared.data.blocked : [];
      if (!isUuid(batchId)) return json({ error: "Nobody on this list can be emailed: they opted out or the addresses are invalid.", code: "nobody_to_email", blocked }, 409);
      const allowed = prepared.data.allowed as Array<{ email: string; name: string; company: string }>;
      const args = buildEmailBatch({ batchId, from: sender.display, replyTo: replyTo?.display || "", subject, body, business: String(biz?.name || ""), recipients: allowed });
      let requested: any;
      try {
        requested = await connectToolCall(connector.toolId, args, actorId);
      } catch (error) {
        await call(admin, "jd_outreach_batch_attach", { p_actor: actorId, p_batch: batchId, p_server: null, p_approval: null });
        return json({ error: `Your email connection didn't accept the request: ${error instanceof Error ? error.message : "unknown error"}. Nothing was sent.`, code: "connector_failed" }, 502);
      }
      const approval = requested?.approval;
      if (requested?.requiresApproval !== true || !isUuid(approval?.id)) {
        // JD Connect asks for approval before any email tool runs; anything
        // else is unexpected, so say plainly that the outcome must be checked.
        return json({ error: "Your email connection answered without asking for approval. Check its sent emails before trying again.", code: "unexpected_connector_answer", batchId }, 502);
      }
      const attached = await call(admin, "jd_outreach_batch_attach", { p_actor: actorId, p_batch: batchId, p_server: connector.serverId, p_approval: approval.id });
      if (attached.error) return answer(json, attached.error, "The approval was created, but the batch could not be linked to it.");
      const first = args.emails[0];
      return json({
        batchId, approvalId: approval.id, expiresAt: approval.expires_at || null, server: connector.serverName,
        recipients: allowed.length, blocked,
        preview: { to: first.to[0], subject: first.subject, text: first.text },
      });
    }
    if (action === "outreach.email.settle") {
      if (!isUuid(payload.batchId)) return json({ error: "Unknown batch.", code: "invalid" }, 400);
      const { data, error } = await call(admin, "jd_outreach_batch_settle", { p_actor: actorId, p_batch: payload.batchId });
      return error ? answer(json, error, "Could not check this batch.") : json(data);
    }
    // The latest Outreach Specialist kit, read back from the run's stored
    // step output, plus this business's opt-out list and sender status.
    if (action === "outreach.kit.get") {
      const found = await latestOutreachKit(admin, profile.school_id);
      const kit = found?.kit || { emails: [], posts: [], prospects: [] };
      let optOuts: string[] = [];
      if (isUuid(payload.businessId)) {
        const { data: sup } = await admin.from("jd_cloud_suppressions").select("address").eq("business_id", payload.businessId).eq("school_id", profile.school_id).limit(2000);
        optOuts = (sup || []).map((r: any) => String(r.address || ""));
      }
      const connector = await findEmailConnector(admin, profile.school_id, actorId);
      return json({
        emails: (kit.emails || []).map((e: any, i: number) => ({ id: String(i), label: e.label || `Email ${i + 1}`, to: "", subject: e.subject || "", body: e.body || "" })),
        posts: (kit.posts || []).map((p: any, i: number) => ({ id: String(i), channel: p.channel || "", text: p.text || "" })),
        prospects: (kit.prospects || []).map((p: any) => ({
          name: p.name || "", note: [p.why, p.city].filter(Boolean).join(" · "),
          source: p.website || "", email: p.email || "", phone: p.phone || "",
        })),
        optOuts,
        senderConnected: Boolean(connector),
        kitAt: found?.at || null,
      });
    }
    // Send one drafted kit email to every reachable prospect, through the
    // same approval-gated batch flow as outreach.email.prepare.
    if (action === "outreach.email.send") {
      if (payload.confirm !== true) return json({ error: "Review the email, then confirm.", code: "invalid" }, 400);
      if (!isUuid(payload.businessId)) return json({ error: "Choose the business these emails are for.", code: "invalid" }, 400);
      const sender = parseSender(payload.from);
      if (!sender) return json({ error: "Enter the address the emails come from, on your verified sending domain.", code: "invalid" }, 400);
      const replyTo = payload.replyTo ? parseSender(payload.replyTo) : null;
      if (payload.replyTo && !replyTo) return json({ error: "The reply-to address isn't a valid email address.", code: "invalid" }, 400);
      const found = await latestOutreachKit(admin, profile.school_id);
      const kitEmail = found?.kit?.emails?.[Number(payload.emailId)];
      if (!kitEmail || typeof kitEmail.subject !== "string" || typeof kitEmail.body !== "string") {
        return json({ error: "That drafted email is no longer available. Reload the kit.", code: "invalid" }, 404);
      }
      const prospects = Array.isArray(found?.kit?.prospects) ? found.kit.prospects : [];
      const recipients = prospects
        .filter((p: any) => p && typeof p.email === "string" && p.email.includes("@"))
        .map((p: any) => ({ email: text(p.email, 254), name: text(p.name, 120), company: text(p.website, 120) }))
        .slice(0, OUTREACH_LIMITS.batch);
      if (!recipients.length) return json({ error: "No prospect in the latest kit has a reachable email address.", code: "nobody_to_email" }, 409);
      const connector = await findEmailConnector(admin, profile.school_id, actorId);
      if (!connector) return json({ error: "Connect your email service (Resend) first, then send.", code: "email_connector_missing" }, 409);
      const { data: biz } = await admin.from("jd_businesses").select("name").eq("id", payload.businessId).eq("school_id", profile.school_id).maybeSingle();
      const subject = text(kitEmail.subject, 150), body = text(kitEmail.body, 5000);
      const estimate = buildEmailBatch({
        batchId: "00000000-0000-4000-8000-000000000000", from: sender.display, replyTo: replyTo?.display || "", subject, body, business: String(biz?.name || ""),
        recipients,
      });
      if (JSON.stringify(estimate).length > APPROVAL_ARGS_BUDGET) {
        return json({ error: "These emails are too long to approve in one batch. Shorten the message and try again. Nothing was sent.", code: "batch_too_large" }, 413);
      }
      const prepared = await call(admin, "jd_outreach_batch_prepare", {
        p_actor: actorId, p_business: payload.businessId, p_run: isUuid(found?.runId) ? found.runId : null, p_subject: subject,
        p_recipients: recipients, p_save_contacts: true,
      });
      if (prepared.error) return answer(json, prepared.error, "Could not prepare the emails.");
      const batchId = prepared.data?.batch_id;
      const blocked = Array.isArray(prepared.data?.blocked) ? prepared.data.blocked : [];
      if (!isUuid(batchId)) return json({ error: "Nobody on this list can be emailed: they opted out or the addresses are invalid.", code: "nobody_to_email", blocked }, 409);
      const allowed = prepared.data.allowed as Array<{ email: string; name: string; company: string }>;
      const args = buildEmailBatch({ batchId, from: sender.display, replyTo: replyTo?.display || "", subject, body, business: String(biz?.name || ""), recipients: allowed });
      let requested: any;
      try {
        requested = await connectToolCall(connector.toolId, args, actorId);
      } catch (error) {
        await call(admin, "jd_outreach_batch_attach", { p_actor: actorId, p_batch: batchId, p_server: null, p_approval: null });
        return json({ error: `Your email connection didn't accept the request: ${error instanceof Error ? error.message : "unknown error"}. Nothing was sent.`, code: "connector_failed" }, 502);
      }
      const approval = requested?.approval;
      if (requested?.requiresApproval !== true || !isUuid(approval?.id)) {
        return json({ error: "Your email connection answered without asking for approval. Check its sent emails before trying again.", code: "unexpected_connector_answer", batchId }, 502);
      }
      const attached = await call(admin, "jd_outreach_batch_attach", { p_actor: actorId, p_batch: batchId, p_server: connector.serverId, p_approval: approval.id });
      if (attached.error) return answer(json, attached.error, "The approval was created, but the batch could not be linked to it.");
      const first = args.emails[0];
      return json({
        batchId, approvalId: approval.id, expiresAt: approval.expires_at || null, server: connector.serverName,
        recipients: allowed.length, blocked,
        preview: { to: first.to[0], subject: first.subject, text: first.text },
      });
    }
    return json({ error: "Unsupported outreach action", code: "invalid" }, 400);
  } catch {
    return json({ error: "Outreach is unavailable right now. Nothing was sent.", code: "failed" }, 500);
  }
}

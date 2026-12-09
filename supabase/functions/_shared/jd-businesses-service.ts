// Tenant-isolated JD Business portfolio service.
// Persistent ventures ("businesses") with per-business settings and memory.
// Every read/write is scoped by profile.school_id and the authenticated actor.
// The whole surface degrades honestly: when the business portfolio migration
// has not been applied, it answers 503 with code "backend_not_applied"
// instead of fabricating data.

import { upsertJdBusinessMemory } from "./jd-memory-upsert.mjs";
import { scopeSavedNotes } from "./jd-memory-scope.mjs";

const MANAGER_ROLES = ["owner", "admin", "manager"];
const STAFF_ROLES = ["owner", "admin", "manager", "staff", "contractor", "viewer", "finance", "hr"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value: unknown): value is string => typeof value === "string" && UUID_RE.test(value);
const cleanText = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const isMissingBackend = (error: any): boolean =>
  !!error && (error.code === "42P01" || String(error.message || "").includes("does not exist"));

const SETTINGS_DEFAULTS = Object.freeze({
  defaultMode: "plan",
  responseStyle: "balanced",
  approvalMode: "standard",
  memoryEnabled: true,
  tone: "",
  brandVoice: "",
  model: "",
});

const MODES = new Set(["ask", "plan", "execute"]);
const STYLES = new Set(["concise", "balanced", "detailed"]);
const APPROVAL_MODES = new Set(["standard", "always_review"]);

function sanitizeSettings(raw: unknown, base: Record<string, unknown>): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, unknown> = { ...base };
  const input = raw as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!Object.prototype.hasOwnProperty.call(SETTINGS_DEFAULTS, key)) return null; // unknown keys rejected
  }
  if (input.defaultMode !== undefined) {
    if (!MODES.has(String(input.defaultMode))) return null;
    out.defaultMode = String(input.defaultMode);
  }
  if (input.responseStyle !== undefined) {
    if (!STYLES.has(String(input.responseStyle))) return null;
    out.responseStyle = String(input.responseStyle);
  }
  if (input.approvalMode !== undefined) {
    if (!APPROVAL_MODES.has(String(input.approvalMode))) return null;
    out.approvalMode = String(input.approvalMode);
  }
  if (input.memoryEnabled !== undefined) {
    if (typeof input.memoryEnabled !== "boolean") return null;
    out.memoryEnabled = input.memoryEnabled;
  }
  if (input.tone !== undefined) out.tone = cleanText(input.tone, 120);
  if (input.brandVoice !== undefined) out.brandVoice = cleanText(input.brandVoice, 600);
  if (input.model !== undefined) {
    const model = cleanText(input.model, 80);
    if (model && !/^[\w.\-\/]+$/.test(model)) return null;
    out.model = model;
  }
  return out;
}

function djb2(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(16);
}

// source_blueprint_id lets the app recognise a business set up from an
// Operations blueprint even after it is renamed, so the blueprint is not
// offered as a planned business again.
const BUSINESS_COLUMNS = "id,school_id,created_by,name,industry,description,status,pinned,settings,source_blueprint_id,created_at,updated_at";
const MEMORY_COLUMNS = "id,memory_key,category,content,confidence,source_conversation_id,updated_at,created_by_agent";

/**
 * Notes saved outside any business that this business's chats also use: the
 * same rule as JD's runtime (jd-memory-scope.mjs), so the owner can see, and
 * forget, everything JD works from here. Empty when unreadable.
 */
async function workspaceNotesFor(admin: any, schoolId: string, businessId: string) {
  try {
    const { data: notes, error } = await admin
      .from("jd_business_memory").select(MEMORY_COLUMNS)
      .eq("school_id", schoolId).is("business_id", null)
      .order("updated_at", { ascending: false }).limit(80);
    if (error || !Array.isArray(notes) || !notes.length) return [];
    const [{ data: businesses }, { data: account }] = await Promise.all([
      admin.from("jd_businesses").select("id,name").eq("school_id", schoolId).limit(50),
      admin.from("schools").select("name").eq("id", schoolId).maybeSingle(),
    ]);
    return scopeSavedNotes(notes, {
      businessId,
      businesses: (Array.isArray(businesses) ? businesses : []).map((item: any) => ({ id: String(item.id), name: String(item.name || "") })),
      accountName: typeof account?.name === "string" ? account.name : "",
    }).workspace;
  } catch {
    return [];
  }
}

async function requireBusiness(admin: any, schoolId: string, businessId: string) {
  const { data, error } = await admin
    .from("jd_businesses").select("id,status")
    .eq("id", businessId).eq("school_id", schoolId).maybeSingle();
  if (error) return { error };
  if (!data) return { error: { code: "P0002", message: "Business not found" } };
  return { business: data };
}

export async function handleBusinesses({
  payload,
  admin,
  profile,
  actorId,
  json,
}: {
  payload: any;
  admin: any;
  profile: { school_id: string; role: string; full_name?: string };
  actorId: string;
  json: (body: unknown, status?: number) => Response;
}) {
  const action = String(payload.action || "");
  const schoolId = profile.school_id;
  const role = String(profile.role || "");
  const canRead = STAFF_ROLES.includes(role);
  const canWrite = MANAGER_ROLES.includes(role);
  if (!canRead) return json({ error: "Workspace access is required" }, 403);

  const backendDown = (error?: any) =>
    json({
      error: "The business backend isn't enabled on this server yet. The pending business portfolio migration must be applied, then retry.",
      code: "backend_not_applied",
    }, 503);

  if (action === "businesses.list") {
    const includeArchived = payload.includeArchived === true;
    let query = admin
      .from("jd_businesses").select(BUSINESS_COLUMNS)
      .eq("school_id", schoolId)
      .order("pinned", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(200);
    if (!includeArchived) query = query.neq("status", "archived");
    const { data, error } = await query;
    if (error) return isMissingBackend(error) ? backendDown(error) : json({ error: "Could not load businesses" }, 500);
    const businesses = (data || []).map((row: any) => ({ ...row, settings: { ...SETTINGS_DEFAULTS, ...(row.settings || {}) } }));
    return json({ businesses });
  }

  if (action === "businesses.create") {
    if (!canWrite) return json({ error: "Manager or administrator access is required to create businesses" }, 403);
    const name = cleanText(payload.name, 140);
    if (name.length < 2) return json({ error: "Business name must be at least 2 characters" }, 400);
    const industry = cleanText(payload.industry, 120);
    const description = cleanText(payload.description, 2000);
    const sourceBlueprint = isUuid(payload.sourceBlueprintId) ? payload.sourceBlueprintId : null;
    const { data: created, error } = await admin
      .from("jd_businesses")
      .insert({
        school_id: schoolId, created_by: actorId, name, industry, description,
        created_via: sourceBlueprint ? "blueprint" : "manual",
        source_blueprint_id: sourceBlueprint,
      })
      .select(BUSINESS_COLUMNS)
      .single();
    if (error) {
      if (isMissingBackend(error)) return backendDown(error);
      if (error.code === "23505") return json({ error: "A business with this name already exists" }, 409);
      return json({ error: "Could not create business" }, 500);
    }
    await admin.from("jd_audit_events").insert({
      school_id: schoolId, actor_id: actorId, event_type: "business.created",
      event_json: { business_id: created.id, name: created.name },
    });
    return json({ business: { ...created, settings: { ...SETTINGS_DEFAULTS, ...(created.settings || {}) } } }, 201);
  }

  if (action === "businesses.update") {
    if (!canWrite) return json({ error: "Manager or administrator access is required to update businesses" }, 403);
    const businessId = payload.businessId;
    if (!isUuid(businessId)) return json({ error: "Valid businessId is required" }, 400);
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (payload.name !== undefined) {
      const name = cleanText(payload.name, 140);
      if (name.length < 2) return json({ error: "Business name must be at least 2 characters" }, 400);
      updates.name = name;
    }
    if (payload.industry !== undefined) updates.industry = cleanText(payload.industry, 120);
    if (payload.description !== undefined) updates.description = cleanText(payload.description, 2000);
    if (payload.pinned !== undefined) {
      if (typeof payload.pinned !== "boolean") return json({ error: "pinned must be a boolean" }, 400);
      updates.pinned = payload.pinned;
    }
    if (payload.status !== undefined) {
      if (!["active", "archived"].includes(String(payload.status))) return json({ error: "status must be active or archived" }, 400);
      updates.status = String(payload.status);
    }
    const { data: updated, error } = await admin
      .from("jd_businesses").update(updates)
      .eq("id", businessId).eq("school_id", schoolId)
      .select(BUSINESS_COLUMNS).maybeSingle();
    if (error) {
      if (isMissingBackend(error)) return backendDown(error);
      if (error.code === "23505") return json({ error: "A business with this name already exists" }, 409);
      return json({ error: "Could not update business" }, 500);
    }
    if (!updated) return json({ error: "Business not found" }, 404);
    return json({ business: { ...updated, settings: { ...SETTINGS_DEFAULTS, ...(updated.settings || {}) } } });
  }

  if (action === "businesses.delete") {
    if (!canWrite) return json({ error: "Manager or administrator access is required to delete businesses" }, 403);
    const businessId = payload.businessId;
    if (!isUuid(businessId)) return json({ error: "Valid businessId is required" }, 400);
    // business_id links on chats/projects/tasks are `on delete set null`;
    // business memory rows cascade. The org itself is never touched.
    const { data: deleted, error } = await admin
      .from("jd_businesses").delete()
      .eq("id", businessId).eq("school_id", schoolId)
      .select("id,name").maybeSingle();
    if (error) {
      if (isMissingBackend(error)) return backendDown(error);
      return json({ error: "Could not delete business" }, 500);
    }
    if (!deleted) return json({ error: "Business not found" }, 404);
    await admin.from("jd_audit_events").insert({
      school_id: schoolId, actor_id: actorId, event_type: "business.deleted",
      event_json: { business_id: businessId, name: deleted.name },
    });
    return json({ deleted: true });
  }

  if (action === "businesses.settings.get" || action === "businesses.settings.update") {
    const businessId = payload.businessId;
    if (!isUuid(businessId)) return json({ error: "Valid businessId is required" }, 400);
    const { business, error } = await requireBusiness(admin, schoolId, businessId);
    if (error) return isMissingBackend(error) ? backendDown(error) : json({ error: "Business not found" }, 404);
    const { data: row, error: readError } = await admin
      .from("jd_businesses").select("settings")
      .eq("id", businessId).eq("school_id", schoolId).maybeSingle();
    if (readError) return isMissingBackend(readError) ? backendDown(readError) : json({ error: "Could not read business settings" }, 500);
    const current = { ...SETTINGS_DEFAULTS, ...((row?.settings as Record<string, unknown>) || {}) };
    if (action === "businesses.settings.get") return json({ settings: current });
    if (!canWrite) return json({ error: "Manager or administrator access is required to change business settings" }, 403);
    const next = sanitizeSettings(payload.settings, current);
    if (!next) return json({ error: "Business settings contain an unknown or invalid key" }, 400);
    next.updated_by = undefined; // never persist actor bookkeeping in settings
    delete next.updated_by;
    const { data: saved, error: writeError } = await admin
      .from("jd_businesses").update({ settings: next, updated_at: new Date().toISOString() })
      .eq("id", businessId).eq("school_id", schoolId)
      .select("settings").maybeSingle();
    if (writeError) return json({ error: "Could not save business settings" }, 500);
    await admin.from("jd_audit_events").insert({
      school_id: schoolId, actor_id: actorId, event_type: "business.settings_updated",
      event_json: { business_id: businessId },
    });
    return json({ settings: { ...SETTINGS_DEFAULTS, ...((saved?.settings as Record<string, unknown>) || next) } });
  }

  if (action === "businesses.memory.list" || action === "businesses.memory.save" || action === "businesses.memory.forget") {
    const businessId = payload.businessId;
    if (!isUuid(businessId)) return json({ error: "Valid businessId is required" }, 400);
    const { business, error } = await requireBusiness(admin, schoolId, businessId);
    if (error) return isMissingBackend(error) ? backendDown(error) : json({ error: "Business not found" }, 404);

    if (action === "businesses.memory.list") {
      const { data, error: listError } = await admin
        .from("jd_business_memory").select(MEMORY_COLUMNS)
        .eq("school_id", schoolId).eq("business_id", businessId)
        .order("updated_at", { ascending: false }).limit(80);
      if (listError) return isMissingBackend(listError) ? backendDown(listError) : json({ error: "Could not read business memory" }, 500);
      return json({ memories: data || [], workspaceMemories: await workspaceNotesFor(admin, schoolId, businessId) });
    }

    if (!canWrite) return json({ error: "Manager or administrator access is required to change business memory" }, 403);

    if (action === "businesses.memory.save") {
      const content = cleanText(payload.content, 4000);
      if (content.length < 2) return json({ error: "A memory fact is required" }, 400);
      const keyInput = cleanText(payload.memoryKey, 120).toLowerCase().replace(/[^a-z0-9._-]+/g, "_");
      const memoryKey = keyInput.length >= 2 ? keyInput : `note.${djb2(content)}`;
      const category = cleanText(payload.category || "business_context", 80) || "business_context";
      const confidence = ["confirmed", "assumption", "preference"].includes(String(payload.confidence)) ? String(payload.confidence) : "confirmed";
      try {
        const memory = await upsertJdBusinessMemory(admin, {
          schoolId, businessId, memoryKey, category, content, confidence,
          createdBy: actorId,
          sourceConversationId: isUuid(payload.sourceConversationId) ? payload.sourceConversationId : null,
        });
        return json({ memory });
      } catch (memoryError: any) {
        if (memoryError?.code === "backend_not_applied" || isMissingBackend(memoryError)) return backendDown(memoryError);
        return json({ error: "Could not save this memory" }, 500);
      }
    }

    // businesses.memory.forget. A workspace note (saved outside any business)
    // is forgotten for every business, so it takes an owner or administrator.
    if (!isUuid(payload.memoryId)) return json({ error: "Valid memoryId is required" }, 400);
    const workspaceNote = payload.scope === "workspace";
    if (workspaceNote && !["owner", "admin"].includes(role)) {
      return json({ error: "Only an owner or administrator can forget a workspace note, because every business uses it" }, 403);
    }
    let forget = admin
      .from("jd_business_memory").delete({ count: "exact" })
      .eq("id", payload.memoryId).eq("school_id", schoolId);
    forget = workspaceNote ? forget.is("business_id", null) : forget.eq("business_id", businessId);
    const { error: deleteError, count } = await forget;
    if (deleteError) return isMissingBackend(deleteError) ? backendDown(deleteError) : json({ error: "Could not forget this memory" }, 500);
    if (!count) return json({ error: "Memory not found" }, 404);
    await admin.from("jd_audit_events").insert({
      school_id: schoolId, actor_id: actorId, event_type: "business.memory_forgotten",
      event_json: { business_id: businessId, memory_id: payload.memoryId, ...(workspaceNote ? { scope: "workspace" } : {}) },
    });
    return json({ forgotten: true });
  }

  return json({ error: "Unknown businesses action" }, 400);
}

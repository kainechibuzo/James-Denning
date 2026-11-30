// Authenticated, tenant-scoped chat attachment upload lifecycle.
const BUCKET = "jd-chat-attachments";
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const MIME_TYPES = new Set([
  "image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml",
  "application/pdf", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain", "text/csv", "text/markdown", "application/json",
  "application/zip", "application/x-zip-compressed",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanFileName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.normalize("NFKC").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255);
}
function jsonError(json: (body: unknown, status?: number) => Response, error: string, status = 400) {
  return json({ error }, status);
}

export async function handleChatAttachment({ payload, admin, profile, actorId, json }: {
  payload: any; admin: any; profile: { school_id: string; role: string };
  actorId: string; json: (body: unknown, status?: number) => Response;
}) {
  if (!["owner", "admin", "manager", "staff", "contractor", "viewer", "finance", "hr"].includes(String(profile.role || ""))) {
    return jsonError(json, "Workspace access is required", 403);
  }
  if (payload.action === "chat.attachment.prepare") {
    const fileName = cleanFileName(payload.fileName);
    const mimeType = typeof payload.mimeType === "string" ? payload.mimeType.toLowerCase().trim() : "";
    const byteSize = Number(payload.byteSize);
    if (!fileName || !Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > MAX_BYTES || !MIME_TYPES.has(mimeType)) {
      return jsonError(json, "File name, supported file type, or file size is invalid");
    }
    const id = crypto.randomUUID();
    const path = `${profile.school_id}/${actorId}/${id}`;
    const { error: insertError } = await admin.from("jd_chat_attachments").insert({
      school_id: profile.school_id, created_by: actorId, path, file_name: fileName,
      mime_type: mimeType, byte_size: byteSize, status: "pending",
    });
    if (insertError) return jsonError(json, "Could not prepare this upload", 503);
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
    if (error || !data?.token) {
      await admin.from("jd_chat_attachments").delete().eq("school_id", profile.school_id).eq("created_by", actorId).eq("path", path);
      return jsonError(json, "Could not create a secure upload token", 503);
    }
    return json({ bucket: BUCKET, path, token: data.token, attachmentId: id, expiresIn: 7200 }, 200);
  }

  if (payload.action === "chat.attachment.confirm") {
    const path = typeof payload.path === "string" ? payload.path : "";
    const prefix = `${profile.school_id}/${actorId}/`;
    if (!path.startsWith(prefix) || path.split("/").length !== 3 || !UUID.test(path.slice(prefix.length))) {
      return jsonError(json, "Upload path is invalid", 400);
    }
    const { data: row, error: rowError } = await admin.from("jd_chat_attachments")
      .select("id,path,file_name,mime_type,byte_size,status,expires_at")
      .eq("school_id", profile.school_id).eq("created_by", actorId).eq("path", path)
      .eq("status", "pending").maybeSingle();
    if (rowError || !row || new Date(row.expires_at).getTime() < Date.now()) {
      return jsonError(json, "Upload was not prepared or has expired", 409);
    }
    const folder = path.slice(0, path.lastIndexOf("/"));
    const objectName = path.slice(path.lastIndexOf("/") + 1);
    const { data: objects, error: listError } = await admin.storage.from(BUCKET)
      .list(folder, { search: objectName, limit: 10 });
    const object = (objects || []).find((item: any) => item.name === objectName);
    const metadata = object?.metadata || {};
    const actualSize = Number(metadata.size ?? metadata.contentLength);
    const actualMime = String(metadata.mimetype ?? metadata.contentType ?? "").toLowerCase();
    if (listError || !object || !Number.isSafeInteger(actualSize) || actualSize !== Number(row.byte_size) ||
        (actualMime && actualMime !== row.mime_type) || actualSize > MAX_BYTES) {
      return jsonError(json, "Uploaded object could not be verified", 409);
    }
    const { data: ready, error: updateError } = await admin.from("jd_chat_attachments")
      .update({ status: "ready", updated_at: new Date().toISOString() })
      .eq("id", row.id).eq("school_id", profile.school_id).eq("created_by", actorId)
      .eq("status", "pending").select("id,path,file_name,mime_type,byte_size,status").maybeSingle();
    if (updateError || !ready) return jsonError(json, "Upload confirmation could not be saved", 503);
    await admin.from("jd_audit_events").insert({
      school_id: profile.school_id, actor_id: actorId, event_type: "chat.attachment.ready",
      event_json: { attachment_id: ready.id, byte_size: ready.byte_size, mime_type: ready.mime_type },
    });
    return json({ attachment: { id: ready.id, path: ready.path, fileName: ready.file_name,
      mimeType: ready.mime_type, byteSize: ready.byte_size, kind: ready.mime_type.split("/")[0] } });
  }
  return jsonError(json, "Unsupported attachment action", 400);
}

export async function validateReadyChatAttachments({ admin, schoolId, actorId, attachmentIds }: {
  admin: any; schoolId: string; actorId: string; attachmentIds: unknown;
}) {
  if (attachmentIds === undefined || attachmentIds === null) return { ids: [] as string[], rows: [] as any[] };
  if (!Array.isArray(attachmentIds) || attachmentIds.length > MAX_ATTACHMENTS ||
      attachmentIds.some((id) => typeof id !== "string" || !UUID.test(id)) ||
      new Set(attachmentIds).size !== attachmentIds.length) {
    return { error: "Attachment references are invalid" };
  }
  if (!attachmentIds.length) return { ids: [] as string[], rows: [] as any[] };
  const { data, error } = await admin.from("jd_chat_attachments")
    .select("id,school_id,created_by,conversation_id,status")
    .in("id", attachmentIds).eq("school_id", schoolId).eq("created_by", actorId).eq("status", "ready");
  if (error || !data || data.length !== attachmentIds.length) {
    return { error: "One or more attachments are unavailable in this workspace" };
  }
  return { ids: attachmentIds as string[], rows: data };
}

export async function linkReadyChatAttachments({ admin, rows, schoolId, actorId, conversationId }: {
  admin: any; rows: any[]; schoolId: string; actorId: string; conversationId: string;
}) {
  if (rows.some((row) => row.conversation_id && row.conversation_id !== conversationId)) {
    return { error: "An attachment is already linked to another conversation" };
  }
  const ids = rows.map((row) => row.id);
  if (!ids.length) return { ok: true };
  const { error } = await admin.from("jd_chat_attachments")
    .update({ conversation_id: conversationId, updated_at: new Date().toISOString() })
    .in("id", ids).eq("school_id", schoolId).eq("created_by", actorId).eq("status", "ready");
  if (error) return { error: "Could not link attachments to this chat" };
  return { ok: true };
}

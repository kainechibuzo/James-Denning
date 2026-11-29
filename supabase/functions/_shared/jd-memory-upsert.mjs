// Manual read-then-write upsert for JD business memory.
//
// PostgREST cannot infer the partial unique indexes used for org-scope and
// business-scope memory keys, so we do the select-then-insert/update by hand.
// When a concurrent insert wins the unique race (23505), we read once more and
// switch to update. Falls back to the legacy school-wide path when the
// business_id column has not been migrated yet, so the org-wide memory keeps
// working before the migration is applied.
/**
 * @param {any} admin
 * @param {{ schoolId: string, businessId?: string | null, memoryKey: string, category: string, content: string, confidence: string, createdBy: string, sourceConversationId?: string | null }} options
 */
export async function upsertJdBusinessMemory(admin, { schoolId, businessId = null, memoryKey, category, content, confidence, createdBy, sourceConversationId = null }) {
  const now = new Date().toISOString();
  const base = {
    school_id: schoolId,
    memory_key: memoryKey,
    category: category,
    content: content,
    confidence: confidence,
    created_by: createdBy,
    created_by_agent: true,
    source_conversation_id: sourceConversationId,
    updated_at: now,
  };

  const scopeReady = async () => {
    // Cheap probe: does the business_id column exist yet?
    const { error } = await admin.from("jd_business_memory").select("business_id").limit(1);
    return !error;
  };

  const ready = await scopeReady();
  const scoped = ready ? businessId : null;

  const findExisting = async () => {
    let query = admin.from("jd_business_memory").select("id").eq("school_id", schoolId).eq("memory_key", memoryKey);
    if (ready) query = scoped ? query.eq("business_id", scoped) : query.is("business_id", null);
    return query.maybeSingle();
  };

  if (businessId && !ready) {
    const error = new Error("Business-scoped memory is not enabled on this server yet");
    error.code = "backend_not_applied";
    throw error;
  }

  let { data: existing, error: readError } = await findExisting();
  if (readError) throw readError;

  const write = { ...base };
  if (ready) write.business_id = scoped;

  if (existing?.id) {
    const { data, error } = await admin.from("jd_business_memory")
      .update(write).eq("id", existing.id)
      .select("memory_key,category,content,confidence,created_by_agent").single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await admin.from("jd_business_memory")
    .insert(write)
    .select("memory_key,category,content,confidence,created_by_agent").single();
  if (error && error.code === "23505") {
    // Concurrent writer beat us — fall back to update.
    ({ data: existing, error: readError } = await findExisting());
    if (readError || !existing?.id) throw error;
    const retried = await admin.from("jd_business_memory")
      .update(write).eq("id", existing.id)
      .select("memory_key,category,content,confidence,created_by_agent").single();
    if (retried.error) throw retried.error;
    return retried.data;
  }
  if (error) throw error;
  return data;
}

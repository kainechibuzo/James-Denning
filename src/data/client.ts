import { createClient, FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { OPS, type Op } from "./contracts";

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
export const SUPABASE_URL = env.VITE_SUPABASE_URL;
const SUPABASE_KEY = env.VITE_SUPABASE_ANON_KEY;
export const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_KEY);
export const supabase: SupabaseClient | null = CONFIGURED ? createClient(SUPABASE_URL!, SUPABASE_KEY!) : null;

/** The backend does not offer this. Never substitute data for it. */
export class UnavailableError extends Error {}
/** A write may or may not have happened. Read back before doing anything else. */
export class UncertainError extends Error {}

export type Payload = Record<string, any>;
export type Invoke = (op: Op, payload?: Payload) => Promise<any>;

/**
 * Edge functions return snake_case rows; the screens read the camelCase
 * shapes shown in preview.ts. Normalise the ops whose real response shape is
 * confirmed against supabase/functions. Unknown ops pass through untouched.
 */
function normalizeLive(op: Op, data: any): any {
  if (!data || typeof data !== "object") return data;
  switch (op) {
    case "historyList": {
      // Real: { conversations: [{id,title,status,project_id,business_id,updated_at,created_at}], scheduled }
      const rows = Array.isArray(data.conversations) ? data.conversations : data.items;
      if (!Array.isArray(rows)) return data;
      return {
        ...data,
        items: rows.map((c: any) => ({
          id: c.id,
          title: c.title,
          scope: c.scope ?? (c.business_id ? "business" : c.project_id ? "project" : "workspace"),
          scopeId: c.scopeId ?? c.business_id ?? c.project_id ?? null,
          updatedAt: c.updatedAt ?? c.updated_at ?? c.created_at,
          archived: c.archived ?? c.status === "archived",
        })),
        nextCursor: data.nextCursor ?? null,
      };
    }
    case "history": {
      // Real: { messages: [{id,role,content,content_json,created_at}], nextCursor }
      const msgs = Array.isArray(data.messages) ? data.messages : [];
      return {
        ...data,
        messages: msgs.map((m: any) => ({
          ...m,
          text: m.text ?? m.content ?? "",
          createdAt: m.createdAt ?? m.created_at,
          answerTo: m.answerTo ?? m.content_json?.answer_to ?? m.content_json?.answerTo ?? null,
        })),
      };
    }
    case "submit": {
      // Real: { conversationId, run, job: {id,status}, queued, ... }
      return { ...data, jobId: data.jobId ?? data.job?.id ?? null };
    }
    case "jobStatus": {
      // Real: { job: {...}, run, steps, assistantMessage }
      const status = data.job?.status ?? data.run?.status ?? data.status;
      return { ...data, status, activity: (data.steps ?? []).map((s: any) => s.error_message ? `${s.tool_key} — ${s.error_message}` : s.tool_key) };
    }
    default:
      return data;
  }
}

export function liveInvoke(workspaceId: string | null): Invoke {
  return async (op, payload = {}) => {
    const c = OPS[op];
    if (!supabase) throw new UnavailableError("Supabase is not configured.");
    if (c.fn === "db") throw new UnavailableError(`“${c.action}” has not been mapped to a database method yet.`);
    if (c.fn !== "public-careers" && c.fn !== "manage-account" && !workspaceId) throw new UnavailableError("No active workspace.");
    // Request-shape alignment for ops whose real contract differs from the
    // preview contract (see contracts.ts — entries still marked "assumed").
    let body: Payload = { ...payload, action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}) };
    if (op === "historyList") {
      const { scope, scopeId, cursor, includeArchived, ...rest } = payload;
      body = {
        ...rest, action: c.action,
        ...(workspaceId ? { school_id: workspaceId } : {}),
        filter: includeArchived ? "all" : "active",
        ...(scope === "business" && scopeId ? { businessId: scopeId } : {}),
        ...(scope === "project" && scopeId ? { projectId: scopeId } : {}),
      };
    }
    const { data, error } = await supabase.functions.invoke(c.fn, { body });
    if (error) {
      if (error instanceof FunctionsFetchError) {
        if (c.write) throw new UncertainError("The network dropped before the server answered. The action may have run.");
        throw new Error("Could not reach the server. Check your connection and retry.");
      }
      if (error instanceof FunctionsHttpError) {
        const body = await error.context.json().catch(() => null);
        const msg = body?.error || body?.message || `${c.fn} returned ${error.context.status}`;
        if (error.context.status === 404) throw new UnavailableError(msg);
        if (c.write && error.context.status >= 502) throw new UncertainError(msg);
        throw new Error(msg);
      }
      throw new Error(error.message);
    }
    if (data?.error) throw new Error(String(data.error));
    return normalizeLive(op, data);
  };
}

export const newRequestId = () => crypto.randomUUID();

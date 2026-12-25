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

export function liveInvoke(workspaceId: string | null): Invoke {
  return async (op, payload = {}) => {
    const c = OPS[op];
    if (!supabase) throw new UnavailableError("Supabase is not configured.");
    if (c.fn === "db") throw new UnavailableError(`“${c.action}” has not been mapped to a database method yet.`);
    if (c.fn !== "public-careers" && c.fn !== "manage-account" && !workspaceId) throw new UnavailableError("No active workspace.");
    const { data, error } = await supabase.functions.invoke(c.fn, {
      body: { ...payload, action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}) },
    });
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
    return data;
  };
}

export const newRequestId = () => crypto.randomUUID();

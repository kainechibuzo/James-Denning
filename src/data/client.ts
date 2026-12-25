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
    case "cloudDecide": {
      // Real actions are cloud.plan.approve / cloud.plan.decline / cloud.plan.cancel.
      return data;
    }
    case "projList": {
      // Real: { projects: [{id,name,description,status,pinned,metadata_json,business_id,updated_at}] }
      const rows = Array.isArray(data.projects) ? data.projects : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((p: any) => ({
          ...camelizeRow(p),
          summary: p.description ?? p.metadata_json?.summary ?? "",
          archived: p.status === "archived" || p.archived === true,
          published: p.metadata_json?.published === true || p.status === "published",
        })),
      };
    }
    case "bizList": {
      // Real: { businesses: [{id,name,industry,description,status,pinned,settings,...}] }
      const rows = Array.isArray(data.businesses) ? data.businesses : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((b: any) => ({
          ...camelizeRow(b),
          archived: b.status === "archived" || b.archived === true,
        })),
      };
    }
    case "projCreate":
    case "projUpdate":
    case "bizCreate":
    case "bizUpdate": {
      // Real writes return { project } / { business }; screens read the entity fields.
      const entity = data.project ?? data.business;
      return entity ? { ...data, ...camelizeRow(entity), id: entity.id } : data;
    }
    case "execRuns": {
      // Real execution.monitor.list: { runs, jobs, steps } — steps carry tool_key per run.
      const runs = Array.isArray(data.runs) ? data.runs : data.items;
      if (!Array.isArray(runs)) return { ...data, items: [] };
      const steps = Array.isArray(data.steps) ? data.steps : [];
      return {
        ...data,
        items: runs.map((r: any) => ({
          ...camelizeRow(r),
          title: r.request_text ?? r.title ?? "JD run",
          steps: steps.filter((s: any) => s.run_id === r.id).map((s: any) => s.tool_key ?? s.toolKey),
        })),
      };
    }
    case "workforce": {
      // Real workforce.control.snapshot: { employees, teams, members, assignments, ... }
      const emps = Array.isArray(data.employees) ? data.employees : data.items;
      if (!Array.isArray(emps)) return { ...data, items: [] };
      const teamName = new Map((Array.isArray(data.teams) ? data.teams : []).map((t: any) => [t.id, t.name]));
      return {
        ...data,
        items: emps.map((e: any) => {
          const c = camelizeRow(e);
          return {
            ...c,
            name: c.displayName ?? c.name ?? "Specialist",
            team: c.department ?? (e.team_id ? teamName.get(e.team_id) : undefined) ?? c.roleTitle ?? "",
            status: c.lifecycleState ?? c.status ?? "active",
          };
        }),
      };
    }
    case "usage": {
      // Real usage.summary: { summary: { runs, total_tokens, ... }, byDay, byModel }
      const s = data.summary ?? {};
      return {
        ...data,
        items: [],
        credits: "shadow",
        rounds: s.runs ?? 0,
        shadowMinutes: 0,
        totalTokens: s.total_tokens ?? s.totalTokens ?? 0,
        reportedRuns: s.reported_runs ?? s.reportedRuns ?? 0,
      };
    }
    case "connectors": {
      // Real: { servers: [{id,name,host,status,oauth_provider_id,grant:{access_level,...}}] }
      const rows = Array.isArray(data.servers) ? data.servers : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((s: any) => {
          const r = camelizeRow(s);
          const prov = String(s.oauth_provider_id ?? "");
          const providerId = prov.startsWith("token:") ? prov.slice(6) : prov || undefined;
          const setup = prov.startsWith("token:") ? "API key" : prov ? "Sign-in" : "MCP gateway";
          return {
            ...r,
            providerId,
            area: "Connected services",
            setup,
            guide: "",
            grant: r.grant?.accessLevel ?? r.grant?.access_level ?? "read_only",
          };
        }),
      };
    }
    case "approvals": {
      // Real: { approvals: [{id,server_id,tool_name,arguments,status,expires_at,...}] }
      const rows = Array.isArray(data.approvals) ? data.approvals : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((a: any) => ({
          ...camelizeRow(a),
          approvalId: a.id,
          provider: a.server_name ?? a.server_id ?? "JD connector",
          tool: a.tool_name ?? a.tool,
          args: a.arguments ?? a.args,
          expires: a.expires_at ?? a.expires,
        })),
      };
    }
    default: {
      // Generic list adapter: many endpoints return { <plural>: [...] } with
      // snake_case rows while screens read `items` with camelCase fields.
      // Synthesise `items` (camelCased one level deep) so lists never crash
      // on `.map`/`.find`. Nested payloads like content_json are untouched.
      const out = { ...data };
      for (const key of LIST_KEYS) {
        const arr = out[key];
        if (Array.isArray(arr)) { out.items = arr.map(camelizeRow); break; }
      }
      // Screens also read named list fields directly (d.tables, d.versions…);
      // default every known list key to [] so a mismatched response renders an
      // empty state instead of crashing the tree.
      if (!Array.isArray(out.items)) out.items = [];
      for (const key of LIST_KEYS) if (out[key] === undefined) out[key] = [];
      return out;
    }
  }
}

const LIST_KEYS = [
  "items", "projects", "businesses", "conversations", "tasks", "runs", "jobs", "steps",
  "workflows", "schedules", "records", "rows", "messages", "approvals", "connectors",
  "servers", "tools", "hires", "roles", "applications", "skills", "specialists", "teams",
  "departments", "notifications", "entries", "results", "catalogue", "registry", "plans",
  "tables", "threads", "vacancies", "candidates", "memory", "memories", "documents",
  "files", "events", "logs", "log", "people", "members", "assignments", "proposals",
  "quotes", "children", "versions", "policies", "outbox", "transactions", "payments",
  "findings", "recent", "emails", "posts", "prospects", "activity", "optOuts", "optOutsList",
];

const camel = (s: string) => s.replace(/_([a-zA-Z0-9])/g, (_m, c: string) => c.toUpperCase());
const camelizeRow = (v: any): any =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [camel(k), x]))
    : v;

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
    if (op === "cloudDecide") {
      // Real actions are cloud.plan.approve / cloud.plan.decline / cloud.plan.cancel.
      const decision = payload.approve === false ? "cloud.plan.decline" : "cloud.plan.approve";
      body = { ...body, action: decision };
    }
    if (op === "connectorGrant") {
      // Real grants.set expects { serverId, accessLevel, expiresAt }.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        serverId: payload.id ?? payload.serverId,
        accessLevel: payload.level ?? payload.accessLevel,
        expiresAt: payload.expires ? new Date(String(payload.expires)).toISOString() : (payload.expiresAt ?? null),
      };
    }
    if (op === "connectorDisconnect") {
      body = { action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}), serverId: payload.id ?? payload.serverId };
    }
    if (op === "approvalDecide") {
      // Real approvals.resolve expects { approvalId, decision: "approve"|"deny" }.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        approvalId: payload.id ?? payload.approvalId,
        decision: payload.approve === false || payload.decision === "deny" ? "deny" : "approve",
      };
    }
    if (op === "connectorConnect") {
      // Route to the real connect action the payload supports:
      //   url            → servers.register (operator-enabled custom MCP)
      //   token+provider → servers.token_connect (pasted-token presets)
      //   provider only  → servers.public_connect (keyless presets: exa, firecrawl)
      const providerId = payload.providerId ?? payload.provider;
      const token = payload.token ?? payload.bearerToken;
      const url = payload.url ?? payload.endpoint;
      const action = url ? "servers.register"
        : token && providerId ? "servers.token_connect"
        : providerId ? "servers.public_connect"
        : c.action;
      if (!providerId && !url) throw new UnavailableError("Choose a provider or server URL to connect.");
      if (providerId && !token && !url && !["exa", "firecrawl"].includes(String(providerId))) {
        throw new UnavailableError("This provider connects through sign-in, which is not available yet. Use a token preset or an HTTPS MCP URL.");
      }
      body = {
        action, ...(workspaceId ? { school_id: workspaceId } : {}),
        providerId, bearerToken: token, endpoint: url,
        name: payload.name ?? providerId, confirm: true,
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

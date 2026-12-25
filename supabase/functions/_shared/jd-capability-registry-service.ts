// JD-236 — capability registry + executive brief service (jd-automation actions).
//
// Actions:
//   capability.registry.get    owner/admin/manager — resolved unified registry
//   capability.override.set    owner/admin — persist a tenant override + events
//   executive.brief.get        owner/admin — grounded brief from persisted records
//
// All reads/writes are server-side with the service role after the caller has
// authenticated the user and loaded their profile in jd-automation. Every
// query is filtered by the profile's school_id; the client can never supply
// a workspace id, secret, role or verification claim. Evidence counts are
// real workspace record counts — when a table cannot be read (for example
// the JD-236 migration is not applied yet), the affected evidence is null
// and the capability resolves to unverified/unavailable, never available.

import { resolveCapabilityRegistry, validateCapabilityOverride, CAPABILITY_STATUS_POLICY } from "./jd-capability-registry.mjs";
import { buildExecutiveBrief } from "./jd-executive-brief.mjs";

type Ctx = {
  payload: any;
  admin: any;
  profile: any;
  actorId: string;
  json: (body: unknown, status?: number) => Response;
  envGet: (name: string) => string | undefined;
};

const hasRole = (roles: readonly string[], role: unknown) => roles.includes(String(role));
const READ_ROLES = ["owner", "admin", "manager"] as const;
const ADMIN_ROLES = ["owner", "admin"] as const;

async function countRows(admin: any, table: string, schoolId: string, extra?: (q: any) => any): Promise<number | null> {
  try {
    let q = admin.from(table).select("id", { count: "exact", head: true }).eq("school_id", schoolId);
    if (extra) q = extra(q);
    const { count, error } = await q;
    if (error) return null;
    return typeof count === "number" ? count : null;
  } catch {
    return null;
  }
}

async function selectRows(admin: any, table: string, schoolId: string, columns: string, build: (q: any) => any, label: string, errors: Record<string, boolean>) {
  try {
    const q = build(admin.from(table).select(columns).eq("school_id", schoolId));
    const { data, error } = await q;
    if (error) { errors[label] = true; return []; }
    return Array.isArray(data) ? data : [];
  } catch {
    errors[label] = true;
    return [];
  }
}

const plural = (n: number | null, noun: string) => (n === null ? null : `${n} ${noun}${n === 1 ? "" : "s"} recorded in this workspace`);

async function handleRegistryGet({ admin, profile, json, envGet }: Ctx) {
  const schoolId = String(profile.school_id);
  const [completedRuns, connectorGrants, connectorExecutions, webSearches, specialistHires, hireRounds, publishedSkills, skillAcquisitions, agentDefinitions, webhookReceipts] = await Promise.all([
    countRows(admin, "jd_automation_runs", schoolId, (q) => q.eq("status", "completed")),
    countRows(admin, "jd_connector_grants", schoolId),
    countRows(admin, "jd_connector_executions", schoolId),
    countRows(admin, "jd_agent_web_searches", schoolId),
    countRows(admin, "jd_specialist_hires", schoolId),
    countRows(admin, "jd_specialist_hire_rounds", schoolId),
    countRows(admin, "jd_skills", schoolId),
    countRows(admin, "jd_skill_acquisitions", schoolId),
    countRows(admin, "jd_agent_definitions", schoolId),
    countRows(admin, "jd_billing_webhook_receipts", schoolId),
  ]);

  let migrationPending = false;
  const overrides: Record<string, any> = {};
  try {
    const { data, error } = await admin.from("jd_tenant_capabilities").select("capability_id,status,reason,updated_at").eq("school_id", schoolId);
    if (error) migrationPending = true;
    else for (const row of data || []) overrides[String(row.capability_id)] = row;
  } catch {
    migrationPending = true;
  }

  const verification: Record<string, string> = {};
  const offer = (id: string, text: string | null) => { if (text) verification[id] = text; };
  offer("openrouter_model_api", plural(completedRuns, "completed automation run"));
  offer("gemini_model_api", plural(completedRuns, "completed automation run"));
  offer("jd_mcp_server", plural(connectorExecutions, "connector execution"));
  offer("tenant_mcp_connectors", plural(connectorExecutions, "connector execution"));
  offer("web_research", plural(webSearches, "web search"));
  offer("specialist_workforce", plural(hireRounds, "specialist hire round"));
  offer("skills_pipeline", publishedSkills && skillAcquisitions ? `${publishedSkills} published skill(s) and ${skillAcquisitions} acquisition(s) recorded in this workspace` : null);
  offer("billing_paystack", plural(webhookReceipts, "Paystack webhook receipt"));
  // agent_registry deliberately gets no verification reference: seeded draft
  // definitions existing in a table is not live execution evidence.

  const resolved = resolveCapabilityRegistry({
    hasEnv: (name: string) => Boolean(String(envGet(name) || "").trim()),
    flagTrue: (name: string) => envGet(name) === "true",
    evidence: {
      completed_runs: completedRuns,
      connector_grants: connectorGrants,
      connector_executions: connectorExecutions,
      web_searches: webSearches,
      specialist_hires: specialistHires,
      published_skills: publishedSkills,
      agent_definitions: agentDefinitions,
      billing_webhook_receipts: webhookReceipts,
    },
    verification,
    overrides,
  });

  return json({
    report_kind: "jd_capability_registry",
    generated_at: new Date().toISOString(),
    status_policy: CAPABILITY_STATUS_POLICY,
    migration_pending: migrationPending,
    evidence: {
      completed_runs: completedRuns,
      connector_grants: connectorGrants,
      connector_executions: connectorExecutions,
      web_searches: webSearches,
      specialist_hires: specialistHires,
      specialist_hire_rounds: hireRounds,
      published_skills: publishedSkills,
      skill_acquisitions: skillAcquisitions,
      agent_definitions: agentDefinitions,
      billing_webhook_receipts: webhookReceipts,
    },
    ...resolved,
  });
}

async function handleOverrideSet({ payload, admin, profile, actorId, json }: Ctx) {
  const validated = validateCapabilityOverride({
    capabilityId: payload.capability_id ?? payload.capabilityId,
    status: payload.status,
    reason: payload.reason,
  });
  if (!validated.ok) return json({ error: validated.errors.join(" ") }, 400);
  const schoolId = String(profile.school_id);
  const nowIso = new Date().toISOString();
  const { error } = await admin.from("jd_tenant_capabilities").upsert(
    { school_id: schoolId, capability_id: validated.capability_id, status: validated.status, reason: validated.reason, updated_by: actorId, updated_at: nowIso },
    { onConflict: "school_id,capability_id" },
  );
  if (error) {
    const missingTable = /jd_tenant_capabilities/.test(String(error.message || "")) || String(error.code || "") === "42P01";
    if (missingTable) return json({ error: "The capability registry table is not applied yet (JD-236 migration pending). No override was saved." }, 503);
    return json({ error: "The override could not be saved. No change was confirmed; reload the registry before retrying." }, 500);
  }
  const event = await admin.from("jd_capability_events").insert({
    school_id: schoolId, capability_id: validated.capability_id, event_type: "override_set", actor_id: actorId,
    detail: { status: validated.status, reason: validated.reason },
  });
  const audit = event.error ? event : await admin.from("jd_audit_events").insert({
    school_id: schoolId, actor_id: actorId, event_type: "capability.override_set",
    event_json: { capability_id: validated.capability_id, status: validated.status },
  });
  if (event.error || audit.error) {
    return json({ error: "The override was saved, but its audit event could not be written. Reload the registry and verify before relying on it.", partial: true }, 500);
  }
  return json({ saved: true, capability_id: validated.capability_id, status: validated.status, reason: validated.reason, updated_at: nowIso });
}

async function handleExecutiveBrief({ admin, profile, json }: Ctx) {
  const schoolId = String(profile.school_id);
  const errors: Record<string, boolean> = {};
  const [approvals, tasks, failedRuns, completedRuns, hires, departments, jobs] = await Promise.all([
    selectRows(admin, "jd_approvals", schoolId, "id,title,action_key,status,risk_level,created_at,expires_at,execution_status",
      (q) => q.in("status", ["pending", "awaiting_approval"]).order("created_at", { ascending: true }).limit(100), "approvals", errors),
    selectRows(admin, "jd_operational_tasks", schoolId, "id,title,department,priority,status,due_at,assigned_to,created_at",
      (q) => q.order("due_at", { ascending: true, nullsFirst: false }).limit(500), "tasks", errors),
    selectRows(admin, "jd_automation_runs", schoolId, "id,status,trigger_type,created_at,completed_at,updated_at",
      (q) => q.eq("status", "failed").order("created_at", { ascending: false }).limit(20), "failed_runs", errors),
    selectRows(admin, "jd_automation_runs", schoolId, "id,status,trigger_type,created_at,completed_at,updated_at",
      (q) => q.eq("status", "completed").order("completed_at", { ascending: false }).limit(20), "completed_runs", errors),
    selectRows(admin, "jd_specialist_hires", schoolId, "id,specialist_role,status,status_reason,consecutive_failures,next_run_at,updated_at,created_at",
      (q) => q.order("updated_at", { ascending: false }).limit(50), "hires", errors),
    selectRows(admin, "jd_departments", schoolId, "id,name,kpis,status",
      (q) => q.eq("status", "active").order("name", { ascending: true }).limit(100), "departments", errors),
    selectRows(admin, "jd_execution_jobs", schoolId, "status",
      (q) => q.limit(1000), "jobs", errors),
  ]);
  const brief = buildExecutiveBrief(
    { approvals, tasks, failedRuns, completedRuns, hires, departments, jobs, jobsSampleTruncated: jobs.length >= 1000 },
    new Date(),
  );
  return json({ ...brief, partial: Object.keys(errors).length > 0, read_errors: Object.keys(errors) });
}

export async function handleCapabilityRegistry(ctx: Ctx) {
  const { payload, profile, json } = ctx;
  const action = String(payload?.action || "");
  try {
    if (action === "capability.registry.get") {
      if (!hasRole(READ_ROLES, profile.role)) return json({ error: "Your role cannot read the capability registry." }, 403);
      return await handleRegistryGet(ctx);
    }
    if (action === "capability.override.set") {
      if (!hasRole(ADMIN_ROLES, profile.role)) return json({ error: "Only a workspace owner or administrator can change capability overrides." }, 403);
      return await handleOverrideSet(ctx);
    }
    if (action === "executive.brief.get") {
      if (!hasRole(ADMIN_ROLES, profile.role)) return json({ error: "The executive brief is available to workspace owners and administrators." }, 403);
      return await handleExecutiveBrief(ctx);
    }
    return json({ error: "Unknown capability registry action." }, 400);
  } catch {
    return json({ error: "The request could not be completed. No change was confirmed; reload before retrying." }, 500);
  }
}

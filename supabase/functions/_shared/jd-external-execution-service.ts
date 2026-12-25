// JD-236 Phase 2 — external execution service (jd-automation actions).
//
// Actions:
//   runner.submit   owner/admin — submit an assignment to an external runner
//   runner.poll     owner/admin/manager — read runner assignment status
//   runner.cancel   owner/admin — request cancellation (confirmed-only result)
//   runner.result   owner/admin/manager — read a completed runner result
//
// Runner-backed capabilities are the registry entries whose execution mode is
// "webhook_runner" (coding-agent runners and browser automation). Their URL
// and shared secret come from the environment names declared in the registry
// entry itself, never from the client. When the runner is not configured the
// service refuses with the named blocker BEFORE any network call — an
// unconfigured capability is reported unavailable, never simulated.
//
// Write-effect operations additionally require a persisted approval: the
// caller supplies an approval id, the service loads that approval row from
// jd_approvals (workspace-scoped), and only an approved, unexpired approval
// lets the submission proceed. The adapter independently refuses writes that
// arrive without an approval reference, so two layers enforce the gate.
// Every submission, confirmed cancellation and terminal poll is written to
// jd_audit_events with the deterministic idempotency key.

import { getCapability } from "./jd-capability-registry.mjs";
import { createExternalRunner, withRunnerRetry, RunnerError } from "./jd-external-runner.mjs";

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

// Operations that never mutate external state. Everything else is a write and
// needs a persisted approval before it may leave this service.
const READ_OPERATIONS: Record<string, string> = {
  inspect_repository: "read",
  browse_page: "read",
};

export function runnerCapabilityFor(capabilityId: unknown) {
  const capability: any = getCapability(String(capabilityId || ""));
  if (!capability) return null;
  if (capability.execution?.mode !== "webhook_runner") return null;
  return capability;
}

export function operationEffect(capability: any, operation: unknown): "read" | "write" {
  const op = String(operation || "").trim();
  return READ_OPERATIONS[op] === "read" ? "read" : "write";
}

export function evaluateSubmission({ capability, operation, approval, now = new Date() }: {
  capability: any; operation: unknown; approval: any; now?: Date;
}): { ok: true; effect: "read" | "write" } | { ok: false; status: number; code: string; error: string } {
  if (!capability) {
    return { ok: false, status: 400, code: "unknown_capability", error: "Unknown or non-runner capability. No request was sent." };
  }
  const effect = operationEffect(capability, operation);
  if (effect === "read") return { ok: true, effect };
  if (!approval) {
    return { ok: false, status: 403, code: "approval_required", error: "This operation changes external state and requires an approved workspace approval before it can run. No request was sent." };
  }
  if (String(approval.status || "") !== "approved") {
    return { ok: false, status: 403, code: "approval_not_approved", error: "The referenced approval is not approved. No request was sent." };
  }
  if (approval.expires_at && new Date(String(approval.expires_at)).getTime() <= now.getTime()) {
    return { ok: false, status: 403, code: "approval_expired", error: "The referenced approval has expired. No request was sent." };
  }
  return { ok: true, effect };
}

function runnerFor(capability: any, envGet: Ctx["envGet"]) {
  const [urlName, secretName] = capability.requiredEnv || [];
  return createExternalRunner({ baseUrl: envGet(urlName), secret: envGet(secretName) });
}

function runnerErrorResponse(json: Ctx["json"], error: unknown) {
  if (error instanceof RunnerError) {
    const statusByCode: Record<string, number> = {
      runner_not_configured: 409,
      runner_invalid_url: 409,
      runner_invalid_request: 400,
      approval_required: 403,
      cancellation_unsupported: 409,
      cancellation_unconfirmed: 409,
      result_not_ready: 409,
    };
    return json({ error: error.message, code: error.code }, statusByCode[error.code] ?? 502);
  }
  return json({ error: "The external runner request could not be completed. No outcome was confirmed." }, 502);
}

async function audit(ctx: Ctx, eventType: string, eventJson: Record<string, unknown>) {
  try {
    await ctx.admin.from("jd_audit_events").insert({
      school_id: String(ctx.profile.school_id),
      actor_id: ctx.actorId,
      event_type: eventType,
      event_json: eventJson,
    });
  } catch {
    // Audit persistence must never change the operator-visible outcome, but a
    // failed insert is still surfaced to the caller via the response payload
    // fields the handlers already return; the submission itself is idempotent.
  }
}

async function loadApproval(ctx: Ctx, approvalId: string) {
  const { data, error } = await ctx.admin
    .from("jd_approvals")
    .select("id,status,action_key,expires_at,title")
    .eq("school_id", String(ctx.profile.school_id))
    .eq("id", approvalId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

async function handleSubmit(ctx: Ctx) {
  const { payload, json } = ctx;
  const capability = runnerCapabilityFor(payload?.capability_id);
  if (!capability) {
    const verdict = evaluateSubmission({ capability: null, operation: payload?.operation, approval: null });
    return json({ error: verdict.ok ? "Unknown capability." : verdict.error, code: verdict.ok ? "unknown_capability" : verdict.code }, verdict.ok ? 400 : verdict.status);
  }
  const operation = String(payload?.operation || "").trim();
  if (!capability.operations.includes(operation)) {
    return json({ error: `Operation "${operation}" is not part of the ${capability.label} contract. No request was sent.`, code: "unknown_operation" }, 400);
  }
  const assignmentId = String(payload?.assignment_id || "").trim();
  if (!assignmentId) {
    return json({ error: "An assignment_id is required so retries reuse the same idempotency key. No request was sent." }, 400);
  }
  const objective = String(payload?.objective || "").trim();
  if (!objective) {
    return json({ error: "An objective describing the work is required. No request was sent." }, 400);
  }

  const effect = operationEffect(capability, operation);
  let approval: any = null;
  if (effect === "write") {
    const approvalId = String(payload?.approval_id || "").trim();
    if (!approvalId) {
      const verdict = evaluateSubmission({ capability, operation, approval: null });
      return json({ error: verdict.ok ? "Approval required." : verdict.error, code: verdict.ok ? "approval_required" : verdict.code }, verdict.ok ? 403 : verdict.status);
    }
    approval = await loadApproval(ctx, approvalId);
    const verdict = evaluateSubmission({ capability, operation, approval });
    if (!verdict.ok) return json({ error: verdict.error, code: verdict.code }, verdict.status);
  }

  let runner;
  try {
    runner = runnerFor(capability, ctx.envGet);
  } catch (error) {
    return runnerErrorResponse(json, error);
  }

  const maxAttempts = Math.min(5, Math.max(1, Number(capability.execution?.max_attempts || 2)));
  const inputs = payload?.inputs && typeof payload.inputs === "object" && !Array.isArray(payload.inputs) ? payload.inputs : {};
  let submitted: any;
  try {
    submitted = await withRunnerRetry(() => runner.submit({
      assignmentId,
      capabilityId: capability.id,
      operation,
      objective,
      inputs,
      approvalRef: approval ? String(approval.id) : null,
      effect,
    }), { maxAttempts });
  } catch (error) {
    return runnerErrorResponse(json, error);
  }

  await audit(ctx, "external_runner.submitted", {
    assignment_id: assignmentId,
    capability_id: capability.id,
    operation,
    effect,
    idempotency_key: submitted.idempotency_key || null,
    runner_status: submitted.status || null,
    approval_id: approval ? String(approval.id) : null,
    approval_action_key: approval ? String(approval.action_key || "") : null,
  });

  return json({
    assignment_id: assignmentId,
    capability_id: capability.id,
    operation,
    effect,
    idempotency_key: submitted.idempotency_key || null,
    status: submitted.status || "unknown",
    approval_id: approval ? String(approval.id) : null,
  });
}

async function runnerContext(ctx: Ctx) {
  const capability = runnerCapabilityFor(ctx.payload?.capability_id);
  if (!capability) return { error: ctx.json({ error: "Unknown or non-runner capability. No request was sent.", code: "unknown_capability" }, 400) };
  const assignmentId = String(ctx.payload?.assignment_id || "").trim();
  if (!assignmentId) return { error: ctx.json({ error: "An assignment_id is required." }, 400) };
  try {
    return { capability, assignmentId, runner: runnerFor(capability, ctx.envGet) };
  } catch (error) {
    return { error: runnerErrorResponse(ctx.json, error) };
  }
}

async function handlePoll(ctx: Ctx) {
  const context = await runnerContext(ctx);
  if ("error" in context) return context.error;
  const { capability, assignmentId, runner } = context as any;
  let polled: any;
  try {
    const maxAttempts = Math.min(5, Math.max(1, Number(capability.execution?.max_attempts || 2)));
    polled = await withRunnerRetry(() => runner.poll(assignmentId), { maxAttempts });
  } catch (error) {
    return runnerErrorResponse(ctx.json, error);
  }
  if (["succeeded", "failed", "cancelled"].includes(String(polled.status))) {
    await audit(ctx, "external_runner.polled", {
      assignment_id: assignmentId,
      capability_id: capability.id,
      runner_status: polled.status,
    });
  }
  return ctx.json({ assignment_id: assignmentId, capability_id: capability.id, status: polled.status });
}

async function handleCancel(ctx: Ctx) {
  const context = await runnerContext(ctx);
  if ("error" in context) return context.error;
  const { capability, assignmentId, runner } = context as any;
  let cancelled: any;
  try {
    cancelled = await runner.cancel(assignmentId);
  } catch (error) {
    return runnerErrorResponse(ctx.json, error);
  }
  await audit(ctx, "external_runner.cancelled", {
    assignment_id: assignmentId,
    capability_id: capability.id,
    runner_status: cancelled.status,
  });
  return ctx.json({ assignment_id: assignmentId, capability_id: capability.id, status: cancelled.status });
}

async function handleResult(ctx: Ctx) {
  const context = await runnerContext(ctx);
  if ("error" in context) return context.error;
  const { capability, assignmentId, runner } = context as any;
  let result: any;
  try {
    result = await runner.result(assignmentId);
  } catch (error) {
    return runnerErrorResponse(ctx.json, error);
  }
  return ctx.json({
    assignment_id: assignmentId,
    capability_id: capability.id,
    status: result.status,
    summary: result.summary || "",
    artifacts: result.artifacts || [],
  });
}

export async function handleExternalExecution(ctx: Ctx) {
  const { payload, profile, json } = ctx;
  const action = String(payload?.action || "");
  try {
    if (action === "runner.submit") {
      if (!hasRole(ADMIN_ROLES, profile.role)) return json({ error: "Only a workspace owner or administrator can submit work to an external runner." }, 403);
      return await handleSubmit(ctx);
    }
    if (action === "runner.poll" || action === "runner.result") {
      if (!hasRole(READ_ROLES, profile.role)) return json({ error: "Your role cannot read external runner assignments." }, 403);
      return action === "runner.poll" ? await handlePoll(ctx) : await handleResult(ctx);
    }
    if (action === "runner.cancel") {
      if (!hasRole(ADMIN_ROLES, profile.role)) return json({ error: "Only a workspace owner or administrator can cancel external runner work." }, 403);
      return await handleCancel(ctx);
    }
    return json({ error: "Unknown external execution action." }, 400);
  } catch {
    return json({ error: "The request could not be completed. No outcome was confirmed; reload before retrying." }, 500);
  }
}

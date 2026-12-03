import { assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";

const source = await Deno.readTextFile(new URL("../jd-mcp/index.ts", import.meta.url));
const config = await Deno.readTextFile(new URL("../../config.toml", import.meta.url));
const runtime = await Deno.readTextFile(new URL("./jd-agent-runtime.ts", import.meta.url));
const foundation = await Deno.readTextFile(new URL("./jd-foundation-service.ts", import.meta.url));

Deno.test("JD MCP is protected by OAuth discovery and authenticated Supabase user middleware", () => {
  assertMatch(source, /withOAuthProtectedResource\(\)/);
  assertMatch(source, /withSupabase\(\{ auth: "user" \}\)/);
  assertMatch(config, /\[auth\.oauth_server\]/);
  assertMatch(config, /\[functions\.jd-mcp\][\s\S]*?verify_jwt = false/);
});

Deno.test("JD MCP exposes tenant-scoped read tools and approval-gated connector calls", () => {
  for (const name of [
    "jd_get_workspace_overview",
    "jd_list_operational_tasks",
    "jd_list_execution_activity",
    "jd_list_connected_mcp_tools",
    "jd_call_connected_mcp_tool",
    "jd_get_connector_approval_status",
    "jd_list_connector_execution_evidence",
    "jd_create_operational_task",
    "jd_transition_operational_task",
  ]) assertEquals(source.includes(name), true);
  assertMatch(source, /internalActorId: actorId/);
  assertMatch(source, /callConnect\("approvals\.get"/);
  assertMatch(source, /callConnect\("executions\.list"/);
  assertMatch(source, /Only treat the action as completed when approval\.status is executed/);
  assertMatch(source, /invokeAutomation\("operations\.task\.create"/);
  assertMatch(source, /invokeAutomation\("operations\.task\.transition"/);
  assertMatch(source, /"x-jd-caller": "jd-mcp"/);
  assertMatch(source, /"x-jd-request-id": req\.headers\.get\("x-request-id"\)/);
  assertMatch(source, /idempotencyId: idempotency_id/);
  assertMatch(source, /status: next_status/);
  assertMatch(source, /Approval requested\. The external action has NOT executed\./);
  assertMatch(source, /\.eq\("school_id", schoolId\)/);
});

Deno.test("jd_get_workspace_overview reads organisation, members, tasks and connector counts", () => {
  const start = source.indexOf('"jd_get_workspace_overview"');
  const end = source.indexOf('"jd_list_operational_tasks"', start);
  const block = source.slice(start, end);
  for (const table of ['from("schools")','from("profiles")','from("jd_operational_tasks")','from("jd_connector_servers")']) {
    assertEquals(block.includes(table), true, `workspace overview missing ${table}`);
  }
  assertMatch(block, /\.eq\("school_id", schoolId\)/);
});

Deno.test("jd_list_operational_tasks returns persisted organisation-scoped tasks", () => {
  const start = source.indexOf('"jd_list_operational_tasks"');
  const end = source.indexOf('"jd_list_execution_activity"', start);
  const block = source.slice(start, end);
  assertMatch(block, /from\("jd_operational_tasks"\)/);
  assertMatch(block, /\.eq\("school_id", schoolId\)/);
  assertMatch(block, /order\("updated_at"/);
});

Deno.test("jd_list_execution_activity returns persisted automation execution evidence", () => {
  const start = source.indexOf('"jd_list_execution_activity"');
  const end = source.indexOf('"jd_list_connected_mcp_tools"', start);
  const block = source.slice(start, end);
  assertMatch(block, /from\("jd_automation_steps"\)/);
  assertMatch(block, /\.eq\("school_id", schoolId\)/);
  assertMatch(block, /error_message: clip\(step\.error_message/);
});

Deno.test("jd_list_connected_mcp_tools is tenant-scoped, private-connection aware and paginated", () => {
  const start = source.indexOf('"jd_list_connected_mcp_tools"');
  const end = source.indexOf('"jd_call_connected_mcp_tool"', start);
  const block = source.slice(start, end);
  assertMatch(block, /from\("jd_connector_servers"\)/);
  assertMatch(block, /from\("jd_connector_tools"\)/);
  assertMatch(block, /\.eq\("school_id", schoolId\)/);
  assertMatch(block, /access_owner_user_id/);
  assertMatch(block, /\.in\("server_id", serverIds\)/);
  assertMatch(block, /\.range\(pageOffset/);
  assertMatch(block, /include_schema/);
});

Deno.test("jd_call_connected_mcp_tool gates writes and retrieves approval results", () => {
  const start = source.indexOf('"jd_call_connected_mcp_tool"');
  const end = source.indexOf('"jd_get_connector_approval_status"', start);
  const block = source.slice(start, end);
  assertMatch(block, /callConnect\("approvals\.get"/);
  assertMatch(block, /callConnect\("tools\.call"/);
  assertMatch(block, /result\.requiresApproval/);
  assertMatch(block, /The external action has NOT executed/);
});

Deno.test("inbound MCP dynamically exposes JD's same role-filtered native tool registry", () => {
  assertMatch(source, /getJdMcpToolDefinitions\(agentContext\)/);
  assertMatch(source, /executeJdMcpTool\(capability\.name, asObject\(rawArgs\), context\)/);
  assertMatch(source, /"jd_native_"\s*\+\s*capability\.name/);
  assertMatch(runtime, /export function getJdMcpToolDefinitions/);
  assertMatch(runtime, /export async function executeJdMcpTool/);
  assertMatch(runtime, /tool\.risk !== "low"/);
  assertMatch(source, /const mcpEnabledRoles = \["owner","admin","manager","staff","contractor","viewer","finance","hr"\]/);
});

Deno.test("native MCP blueprint submissions create a reviewable run and preserve approval state", () => {
  assertMatch(source, /from\("jd_conversations"\)/);
  assertMatch(source, /from\("jd_automation_runs"\)/);
  assertMatch(source, /status: awaitingApproval \? "awaiting_approval" : "failed"/);
  assertMatch(source, /context\.runId = createdRunId/);
  assertMatch(source, /context\.conversationId = createdConversationId/);
});

Deno.test("execution activity distinguishes approval requests from provider execution", () => {
  assertMatch(source, /select\("tool_key,status,error_message,started_at,completed_at,output_json"\)/);
  assertMatch(source, /approval_requested/);
  assertMatch(source, /status_meaning/);
  assertMatch(source, /provider action has not executed/);
  assertMatch(source, /ids_hidden: true/);
  assertMatch(runtime, /summary\.external_action_executed = false/);
  assertMatch(runtime, /summary\.execution_state = "approval_requested"/);
});

Deno.test("direct MCP tools are audited before and after handler execution", () => {
  assertMatch(source, /createJdMcpAuditedHandler\(agentContext, name, handler\)/);
  assertMatch(source, /createJdMcpAuditedHandler\(agentContext, toolName, async/);
  assertMatch(runtime, /export function createJdMcpAuditedHandler/);
  assertMatch(runtime, /mcp\.tool\.started/);
  assertMatch(runtime, /mcp\.tool\.completed/);
  assertMatch(runtime, /mcp\.tool\.failed/);
});

Deno.test("native MCP exposes pending approvals and paginated connector discovery", () => {
  assertMatch(runtime, /name: "list_pending_approvals"/);
  assertMatch(runtime, /name: "list_connected_mcp_tools"/);
  assertMatch(runtime, /include_schema/);
  assertMatch(runtime, /business_approvals/);
  assertMatch(runtime, /connector_approvals/);
});

Deno.test("activity intelligence reads the current append-only JD audit stream", () => {
  const start = runtime.indexOf('name: "get_recent_activity_logs"');
  const end = runtime.indexOf('name: "get_email_delivery_logs"', start);
  const block = runtime.slice(start, end);
  assertMatch(block, /from\("jd_audit_events"\)/);
  assertMatch(block, /select\("actor_id,event_type,event_json,created_at"\)/);
  assertMatch(block, /from\("profiles"\)/);
  assertEquals(block.includes("admin_audit_log"), false);
});

Deno.test("connected MCP tool notices distinguish approval, persisted execution and unverified results", () => {
  assertMatch(source, /result\.executionId && asObject\(result\.evidence\)\.persisted === true/);
  assertMatch(source, /This verifies the connector response, not every downstream effect/);
  assertMatch(source, /persisted execution evidence was not confirmed/);
  assertMatch(source, /outcome_unknown means the provider may have acted/);
  assertMatch(source, /never retry automatically/);
});

Deno.test("business context reports an explicit unavailable state when its reviewed schema is not deployed", () => {
  assertMatch(foundation, /isMissingRelation/);
  assertMatch(foundation, /PGRST205/);
  assertMatch(foundation, /foundation_schema_not_deployed/);
  assertMatch(foundation, /available:false/);
  assertMatch(foundation, /reviewed production database migration/);
});

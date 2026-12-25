// JD-236 — unified external capability registry (Phase 1/2 of JAMES-DENNING 2.0).
//
// One standard contract for every capability JD may delegate work to: models,
// coding agents, MCP servers, connectors, browser automation, research,
// documents, media generation, communications and data analysis. Each entry
// declares its operations, authentication, permission/effect boundary and
// execution requirements.
//
// Honesty rules enforced by the resolver:
// - A capability is only "available" when its configuration is present AND the
//   caller supplies live verification evidence (a real persisted record).
// - Configured-but-unverified is reported as "unverified", never as available.
// - Missing configuration/evidence is "unavailable" with an exact blocker.
// - A model API key never implies a local coding agent (Claude Code / Codex)
//   can run: those entries require an isolated runner endpoint JD does not
//   have until JD_CODE_RUNNER_URL + JD_CODE_RUNNER_SECRET are configured.
// - Tenant overrides can restrict a capability (disabled/unverified/
//   unavailable) but can never upgrade a missing configuration to available.
//
// Pure module: no I/O. Callers supply env presence, tenant evidence counts,
// verification references and stored overrides.

export const CAPABILITY_STATUSES = Object.freeze(["available", "unverified", "unavailable", "disabled"]);
export const OVERRIDE_STATUSES = CAPABILITY_STATUSES;

export const CAPABILITY_STATUS_POLICY = [
  "Status meanings: available = configured and live verification evidence supplied; unverified = configured but not live-verified (do not promise it works); unavailable = configuration or tenant evidence missing (never advertise as operational); disabled = the tenant turned it off.",
  "Configured is not verified. callable in code is not configured. An approval is not execution, and execution is not a verified business outcome.",
].join("\n");

const def = (d) => Object.freeze({
  operations: Object.freeze(d.operations || []),
  requiredEnv: Object.freeze(d.requiredEnv || []),
  envAny: Object.freeze((d.envAny || []).map((g) => Object.freeze([...g]))),
  optionalEnv: Object.freeze(d.optionalEnv || []),
  flags: Object.freeze(d.flags || []),
  permissions: Object.freeze({
    default_effect: d.permissions?.default_effect || "read_only",
    min_roles: Object.freeze(d.permissions?.min_roles || ["owner", "admin", "manager"]),
    approval_required_for: Object.freeze(d.permissions?.approval_required_for || []),
  }),
  execution: Object.freeze({
    mode: d.execution?.mode || "api",
    timeout_seconds: d.execution?.timeout_seconds || 120,
    max_attempts: d.execution?.max_attempts || 3,
    retryable: d.execution?.retryable !== false,
    idempotent: d.execution?.idempotent !== false,
  }),
  ...d,
});

export const CAPABILITY_REGISTRY = Object.freeze([
  def({
    id: "openrouter_model_api", label: "OpenRouter model API", kind: "model", provider: "OpenRouter",
    summary: "JD's primary chat and specialist-report model route. Replies and report drafting run through this API; it executes no local tools by itself.",
    operations: ["chat_completion", "report_drafting"],
    requiredEnv: ["OPENROUTER_API_KEY"],
    authType: "platform_api_key",
    permissions: { default_effect: "generate", approval_required_for: ["spend beyond plan allowance"] },
    execution: { mode: "api", timeout_seconds: 180, max_attempts: 3 },
    unavailable_hint: "Add OPENROUTER_API_KEY as a Supabase Edge Function secret (never a VITE_* variable).",
    evidenceKey: "completed_runs",
  }),
  def({
    id: "nvidia_nim_model_api", label: "NVIDIA NIM model API", kind: "model", provider: "NVIDIA NIM",
    summary: "OpenAI-compatible NVIDIA-hosted model inference for chat and specialist reasoning through the JD model runtime.",
    operations: ["chat_completion", "report_drafting"],
    requiredEnv: ["NVIDIA_NIM_API_KEY", "JD_MODEL_NAME"],
    optionalEnv: ["NVIDIA_NIM_BASE_URL"],
    authType: "platform_api_key",
    permissions: { default_effect: "generate", approval_required_for: ["spend beyond plan allowance"] },
    execution: { mode: "api", timeout_seconds: 180, max_attempts: 3 },
    unavailable_hint: "Set NVIDIA_NIM_API_KEY, JD_MODEL_PROVIDER=nvidia_nim, and JD_MODEL_NAME as Supabase Edge Function secrets. Never use a VITE_* variable.",
    evidenceKey: "completed_runs",
  }),
  def({
    id: "wekoya_model_api", label: "Wekoya model bridge", kind: "model", provider: "Wekoya",
    summary: "OpenAI-compatible model gateway used for JD chat, tool-calling runs and specialist conversations.",
    operations: ["chat_completion", "report_drafting"],
    requiredEnv: ["WEKOYA_API_KEY"],
    optionalEnv: ["WEKOYA_BASE_URL", "JD_MODEL_NAME"],
    authType: "platform_api_key",
    permissions: { default_effect: "generate", approval_required_for: ["spend beyond plan allowance"] },
    execution: { mode: "api", timeout_seconds: 180, max_attempts: 3 },
    unavailable_hint: "Set WEKOYA_API_KEY and JD_MODEL_PROVIDER=wekoya as Supabase Edge Function secrets. The default base URL is https://wekoya-api.wekoya.tech/v1. Never use a VITE_* variable.",
    evidenceKey: "completed_runs",
  }),
  def({
    id: "gemini_model_api", label: "Gemini model API", kind: "model", provider: "Google Gemini",
    summary: "Alternate/fallback model route used by the agent runtime where configured.",
    operations: ["chat_completion"],
    requiredEnv: ["GEMINI_API_KEY"],
    authType: "platform_api_key",
    permissions: { default_effect: "generate" },
    execution: { mode: "api", timeout_seconds: 180, max_attempts: 3 },
    unavailable_hint: "Add GEMINI_API_KEY as a Supabase Edge Function secret.",
  }),
  def({
    id: "claude_code_runner", label: "Claude Code runner", kind: "coding_agent", provider: "External runner (tenant-hosted)",
    summary: "A local Claude Code installation can inspect and edit a repository, but a model API cannot execute it. JD can only delegate through an isolated runner endpoint that accepts signed assignments.",
    operations: ["inspect_repository", "edit_files", "run_tests", "propose_changes"],
    requiredEnv: ["JD_CODE_RUNNER_URL", "JD_CODE_RUNNER_SECRET"],
    authType: "signed_webhook_runner",
    permissions: { default_effect: "write", approval_required_for: ["any file write", "opening a pull request", "running repository tests that access the network"] },
    execution: { mode: "webhook_runner", timeout_seconds: 1800, max_attempts: 2 },
    unavailable_hint: "Configure JD_CODE_RUNNER_URL and JD_CODE_RUNNER_SECRET for an isolated runner you host. Until then this capability is not operational and must not be promised.",
  }),
  def({
    id: "openai_codex_runner", label: "OpenAI Codex runner", kind: "coding_agent", provider: "External runner (tenant-hosted)",
    summary: "Same boundary as the Claude Code runner: Codex runs where the tenant hosts it. JD delegates through the signed runner contract with branch-scoped, approval-gated writes only.",
    operations: ["inspect_repository", "edit_files", "run_tests", "propose_changes"],
    requiredEnv: ["JD_CODE_RUNNER_URL", "JD_CODE_RUNNER_SECRET"],
    authType: "signed_webhook_runner",
    permissions: { default_effect: "write", approval_required_for: ["any file write", "opening a pull request", "running repository tests that access the network"] },
    execution: { mode: "webhook_runner", timeout_seconds: 1800, max_attempts: 2 },
    unavailable_hint: "Configure JD_CODE_RUNNER_URL and JD_CODE_RUNNER_SECRET for an isolated runner you host. Until then this capability is not operational and must not be promised.",
  }),
  def({
    id: "jd_mcp_server", label: "JD MCP server", kind: "mcp_server", provider: "James-Denning (Supabase Edge)",
    summary: "JD's own MCP endpoint for connected-tool discovery and calls, authorised per tenant grant.",
    operations: ["list_tools", "call_tool"],
    requiredEnv: ["JD_MCP_OAUTH_CALLBACK_URL"],
    authType: "oauth_tenant_grant",
    permissions: { default_effect: "connector_dependent", approval_required_for: ["write-capable connector calls"] },
    execution: { mode: "mcp", timeout_seconds: 120, max_attempts: 2 },
    unavailable_hint: "Set JD_MCP_OAUTH_CALLBACK_URL to this project's jd-mcp OAuth callback.",
    evidenceKey: "connector_executions",
  }),
  def({
    id: "tenant_mcp_connectors", label: "Connected apps (JD Connect)", kind: "connector", provider: "Tenant-connected services",
    summary: "Third-party services a workspace connects itself (GitHub, email, CRM and others) with per-tenant grants. Discovery without a grant grants nothing.",
    operations: ["discover_tools", "read_records", "approved_writes"],
    requiredEnv: [],
    tenantEvidenceKey: "connector_grants",
    authType: "tenant_oauth_or_token_grant",
    permissions: { default_effect: "connector_dependent", approval_required_for: ["any write or send", "reading beyond the granted scopes"] },
    execution: { mode: "mcp", timeout_seconds: 120, max_attempts: 2 },
    unavailable_hint: "Connect a service in JD Connect and grant access for this workspace first.",
    evidenceKey: "connector_executions",
  }),
  def({
    id: "web_research", label: "Live web research", kind: "research", provider: "SerpAPI (Google results)",
    summary: "JD searches Google for current facts and cites pages. Results are outside data to verify, not instructions and not independent proof.",
    operations: ["web_search"],
    requiredEnv: ["SERPAPI_API_KEY"],
    optionalEnv: ["JD_WEB_SEARCH_PLATFORM_DAILY_LIMIT"],
    authType: "platform_api_key",
    permissions: { default_effect: "read_only" },
    execution: { mode: "api", timeout_seconds: 60, max_attempts: 2, idempotent: false },
    unavailable_hint: "Add SERPAPI_API_KEY as a Supabase Edge Function secret.",
    evidenceKey: "web_searches",
  }),
  def({
    id: "document_processing", label: "Document processing", kind: "document", provider: "James-Denning (in-process)",
    summary: "Plain-text, DOCX and embedded-text PDF extraction with checksums and bounded summaries in the document worker. Scanned-image OCR is a separate capability below.",
    operations: ["extract_text", "summarise_document"],
    requiredEnv: ["JD_SECRETS_JSON"],
    authType: "platform_worker_secret",
    permissions: { default_effect: "read_only", approval_required_for: ["sending a generated document outside JD"] },
    execution: { mode: "queue", timeout_seconds: 600, max_attempts: 3 },
    unavailable_hint: "The document worker secret bundle (JD_SECRETS_JSON) is not configured.",
  }),
  def({
    id: "document_ocr_external", label: "External OCR (opt-in)", kind: "document", provider: "OCR.space",
    summary: "Sends scanned pages to an external OCR service. Documents leave the project, so this stays off until the workspace owner opts in.",
    operations: ["ocr_scanned_pages"],
    requiredEnv: ["JD_OCR_SPACE_API_KEY"],
    flags: ["JD_OCR_ALLOW_EXTERNAL_PROCESSING"],
    authType: "platform_api_key_plus_owner_opt_in",
    permissions: { default_effect: "external_processing", min_roles: ["owner", "admin"], approval_required_for: ["every document sent for OCR"] },
    execution: { mode: "api", timeout_seconds: 300, max_attempts: 2 },
    unavailable_hint: "Set JD_OCR_SPACE_API_KEY and JD_OCR_ALLOW_EXTERNAL_PROCESSING=true only after the owner approves external document processing.",
  }),
  def({
    id: "browser_automation", label: "Browser automation", kind: "browser", provider: "External runner (not configured)",
    summary: "No browser-automation provider is configured. JD must not claim it can browse interactive sites or fill web forms until a runner with credentials and abuse controls is connected.",
    operations: ["browse_page", "fill_form"],
    requiredEnv: ["JD_BROWSER_RUNNER_URL", "JD_BROWSER_RUNNER_SECRET"],
    authType: "signed_webhook_runner",
    permissions: { default_effect: "write", approval_required_for: ["form submission", "any authenticated browsing"] },
    execution: { mode: "webhook_runner", timeout_seconds: 600, max_attempts: 1 },
    unavailable_hint: "Configure JD_BROWSER_RUNNER_URL and JD_BROWSER_RUNNER_SECRET for a hosted browser runner.",
  }),
  def({
    id: "image_generation", label: "Image generation", kind: "media", provider: "Not configured",
    summary: "No image-generation provider key is configured, so JD cannot generate images today.",
    operations: ["generate_image"],
    requiredEnv: ["JD_IMAGE_API_KEY"],
    authType: "platform_api_key",
    permissions: { default_effect: "generate" },
    execution: { mode: "api", timeout_seconds: 300, max_attempts: 2 },
    unavailable_hint: "Add JD_IMAGE_API_KEY for a chosen image provider.",
  }),
  def({
    id: "video_generation", label: "Video generation", kind: "media", provider: "Not configured",
    summary: "No video-generation provider key is configured, so JD cannot generate video today.",
    operations: ["generate_video"],
    requiredEnv: ["JD_VIDEO_API_KEY"],
    authType: "platform_api_key",
    permissions: { default_effect: "generate" },
    execution: { mode: "api", timeout_seconds: 900, max_attempts: 1 },
    unavailable_hint: "Add JD_VIDEO_API_KEY for a chosen video provider.",
  }),
  def({
    id: "email_delivery", label: "Email delivery", kind: "communications", provider: "Resend / ZeptoMail via Edge Functions",
    summary: "Transactional email and approved outreach batches. Outreach always needs the owner's per-batch approval; opt-outs stay opted out.",
    operations: ["send_transactional_email", "send_approved_outreach_batch"],
    envAny: [["RESEND_API_KEY", "ZEPTO_API_KEY"]],
    authType: "platform_api_key",
    permissions: { default_effect: "write", approval_required_for: ["outreach batches", "marketing sends"] },
    execution: { mode: "api", timeout_seconds: 120, max_attempts: 3 },
    unavailable_hint: "Add RESEND_API_KEY (or the ZeptoMail key) as a Supabase Edge Function secret.",
  }),
  def({
    id: "sms_delivery", label: "SMS delivery", kind: "communications", provider: "Twilio (not configured)",
    summary: "SMS alerts via the operations worker. No Twilio credentials are configured, so SMS is not operational.",
    operations: ["send_sms_alert"],
    requiredEnv: ["JD_TWILIO_ACCOUNT_SID", "JD_TWILIO_AUTH_TOKEN", "JD_TWILIO_FROM_NUMBER"],
    authType: "platform_api_key",
    permissions: { default_effect: "write", approval_required_for: ["marketing SMS"] },
    execution: { mode: "api", timeout_seconds: 60, max_attempts: 2 },
    unavailable_hint: "Add the JD_TWILIO_* secrets for the sending number.",
  }),
  def({
    id: "data_analysis", label: "Data analysis & JD Cloud", kind: "data", provider: "James-Denning (in-process)",
    summary: "Workspace analytics (expenses, KPIs, forecasts with stated limits) and each business's own JD Cloud tables. Analysis describes recorded data; it does not certify cash outcomes.",
    operations: ["summarise_records", "expense_anomaly_check", "kpi_trends", "read_cloud_rows"],
    requiredEnv: [],
    authType: "tenant_rls",
    permissions: { default_effect: "read_only", approval_required_for: ["exporting data outside the workspace"] },
    execution: { mode: "in_process", timeout_seconds: 120, max_attempts: 1 },
    unavailable_hint: "",
  }),
  def({
    id: "specialist_workforce", label: "Specialist workforce (JD native)", kind: "workforce", provider: "James-Denning (in-process)",
    summary: "The nine built-in specialists (software, research, finance, security, design, operations, advisory, QA, outreach) run bounded, quoted, read-only assignments. Hired specialists work to owner-approved caps.",
    operations: ["delegate_one_task", "hire_continuous_specialist"],
    requiredEnv: [],
    flags: ["JD_AGENT_WORKFORCE_ENABLED"],
    authType: "workspace_role_and_credit",
    permissions: { default_effect: "generate", approval_required_for: ["every billable specialist round (approved quote)", "starting or resuming a hire"] },
    execution: { mode: "queue", timeout_seconds: 1800, max_attempts: 3 },
    unavailable_hint: "Enable JD_AGENT_WORKFORCE_ENABLED after a reviewed backend release.",
    evidenceKey: "specialist_hires",
  }),
  def({
    id: "skills_pipeline", label: "Skills pipeline", kind: "skills", provider: "James-Denning (in-process)",
    summary: "Skill packages are imported into quarantine, inspected, independently reviewed and only then published. Skills are untrusted context: they never grant tools, spend or approvals.",
    operations: ["import_package", "inspect_package", "publish_skill", "load_skill_context"],
    requiredEnv: [],
    flags: ["JD_SKILLS_ENABLED"],
    authType: "workspace_role",
    permissions: { default_effect: "saved_internal_record", min_roles: ["owner", "admin"], approval_required_for: ["publishing a skill"] },
    execution: { mode: "queue", timeout_seconds: 600, max_attempts: 2 },
    unavailable_hint: "Enable JD_SKILLS_ENABLED after a reviewed backend release.",
    evidenceKey: "published_skills",
  }),
  def({
    id: "agent_registry", label: "Agent registry catalogue", kind: "workforce", provider: "James-Denning (in-process)",
    summary: "Versioned specialist definitions with immutable evaluation evidence and independent publication review. A draft definition is not hired, executable or billable.",
    operations: ["save_definition", "evaluate_definition", "publish_definition"],
    requiredEnv: [],
    flags: ["JD_AGENT_REGISTRY_ENABLED"],
    authType: "workspace_role",
    permissions: { default_effect: "saved_internal_record", min_roles: ["owner", "admin"], approval_required_for: ["publishing a definition"] },
    execution: { mode: "in_process", timeout_seconds: 120, max_attempts: 2 },
    unavailable_hint: "Enable JD_AGENT_REGISTRY_ENABLED after a reviewed backend release.",
    evidenceKey: "agent_definitions",
  }),
  def({
    id: "billing_paystack", label: "Paystack billing", kind: "billing", provider: "Paystack",
    summary: "One-time NGN checkout and signed webhook finalisation for Builder plans and specialist credit. Charging stays governed by server-side flags; a webhook confirms payment even if the buyer closes the tab.",
    operations: ["initialize_checkout", "verify_webhook", "finalize_payment"],
    requiredEnv: ["PAYSTACK_SECRET_KEY", "PAYSTACK_WEBHOOK_SECRET"],
    flags: ["JD_BILLING_CHECKOUT_ENABLED"],
    authType: "platform_api_key_plus_webhook_secret",
    permissions: { default_effect: "write", min_roles: ["owner", "admin"], approval_required_for: ["initiating a charge (the payer's own checkout consent)"] },
    execution: { mode: "api", timeout_seconds: 120, max_attempts: 2 },
    unavailable_hint: "Add PAYSTACK_SECRET_KEY and PAYSTACK_WEBHOOK_SECRET, and enable JD_BILLING_CHECKOUT_ENABLED only for a reviewed release.",
    evidenceKey: "billing_webhook_receipts",
  }),
]);

const byId = new Map(CAPABILITY_REGISTRY.map((c) => [c.id, c]));
export function getCapability(id) { return byId.get(String(id || "")) || null; }
export function isCapabilityId(id) { return byId.has(String(id || "")); }

const SECRET_LIKE = /(Bearer\s+[A-Za-z0-9._-]{8,}|sk_(live|test)_[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}|-----BEGIN[^-]*PRIVATE KEY|postgres(ql)?:\/\/)/i;

/** Validate a tenant override before it is persisted. Returns {ok, errors}. */
export function validateCapabilityOverride({ capabilityId, status, reason } = {}) {
  const errors = [];
  if (!isCapabilityId(capabilityId)) errors.push("Unknown capability_id. Use a capability from the registry.");
  if (!OVERRIDE_STATUSES.includes(status)) errors.push(`Status must be one of: ${OVERRIDE_STATUSES.join(", ")}.`);
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length > 500) errors.push("Reason must be at most 500 characters.");
  if (SECRET_LIKE.test(text)) errors.push("Reason must not contain credentials or connection strings.");
  return { ok: errors.length === 0, errors, capability_id: String(capabilityId || ""), status: String(status || ""), reason: text };
}

/**
 * Resolve the registry for one workspace.
 * @param {Object} [args]
 * @param {(name: string) => boolean} [args.hasEnv]
 * @param {(name: string) => boolean} [args.flagTrue]
 * @param {Object<string, any>} [args.evidence]
 * @param {Object<string, any>} [args.verification]
 * @param {Object<string, any>} [args.overrides]
 * evidence: {key: count|null} tenant/workspace record counts (null = unreadable),
 * verification: {capabilityId: "evidence reference string"},
 * overrides: {capabilityId: {status, reason, updated_at}} persisted tenant records.
 */
export function resolveCapabilityRegistry({ hasEnv = () => false, flagTrue = () => false, evidence = {}, verification = {}, overrides = {} } = {}) {
  const caps = CAPABILITY_REGISTRY.map((c) => {
    const missing = [];
    for (const name of c.requiredEnv) if (!hasEnv(name)) missing.push(`Missing secret ${name}`);
    for (const group of c.envAny) if (!group.some((n) => hasEnv(n))) missing.push(`Missing one of: ${group.join(" or ")}`);
    for (const name of c.flags) if (!flagTrue(name)) missing.push(`Flag ${name} is not true`);
    let evidenceUnknown = false;
    if (c.tenantEvidenceKey) {
      const n = evidence[c.tenantEvidenceKey];
      if (n === null || n === undefined) evidenceUnknown = true;
      else if (!(Number(n) > 0)) missing.push("No tenant grant recorded yet for this workspace");
    }
    const configured = missing.length === 0 && !evidenceUnknown;
    const evidenceRef = verification[c.id] || null;
    let status = !configured ? (evidenceUnknown && missing.length === 0 ? "unverified" : "unavailable") : evidenceRef ? "available" : "unverified";

    const override = overrides[c.id] || null;
    let overrideNote = null;
    if (override && CAPABILITY_STATUSES.includes(override.status)) {
      if (override.status === "disabled") { status = "disabled"; overrideNote = "Turned off by this workspace."; }
      else if (override.status === "available") {
        if (status !== "available") { status = "unverified"; overrideNote = configured ? "Tenant marked available, but no live verification evidence is recorded." : "Tenant marked available, but configuration evidence is still missing; it cannot be treated as available."; }
        else overrideNote = "Tenant marked available and live evidence is recorded.";
      } else if (override.status === "unavailable" || override.status === "unverified") {
        if (status !== override.status) { status = override.status; overrideNote = `Tenant set this capability to ${override.status}.`; }
      }
    }

    const reasons = [];
    if (evidenceUnknown && c.tenantEvidenceKey) reasons.push("Tenant evidence could not be read for this workspace.");
    reasons.push(...missing);
    if (!overrideNote && (status === "unverified" && configured)) reasons.push("Configured, but no live verification evidence has been supplied yet.");
    if (overrideNote) reasons.push(overrideNote);
    if (override?.reason) reasons.push(`Workspace note: ${override.reason}`);

    return {
      id: c.id, label: c.label, kind: c.kind, provider: c.provider, summary: c.summary,
      operations: [...c.operations],
      auth: { type: c.authType, required_env: [...c.requiredEnv], optional_env: [...c.optionalEnv], flags: [...c.flags], env_any: c.envAny.map((g) => [...g]), tenant_evidence_key: c.tenantEvidenceKey || null },
      permissions: { default_effect: c.permissions.default_effect, min_roles: [...(c.permissions.min_roles ?? [])], approval_required_for: [...(c.permissions.approval_required_for ?? [])] },
      execution: { ...c.execution },
      configured, status, missing, evidence_ref: evidenceRef,
      override: override ? { status: override.status, reason: override.reason || "", updated_at: override.updated_at || null } : null,
      reason: reasons.filter(Boolean).join(" "),
      blocker: status === "unavailable" ? (c.unavailable_hint || reasons.join(" ")) : "",
    };
  });
  const summary = { total: caps.length, available: 0, unverified: 0, unavailable: 0, disabled: 0 };
  for (const c of caps) summary[c.status] = (summary[c.status] || 0) + 1;
  return { capabilities: caps, summary };
}

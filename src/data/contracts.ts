/**
 * EVERY server operation the UI performs is listed here: this is the wiring checklist.
 * Action names were verified against supabase/functions on 2026-12-26.
 *   "brief"   — action name appears in the build brief and exists in the backend.
 *   "assumed" — payload/response shapes still being aligned in client.ts; the call
 *               reaches a real endpoint but may need a normaliser case.
 * Response shapes are normalised to the preview contract in src/data/client.ts
 * (normalizeLive); row fields are camelCased for list endpoints.
 */
export type Contract = { fn: string; action: string; source: "brief" | "assumed"; write?: boolean };

const b = (action: string, write = false, fn = "jd-automation"): Contract => ({ fn, action, source: "brief", write });
const a = (action: string, write = false, fn = "jd-automation"): Contract => ({ fn, action, source: "assumed", write });

export const OPS = {
  // Chat
  submit: b("submit", true), history: b("history"), historyList: b("history.list"),
  branch: b("conversation.branch", true), jobStatus: b("execution.job.status"), jobCancel: b("execution.job.cancel", true),
  attachPrepare: b("chat.attachment.prepare", true), attachConfirm: b("chat.attachment.confirm", true),
  convRename: a("conversation.update", true, "jd-admin"), convArchive: a("conversation.update", true, "jd-admin"), convDelete: a("conversation.update", true, "jd-admin"),
  proposalApprove: b("agent.proposal.approve", true), proposalDecline: b("agent.proposal.decline", true),
  // JD website projects (jd-site)
  siteGet: a("get", false, "jd-site"), siteSave: a("save", true, "jd-site"), siteBuild: a("build", true, "jd-site"), sitePublish: a("publish", true, "jd-site"), sitePublic: a("public", false, "jd-site"),
  // Team room (jd-team): invites, chat, memos, own agent key
  teamGet: a("get", false, "jd-team"), teamMessage: a("message", true, "jd-team"),
  teamMemoSave: a("memoSave", true, "jd-team"), teamMemoDelete: a("memoDelete", true, "jd-team"),
  teamInvite: a("invite", true, "jd-team"), teamInviteCancel: a("inviteCancel", true, "jd-team"),
  teamKeySave: a("keySave", true, "jd-team"), teamKeyDelete: a("keyDelete", true, "jd-team"),
  // Businesses and projects
  bizList: b("businesses.list"), bizCreate: b("businesses.create", true), bizUpdate: b("businesses.update", true),
  memList: b("businesses.memory.list"), memSave: b("businesses.memory.save", true), memForget: b("businesses.memory.forget", true),
  bizSettings: b("businesses.settings.update", true),
  projList: b("projects.list"), projCreate: b("projects.create", true), projUpdate: b("projects.update", true),
  // Specialists / workforce / registry
  runs: a("agent.hire.list"), hireQuote: a("agent.hire.quote"), hire: b("agent.hire.create", true),
  hireControl: a("agent.hire.control", true), runReport: a("agent.hire.report"), usage: b("usage.summary"),
  workforce: b("workforce.control.snapshot"), workforceControl: b("workforce.control", true),
  workforceBudget: b("workforce.employee.budget", true), workforceAssignmentCancel: b("workforce.assignment.cancel", true),
  registry: b("registry.read"), registryControl: a("registry.execution.request_grant", true),
  foundation: b("foundation.list"), foundationSave: a("foundation.save", true),
  // Operations
  overview: a("operations.overview", false, "jd-admin"), tasks: b("operations.task.list"), taskCreate: b("operations.task.create", true),
  taskTransition: b("operations.task.transition", true), taskAssign: b("operations.task.auto_assign", true), taskAssignExplicit: b("operations.task.assign", true),
  workflows: b("workflow.draft.list"), workflowSave: b("workflow.draft.save", true), workflowSubmit: b("workflow.review.submit", true), workflowActivate: b("workflow.activate", true), workflowRun: b("workflow.run", true),
  schedules: b("operations.schedule.list"), scheduleSave: b("operations.schedule.create", true), scheduleToggle: b("operations.schedule.toggle", true),
  execRuns: b("execution.monitor.list"), execRetry: b("execution.job.retry", true),
  blueprint: b("organisation.blueprints.list"), blueprintSubmit: a("organisation.blueprint.submit", true),
  intelligence: b("intelligence.snapshot"), capabilities: b("capabilities.report"),
  platform: a("list", false, "jd-business-platform"), platformCreate: a("create", true, "jd-business-platform"),
  platformRevenue: a("revenue.analytics", false, "jd-business-platform"), platformKpi: a("kpi.trends", false, "jd-business-platform"),
  platformForecast: a("performance.predict", false, "jd-business-platform"), platformHealth: a("health.scorecard", false, "jd-business-platform"),
  platformGenerateReport: a("report.generate", true, "jd-business-platform"), platformSla: a("sla.policy.list", false, "jd-business-platform"),
  platformSlaSave: a("sla.policy.save", true, "jd-business-platform"), platformIntegrations: a("integration.catalog", false, "jd-business-platform"),
  // Skills
  skills: b("skills.read"), skillUpload: b("skills.import.create", true), skillInspect: b("skills.import.complete", true),
  skillReview: b("skills.decide", true), skillLifecycle: a("skills.lifecycle", true),
  discoveryStart: b("discovery.start", true), discoveryDecide: b("discovery.decide", true), discoveryProceed: b("discovery.proceed", true),
  // Connectors
  connectors: b("servers.list", false, "jd-connect"), connectorConnect: a("servers.public_connect", true, "jd-connect"),
  connectorTokenSetup: a("servers.token_setup", false, "jd-connect"),
  connectorTokenConnect: a("servers.token_connect", true, "jd-connect"),
  connectorAgent200Connect: a("servers.agent200_connect", true, "jd-connect"),
  connectorOAuthProviders: a("providers", false, "jd-connect-oauth"),
  connectorOAuthStart: a("start", true, "jd-connect-oauth"),
  connectorGrant: b("grants.set", true, "jd-connect"), connectorRevoke: b("grants.revoke", true, "jd-connect"), connectorDisconnect: b("servers.disconnect", true, "jd-connect"),
  approvals: b("approvals.list", false, "jd-connect"), approvalDecide: b("approvals.resolve", true, "jd-connect"),
  // JD Cloud
  cloudGet: b("cloud.overview"), cloudTableSave: b("cloud.table.save", true), rowsList: b("cloud.rows.list"),
  rowsSave: b("cloud.rows.save", true), rowsDelete: b("cloud.rows.delete", true), optOut: b("cloud.optout", true),
  cloudQuote: a("cloud.plan.quote", true), cloudDecide: b("cloud.plan.decide", true), cloudCancel: b("cloud.plan.cancel", true),
  outreach: b("outreach.kit.get"), outreachSend: b("outreach.email.send", true),
  // Billing
  billing: b("billing.snapshot", false, "jd-billing"), checkout: b("billing.checkout.create", true, "jd-billing"),
  verify: b("billing.checkout.verify", true, "jd-billing"), trial: b("billing.trial.start", true, "jd-billing"), trialCancel: b("billing.trial.cancel", true, "jd-billing"),
  workCreditCheckout: b("billing.work_credit.checkout", true, "jd-billing"),
  // Recruitment (jd-admin marketplace over hiring_roles/applications/hires)
  hiring: a("hiring.pipeline.get", false, "jd-admin"), roleSave: a("hiring.role.save", true, "jd-admin"), roleDelete: a("hiring.role.delete", true, "jd-admin"),
  appUpdate: a("hiring.app.update", true, "jd-admin"), appMessage: a("hiring.app.message", true, "jd-admin"),
  hireConvert: a("hiring.hire.create", true, "jd-admin"), quotaEntry: a("hiring.quota.add", true, "jd-admin"), hireEnd: a("hiring.hire.end", true, "jd-admin"),
  publicRole: a("role", false, "public-careers"), publicApply: a("submit", true, "public-careers"),
  publicThread: a("thread", false, "public-careers"), publicMessage: a("message", true, "public-careers"),
  // Admin records (jd-admin edge function)
  notifications: a("notifications.get", false, "jd-admin"), notificationsSave: a("notifications.save", true, "jd-admin"), notificationsTest: a("notifications.test", true, "jd-admin"),
  inbox: a("inbox.list", false, "jd-admin"), inboxRead: a("inbox.read", true, "jd-admin"),
  mail: a("mail.list", false, "jd-admin"), mailDelete: a("mail.delete", true, "jd-admin"), mailRetry: a("mail.retry", true, "jd-admin"),
  audit: a("audit.list", false, "jd-admin"), permissions: a("permissions.get", false, "jd-admin"), permissionSet: a("permission.set", true, "jd-admin"),
  settings: a("settings.get", false, "jd-admin"), settingsSave: a("settings.save", true, "jd-admin"),
  workspaceCreate: a("create_workspace", true, "manage-account"),
  workspaceSwitch: a("switch_workspace", true, "manage-account"),
  orgCreate: a("org.create", true, "jd-admin"), accountSave: a("profile.update", true, "jd-admin"),
  maintenance: a("maintenance.run", true, "jd-admin"),
} satisfies Record<string, Contract>;

export type Op = keyof typeof OPS;

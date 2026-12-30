/**
 * EVERY server operation the UI performs is listed here: this is the wiring checklist.
 * Action names were verified against supabase/functions on 2026-12-29.
 *   "brief"   — action name verified in the backend edge function source.
 *   "assumed" — payload/response shapes still being aligned in client.ts; the call
 *               reaches a real endpoint but may need a normaliser case.
 * Response shapes are normalised to the preview contract in src/data/client.ts
 * (normalizeLive); row fields are camelCased for list endpoints.
 */
export type Contract = { fn: string; action: string; source: "brief" | "assumed"; write?: boolean };

const b = (action: string, write = false, fn = "jd-automation"): Contract => ({ fn, action, source: "brief", write });

export const OPS = {
  // Chat
  submit: b("submit", true), history: b("history"), historyList: b("history.list"),
  branch: b("conversation.branch", true), jobStatus: b("execution.job.status"), jobCancel: b("execution.job.cancel", true),
  attachPrepare: b("chat.attachment.prepare", true), attachConfirm: b("chat.attachment.confirm", true),
  convRename: b("conversation.update", true, "jd-admin"), convArchive: b("conversation.update", true, "jd-admin"), convDelete: b("conversation.update", true, "jd-admin"),
  proposalApprove: b("agent.proposal.approve", true), proposalDecline: b("agent.proposal.decline", true),
  // JD website projects (jd-site)
  siteGet: b("get", false, "jd-site"), siteSave: b("save", true, "jd-site"), siteBuild: b("build", true, "jd-site"), sitePublish: b("publish", true, "jd-site"), sitePublic: b("public", false, "jd-site"),
  // Team room (jd-team): invites, chat, memos, own agent key
  teamGet: b("get", false, "jd-team"), teamMessage: b("message", true, "jd-team"),
  teamMemoSave: b("memoSave", true, "jd-team"), teamMemoDelete: b("memoDelete", true, "jd-team"),
  teamInvite: b("invite", true, "jd-team"), teamInviteCancel: b("inviteCancel", true, "jd-team"),
  teamKeySave: b("keySave", true, "jd-team"), teamKeyDelete: b("keyDelete", true, "jd-team"),
  // Businesses and projects
  bizList: b("businesses.list"), bizCreate: b("businesses.create", true), bizUpdate: b("businesses.update", true),
  memList: b("businesses.memory.list"), memSave: b("businesses.memory.save", true), memForget: b("businesses.memory.forget", true),
  bizSettings: b("businesses.settings.update", true),
  projList: b("projects.list"), projCreate: b("projects.create", true), projUpdate: b("projects.update", true),
  // Specialists / workforce / registry
  runs: b("agent.hire.list"), hireQuote: b("agent.hire.quote"), hire: b("agent.hire.create", true),
  hireControl: b("agent.hire.control", true), runReport: b("agent.hire.report"), usage: b("usage.summary"),
  workforce: b("workforce.control.snapshot"), workforceControl: b("workforce.control", true),
  workforceBudget: b("workforce.employee.budget", true), workforceAssignmentCancel: b("workforce.assignment.cancel", true),
  registry: b("registry.read"), registryControl: b("registry.execution.request_grant", true),
  foundation: b("foundation.list"), foundationSave: b("foundation.save", true),
  // Operations
  overview: b("operations.overview", false, "jd-admin"), tasks: b("operations.task.list"), taskCreate: b("operations.task.create", true),
  taskTransition: b("operations.task.transition", true), taskAssign: b("operations.task.auto_assign", true), taskAssignExplicit: b("operations.task.assign", true),
  workflows: b("workflow.draft.list"), workflowSave: b("workflow.draft.save", true), workflowSubmit: b("workflow.review.submit", true), workflowActivate: b("workflow.activate", true), workflowRun: b("workflow.run", true),
  schedules: b("operations.schedule.list"), scheduleSave: b("operations.schedule.create", true), scheduleToggle: b("operations.schedule.toggle", true),
  execRuns: b("execution.monitor.list"), execRetry: b("execution.job.retry", true),
  blueprint: b("organisation.blueprints.list"), blueprintSubmit: b("organisation.blueprint.submit", true),
  intelligence: b("intelligence.snapshot"), capabilities: b("capabilities.report"),
  platform: b("list", false, "jd-business-platform"), platformCreate: b("create", true, "jd-business-platform"),
  platformRevenue: b("revenue.analytics", false, "jd-business-platform"), platformKpi: b("kpi.trends", false, "jd-business-platform"),
  platformForecast: b("performance.predict", false, "jd-business-platform"), platformHealth: b("health.scorecard", false, "jd-business-platform"),
  platformGenerateReport: b("report.generate", true, "jd-business-platform"), platformSla: b("sla.policy.list", false, "jd-business-platform"),
  platformSlaSave: b("sla.policy.save", true, "jd-business-platform"), platformIntegrations: b("integration.catalog", false, "jd-business-platform"),
  // Skills
  skills: b("skills.read"), skillUpload: b("skills.import.create", true), skillInspect: b("skills.import.complete", true),
  skillReview: b("skills.decide", true), skillLifecycle: b("skills.lifecycle", true),
  discoveryStart: b("discovery.start", true), discoveryDecide: b("discovery.decide", true), discoveryProceed: b("discovery.proceed", true),
  // Connectors
  connectors: b("servers.list", false, "jd-connect"), connectorConnect: b("servers.public_connect", true, "jd-connect"),
  connectorTokenSetup: b("servers.token_setup", false, "jd-connect"),
  connectorTokenConnect: b("servers.token_connect", true, "jd-connect"),
  connectorAgent200Connect: b("servers.agent200_connect", true, "jd-connect"),
  connectorOAuthProviders: b("providers", false, "jd-connect-oauth"),
  connectorOAuthStart: b("start", true, "jd-connect-oauth"),
  connectorGrant: b("grants.set", true, "jd-connect"), connectorRevoke: b("grants.revoke", true, "jd-connect"), connectorDisconnect: b("servers.disconnect", true, "jd-connect"),
  approvals: b("approvals.list", false, "jd-connect"), approvalDecide: b("approvals.resolve", true, "jd-connect"),
  // JD Cloud
  cloudGet: b("cloud.overview"), cloudTableSave: b("cloud.table.save", true), rowsList: b("cloud.rows.list"),
  rowsSave: b("cloud.rows.save", true), rowsDelete: b("cloud.rows.delete", true), optOut: b("cloud.optout", true),
  cloudQuote: b("cloud.plan.quote", true), cloudDecide: b("cloud.plan.decide", true), cloudCancel: b("cloud.plan.cancel", true),
  outreach: b("outreach.kit.get"), outreachSend: b("outreach.email.send", true),
  // Billing
  billing: b("billing.snapshot", false, "jd-billing"), checkout: b("billing.checkout.create", true, "jd-billing"),
  verify: b("billing.checkout.verify", true, "jd-billing"), trial: b("billing.trial.start", true, "jd-billing"), trialCancel: b("billing.trial.cancel", true, "jd-billing"),
  workCreditCheckout: b("billing.work_credit.checkout", true, "jd-billing"),
  // Recruitment (jd-admin marketplace over hiring_roles/applications/hires)
  hiring: b("hiring.pipeline.get", false, "jd-admin"), roleSave: b("hiring.role.save", true, "jd-admin"), roleDelete: b("hiring.role.delete", true, "jd-admin"),
  appUpdate: b("hiring.app.update", true, "jd-admin"), appMessage: b("hiring.app.message", true, "jd-admin"),
  hireConvert: b("hiring.hire.create", true, "jd-admin"), quotaEntry: b("hiring.quota.add", true, "jd-admin"), hireEnd: b("hiring.hire.end", true, "jd-admin"),
  publicRole: b("role", false, "public-careers"), publicApply: b("submit", true, "public-careers"),
  publicThread: b("thread", false, "public-careers"), publicMessage: b("message", true, "public-careers"),
  // Review Centre (workspace approvals via jd-automation)
  reviewCentre: b("approvals.list", false, "jd-automation"), reviewDecide: b("approvals.decide", true, "jd-automation"),
  // Admin records (jd-admin edge function)
  notifications: b("notifications.get", false, "jd-admin"), notificationsSave: b("notifications.save", true, "jd-admin"), notificationsTest: b("notifications.test", true, "jd-admin"),
  inbox: b("inbox.list", false, "jd-admin"), inboxRead: b("inbox.read", true, "jd-admin"),
  mail: b("mail.list", false, "jd-admin"), mailDelete: b("mail.delete", true, "jd-admin"), mailRetry: b("mail.retry", true, "jd-admin"),
  audit: b("audit.list", false, "jd-admin"), permissions: b("permissions.get", false, "jd-admin"), permissionSet: b("permission.set", true, "jd-admin"),
  settings: b("settings.get", false, "jd-admin"), settingsSave: b("settings.save", true, "jd-admin"),
  workspaceCreate: b("create_workspace", true, "manage-account"),
  workspaceSwitch: b("switch_workspace", true, "manage-account"),
  orgCreate: b("org.create", true, "jd-admin"), accountSave: b("profile.update", true, "jd-admin"),
  maintenance: b("maintenance.run", true, "jd-admin"),
} satisfies Record<string, Contract>;

export type Op = keyof typeof OPS;

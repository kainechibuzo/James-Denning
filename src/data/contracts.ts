/**
 * EVERY server operation the UI performs is listed here: this is the wiring checklist.
 *   "brief"   — action name appears in the build brief.
 *   "assumed" — placeholder name; check it against supabase/functions before release.
 *               The server rejecting an unknown action surfaces as an explicit error.
 * Payload and response shapes are also assumptions unless your handlers agree.
 */
export type Contract = { fn: string; action: string; source: "brief" | "assumed"; write?: boolean };

const b = (action: string, write = false, fn = "jd-automation"): Contract => ({ fn, action, source: "brief", write });
const a = (action: string, write = false, fn = "jd-automation"): Contract => ({ fn, action, source: "assumed", write });

export const OPS = {
  // Chat
  submit: b("submit", true), history: b("history"), historyList: b("history.list"),
  branch: b("conversation.branch", true), jobStatus: b("execution.job.status"), jobCancel: b("execution.job.cancel", true),
  attachPrepare: b("chat.attachment.prepare", true), attachConfirm: b("chat.attachment.confirm", true),
  convRename: a("conversation.rename", true), convArchive: a("conversation.archive", true), convDelete: a("conversation.delete", true),
  proposalApprove: a("agent.proposal.approve", true), proposalDecline: a("agent.proposal.decline", true),
  // Businesses and projects
  bizList: b("businesses.list"), bizCreate: b("businesses.create", true), bizUpdate: b("businesses.update", true),
  memList: b("businesses.memory.list"), memSave: b("businesses.memory.save", true), memForget: b("businesses.memory.forget", true),
  bizSettings: b("businesses.settings.update", true),
  projList: b("projects.list"), projCreate: b("projects.create", true), projUpdate: b("projects.update", true),
  // Specialists / workforce / registry
  runs: a("specialist.runs.list"), hireQuote: a("specialist.hire.quote"), hire: a("specialist.hire.create", true),
  hireControl: a("specialist.hire.control", true), runReport: a("specialist.report.get"), usage: a("usage.summary"),
  workforce: a("workforce.snapshot"), workforceControl: a("workforce.lifecycle", true),
  registry: a("agent.registry.list"), registryControl: a("agent.registry.grant", true),
  foundation: a("foundation.get"), foundationSave: a("foundation.version.save", true),
  // Operations
  overview: a("operations.overview"), tasks: a("tasks.list"), taskCreate: a("tasks.create", true),
  taskTransition: a("tasks.transition", true), taskAssign: a("tasks.assign", true),
  workflows: a("workflows.list"), workflowSave: a("workflows.version.save", true), workflowSubmit: a("workflows.submit", true), workflowActivate: a("workflows.activate", true),
  schedules: a("schedules.list"), scheduleSave: a("schedules.create", true), scheduleToggle: a("schedules.toggle", true),
  execRuns: a("execution.runs.list"), execRetry: a("execution.job.retry", true),
  blueprint: a("organisation.blueprint.get"), blueprintSubmit: a("organisation.blueprint.submit", true),
  intelligence: a("intelligence.snapshot"), capabilities: a("capabilities.report"),
  platform: a("records.list", false, "jd-business-platform"), platformCreate: a("records.create", true, "jd-business-platform"),
  // Skills
  skills: a("skills.list"), skillUpload: a("skills.import.prepare", true), skillInspect: a("skills.import.inspect", true),
  skillReview: a("skills.review", true), skillLifecycle: a("skills.lifecycle", true),
  discoveryStart: b("discovery.start", true), discoveryDecide: b("discovery.decide", true), discoveryProceed: b("discovery.proceed", true),
  // Connectors
  connectors: a("directory.list", false, "jd-connect"), connectorConnect: a("servers.connect", true, "jd-connect"),
  connectorGrant: a("grants.update", true, "jd-connect"), connectorDisconnect: a("servers.disconnect", true, "jd-connect"),
  approvals: a("approvals.list", false, "jd-connect"), approvalDecide: a("approvals.decide", true, "jd-connect"),
  // JD Cloud
  cloudGet: a("cloud.overview"), cloudTableSave: b("cloud.table.save", true), rowsList: b("cloud.rows.list"),
  rowsSave: b("cloud.rows.save", true), rowsDelete: b("cloud.rows.delete", true), optOut: a("cloud.optout.set", true),
  cloudQuote: a("cloud.plan.quote", true), cloudDecide: a("cloud.plan.decide", true),
  outreach: a("outreach.kit.get"), outreachSend: a("outreach.email.send", true),
  // Billing
  billing: a("snapshot", false, "jd-billing"), checkout: a("checkout.create", true, "jd-billing"),
  verify: a("checkout.verify", true, "jd-billing"), trial: a("trial.start", true, "jd-billing"),
  // Recruitment
  hiring: a("hiring.snapshot"), roleSave: a("hiring.role.save", true), roleDelete: a("hiring.role.delete", true),
  appUpdate: a("hiring.application.update", true), appMessage: a("hiring.application.message", true),
  hireConvert: a("hiring.hire.create", true), quotaEntry: a("hiring.quota.add", true), hireEnd: a("hiring.hire.end", true),
  publicRole: a("role.get", false, "public-careers"), publicApply: a("application.submit", true, "public-careers"),
  publicThread: a("thread.get", false, "public-careers"), publicMessage: a("thread.message", true, "public-careers"),
  // Admin records (map to your db.* methods; not wired in live mode until you do)
  notifications: a("notifications.get", false, "db"), notificationsSave: a("notifications.save", true, "db"), notificationsTest: a("notifications.test", true, "db"),
  inbox: a("inbox.list", false, "db"), inboxRead: a("inbox.read", true, "db"),
  mail: a("mail.list", false, "db"), mailDelete: a("mail.delete", true, "db"), mailRetry: b("retry", true, "send-email-batch"),
  audit: a("audit.list", false, "db"), permissions: a("permissions.get", false, "db"), permissionSet: a("permissions.set", true, "db"),
  settings: a("settings.get", false, "db"), settingsSave: a("settings.save", true, "db"),
  orgCreate: a("organisation.create", true, "manage-account"), accountSave: a("profile.update", true, "manage-account"),
  maintenance: a("maintenance.run", true, "db"),
} satisfies Record<string, Contract>;

export type Op = keyof typeof OPS;

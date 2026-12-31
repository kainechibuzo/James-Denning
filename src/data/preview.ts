/**
 * DESIGN PREVIEW ONLY. In-memory sample data used when no Supabase project is configured
 * and the visitor explicitly opens the preview. Never used alongside a live backend.
 */
import { UnavailableError, type Invoke, type Payload } from "./client";
import type { Op } from "./contracts";
import { CLOUD_PLANS, PACKS, PLANS } from "../config/catalogues";
import { PERMISSIONS, ROLE_DEFAULTS } from "../config/access";

const ago = (mins: number) => new Date(Date.now() - mins * 60000).toISOString();
const ahead = (mins: number) => ago(-mins);
let n = 100;
const run = Math.random().toString(36).slice(2, 7); // unique per page load, so saved drafts never match new records
const id = (p: string) => `${p}_${run}_${++n}`;
const teamPreview = {
  messages: [] as { id: string; authorId: string; authorName: string; body: string; at?: string; mine: boolean }[],
  memos: [{ id: "memo_p1", title: "Welcome memo", body: "Keep supplier prices and daily decisions here.", authorName: "You", updatedAt: ago(120) }] as { id: string; title: string; body: string; authorName: string; updatedAt?: string }[],
  invites: [] as { id: string; email: string; role: string; status: string; createdAt?: string }[],
  key: null as { provider: string; masked: string; model: string; baseUrl: string; updatedAt?: string } | null,
};
const find = <T extends { id: string }>(list: T[], key: string) => {
  const x = list.find((i) => i.id === key);
  if (!x) throw new Error("Record not found.");
  return x;
};

function seed() {
  const businesses = [
    { id: "biz_1", name: "Harbour Lane Meal Kits", status: "active", owner: "Ada Okafor", industry: "food", summary: "Weekly Lagos meal kits for busy households.", settings: { execution_mode: "plan", response_style: "balanced", approval_mode: "always_ask", business_memory: true, tone: "Warm and direct", model: "" } },
    { id: "biz_2", name: "Kora Field Services", status: "draft", owner: "Ada Okafor", industry: "logistics", summary: "Scheduled generator maintenance for small offices.", settings: { execution_mode: "ask", response_style: "concise", approval_mode: "always_ask", business_memory: true, tone: "", model: "" } },
  ];
  const conversations = [
    { id: "c_1", title: "Launch plan for meal kits", scope: "business", scopeId: "biz_1", updatedAt: ago(35), archived: false },
    { id: "c_2", title: "Which idea should we pursue?", scope: "workspace", scopeId: null as string | null, updatedAt: ago(1500), archived: false },
  ];
  const messages: Record<string, any[]> = {
    c_1: [
      { id: "m1", role: "user", text: "Draft a launch plan for Harbour Lane Meal Kits.", createdAt: ago(40) },
      { id: "m2", role: "assistant", status: "completed", createdAt: ago(35), text: "I read the business memory and two open tasks. Here is the plan. Nothing has been sent or purchased.",
        content_json: { visual_workspace: { blocks: [
          { type: "checklist", title: "Before opening orders", items: [
            { id: "t_1", label: "Confirm supplier price list", status: "completed" },
            { id: "t_2", label: "Write allergen notes", status: "pending" },
            { id: "t_3", label: "Send launch email to waitlist", status: "awaiting_approval" },
          ] },
          { type: "timeline", title: "Next three weeks", items: [
            { label: "Menu and pricing", detail: "Week 1", status: "completed" }, { label: "Pilot with 15 households", detail: "Week 2", status: "running" }, { label: "Open ordering", detail: "Week 3", status: "queued" },
          ] },
          { type: "evidence", title: "What this is based on", items: [{ label: "Business memory: 3 saved facts", detail: "Read just before planning" }] },
        ] } } },
    ],
    c_2: [
      { id: "m3", role: "user", text: "Which of my ideas is strongest?", createdAt: ago(1510) },
      { id: "m4", role: "assistant", status: "completed", createdAt: ago(1500), text: "Meal kits have the shortest path to a paying customer. This is a judgement, not a verified market result." },
    ],
  };
  return {
    businesses, conversations, messages,
    jobs: {} as Record<string, { start: number; conversationId: string; prompt: string; cancelled?: boolean; done?: boolean; mode: string }>,
    memory: [
      { id: "mem_1", businessId: "biz_1" as string | null, fact: "Delivery days are Tuesday and Friday.", scope: "business" },
      { id: "mem_2", businessId: "biz_1" as string | null, fact: "Average basket target is ₦18,500.", scope: "business" },
      { id: "mem_3", businessId: null as string | null, fact: "Always price in naira.", scope: "workspace" },
    ],
    projects: [
      { id: "p_1", name: "Ordering site", businessId: "biz_1" as string | null, pinned: true, archived: false, published: false, summary: "Web ordering with weekly menu.", updatedAt: ago(90) },
      { id: "p_2", name: "Supplier onboarding", businessId: null as string | null, pinned: false, archived: false, published: false, summary: "Checklist and documents.", updatedAt: ago(2900) },
    ],
    runs: [
      { id: "r_1", role: "research_analyst", kind: "run", brief: "Size the Lagos meal-kit market", status: "completed", cadence: "once", businessId: "biz_1", report: true, createdAt: ago(600), reason: "", delivered: 1, max: 1 },
      { id: "r_2", role: "outreach_specialist", kind: "plan", brief: "Waitlist emails and local posts", status: "standby", cadence: "daily", businessId: "biz_1", report: true, createdAt: ago(3000), reason: "Daily report cap reached. Resumes tomorrow.", delivered: 3, max: 10 },
      { id: "r_3", role: "security_reviewer", kind: "run", brief: "Review ordering-site sign-in", status: "failed", cadence: "once", businessId: "biz_1", report: false, createdAt: ago(4000), reason: "Provider timed out. No credit was charged.", delivered: 0, max: 1 },
    ],
    workforce: [
      { id: "w_1", name: "Research Analyst — Harbour Lane", team: "Launch team", status: "active", ceiling: 20, shadowMinutes: 42 },
      { id: "w_2", name: "Outreach Specialist — Harbour Lane", team: "Launch team", status: "paused", ceiling: 10, shadowMinutes: 15 },
    ],
    registry: [
      { id: "ag_1", name: "Research Analyst", version: "1.4.0", evaluation: "18/18 checks recorded", review: "approved", authority: "revoked" },
      { id: "ag_2", name: "Ordering Support Agent", version: "0.2.0", evaluation: "No evaluation recorded", review: "needs_review", authority: "revoked" },
    ],
    versions: [{ id: "fv_1", kind: "Business DNA", version: 2, status: "saved", createdAt: ago(5000), content: "Customers: busy households. Promise: dinner in 30 minutes." }],
    tasks: [
      { id: "t_1", title: "Confirm supplier price list", department: "Operations", priority: "high", status: "completed", assignee: "Tunde B.", due: ahead(-60), history: ["Created", "queued → in_progress", "in_progress → completed"] },
      { id: "t_2", title: "Write allergen notes", department: "Product", priority: "normal", status: "queued", assignee: "", due: ahead(2880), history: ["Created"] },
      { id: "t_4", title: "Reconcile pilot payments", department: "Finance", priority: "urgent", status: "blocked", assignee: "Ada Okafor", due: ahead(600), history: ["Created", "queued → blocked: awaiting bank statement"] },
      { id: "t_5", title: "Draft rider handbook", department: "Operations", priority: "low", status: "in_progress", assignee: "Tunde B.", due: ahead(9000), history: ["Created", "queued → in_progress"] },
    ],
    workflows: [{ id: "wf_1", name: "New order intake", version: 1, status: "draft", steps: ["Receive order", "Check stock", "Confirm payment", "Assign rider"] }],
    schedules: [{ id: "s_1", title: "Weekly menu review", frequency: "weekly", time: "09:00", timezone: "Africa/Lagos", priority: "normal", assignee: "Auto-assign", paused: false }],
    execRuns: [
      { id: "j_1", title: "Launch plan for meal kits", status: "completed", attempts: 1, createdAt: ago(40), steps: ["Read business memory", "Read open tasks", "Compose plan"] },
      { id: "j_2", title: "Send supplier follow-up", status: "failed", attempts: 2, createdAt: ago(800), steps: ["Draft email", "Send — provider rejected the sender address"] },
    ],
    records: {
      CRM: [{ id: "x1", name: "Bisi Adeyemi", detail: "Pilot household", status: "active" }],
      Sales: [{ id: "x2", name: "Pilot subscription ×15", detail: "₦277,500", status: "proposed" }],
      Expenses: [{ id: "x3", name: "Cold-chain packaging", detail: "₦46,000", status: "pending" }],
      Contracts: [], Support: [{ id: "x4", name: "Late Tuesday delivery", detail: "SLA 4h", status: "in_progress" }],
      "SLA policies": [], Documents: [], Integrations: [], "Cash flow": [], Budgets: [], "Executive report": [],
    } as Record<string, { id: string; name: string; detail: string; status: string }[]>,
    skills: [
      { id: "sk_1", name: "internal-comms", source: "anthropics/skills", status: "published", version: "1.0.0", importer: "system", hash: "sha256:sample-9f2c", notes: "Instructions and reference text only." },
      { id: "sk_2", name: "brand-voice-kit", source: "ZIP upload", status: "needs_review", version: "0.1.0", importer: "other-admin", hash: "sha256:sample-41ad", notes: "2 files, no executables detected." },
    ],
    discovery: null as null | { goal: string; status: string; ceiling: number; candidate: string },
    connectors: [
      { id: "paystack", name: "Paystack", area: "Finance", setup: "API key", status: "not_connected", grant: "read_only", expires: "" },
      { id: "resend", name: "Resend", area: "Marketing", setup: "MCP gateway", status: "not_connected", grant: "read_only", expires: "" },
      { id: "notion", name: "Notion", area: "Operations", setup: "Sign-in", status: "connected", grant: "read_only", expires: "" },
      { id: "github", name: "GitHub", area: "Engineering", setup: "Sign-in", status: "not_connected", grant: "read_only", expires: "" },
      { id: "slack", name: "Slack", area: "Operations", setup: "Sign-in", status: "not_connected", grant: "read_only", expires: "" },
      { id: "wikipedia", name: "Wikipedia", area: "Research", setup: "Public access", status: "not_connected", grant: "read_only", expires: "" },
      { id: "quickbooks", name: "QuickBooks", area: "Finance", setup: "Not yet available", status: "not_connected", grant: "read_only", expires: "" },
    ],
    approvals: [
      { id: "ap_1", provider: "Notion", tool: "create_page", args: { parent: "Launch", title: "Allergen notes" }, status: "pending", expires: ahead(14) },
      { id: "ap_0", provider: "Notion", tool: "update_page", args: { page: "Menu" }, status: "expired", expires: ago(200) },
    ],
    tables: [
      { id: "contacts", name: "Contacts", builtin: true, columns: [["name", "text"], ["email", "email"], ["phone", "phone"], ["status", "choice"], ["lawful_basis", "choice"], ["source", "text"], ["tags", "text"], ["notes", "long_text"], ["last_contacted", "date"]].map(([name, type]) => ({ name, type })) },
      { id: "tb_1", name: "Menu items", builtin: false, columns: [{ name: "dish", type: "text" }, { name: "price", type: "number" }, { name: "vegetarian", type: "boolean" }] },
    ],
    rows: {
      contacts: [
        { id: "ct_1", name: "Bisi Adeyemi", email: "bisi@example.com", phone: "0800 000 0001", status: "lead", lawful_basis: "consent", source: "waitlist" },
        { id: "ct_2", name: "Chidi Eze", email: "chidi@example.com", phone: "0800 000 0002", status: "customer", lawful_basis: "contract", source: "pilot" },
      ],
      tb_1: [{ id: "rw_1", dish: "Jollof & grilled chicken", price: 6500, vegetarian: false }, { id: "rw_2", dish: "Efo riro", price: 5200, vegetarian: true }],
    } as Record<string, any[]>,
    optOuts: ["optout@example.com"],
    cloudPlan: "free",
    quote: null as null | { id: string; plan: string; expires: string; status: string },
    billing: {
      plan: null as string | null, trial: null as null | { endsAt: string }, status: "none", credits: 6,
      payments: [{ id: "inv_1", ref: "sample_ref_001", item: "work_10", amount: 2500, status: "paid", createdAt: ago(9000) }, { id: "inv_2", ref: "sample_ref_002", item: "builder_1m", amount: 9900, status: "abandoned", createdAt: ago(20000) }],
    },
    roles: [{ id: "jr_1", title: "Delivery Coordinator", slug: "delivery-coordinator", summary: "Keep Tuesday and Friday runs on time.", description: "Plan routes, brief riders and close the loop with households.", expectations: "Calm, punctual, clear on the phone.", priceRange: "₦120k – ₦180k / month", priceNote: "Depending on hours", published: true }],
    applications: [{ id: "app_1", roleId: "jr_1", name: "Femi Lawal", email: "femi@example.com", phone: "0800 000 0003", qualifications: "3 years dispatch coordination.", price: "₦150,000", status: "new", token: "sample-token", messages: [{ from: "candidate", text: "Happy to do a trial week.", at: ago(200) }] }],
    hires: [] as any[],
    inbox: [{ id: "n1", text: "A connector write is waiting for approval", route: "settings", read: false, at: ago(5) }, { id: "n2", text: "New application for Delivery Coordinator", route: "hiring", read: false, at: ago(200) }],
    notify: { emails: "ada@example.com", threshold: 5, role_change: true, failed_logins: true, digest: false, recipient: "", hour: 7, frequency: "daily", day: "monday", logins: true, staff: true, settings: true, lastSent: "" },
    mail: [
      { id: "em_1", batch: "launch-waitlist", to: "bisi@example.com", subject: "We open on Friday", status: "sent", at: ago(100), body: "Sample body." },
      { id: "em_2", batch: "launch-waitlist", to: "bad@@example", subject: "We open on Friday", status: "failed", at: ago(100), body: "Recipient address rejected." },
    ],
    audit: [
      { id: "au_1", at: ago(30), actor: "Ada Okafor", action: "task.transition", entity: "task", old: { status: "queued" }, new: { status: "completed" } },
      { id: "au_2", at: ago(300), actor: "Ada Okafor", action: "connector.grant", entity: "connector", old: null, new: { provider: "Notion", level: "read_only" } },
      { id: "au_3", at: ago(2000), actor: "Tunde B.", action: "auth.login", entity: "session", old: null, new: { method: "password" } },
    ],
    permissions: Object.fromEntries(["owner", "manager"].map((r) => [r, Object.fromEntries(PERMISSIONS.map(([k]) => [k, ROLE_DEFAULTS[r].includes(k)]))])) as Record<string, Record<string, boolean>>,
    permissionLog: [] as { at: string; text: string }[],
    settings: { orgName: "Harbour Lane Studio", industry: "food", address: "", phone: "", motto: "", logo: "", modules: { hiring: true, cloud: true, business_platform: true }, autonomy: "approve_consequential", inactivity: 5 },
    account: { name: "Ada Okafor" },
  };
}

export function createPreviewInvoke(): Invoke {
  const db = seed();
  const log = (action: string, entity: string, next: unknown, old: unknown = null) =>
    db.audit.unshift({ id: id("au"), at: ago(0), actor: "Preview user", action, entity, old: old as any, new: next as any });
  const trialActive = () => !!db.billing.trial && new Date(db.billing.trial.endsAt) > new Date();
  const previewSla: any[] = [{ id: "sla_1", priority: "normal", first_response_minutes: 60, resolution_minutes: 480, escalation_after_minutes: 120, notify_email: "", notify_phone: "", enabled: true }];
  const kpiMonths = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];

  function compose(prompt: string, mode: string) {
    const p = prompt.toLowerCase();
    if (/idea|start a business|business i can/.test(p)) return { text: "I looked at your workspace and sketched three directions. These are proposals — nothing is created until you pick one.", content_json: { blocks: [{ type: "choice", id: id("q"), prompt: "Which should I build?", options: [
      { value: "Build: Office lunch subscriptions", title: "Office lunch subscriptions", subtitle: "Recurring B2B meals", highlights: ["Predictable weekly revenue", "Needs a kitchen partner"], time: "3 weeks to pilot", cost: "≈ ₦250k", recommended: true },
      { value: "Build: Market-day errands", title: "Market-day errands", subtitle: "Shopping and drop-off", highlights: ["Low capital", "Margin depends on routing"], time: "1 week to pilot", cost: "≈ ₦60k" },
      { value: "Build: Recipe box for students abroad", title: "Home-food spice boxes", subtitle: "Exported dry spice kits", highlights: ["Higher price point", "Export paperwork"], time: "6 weeks to pilot", cost: "≈ ₦600k" },
    ] }] } };
    if (/build:/.test(p)) {
      const name = prompt.split(/build:/i)[1].trim();
      const biz = { id: id("biz"), name, status: "draft", owner: "Preview user", industry: "general", summary: "Saved from a company-builder proposal.", settings: { execution_mode: "plan", response_style: "balanced", approval_mode: "always_ask", business_memory: true, tone: "", model: "" } };
      db.businesses.push(biz);
      return { text: `Saved ${name} as a draft business. It is saved, not launched.`, content_json: { blocks: [
        { type: "launch", businessId: biz.id, title: name, items: ["Draft business record saved", "Contacts table ready", "Launch checklist drafted"] },
        { type: "hire_quote", id: id("quote"), role: "operations_planner", task: `Launch Manager plan for ${name}`, credits: 1 },
      ] } };
    }
    if (/hire|research|specialist|review|forecast/.test(p)) return { text: "A specialist would do this well. Here is the exact task and what it costs. Approving starts work; this card alone does not.", content_json: { blocks: [{ type: "hire_quote", id: id("quote"), role: /secur/.test(p) ? "security_reviewer" : /forecast|finance/.test(p) ? "finance_analyst" : "research_analyst", task: prompt, credits: 1 }] } };
    if (/send|email|publish|pay /.test(p)) return { text: "That reaches people outside the workspace, so it needs your approval first.", content_json: { blocks: [{ type: "approval", approvalId: "ap_1", provider: "Notion", tool: "create_page", args: { parent: "Launch", title: "Allergen notes" }, note: "Sample approval record." }] } };
    if (/connect|integrat/.test(p)) return { text: "I need a connection before I can read from that service.", content_json: { blocks: [{ type: "connector_prompt", provider: "Paystack", reason: "To read recorded payments (read-only)." }] } };
    if (/plan|launch|checklist|workflow/.test(p) || mode === "plan") return { text: "Here is a proposed plan. It has not been executed.", content_json: { visual_workspace: { blocks: [
      { type: "workflow", title: "Proposed flow", items: [{ label: "Research", status: "pending" }, { label: "Draft", status: "pending" }, { label: "Your approval", status: "awaiting_approval" }, { label: "Execute", status: "pending" }] },
      { type: "departments", title: "Who would be involved", items: [{ label: "Operations", detail: "Owns the schedule" }, { label: "Marketing", detail: "Drafts messages" }] },
      { type: "question", title: "Open question", items: [{ label: "What is your weekly budget ceiling?" }] },
    ] } } };
    return { text: "**Sample reply.** In a live workspace JD reads your records, plans the work and asks before anything consequential.\n\nTry asking for *business ideas*, a *launch plan*, a *research hire* or to *send an email*.\n\n```js\nconst margin = (price - cost) / price;\n```\n\nUnit margin: $$m = \\frac{p - c}{p}$$", content_json: { blocks: [{ type: "form", id: id("f"), title: "Tell me about the outcome", fields: [{ name: "outcome", label: "What should be true in 30 days?", type: "textarea", required: true }, { name: "budget", label: "Budget (₦)", type: "number" }, { name: "stage", label: "Stage", type: "select", options: ["Idea", "Pilot", "Selling"] }] }] } };
  }

  function jobStatus(jobId: string) {
    const j = db.jobs[jobId];
    if (!j) throw new Error("Job not found.");
    if (j.cancelled) return { status: "cancelled" };
    const t = Date.now() - j.start;
    if (t < 700) return { status: "queued" };
    if (t < 1700) return { status: "planning" };
    if (t < 2900) return { status: "running", activity: ["Reading workspace records", "Composing response"] };
    if (!j.done) {
      j.done = true;
      db.messages[j.conversationId].push({ id: id("m"), role: "assistant", status: "completed", jobId, createdAt: ago(0), ...compose(j.prompt, j.mode) });
      db.execRuns.unshift({ id: jobId, title: j.prompt.slice(0, 60), status: "completed", attempts: 1, createdAt: ago(0), steps: ["Read workspace records", "Compose response"] });
    }
    return { status: "completed" };
  }

  const need = <T,>(v: T | undefined | null, m: string): T => { if (!v) throw new Error(m); return v; };

  const h: Record<Op, (p: Payload) => any> = {
    submit: (p) => {
      let c = db.conversations.find((x) => x.id === p.conversationId);
      if (!c) { c = { id: id("c"), title: p.text.slice(0, 48), scope: p.scope ?? "workspace", scopeId: p.scopeId ?? null, updatedAt: ago(0), archived: false }; db.conversations.unshift(c); db.messages[c.id] = []; }
      c.updatedAt = ago(0);
      const jobId = id("job");
      db.jobs[jobId] = { start: Date.now(), conversationId: c.id, prompt: p.text, mode: p.mode };
      db.messages[c.id].push({ id: id("m"), role: "user", text: p.text, createdAt: ago(0), jobId, attachments: p.attachments, answerTo: p.answerTo });
      return { conversationId: c.id, jobId };
    },
    history: (p) => ({
      messages: [...(db.messages[p.conversationId] ?? [])],
      pendingJobId: [...(db.messages[p.conversationId] ?? [])].reverse().map((m) => m.jobId).find((j) => j && !db.jobs[j]?.done && !db.jobs[j]?.cancelled),
    }),
    historyList: (p) => {
      const all = db.conversations.filter((c) => (p.includeArchived || !c.archived) && (!p.scope || c.scope === p.scope) && (!p.scopeId || c.scopeId === p.scopeId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const from = Number(p.cursor ?? 0);
      return { items: all.slice(from, from + 15), nextCursor: all.length > from + 15 ? from + 15 : null };
    },
    branch: (p) => {
      const src = find(db.conversations, p.conversationId);
      const c = { ...src, id: id("c"), title: `${src.title} (branch)`, updatedAt: ago(0) };
      db.conversations.unshift(c);
      const msgs = db.messages[src.id]; const at = msgs.findIndex((m) => m.id === p.messageId);
      db.messages[c.id] = msgs.slice(0, at + 1).map((m) => ({ ...m }));
      return { conversationId: c.id };
    },
    jobStatus: (p) => jobStatus(p.jobId),
    jobCancel: (p) => { const j = db.jobs[p.jobId]; if (!j || j.done) return { status: "completed" }; j.cancelled = true; return { status: "cancelled" }; },
    attachPrepare: () => ({ attachmentId: id("att"), uploadUrl: null }),
    attachConfirm: () => ({ ok: true }),
    convRename: (p) => { find(db.conversations, p.conversationId).title = p.title; },
    convArchive: (p) => { find(db.conversations, p.conversationId).archived = true; },
    convDelete: (p) => { db.conversations.splice(db.conversations.indexOf(find(db.conversations, p.conversationId)), 1); },
    proposalApprove: (p) => {
      if (db.billing.credits < 1) throw new Error("Not enough work credits. Top up in Billing.");
      db.billing.credits -= 1;
      db.runs.unshift({ id: id("r"), role: p.role, kind: "run", brief: p.task, status: "queued", cadence: "once", businessId: "", report: false, createdAt: ago(0), reason: "One credit held. Charged only if a report is delivered.", delivered: 0, max: 1 });
      log("agent.proposal.approve", "proposal", { role: p.role });
      return { status: "queued" };
    },
    proposalDecline: (p) => { log("agent.proposal.decline", "proposal", { id: p.proposalId }); },

    bizList: () => ({ items: db.businesses }),
    bizCreate: (p) => { const b = { id: id("biz"), name: p.name, status: "draft", owner: "Preview user", industry: p.industry, summary: p.summary ?? "", settings: { execution_mode: "ask", response_style: "balanced", approval_mode: "always_ask", business_memory: true, tone: "", model: "" } }; db.businesses.push(b); return b; },
    bizUpdate: (p) => Object.assign(find(db.businesses, p.id), p.patch),
    memList: (p) => ({ items: db.memory.filter((m) => m.businessId === p.businessId || m.scope === "workspace") }),
    memSave: (p) => { db.memory.push({ id: id("mem"), businessId: p.businessId, fact: p.fact, scope: "business" }); },
    memForget: (p) => { db.memory = db.memory.filter((m) => m.id !== p.id); },
    bizSettings: (p) => { find(db.businesses, p.businessId).settings = p.settings; },
    projList: (p) => ({ items: db.projects.filter((x) => !p.businessId || x.businessId === p.businessId) }),
    projCreate: (p) => { const x = { id: id("p"), name: p.name, businessId: p.businessId ?? null, pinned: false, archived: false, published: false, summary: p.summary ?? "", updatedAt: ago(0) }; db.projects.unshift(x); return x; },
    projUpdate: (p) => Object.assign(find(db.projects, p.id), p.patch, { updatedAt: ago(0) }),

    runs: () => ({ items: db.runs, credits: db.billing.credits }),
    hireQuote: (p) => {
      const rounds = p.cadence === "once" ? Math.max(1, p.items ?? 1) : p.cadence === "continuous" ? p.cap * p.days : Math.min(p.cap, p.cadence === "hourly" ? 24 : p.cadence === "every_6_hours" ? 4 : 1) * (p.cadence === "weekly" ? Math.ceil(p.days / 7) : p.days);
      return { rounds, credits: db.billing.credits, sufficient: db.billing.credits >= 1, plan: p.cadence === "continuous" ? ["Read the brief and business memory", "Deliver the highest-value item first", "Report, then wait if a cap or credit limit is reached"] : [] };
    },
    hire: (p) => { if (db.billing.credits < 1) throw new Error("Not enough work credits."); db.billing.credits--; db.runs.unshift({ id: id("r"), role: p.role, kind: p.cadence === "once" ? "run" : "plan", brief: p.brief, status: "queued", cadence: p.cadence, businessId: p.businessId ?? "", report: false, createdAt: ago(0), reason: "", delivered: 0, max: p.rounds }); log("specialist.hire", "specialist", { role: p.role }); },
    hireControl: (p) => { const r = find(db.runs, p.id); if (p.command === "add_work") { r.max += 1; r.brief += ` · ${p.item}`; } else { r.status = p.command === "pause" ? "paused" : p.command === "stop" ? "cancelled" : "queued"; r.reason = ""; } log(`specialist.${p.command}`, "specialist", { id: p.id }); },
    runReport: (p) => { const r = find(db.runs, p.id); return { title: r.brief, body: `SAMPLE REPORT — not produced by a real model.\n\nBrief: ${r.brief}\n\nFindings would appear here with sources.` }; },
    usage: () => ({ rounds: db.runs.reduce((s, r) => s + r.delivered, 0), credits: db.billing.credits, shadowMinutes: db.workforce.reduce((s, w) => s + w.shadowMinutes, 0) }),
    workforce: () => ({ items: db.workforce }),
    workforceControl: (p) => { const w = find(db.workforce, p.id); if (p.ceiling !== undefined) w.ceiling = p.ceiling; if (p.command) w.status = p.command === "pause" ? "paused" : p.command === "resume" ? "active" : "requested"; log("workforce.lifecycle", "employee", p); },
    registry: () => ({ items: db.registry }),
    registryControl: (p) => { const x = find(db.registry, p.id); if (p.grant && x.review !== "approved") throw new Error("Only approved versions can be granted execution authority."); x.authority = p.grant ? "active" : "revoked"; log("registry.authority", "agent", p); },
    foundation: () => ({ versions: db.versions, departments: ["Operations", "Sales", "Finance"] }),
    foundationSave: (p) => { const v = db.versions.filter((x) => x.kind === p.kind).length + (p.kind === "Business DNA" ? 2 : 1); db.versions.unshift({ id: id("fv"), kind: p.kind, version: v, status: "saved", createdAt: ago(0), content: p.content }); },

    overview: () => ({ counts: { "Open tasks": db.tasks.filter((t) => t.status !== "completed").length, Blocked: db.tasks.filter((t) => t.status === "blocked").length, Schedules: db.schedules.filter((s) => !s.paused).length, "Failed runs": db.execRuns.filter((r) => r.status === "failed").length }, recent: db.audit.slice(0, 5) }),
    tasks: () => ({ items: db.tasks, members: ["Ada Okafor", "Tunde B."] }),
    taskCreate: (p) => { db.tasks.unshift({ id: id("t"), title: p.title, department: p.department, priority: p.priority, status: "queued", assignee: p.autoAssign ? "Tunde B." : "", due: p.due, history: ["Created"] }); log("task.create", "task", { title: p.title }); },
    taskTransition: (p) => { const t = find(db.tasks, p.id); const ok: Record<string, string[]> = { queued: ["in_progress"], in_progress: ["completed", "blocked"], blocked: ["queued"], completed: [] }; if (!ok[t.status]?.includes(p.to)) throw new Error(`Cannot move from ${t.status} to ${p.to}.`); log("task.transition", "task", { status: p.to }, { status: t.status }); t.history.push(`${t.status} → ${p.to}`); t.status = p.to; },
    taskAssign: (p) => { const t = find(db.tasks, p.id); t.assignee = p.assignee || "Tunde B."; t.history.push(`Assigned to ${t.assignee}`); },
    taskAssignExplicit: (p) => { const t = find(db.tasks, p.id); t.assignee = p.assigneeId || "Tunde B."; t.history.push(`Assigned to ${t.assignee}`); },
    workforceBudget: (p) => { const w = find(db.workforce, p.employeeId); w.ceiling = p.budgetMicros ? p.budgetMicros / 1e6 : w.ceiling; return w; },
    workforceAssignmentCancel: (p) => { const w = find(db.workforce, p.id); w.status = "retired"; },
    connectorRevoke: (p) => { const c = find(db.connectors, p.serverId); c.status = "not_connected"; c.grant = "read_only"; },
    workCreditCheckout: () => { throw new UnavailableError("Work credit checkout is not available in the design preview."); },
    workflows: () => ({ items: db.workflows }),
    workflowSave: (p) => { const ex = db.workflows.find((w) => w.id === p.id); if (ex) Object.assign(ex, { name: p.name, steps: p.steps, version: ex.version + 1, status: "saved" }); else db.workflows.unshift({ id: id("wf"), name: p.name, version: 1, status: "saved", steps: p.steps }); },
    workflowSubmit: (p) => { find(db.workflows, p.id).status = "needs_review"; },
    workflowActivate: (p) => { const w = find(db.workflows, p.id ?? p.workflowId); w.status = "active"; return { workflow: { workflow_id: w.id, status: "active" }, executionEnabled: true }; },
    workflowRun: (p) => { const w = find(db.workflows, p.id ?? p.workflowId); if (w.status !== "active") throw new Error("Activate a version before running this workflow."); const createdTasks = w.steps.map((s: string, i: number) => ({ id: id("task"), title: s, priority: "normal", status: "queued", step: i })); return { run: { id: id("run"), status: "completed" }, workflowId: w.id, createdTasks, message: `Workflow ran. ${createdTasks.length} task(s) created.` }; },
    schedules: () => ({ items: db.schedules }),
    scheduleSave: (p) => { db.schedules.push({ id: id("s"), title: p.title, frequency: p.frequency, time: p.time, timezone: p.timezone, priority: p.priority, assignee: p.assignee || "Auto-assign", paused: false }); },
    scheduleToggle: (p) => { find(db.schedules, p.id).paused = p.paused; },
    execRuns: () => ({ items: db.execRuns }),
    execRetry: (p) => { const r = find(db.execRuns, p.id); r.status = "queued"; r.attempts++; log("execution.retry", "job", { id: r.id }); },
    blueprint: () => ({ sections: { Departments: ["Kitchen", "Delivery", "Growth", "Finance"], Roles: ["Founder", "Kitchen lead", "Dispatch coordinator"], Workflows: ["Order intake", "Weekly menu", "Refunds"], KPIs: ["On-time delivery", "Repeat rate", "Gross margin"], Integrations: ["Paystack", "Resend"], Risks: ["Cold-chain failure", "Single supplier"], Gaps: ["No refund policy", "No backup rider"] }, status: "draft" }),
    blueprintSubmit: () => { log("organisation.blueprint.submit", "blueprint", { status: "needs_review" }); return { status: "needs_review" }; },
    intelligence: () => ({ findings: [{ title: "One blocked finance task is holding the pilot reconciliation", basis: "Task queue" }, { title: "Outreach plan is waiting on its daily cap", basis: "Specialist runs" }] }),
    capabilities: () => ({ items: [{ name: "Task management", status: "active" }, { name: "Recurring schedules", status: "active" }, { name: "Workflow execution", status: "blocked", note: "Disabled by policy" }] }),
    teamGet: () => ({ ok: true, canManage: true, you: { id: "me", name: "You", role: "owner" },
      members: [{ id: "me", name: "You", email: "you@example.com", role: "owner", isYou: true }],
      messages: teamPreview.messages, memos: teamPreview.memos, invites: teamPreview.invites, key: teamPreview.key }),
    teamMessage: (p) => { const m = { id: id("tm"), authorId: "me", authorName: "You", body: String(p.body || ""), at: ago(0), mine: true }; teamPreview.messages.push(m); return { ok: true, message: m }; },
    teamMemoSave: (p) => {
      const ex = teamPreview.memos.find((x) => x.id === p.id);
      const memo = { id: ex ? ex.id : id("memo"), title: String(p.title || "Memo"), body: String(p.body || ""), authorName: "You", updatedAt: ago(0) };
      if (ex) Object.assign(ex, memo); else teamPreview.memos.unshift(memo);
      return { ok: true, memo };
    },
    teamMemoDelete: (p) => { teamPreview.memos = teamPreview.memos.filter((x) => x.id !== p.id); return { ok: true }; },
    teamInvite: (p) => { const inv = { id: id("inv"), email: String(p.email || ""), role: String(p.role || "staff"), status: "sent", createdAt: ago(0) }; teamPreview.invites.unshift(inv); return { ok: true, invite: inv, message: `Invite saved for ${inv.email} in the design preview. Nothing was emailed.` }; },
    teamInviteCancel: (p) => { teamPreview.invites = teamPreview.invites.filter((x) => x.id !== p.id); return { ok: true }; },
    teamKeySave: (p) => { const k = String(p.apiKey || ""); teamPreview.key = { provider: String(p.provider || "openrouter"), masked: `••••••••${k.slice(-4)}`, model: String(p.model || ""), baseUrl: String(p.baseUrl || ""), updatedAt: ago(0) }; return { ok: true, key: teamPreview.key }; },
    teamKeyDelete: () => { teamPreview.key = null; return { ok: true }; },
    siteGet: () => ({ ok: true, site: null }),
    siteSave: (p) => ({ ok: true, site: { id: "preview-site", title: String(p.title || "My Website"), slug: "my-website", status: "draft", url: null, files: p.files ?? [] } }),
    siteBuild: () => ({ ok: false, error: "Code builds are not run in the design preview. Sign in to use the isolated build worker." }),
    sitePublish: () => ({ ok: false, error: "Publishing is off in the design preview. Sign in to publish." }),
    sitePublic: () => ({ ok: false, error: "not_found" }),
    platform: (p) => ({ items: db.records[p.module] ?? [] }),
    platformCreate: (p) => {
      const record: Record<string, any> = p.record && typeof p.record === "object" && !Array.isArray(p.record) ? p.record : {};
      const clean = Object.fromEntries(Object.entries(record).filter(([, v]) => v !== "" && v !== undefined && v !== null));
      const nameKey = ["name", "title", "category", "description"].find((k) => clean[k]);
      const name = String((nameKey ? clean[nameKey] : p.name) || "Record");
      const others = Object.entries(clean).filter(([k]) => k !== nameKey).slice(0, 3)
        .map(([, v]) => (typeof v === "number" ? `₦${v.toLocaleString("en-NG")}` : String(v)));
      const detail = p.detail ?? others.join(" · ");
      (db.records[p.module] ??= []).unshift({ id: id("rec"), name, detail, status: "saved", fields: clean } as any);
      log("platform.create", "record", { module: p.module, name });
    },

    skills: () => ({ items: db.skills, discovery: db.discovery }),
    skillUpload: () => ({ uploadUrl: null }),
    skillInspect: (p) => { db.skills.unshift({ id: id("sk"), name: p.filename.replace(/\.zip$/i, ""), source: "ZIP upload", status: "needs_review", version: "0.1.0", importer: "self", hash: "not computed in preview", notes: "Preview: the archive was not uploaded or inspected." }); },
    skillReview: (p) => { const s = find(db.skills, p.id); if (s.importer === "self") throw new Error("A different administrator must review this import."); s.status = p.decision; s.notes = p.note; log("skill.review", "skill", p); },
    skillLifecycle: (p) => { find(db.skills, p.id).status = p.status; log("skill.lifecycle", "skill", p); },
    discoveryStart: (p) => { db.discovery = { goal: p.goal, status: "awaiting_approval", ceiling: p.ceiling, candidate: "Sample candidate from the allowlisted catalogue" }; },
    discoveryDecide: (p) => { if (db.discovery) db.discovery.status = p.approve ? "approved" : "rejected"; },
    discoveryProceed: () => { if (db.discovery) db.discovery.status = "needs_review"; },

    connectors: () => ({ items: db.connectors }),
    connectorConnect: (p) => { const c = find(db.connectors, p.id); if (c.setup === "Not yet available") throw new UnavailableError("This connector is not available yet."); throw new UnavailableError(`The preview cannot reach ${c.name}, so it is not marked connected.`); },
    connectorTokenSetup: (p) => ({ ready: true, providerId: p.providerId }),
    connectorTokenConnect: (p) => ({ server: { id: p.providerId, name: p.providerId, status: "connected" }, tools: [], notice: "Token saved securely and tools discovered." }),
    connectorAgent200Connect: () => ({ server: { id: "agent200", name: "Agent200", status: "connected" }, tools: [], notice: "Agent200 connected. Enable services and tools in the Agent200 dashboard." }),
    connectorOAuthProviders: () => ({ providers: [
      { id: "github", name: "GitHub", configured: false, scopes: [] },
      { id: "notion", name: "Notion", configured: false, scopes: [] },
      { id: "slack", name: "Slack", configured: false, scopes: [] },
      { id: "linear", name: "Linear", configured: false, scopes: [] },
    ] }),
    connectorOAuthStart: () => ({ authorization_url: "about:blank", authorization_origin: "about:blank" }),
    connectorGrant: (p) => { const c = find(db.connectors, p.id); c.grant = p.level; c.expires = p.expires ?? ""; log("connector.grant", "connector", { provider: c.name, level: p.level }); },
    connectorDisconnect: (p) => { const c = find(db.connectors, p.id); c.status = "not_connected"; c.grant = "read_only"; log("connector.disconnect", "connector", { provider: c.name }); },
    approvals: () => ({ items: db.approvals }),
    approvalDecide: (p) => { const a = find(db.approvals, p.id); if (a.status !== "pending") throw new Error("This approval is no longer pending."); a.status = p.approve ? "approved" : "declined"; log("approval.decide", "approval", { decision: a.status, tool: a.tool }); return { status: a.status }; },

    cloudGet: () => ({ tables: db.tables.map((t) => ({ ...t, count: db.rows[t.id]?.length ?? 0 })), plan: db.cloudPlan, quote: db.quote, optOuts: db.optOuts, usage: { emails30d: 2, searches24h: 4 } }),
    cloudTableSave: (p) => { const lim = CLOUD_PLANS.find((c) => c.key === db.cloudPlan)!; if (db.tables.length >= lim.tables) throw new Error("Table limit reached for this plan."); const t = { id: id("tb"), name: p.name, builtin: false, columns: p.columns }; db.tables.push(t); db.rows[t.id] = []; return t; },
    rowsList: (p) => { const q = (p.search ?? "").toLowerCase(); const all = (db.rows[p.tableId] ?? []).filter((r) => !q || Object.values(r).join(" ").toLowerCase().includes(q)); return { rows: all.slice((p.page ?? 0) * 25, (p.page ?? 0) * 25 + 25), total: all.length }; },
    rowsSave: (p) => {
      const list = (db.rows[p.tableId] ??= []);
      for (const row of p.rows) {
        const existing = list.find((r) => r.id === row.id || (p.tableId === "contacts" && ((row.email && r.email?.toLowerCase() === row.email.toLowerCase()) || (row.phone && r.phone === row.phone))));
        if (existing) Object.assign(existing, row, { id: existing.id }); else list.push({ ...row, id: id("rw") });
      }
    },
    rowsDelete: (p) => { db.rows[p.tableId] = db.rows[p.tableId].filter((r) => !p.ids.includes(r.id)); },
    optOut: (p) => { db.optOuts = p.optedOut ? [...new Set([...db.optOuts, p.email.toLowerCase()])] : db.optOuts.filter((e) => e !== p.email); log("cloud.optout", "contact", p); },
    cloudQuote: (p) => { db.quote = { id: id("cq"), plan: p.plan, expires: ahead(7 * 24 * 60), status: "proposed" }; return db.quote; },
    cloudDecide: (p) => { if (p.approve) throw new UnavailableError("Charging is release-gated and unavailable in the preview."); db.quote = null; },
    cloudCancel: () => { db.cloudPlan = "free"; db.quote = null; return { plan: { key: "free" }, changed: true }; },
    outreach: () => ({
      emails: [{ id: "oe1", to: "bisi@example.com", subject: "Dinner, sorted — we open Friday", body: "Hi Bisi,\n\nOur first meal kits ship Friday. Reply to save a box.\n\nHarbour Lane" }, { id: "oe2", to: "optout@example.com", subject: "Dinner, sorted", body: "Hello" }],
      posts: [{ channel: "WhatsApp", text: "Harbour Lane meal kits open Friday. Tuesday & Friday delivery." }, { channel: "X", text: "30-minute dinners, delivered Tuesdays and Fridays. Lagos, we open this week." }],
      prospects: [{ name: "Sample Coworking Hub", source: "https://example.com/coworking", note: "Public listing (sample)" }],
      optOuts: db.optOuts, senderConnected: db.connectors.find((c) => c.id === "resend")!.status === "connected",
    }),
    outreachSend: () => { throw new UnavailableError("No sending connection. Connect Resend to send; nothing was sent."); },

    billing: () => ({ ...db.billing, trialActive: trialActive(), checkoutAvailable: false, policy: "Delivered specialist rounds use one credit. Limits: 2 per hour, 4 per day." }),
    checkout: (p) => { need([...PLANS, ...PACKS].find((x) => x.key === p.key), "Unknown plan."); throw new UnavailableError("Payments are not available in the design preview. No charge was made."); },
    verify: () => { throw new UnavailableError("Payment verification needs the live billing service."); },
    trial: () => { if (db.billing.trial) throw new Error("The trial has already been used."); db.billing.trial = { endsAt: ahead(3 * 24 * 60) }; db.billing.status = "active"; log("billing.trial.start", "billing", {}); },
    trialCancel: () => { if (!db.billing.trial) throw new Error("No trial is running."); db.billing.trial = null; db.billing.status = "none"; log("billing.trial.cancel", "billing", {}); return { cancelled: true }; },

    hiring: () => ({ roles: db.roles, applications: db.applications, hires: db.hires, enabled: db.settings.modules.hiring }),
    roleSave: (p) => { const slug = String(p.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); if (p.id) Object.assign(find(db.roles, p.id), p); else db.roles.push({ ...(p as any), id: id("jr"), slug, published: false }); log("hiring.role.save", "role", { title: p.title }); },
    roleDelete: (p) => { if (db.applications.some((a) => a.roleId === p.id)) throw new Error("Roles with applications cannot be deleted. Unpublish instead."); db.roles = db.roles.filter((r) => r.id !== p.id); },
    appUpdate: (p) => { find(db.applications, p.id).status = p.status; },
    appMessage: (p) => { find(db.applications, p.id).messages.push({ from: "owner", text: p.text, at: ago(0) }); },
    hireConvert: (p) => { const a = find(db.applications, p.applicationId); a.status = "hired"; db.hires.push({ id: id("h"), name: a.name, roleId: a.roleId, quota: p, progress: 0, entries: [], status: "active" }); log("hiring.hire.create", "hire", { name: a.name }); },
    quotaEntry: (p) => { const x = find<any>(db.hires, p.id); x.entries.push({ value: p.value, note: p.note, at: ago(0) }); x.progress += p.value; },
    hireEnd: (p) => { find<any>(db.hires, p.id).status = "ended"; log("hiring.hire.end", "hire", { id: p.id }); },
    publicRole: (p) => { const r = db.roles.find((x) => x.slug === p.slug && x.published); if (!r) throw new Error("This vacancy is not open."); return { role: r, organisation: db.settings.orgName }; },
    publicApply: (p) => { const r = need(db.roles.find((x) => x.slug === p.slug && x.published), "This vacancy is not open."); const a = { id: id("app"), roleId: r.id, name: p.name, email: p.email, phone: p.phone, qualifications: p.qualifications, price: p.price, status: "new", token: crypto.randomUUID(), messages: [] as any[] }; db.applications.unshift(a); return { token: a.token }; },
    publicThread: (p) => { const a = need(db.applications.find((x) => x.token === p.token), "Thread not found."); return { name: a.name, status: a.status, messages: a.messages }; },
    publicMessage: (p) => { need(db.applications.find((x) => x.token === p.token), "Thread not found.").messages.push({ from: "candidate", text: p.text, at: ago(0) }); },

    notifications: () => ({ ...db.notify }),
    notificationsSave: (p) => { const { request_id: _, ...rest } = p; Object.assign(db.notify, rest); log("settings.notifications", "settings", { updated: true }); },
    notificationsTest: () => { throw new UnavailableError("Email sending is not available in the design preview."); },
    inbox: () => ({ items: db.inbox.map((x) => ({ ...x })) }),
    inboxRead: (p) => { db.inbox.forEach((x) => { if (!p.id || x.id === p.id) x.read = true; }); },
    mail: () => ({ items: [...db.mail] }),
    mailDelete: (p) => { db.mail = db.mail.filter((m) => (p.olderThanDays !== undefined ? Date.now() - new Date(m.at).getTime() < p.olderThanDays * 864e5 : !p.ids.includes(m.id))); log("mail.delete", "email_log", p); },
    mailRetry: () => { throw new UnavailableError("Retry needs send-email-batch. Nothing was sent."); },
    audit: () => ({ items: [...db.audit] }),
    permissions: () => ({ roles: structuredClone(db.permissions), log: [...db.permissionLog] }),
    permissionSet: (p) => {
      if (p.reset) db.permissions[p.role] = Object.fromEntries(PERMISSIONS.map(([k]) => [k, ROLE_DEFAULTS[p.role].includes(k)]));
      else db.permissions[p.role][p.key] = p.value;
      const text = p.reset ? `Reset ${p.role} to defaults` : `${p.value ? "Granted" : "Removed"} ${p.key} for ${p.role}`;
      db.permissionLog.unshift({ at: ago(0), text }); log("permission.change", "permission", { change: text });
    },
    settings: () => structuredClone(db.settings),
    settingsSave: (p) => { const { request_id: _, ...rest } = p; Object.assign(db.settings, rest); log("settings.update", "settings", Object.keys(rest)); },
    workspaceCreate: (p) => ({ id: id("ws"), name: p.name, industry: p.industry }),
    workspaceSwitch: (p) => ({ id: p.workspaceId, name: "Harbour Lane Studio", industry: "food" }),
    orgCreate: (p) => ({ id: id("org"), name: p.name, industry: p.industry }),
    accountSave: (p) => { if (typeof p.name === "string" && p.name.trim()) db.account.name = p.name.trim(); return { ok: true, name: db.account.name }; },
    maintenance: (p) => { log(`maintenance.${p.task}`, "system", {}); return { message: "Recorded in the preview only." }; },

    platformRevenue: (p) => ({
      period: { start: p.period_start, end: p.period_end },
      by_currency: { NGN: { cleared_cash_received: 1200000, pending_inflows: 150000, transaction_count: 4 } },
      top_customers: [{ customer_id: "biz_1", currency: "NGN", amount: 900000 }],
      caveat: "Sample data. Revenue intelligence uses only manually recorded cleared cash-in transactions.",
    }),
    platformKpi: () => ({
      months: kpiMonths,
      series: {
        new_opportunities: [1, 2, 1, 3, 2, 2], won_opportunities_created: [0, 1, 0, 1, 1, 0],
        resolved_support_cases: [1, 1, 2, 1, 2, 2], new_customers: [1, 1, 0, 2, 1, 1],
        cash_in_by_currency: { NGN: [0, 100000, 0, 200000, 50000, 150000] },
        cash_out_by_currency: { NGN: [0, 40000, 20000, 0, 30000, 0] },
        approved_expenses_by_currency: { NGN: [10000, 20000, 0, 40000, 30000, 15000] },
      },
      movement: {
        new_opportunities: { trailing_3m: 7, prior_3m: 6, delta: 1 },
        resolved_support_cases: { trailing_3m: 5, prior_3m: 4, delta: 1 },
        new_customers: { trailing_3m: 4, prior_3m: 2, delta: 2 },
      },
      limitations: ["Sample data. Money is grouped by currency."],
    }),
    platformForecast: () => ({
      currency: "NGN",
      series: [
        { month: "2026-11", won_value: 300000, approved_spend: 120000, net_proxy: 180000 },
        { month: "2026-12", won_value: 350000, approved_spend: 130000, net_proxy: 220000 },
      ],
      forecast: null, confidence: "insufficient_data", sample_periods: 2,
      explanation: "Sample data. At least six distinct monthly periods are required for a baseline.",
      limitations: ["Sample data. Won opportunity value is not cash received."],
    }),
    platformHealth: () => ({
      indicators: { customer_records: 1, open_opportunities: 1, overdue_support_cases: 0, renewals_due: 0, unreviewed_expenses: 1, documents_pending_extraction: 0 },
      grade: null, grade_note: "Sample data. No single health grade is issued until thresholds and history are configured.", data_as_of: ago(0),
    }),
    platformGenerateReport: (p) => {
      const r = { id: id("rep"), name: p.title || "Executive intelligence report", detail: `${p.period_start} → ${p.period_end}`, status: "draft" };
      (db.records["Executive report"] ??= []).unshift(r as any);
      log("report.generate", "report", { id: r.id });
      return { report: r };
    },
    platformSla: () => ({ policies: structuredClone(previewSla) }),
    platformSlaSave: (p) => {
      const { request_id: _r, requestId: _i, action: _a, school_id: _s, ...clean } = p;
      const ex = previewSla.find((x) => x.priority === clean.priority);
      if (ex) Object.assign(ex, clean); else previewSla.push({ id: id("sla"), ...clean });
      log("sla.policy.save", "sla", { priority: clean.priority });
      return { policy: structuredClone(previewSla.find((x) => x.priority === clean.priority)) };
    },
    platformIntegrations: () => ({
      integrations: [{ id: "google-workspace", name: "Google Workspace", category: "Productivity", description: "Sample integration", connection: { status: "not_connected" } }],
      service_checks: [{ provider_id: "google-workspace", status: "healthy", checked_at: ago(5) }],
      service_alerts: [],
    }),
    reviewCentre: () => ({
      approvals: [
        {
          id: id("approval"),
          run_id: id("run"),
          requested_by: "preview-user-id",
          status: "pending",
          reason: "Proposed organisation blueprint with 3 departments.",
          title: "Organisation blueprint: NaijaInvoice",
          action_key: "organisation.provision_departments",
          risk_level: "medium",
          proposal_json: { name: "NaijaInvoice", industry: "saas", departments: [{ name: "Engineering" }, { name: "Sales" }, { name: "Support" }] },
          audience_text: "This will create 3 departments in your workspace.",
          execution_status: "not_executed",
          created_at: ago(2),
          expires_at: new Date(Date.now() + 22 * 3600000).toISOString(),
        },
        {
          id: id("approval"),
          run_id: id("run"),
          requested_by: "preview-user-id",
          status: "approved",
          reason: "Settings change: workspace name updated.",
          title: "Workspace name change",
          action_key: "settings.change",
          risk_level: "low",
          proposal_json: { before: { name: "Old Name" }, after: { name: "New Name" } },
          audience_text: null,
          execution_status: "completed",
          decision_note: "Looks good.",
          decided_by: "preview-user-id",
          decided_at: ago(1),
          created_at: ago(3),
          expires_at: ago(2),
        },
      ],
    }),
    reviewDecide: (p) => {
      log("approvals.decide", "approval", { id: p.approvalId, decision: p.decision });
      return {
        approval: { id: p.approvalId, status: p.decision === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString() },
        execution: { status: p.decision === "approve" ? "queued" : "not_executed", message: p.decision === "approve" ? "Approved and queued for execution." : "Rejected. No changes made." },
      };
    },
  };

  return async (op, payload = {}) => {
    await new Promise((r) => setTimeout(r, op === "jobStatus" ? 80 : 160));
    return structuredClone(h[op](payload) ?? {});
  };
}

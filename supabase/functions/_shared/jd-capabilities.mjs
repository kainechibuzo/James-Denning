// What JD can do, in the words an owner uses (December 2026).
//
// JD's instructions carry this list on every turn, so it knows its own
// abilities (JD Cloud and its plans, live search, the company builder,
// specialists, hires, outreach) instead of guessing from old chats, and
// get_jd_capability_inventory reports the same list with what the person's
// role can use. Each entry names the runtime tools behind it; the inventory
// checks those against the registry. Pure module: no I/O.
import { CLOUD_PLANS, cloudPlanLimits, cloudPlanPrice } from "./jd-cloud-plans.mjs";
import { SPECIALIST_ROLES } from "./jd-specialist-policy.mjs";

const entry = (id, title, summary, tools, approval = "", cost = "") => Object.freeze({ id, title, summary, tools: Object.freeze(tools), approval, cost });

const planLine = CLOUD_PLANS.map((plan) => `${plan.name} (${cloudPlanPrice(plan).replace(" a month", "/month")}: ${cloudPlanLimits(plan)})`).join(", ");
const specialistNames = SPECIALIST_ROLES.map((role) => role.displayLabel).join(", ");

export const JD_CAPABILITIES = Object.freeze([
  entry("deliverables", "Finished work in the reply",
    "Research, business plans, budgets and forecasts, pricing, marketing copy and posts, emails, proposals, checklists, processes and product or technical designs, written in full in the reply.",
    []),
  entry("website_previews", "Website frontend previews",
    "Create a self-contained, responsive HTML/CSS website preview in chat that users can view, live-edit in a small coding harness and download. The preview is isolated and is not published, hosted or connected to live services.",
    ["create_website_preview"]),
  entry("company_builder", "Company builder",
    "Ask for a company (\"make me a million-dollar company\"): JD offers three concrete ideas with the maths to $1M a year; one tap on Build creates the business with its saved decisions, JD Cloud tables, a launch checklist and the launch plan, then offers a Launch Manager to keep working on it.",
    ["suggest_business_ideas", "launch_business"], "Nothing is created until the owner taps Build; the Launch Manager starts only after its quote is approved."),
  entry("businesses", "Businesses",
    "One workspace can run several businesses. Each has its own chats, saved notes, JD Cloud data and projects, and JD works for the business a chat belongs to.",
    ["launch_business", "get_workspace_overview"]),
  entry("memory", "Memory",
    "JD saves decisions and preferences for each business and uses them in later chats. Owners see and remove them in the business's Memory panel.",
    ["remember_business_fact", "get_business_memory"]),
  entry("jd_cloud", "JD Cloud (each business's own data)",
    `A built-in Contacts table plus tables designed for the business (orders, stock, suppliers ...). JD reads them, adds and updates rows, and creates tables; people import and export CSV in the Cloud panel. This is business data inside JD, not a hosted backend or database API for an external app. Plans per business: ${planLine}.`,
    ["get_business_cloud_data", "create_business_cloud_rows", "create_business_cloud_table", "quote_jd_cloud_plan"],
    "A paid plan starts only after the owner approves its quote in the chat or the Cloud panel.",
    "Free, Growth or Scale per business; nothing is charged while charging is off."),
  entry("web_search", "Live web search",
    "JD searches Google for current facts (competitors and their prices, market figures, rules, directories of possible customers or partners) and cites the pages it used.",
    ["search_the_web"], "", "Counts against a daily allowance per business."),
  entry("specialists", "Specialists",
    `${SPECIALIST_ROLES.length} specialists can do a deeper, independent pass on one task: ${specialistNames}. The owner gets an exact quote, approves it with one tap, and the report (with a PDF) comes back into the chat.`,
    ["delegate_to_specialist_agent"], "Each run needs its own approved quote.", "₦500 a report, from the owner's prepaid specialist credit: held on approval, taken only when the report is delivered. JD's own chat work is included in the Builder plan."),
  entry("hires", "Hired specialists",
    "Owners can hire a specialist to keep working once, on a schedule or continuously through a plan, with caps per round, per day and an end date. The Launch Manager is one of these. Hires are managed on the Specialists page.",
    [], "The owner approves the caps before any work starts.", "₦500 a report (each round or plan part), up to the reports a day and in total that the owner approved."),
  entry("hiring_roles", "Hiring roles (vacancies)",
    "Create and update job roles from a short description: title, summary, description, expectations and pay note. A role stays a private draft until it is published, then it shows on the public careers page (/apply/<slug>) where people can apply. Drafting a role is not a hiring decision.",
    ["create_hiring_role", "get_hiring_pipeline"],
    "A role is only published when the owner asks for it."),
  entry("outreach", "Outreach",
    "The Outreach & Distribution Agent finds prospects from live search and drafts emails, follow-ups and posts. Emails go out from the business's own connected email service (Resend) after the owner approves each batch; one-tap share links cover WhatsApp, LinkedIn, X, Facebook and Telegram. Anyone who opts out stays opted out.",
    ["get_business_cloud_data", "create_business_cloud_rows"], "Every email batch needs the owner's approval."),
  entry("documents", "Documents",
    "Word, Excel and PowerPoint files saved as private drafts with a download link.",
    ["create_business_document_draft"]),
  entry("tasks", "Tasks and checklists",
    "Launch and setup checklists saved as real tasks with owners, priorities and dependencies.",
    ["create_operational_setup_tasks", "get_operations_intelligence"]),
  entry("records", "Workspace records",
    "The workspace overview, hiring pipeline, billing, activity and email logs, KPIs, expense checks, attendance and announcements.",
    ["get_workspace_overview", "get_hiring_pipeline", "get_billing_snapshot", "get_recent_activity_logs", "get_business_kpi_trends"]),
  entry("connections", "Connected apps",
    "Services connected in JD Connect (for example GitHub or an email service), plus read-only Google and Microsoft apps such as Gmail, Drive, Sheets and Calendar.",
    ["list_connected_mcp_tools", "call_connected_mcp_tool", "list_workspace_apps", "read_workspace_app"],
    "Reading runs at once; anything that changes or sends something waits for approval."),
  entry("structure", "Organisation design",
    "Department structures, AI employee and team proposals, vacancy drafts and settings changes, each saved for the owner's review.",
    ["preview_organisation_blueprint", "submit_organisation_blueprint_for_review", "submit_workforce_proposal_for_review", "plan_workspace_settings_changes"],
    "Nothing changes until the owner accepts the review."),
]);

/**
 * The list for JD's instructions. `search` says whether live search is set up
 * for this run, so JD neither promises nor hides it.
 */
export function capabilitiesInstruction({ search = false } = {}) {
  const lines = JD_CAPABILITIES.map((item) => {
    let summary = item.summary;
    if (item.id === "web_search" && !search) summary = "Not set up on this server yet, so work from what you know and mark figures as estimates to check.";
    const extra = [item.approval, item.cost].filter(Boolean).join(" ");
    return `- ${item.title}: ${summary}${extra ? ` ${extra}` : ""}`;
  });
  return [
    "What you can do in JD (know these and use them; this list is current and overrides old chats):",
    ...lines,
    "For a full-stack app or website request, consider JD Cloud for business records: if the user wants records managed inside JD, use the available business Cloud tools to inspect existing tables and create the needed tables when authorized. JD Cloud does not currently provision an app backend, public database API, user authentication, hosting or deployment. Do not claim an external app is connected or live, or that a backend was created, without verified tool results. Explain this distinction and offer a concrete architecture and code drafts for the missing app backend rather than saying JD Cloud cannot store business data. Never invent integrations or credentials.",
    "JD Cloud plans: when a business needs more room, or the owner asks about JD Cloud plans or prices, call quote_jd_cloud_plan. The chat then shows the quote with Approve and Decline; never say a plan is active until the owner approves it. When the owner wants to keep records (customers, orders, stock, bookings), create the table with create_business_cloud_table and add rows with create_business_cloud_rows.",
    "When asked what you can do, answer from this list in plain words, grouped, saying what needs approval or costs money. Call get_jd_capability_inventory only when they ask what their role can use or about a specific connection.",
    "For hiring, JD creates hiring roles with create_hiring_role from a plain description (title, summary, description, expectations, pay note). Roles stay drafts until the owner asks to publish them. Use get_hiring_pipeline to read roles and application counts.",
  ].join("\n");
}

/** The list with what this role can use, for get_jd_capability_inventory. */
export function capabilityMap(toolAllowed) {
  const allowed = typeof toolAllowed === "function" ? toolAllowed : () => false;
  return JD_CAPABILITIES.map((item) => ({
    title: item.title,
    summary: item.summary,
    ...(item.approval ? { approval: item.approval } : {}),
    ...(item.cost ? { cost: item.cost } : {}),
    available_to_current_role: item.tools.length === 0 ? true : item.tools.some((name) => allowed(name)),
  }));
}

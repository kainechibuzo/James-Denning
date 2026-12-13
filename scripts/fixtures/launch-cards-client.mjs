// Synthetic transport for the company builder layout fixture: canned hiring
// terms and a JD Cloud business at its Free plan's table limit. It cannot
// read or change any real workspace.
const BUSINESS = "00000000-0000-4000-8000-0000000000b1";
const PLAN_FREE = { key: "free", name: "Free", amount_minor: 0, currency: "NGN", period: "month", table_limit: 5, row_limit: 1000, billing_status: "not_charged" };
const columns = [
  { key: "name", label: "Name", type: "text" }, { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Phone", type: "phone" }, { key: "status", label: "Status", type: "select", options: ["New", "Contacted", "Customer"] },
];
const tables = [
  { id: "t-contacts", name: "Contacts", system_key: "contacts", description: "People and organisations.", row_count: 12, columns },
  { id: "t-orders", name: "Orders", system_key: null, description: "Every order: who, what, how much and where it stands.", row_count: 31, columns: [{ key: "customer", label: "Customer", type: "text" }, { key: "bags", label: "Bags", type: "number" }] },
  { id: "t-riders", name: "Riders", system_key: null, description: "Delivery riders and their areas.", row_count: 4, columns: [{ key: "name", label: "Name", type: "text" }] },
  { id: "t-prices", name: "Products and prices", system_key: null, description: "What it sells and charges.", row_count: 6, columns: [{ key: "name", label: "Name", type: "text" }] },
  { id: "t-suppliers", name: "Suppliers", system_key: null, description: "Detergent and bag suppliers.", row_count: 3, columns: [{ key: "name", label: "Name", type: "text" }] },
];
const overview = () => ({
  business: { id: BUSINESS, name: "Lekki Laundry Co" },
  tables,
  usage: { rows: 56, row_limit: 1000, tables: 5, table_limit: 5, opted_out: 1, searches_24h: 3, emails_sent_30d: 0 },
  plan: PLAN_FREE,
  quote: null,
});
const quote = (plan) => ({
  quote_id: `00000000-0000-4000-8000-0000000000c${plan === "scale" ? 2 : 1}`, business_id: BUSINESS, business_name: "Lekki Laundry Co",
  plan, plan_name: plan === "scale" ? "Scale" : "Growth", from_plan: "free", from_plan_name: "Free",
  amount_minor: plan === "scale" ? 1500000 : 500000, currency: "NGN", table_limit: plan === "scale" ? 50 : 20, row_limit: plan === "scale" ? 100000 : 10000,
  usage: { tables: 5, rows: 56 }, fits: true, status: "awaiting_approval", expires_at: "2027-01-18T10:00:00Z", can_decide: true,
});
const HIRING = { rate_minor_per_hour: 150000, spend_ceiling_seconds: 3600, can_hire: true, pricing_policy: "specialist-report-v1", price_per_report_minor: 50000, continuous_available: true, charging_enabled: false, work_credit: { charging_enabled: false, credits_per_round: 1, included_per_month: 20, included_remaining: 20, purchased_available: 0 }, work_credits_per_round: 1, work_credit_charging_enabled: false, hires: [] };

export const supabase = {
  functions: {
    invoke: async (_name, { body }) => {
      globalThis.__launchRequests = [...(globalThis.__launchRequests || []), body];
      switch (body.action) {
        case "agent.hire.list": return { data: { hiring: HIRING }, error: null };
        case "cloud.overview": return { data: overview(), error: null };
        case "cloud.rows.list": return { data: { total: 2, rows: [{ id: "r1", data: { name: "Ada Obi", email: "ada@example.ng", phone: "+234 801 234 5678", status: "Customer" } }, { id: "r2", data: { name: "Tunde Bello", email: "tunde@example.ng", phone: "", status: "New" } }] }, error: null };
        case "cloud.plan.quote": return { data: { quote: quote(body.plan), charging: false }, error: null };
        default: return { data: {}, error: null };
      }
    },
  },
};

// Synthetic transport for the Billing page layout fixture. It answers the two
// edge functions the page calls (jd-billing and jd-automation's
// billing.summary) with canned records shaped like production's, and cannot
// read or change any real workspace. Dates are relative to now so the fixture
// never rots. ?state= picks the plan: active (default), ending, trial, none,
// expired. ?checkout=off turns Paystack checkout off, ?fail=snapshot makes the
// snapshot fail and ?hold=snapshot never answers it (the loading state). A
// Paystack return (?billing=paystack&reference=...) verifies as paid.
const params = new URLSearchParams(globalThis.location?.search || "");
const state = params.get("state") || "active";
const checkoutOn = params.get("checkout") !== "off";
const fail = params.get("fail");
const hold = params.get("hold");
const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();

function subscription() {
  if (state === "none") return null;
  if (state === "trial") {
    return { plan_key: "platform_monthly_v1", period_months: null, status: "trialing", effective_status: "trialing", currency: "USD", amount_minor: 1900,
      trial_started_at: at(-1), trial_ends_at: at(2), current_period_start: null, current_period_end: null, cancel_at_period_end: false, auto_renews: false };
  }
  const ends = state === "ending" ? 3 : state === "expired" ? -2 : 21;
  return { plan_key: "builder_1m", period_months: 1, status: "active", effective_status: state === "expired" ? "checkout_required" : "active",
    currency: "NGN", amount_minor: 2990000, trial_started_at: at(-16), trial_ends_at: at(-13), current_period_start: at(ends - 31),
    current_period_end: at(ends), cancel_at_period_end: false, auto_renews: false, renews_at: at(ends) };
}

const paid = state !== "none" && state !== "trial";
const snapshot = () => ({
  subscription: subscription(),
  invoices: paid ? [{ id: "inv-1", invoice_number: "JD-202612-A613EDB2C65445929BE2F0CA5A712897", status: "paid", currency: "NGN",
    subtotal_minor: 2990000, tax_minor: 0, total_minor: 2990000, paid_minor: 2990000, issued_at: at(-10), due_at: at(-10), period_start: at(-10), period_end: at(21) }] : [],
  payments: paid ? [
    { id: "pay-2", provider_reference: "jd_builder_3m_7f1c0e2a9b", status: "pending", currency: "NGN", amount_minor: 7990000, plan_key: "builder_3m",
      period_months: 3, paid_at: null, checkout_expires_at: at(-9.9), created_at: at(-10) },
    { id: "pay-1", provider_reference: "jd_builder_1m_0d4b8e61c3", status: "succeeded", currency: "NGN", amount_minor: 2990000, plan_key: "builder_1m",
      period_months: 1, paid_at: at(-10.2), checkout_expires_at: at(-10.18), created_at: at(-10.2) },
  ] : [],
  currency: "NGN",
  billing_live: true,
  checkout_enabled: checkoutOn,
});

const summary = {
  mode: "autonomous", currency: "NGN", ledger_rows: 306, actual_seconds: 446376, hiring_enabled: false, pricing_policy: "agentic-seconds-v1",
  billing_enabled: false, specialist_runs: 35, charging_enabled: false, execution_enabled: false, amount_minor_actual: 18833871,
  subscription_status: state === "none" ? "not_started" : "active", spend_ceiling_seconds: 3600, confirmed_estimate_seconds: 0, agentic_rate_minor_per_hour: 150000,
};

export const supabase = {
  functions: {
    async invoke(name, { body } = {}) {
      const snapshotCall = name === "jd-billing" && body?.action === "billing.snapshot";
      if (snapshotCall && hold === "snapshot") return new Promise(() => {});
      await new Promise((resolve) => setTimeout(resolve, 30));
      if (snapshotCall && fail === "snapshot") return { data: null, error: { message: "Billing is unavailable right now" } };
      if (snapshotCall) return { data: snapshot(), error: null };
      if (name === "jd-billing" && body?.action === "billing.checkout.verify") {
        return { data: { verified: true, status: "succeeded", period_end: at(113) }, error: null };
      }
      if (name === "jd-billing" && body?.action === "billing.trial.start") {
        return { data: { trial: { created: true, status: "trialing", trial_ends_at: at(3), charged: false } }, error: null };
      }
      if (name === "jd-automation" && body?.action === "billing.summary") return { data: { billing: summary }, error: null };
      return { data: null, error: { message: `The fixture does not answer ${name} ${body?.action}` } };
    },
  },
  auth: { async getSession() { return { data: { session: null } }; } },
};
export const db = {};
export default supabase;

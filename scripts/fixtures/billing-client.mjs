// Synthetic transport for the Billing page layout fixture. It answers the two
// edge functions the page calls (jd-billing and jd-automation's
// billing.summary) with canned records shaped like production's, and cannot
// read or change any real workspace. Dates are relative to now so the fixture
// never rots. ?state= picks the plan: active (default), ending, trial, none,
// expired. ?checkout=off turns Paystack checkout off, ?fail=snapshot makes the
// snapshot fail and ?hold=snapshot never answers it (the loading state). A
// Paystack return (?billing=paystack&reference=...) verifies as paid, and
// with &credit=<pack> as a specialist credit top-up. ?credit=legacy answers
// like the servers before prepaid credit (no balance, no top-ups, a summary
// that measured chat time).
const params = new URLSearchParams(globalThis.location?.search || "");
const state = params.get("state") || "active";
const checkoutOn = params.get("checkout") !== "off";
const fail = params.get("fail");
const hold = params.get("hold");
const legacy = params.get("credit") === "legacy";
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
// A test top-up of NGN 2,500 with charging off: nothing held or taken.
const credit = { balance_minor: paid ? 250000 : 0, reserved_minor: 0, available_minor: paid ? 250000 : 0, currency: "NGN",
  price_per_report_minor: 50000, charging_enabled: false };
const PACKS = [["credit_1000", 100000], ["credit_2500", 250000], ["credit_5000", 500000], ["credit_10000", 1000000]];
const WORK_PACKS = [["work_10", 10, 250000], ["work_40", 40, 900000]];
const workCredit = {
  charging_enabled: false, credits_per_round: 1, included_per_month: 20,
  included_granted: paid ? 20 : 0, included_used: 0, included_held: 0, included_remaining: paid ? 20 : 0,
  purchased_balance: 0, purchased_held: 0, purchased_available: 0, held: 0, allowance: null,
};
const snapshot = () => ({
  subscription: subscription(),
  invoices: paid ? [
    ...(legacy ? [] : [{ id: "inv-2", invoice_number: "JDC-202612-5D0C1E7A92B14F3C8E61A0B4C7D2E9F1", status: "paid", currency: "NGN",
      subtotal_minor: 250000, tax_minor: 0, total_minor: 250000, paid_minor: 250000, issued_at: at(-1), due_at: at(-1), period_start: at(-1), period_end: null }]),
    { id: "inv-1", invoice_number: "JD-202612-A613EDB2C65445929BE2F0CA5A712897", status: "paid", currency: "NGN",
      subtotal_minor: 2990000, tax_minor: 0, total_minor: 2990000, paid_minor: 2990000, issued_at: at(-10), due_at: at(-10), period_start: at(-10), period_end: at(21) },
  ] : [],
  payments: paid ? [
    ...(legacy ? [] : [{ id: "pay-3", provider_reference: "jd_credit_2500_4be81d0f2c", status: "succeeded", currency: "NGN", amount_minor: 250000, plan_key: null,
      period_months: null, paid_at: at(-1), checkout_expires_at: at(-0.98), created_at: at(-1), purpose: "specialist_credit", credit_pack_key: "credit_2500" }]),
    { id: "pay-2", provider_reference: "jd_builder_3m_7f1c0e2a9b", status: "pending", currency: "NGN", amount_minor: 7990000, plan_key: "builder_3m",
      period_months: 3, paid_at: null, checkout_expires_at: at(-9.9), created_at: at(-10) },
    { id: "pay-1", provider_reference: "jd_builder_1m_0d4b8e61c3", status: "succeeded", currency: "NGN", amount_minor: 2990000, plan_key: "builder_1m",
      period_months: 1, paid_at: at(-10.2), checkout_expires_at: at(-10.18), created_at: at(-10.2) },
  ] : [],
  ...(legacy ? {} : {
    credit_packs: PACKS.map(([pack_key, amount_minor]) => ({ pack_key, amount_minor, currency: "NGN", reports: amount_minor / 50000, default: pack_key === "credit_2500" })),
    credit_currency: "NGN", specialist_report_price_minor: 50000, credit_checkout_available: true, credit,
    work_credit_packs: WORK_PACKS.map(([pack_key, credits, amount_minor]) => ({ pack_key, credits, amount_minor, currency: "NGN", default: pack_key === "work_10" })),
    work_credits_per_month: 20, work_credit_checkout_available: true, work_credit: workCredit,
  }),
  currency: "NGN",
  billing_live: true,
  checkout_enabled: checkoutOn,
});

// Production's figures (12 December 2026): 24 delivered reports, 11 runs
// that failed, and JD's chat time no longer counted.
const summary = legacy ? {
  mode: "autonomous", currency: "NGN", ledger_rows: 306, actual_seconds: 446376, hiring_enabled: false, pricing_policy: "agentic-seconds-v1",
  billing_enabled: false, specialist_runs: 35, charging_enabled: false, execution_enabled: false, amount_minor_actual: 18833871,
  subscription_status: state === "none" ? "not_started" : "active", spend_ceiling_seconds: 3600, confirmed_estimate_seconds: 0, agentic_rate_minor_per_hour: 150000,
} : {
  mode: "autonomous", currency: "NGN", ledger_rows: 35, specialist_runs: 35, actual_seconds: 225, confirmed_estimate_seconds: 0,
  reports_completed: 24, reports_undelivered: 11, reports_under_way: 0, amount_minor_actual: 1200000, charged_minor: 0, would_cost_minor: 1200000,
  price_per_report_minor: 50000, credit, chat_time_included: true, pricing_policy: "specialist-report-v1",
  subscription_status: state === "none" ? "not_started" : "active", spend_ceiling_seconds: 3600, agentic_rate_minor_per_hour: 150000,
  charging_enabled: false, hiring_enabled: false, execution_enabled: false, billing_enabled: false,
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
        if (params.get("credit") && !legacy) {
          const work = String(params.get("credit") || "").startsWith("work_");
          return { data: work
            ? { verified: true, status: "succeeded", reused: false, purpose: "work_credit", amount_minor: 250000, currency: "NGN", work_credits: 10, purchased_available: 10 }
            : { verified: true, status: "succeeded", reused: false, purpose: "specialist_credit", amount_minor: 250000, currency: "NGN", balance_minor: 500000 }, error: null };
        }
        return { data: { verified: true, status: "succeeded", period_end: at(113) }, error: null };
      }
      if (name === "jd-billing" && body?.action === "billing.credit.checkout" && !legacy) {
        return { data: { checkout_url: "https://checkout.paystack.com/fixture", reference: "jd_credit_fixture", reused: false, purpose: "specialist_credit", currency: "NGN" }, error: null };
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

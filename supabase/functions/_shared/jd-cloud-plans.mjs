// JD Cloud plans: how much of its own data a business keeps in JD, and what
// that costs a month (December 2026).
//
// This is the price list the app shows and JD talks about. The database keeps
// the same plans (public.jd_cloud_plan_catalogue() in
// 20261211100000_jd_cloud_plans_and_launch.sql), makes every quote from its
// own copy and enforces each plan's limits. scripts/test-cloud-plans-database.mjs
// checks that the two lists agree. A browser never sends a price.
//
// Like specialist time, nothing is charged while charging is off: approving a
// quote switches the plan's limits on at once and records its monthly price.
// Pure module: no Deno or browser APIs.

export const CLOUD_CURRENCY = "NGN";
/** Charging for JD Cloud plans. Off: an approved plan switches on and nothing is charged. */
export const CLOUD_PLAN_CHARGING_ENABLED = false;
/** A quote can be approved for this many days, then a new one is needed. */
export const CLOUD_QUOTE_VALID_DAYS = 7;

const plan = (key, name, amountMinor, tableLimit, rowLimit, summary) => Object.freeze({
  key, name, amountMinor, currency: CLOUD_CURRENCY, period: "month", tableLimit, rowLimit, summary,
});

/** Free, Growth and Scale. Amounts are kobo a month; limits are per business. */
export const CLOUD_PLANS = Object.freeze([
  plan("free", "Free", 0, 5, 1_000, "Contacts plus 4 tables of your own, up to 1,000 rows."),
  plan("growth", "Growth", 500_000, 20, 10_000, "Room for a growing business: 20 tables and up to 10,000 rows."),
  plan("scale", "Scale", 1_500_000, 50, 100_000, "For busy businesses: 50 tables and up to 100,000 rows."),
]);
export const CLOUD_FREE_PLAN = CLOUD_PLANS[0];
export const CLOUD_PAID_PLANS = Object.freeze(CLOUD_PLANS.filter((entry) => entry.amountMinor > 0));

/** The plan with this key, or null. */
export function findCloudPlan(key) {
  return CLOUD_PLANS.find((entry) => entry.key === key) || null;
}

const whole = (value) => Number(value || 0).toLocaleString("en-GB");

/** "₦5,000" for 500000 kobo. */
export function formatCloudNaira(amountMinor) {
  const naira = Number(amountMinor || 0) / 100;
  return `₦${naira.toLocaleString("en-GB", { maximumFractionDigits: naira % 1 ? 2 : 0 })}`;
}

/** "20 tables · 10,000 rows" */
export function cloudPlanLimits(entry) {
  if (!entry) return "";
  return `${whole(entry.tableLimit ?? entry.table_limit)} tables · ${whole(entry.rowLimit ?? entry.row_limit)} rows`;
}

/** "₦5,000 a month", or "Free". */
export function cloudPlanPrice(entry) {
  const amount = Number(entry?.amountMinor ?? entry?.amount_minor ?? 0);
  return amount > 0 ? `${formatCloudNaira(amount)} a month` : "Free";
}

/** The smallest plan that holds this many tables (Contacts included) and rows. */
export function cloudPlanFor({ tables = 0, rows = 0 } = {}) {
  return CLOUD_PLANS.find((entry) => entry.tableLimit >= Number(tables || 0) && entry.rowLimit >= Number(rows || 0)) || CLOUD_PLANS[CLOUD_PLANS.length - 1];
}

/** The next plan up from this one, or null on the largest. */
export function nextCloudPlan(key) {
  const index = CLOUD_PLANS.findIndex((entry) => entry.key === key);
  return index >= 0 && index < CLOUD_PLANS.length - 1 ? CLOUD_PLANS[index + 1] : index < 0 ? CLOUD_PAID_PLANS[0] : null;
}

/** Plans someone on `key` can be quoted for: the paid plans other than their own. */
export function quotablePlans(key) {
  return CLOUD_PAID_PLANS.filter((entry) => entry.key !== key);
}

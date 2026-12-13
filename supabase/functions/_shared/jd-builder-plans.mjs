// Nigeria-first Builder plan catalogue.
//
// This module is the single authoritative source of Builder plan identifiers,
// durations and NGN amounts. It is imported by:
//   - the browser billing page (display only, never trusted for charging)
//   - the jd-billing Edge Function (checkout initialisation + verification)
//   - the jd-paystack-webhook Edge Function (finalisation guards)
//   - the automated tests
//
// The server always derives the amount, currency and duration from this
// catalogue. A browser-supplied amount, currency or duration is never used to
// charge a customer.

/** Builder plans are prepaid, fixed-duration purchases billed once in NGN. */
export const BUILDER_CURRENCY = "NGN";

/** Paystack and the billing tables store amounts in the currency's minor unit (kobo). */
export const BUILDER_CURRENCY_MINOR_UNIT = 100;

/** Paystack rejects NGN transactions below this amount (in kobo). */
export const BUILDER_MINIMUM_CHARGE_KOBO = 5_000;

/** Identity of the product these plans belong to. */
export const BUILDER_PRODUCT_KEY = "builder";

const PLAN_LIST = Object.freeze([
  Object.freeze({ planKey: "builder_1m", label: "1 month", periodMonths: 1, amountMinor: 990_000 }),
  Object.freeze({ planKey: "builder_2m", label: "2 months", periodMonths: 2, amountMinor: 1_890_000 }),
  Object.freeze({ planKey: "builder_3m", label: "3 months", periodMonths: 3, amountMinor: 2_790_000 }),
  Object.freeze({ planKey: "builder_12m", label: "12 months", periodMonths: 12, amountMinor: 9_990_000 }),
]);

/**
 * The reference monthly rate used only to display an effective monthly price
 * and a "savings versus paying monthly" figure. It is never a chargeable
 * amount and never overrides a catalogue price.
 */
export const BUILDER_MONTHLY_BASELINE_MINOR = 990_000;

/** Current catalogue version. Pending checkouts may still carry an earlier approved amount. */
export const BUILDER_PLAN_PRICE_VERSION = "builder-work-credit-v1";

/**
 * Every amount a persisted Builder payment may still settle at. New checkouts
 * use the current catalogue; verification accepts these historical versions so
 * an in-flight Paystack charge is not stranded when prices change.
 */
export const BUILDER_PLAN_PRICE_VERSIONS = Object.freeze([
  Object.freeze({
    version: "builder-ngn-v1",
    amounts: Object.freeze({
      builder_1m: 2_990_000,
      builder_2m: 5_490_000,
      builder_3m: 7_990_000,
      builder_12m: 28_990_000,
    }),
  }),
  Object.freeze({
    version: "builder-work-credit-v1",
    amounts: Object.freeze({
      builder_1m: 990_000,
      builder_2m: 1_890_000,
      builder_3m: 2_790_000,
      builder_12m: 9_990_000,
    }),
  }),
]);

/** True when `amountMinor` is the current or an approved historical price for `planKey`. */
export function isApprovedBuilderPlanAmount(planKey, amountMinor) {
  const amount = Number(amountMinor);
  return BUILDER_PLAN_PRICE_VERSIONS.some((entry) => entry.amounts[planKey] === amount);
}

/** The price version that matches a persisted amount, or null. */
export function findApprovedBuilderPlanVersion(planKey, amountMinor) {
  const amount = Number(amountMinor);
  return BUILDER_PLAN_PRICE_VERSIONS.find((entry) => entry.amounts[planKey] === amount) || null;
}

/** Effective monthly equivalent in kobo, rounded to the nearest kobo. */
export function monthlyEquivalentMinor(plan) {
  return Math.round(plan.amountMinor / plan.periodMonths);
}

/** Amount in kobo the customer saves against `periodMonths` single months. */
export function savingsMinor(plan) {
  return plan.periodMonths * BUILDER_MONTHLY_BASELINE_MINOR - plan.amountMinor;
}

/** Percentage saved against `periodMonths` single months, rounded to 1 dp. */
export function savingsPercent(plan) {
  const baseline = plan.periodMonths * BUILDER_MONTHLY_BASELINE_MINOR;
  if (baseline <= 0) return 0;
  return Math.round(((baseline - plan.amountMinor) / baseline) * 1000) / 10;
}

/** Full display catalogue (frozen, no mutation, no computed charge path). */
export const BUILDER_PLANS = Object.freeze(PLAN_LIST.map((plan) => Object.freeze({
  ...plan,
  product: BUILDER_PRODUCT_KEY,
  currency: BUILDER_CURRENCY,
  billingMode: "one_time",
  recurring: false,
  monthlyEquivalentMinor: monthlyEquivalentMinor(plan),
  savingsMinor: savingsMinor(plan),
  savingsPercent: savingsPercent(plan),
})));

/** Default plan shown first in the picker. */
export const BUILDER_DEFAULT_PLAN_KEY = "builder_3m";

const PLAN_BY_KEY = new Map(BUILDER_PLANS.map((plan) => [plan.planKey, plan]));

/** Look up a trusted plan by its catalogue identifier. Returns null when unknown. */
export function findBuilderPlan(planKey) {
  if (typeof planKey !== "string") return null;
  return PLAN_BY_KEY.get(planKey.trim()) || null;
}

/**
 * Resolve the plan for a checkout/finalisation request.
 *
 * Throws a `BuilderPlanError` with a stable machine-readable code when the
 * identifier is missing, unknown, or when the caller tried to supply its own
 * amount, currency or duration. Callers map `error.code` onto an HTTP status.
 */
export function requireBuilderPlan(planKey) {
  if (planKey === undefined || planKey === null || (typeof planKey === "string" && planKey.trim() === "")) {
    throw new BuilderPlanError("missing_plan_key", "Select a Builder plan before continuing to checkout");
  }
  const plan = findBuilderPlan(planKey);
  if (!plan) {
    throw new BuilderPlanError("unknown_plan_key", "The selected Builder plan is not available");
  }
  return plan;
}

/**
 * Reject any request that tries to override server-side pricing inputs.
 * Both the Edge Function and the tests use this so the rule lives in one place.
 */
export function rejectClientPricingOverrides(body) {
  if (!body || typeof body !== "object") return;
  for (const field of PRICING_OVERRIDE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined && body[field] !== null) {
      throw new BuilderPlanError("client_pricing_override", "Checkout pricing is determined by the server and cannot be supplied by the client");
    }
  }
}

export const PRICING_OVERRIDE_FIELDS = Object.freeze([
  "amount", "amountMinor", "amount_minor", "amountKobo", "amount_kobo",
  "price", "priceMinor", "currency", "periodMonths", "period_months",
  "duration", "durationMonths", "months", "planMonths", "recurring", "interval",
]);

export class BuilderPlanError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BuilderPlanError";
    this.code = code;
  }
}

/** The catalogue as it is safe to hand to the browser (no secrets, no charge logic). */
export function builderPlanCatalogue() {
  return BUILDER_PLANS.map((plan) => ({
    planKey: plan.planKey,
    label: plan.label,
    periodMonths: plan.periodMonths,
    amountMinor: plan.amountMinor,
    currency: plan.currency,
    billingMode: plan.billingMode,
    recurring: plan.recurring,
    monthlyEquivalentMinor: plan.monthlyEquivalentMinor,
    savingsMinor: plan.savingsMinor,
    savingsPercent: plan.savingsPercent,
  }));
}

/** Format a kobo amount as Nigerian Naira, e.g. 2790000 -> "₦27,900". */
export function formatNairaMinor(amountMinor, { withKobo = false } = {}) {
  const value = Number(amountMinor || 0) / BUILDER_CURRENCY_MINOR_UNIT;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: BUILDER_CURRENCY,
    minimumFractionDigits: withKobo ? 2 : 0,
    maximumFractionDigits: withKobo ? 2 : 0,
  }).format(Number.isFinite(value) ? value : 0);
}

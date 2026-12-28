// Pure, side-effect-free Builder checkout and verification logic.
//
// Everything here is deliberately framework-free so that:
//   - the Edge Functions rely on one implementation, and
//   - the automated tests can exercise the real rules instead of matching
//     regular expressions against source text.
//
// No network calls, no database access, no secret handling.

import {
  BUILDER_CURRENCY,
  BUILDER_CURRENCY_MINOR_UNIT,
  BUILDER_MINIMUM_CHARGE_KOBO,
  BUILDER_PRODUCT_KEY,
  findApprovedBuilderPlanVersion,
  findBuilderPlan,
  monthlyEquivalentMinor,
  requireBuilderPlan,
  savingsMinor,
  savingsPercent,
} from "./jd-builder-plans.mjs";

export class BuilderCheckoutError extends Error {
  constructor(code, message, status = 400, extra = {}) {
    super(message);
    this.name = "BuilderCheckoutError";
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

const SAFE_REFERENCE = /^[A-Za-z0-9.=\-]{8,100}$/;

/** Generate a Paystack-safe, tenant-neutral transaction reference. */
export function generateReference(now = Date.now) {
  const random = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID().replaceAll("-", "")
    : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return `JDB${String(now())}${random.slice(0, 24)}`.toUpperCase();
}

export function isSafeReference(reference) {
  return typeof reference === "string" && SAFE_REFERENCE.test(reference);
}

/**
 * Compute the subscription period a verified payment buys.
 *
 * - An existing active subscription is extended from the later of its current
 *   paid-through date and the verified payment time, so remaining paid time is
 *   never reset.
 * - A subscription still on its free trial starts when the trial ends, so the
 *   customer keeps the gifted trial days.
 * - An expired, cancelled, trial-ended or missing subscription starts at the
 *   verified payment time.
 *
 * Mirrors `jd_billing_finalize_payment`; the RPC remains the authority and this
 * copy exists so the UI can preview the expiry date and the tests can assert
 * the arithmetic independently of a database.
 */
export function computePurchasedPeriod({ currentPeriodEnd = null, status = null, paidAt, periodMonths, trialEndsAt = null }) {
  const months = Number(periodMonths);
  if (!Number.isInteger(months) || months <= 0) {
    throw new BuilderCheckoutError("invalid_period_months", "The plan duration is not valid");
  }
  const paidDate = paidAt instanceof Date ? paidAt : new Date(paidAt);
  if (Number.isNaN(paidDate.getTime())) {
    throw new BuilderCheckoutError("invalid_paid_at", "The verified payment time is not valid");
  }
  const trialEnd = trialEndsAt ? new Date(trialEndsAt) : null;
  const trialRemaining = status === "trialing" && trialEnd && !Number.isNaN(trialEnd.getTime()) && trialEnd > paidDate;
  const extendable = ["active", "past_due"].includes(status);
  const endDate = currentPeriodEnd ? new Date(currentPeriodEnd) : null;
  const hasRemaining = extendable && endDate && !Number.isNaN(endDate.getTime()) && endDate > paidDate;
  const start = trialRemaining ? trialEnd : hasRemaining ? endDate : paidDate;
  return {
    periodStart: start.toISOString(),
    periodEnd: addMonths(start, months).toISOString(),
    extended: Boolean(hasRemaining),
    deferred: Boolean(trialRemaining),
    periodMonths: months,
  };
}

/** Add whole calendar months in UTC, matching Postgres `make_interval(months => n)`. */
export function addMonths(date, months) {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * Build the exact Paystack `transaction/initialize` payload for a Builder plan.
 *
 * The amount, currency and plan identity come exclusively from the trusted
 * catalogue entry. No `plan` parameter is sent: Builder purchases are one-time
 * fixed-amount transactions and must not create a recurring Paystack plan.
 */
export function buildCheckoutRequest({ plan, email, reference, requestId, callbackUrl, workspaceId }) {
  if (!plan || typeof plan !== "object") {
    throw new BuilderCheckoutError("missing_plan", "A Builder plan is required");
  }
  const amount = Number(plan.amountMinor);
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new BuilderCheckoutError("invalid_plan_amount", "The plan amount is not valid");
  }
  if (plan.currency !== BUILDER_CURRENCY) {
    throw new BuilderCheckoutError("unsupported_currency", "Only NGN Builder plans are supported");
  }
  if (amount < BUILDER_MINIMUM_CHARGE_KOBO) {
    throw new BuilderCheckoutError("amount_below_minimum", "The plan amount is below the provider minimum");
  }
  if (amount % BUILDER_CURRENCY_MINOR_UNIT !== 0) {
    throw new BuilderCheckoutError("invalid_plan_amount", "Plan amounts must be whole Naira");
  }
  if (!isSafeReference(reference)) {
    throw new BuilderCheckoutError("invalid_reference", "The payment reference is not valid");
  }
  if (typeof email !== "string" || !email.includes("@")) {
    throw new BuilderCheckoutError("invalid_email", "A verified customer email is required");
  }
  let parsedCallback = null;
  try { parsedCallback = new URL(callbackUrl); } catch { parsedCallback = null; }
  if (!parsedCallback || parsedCallback.protocol !== "https:") {
    throw new BuilderCheckoutError("invalid_callback_url", "The checkout callback URL must use HTTPS");
  }

  return {
    email,
    amount,
    currency: BUILDER_CURRENCY,
    reference,
    callback_url: parsedCallback.toString(),
    metadata: {
      product: "james-denning",
      product_key: BUILDER_PRODUCT_KEY,
      plan_key: plan.planKey,
      period_months: plan.periodMonths,
      request_id: requestId,
      workspace_id: workspaceId,
    },
  };
}

/**
 * Validate a Paystack `transaction/verify` response against the persisted
 * payment record and the trusted catalogue entry.
 *
 * Returns a normalised outcome instead of throwing for provider states so the
 * caller can record failed/abandoned attempts. Mismatches throw, because a
 * mismatched transaction must never be finalised.
 */
export function verifyTransaction({ transaction, payment, plan, reference }) {
  if (!isSafeReference(reference)) {
    throw new BuilderCheckoutError("invalid_reference", "Invalid payment reference", 400);
  }
  if (!payment || payment.provider_reference !== reference) {
    throw new BuilderCheckoutError("payment_not_found", "Payment reference was not found for this workspace", 404);
  }
  if (!transaction || transaction.reference !== reference) {
    throw new BuilderCheckoutError("reference_mismatch", "The provider response does not match the payment reference", 409);
  }

  const expectedAmount = Number(payment.amount_minor);
  const expectedCurrency = payment.currency;
  if (plan) {
    // The persisted record and the catalogue must agree before anything is granted.
    if (Number(plan.amountMinor) !== expectedAmount || plan.currency !== expectedCurrency) {
      throw new BuilderCheckoutError("payment_plan_mismatch", "The payment record does not match the selected plan", 409);
    }
  }
  if (payment.plan_key && plan && payment.plan_key !== plan.planKey) {
    throw new BuilderCheckoutError("payment_plan_mismatch", "The payment record does not match the selected plan", 409);
  }
  if (payment.period_months != null && plan && Number(payment.period_months) !== Number(plan.periodMonths)) {
    throw new BuilderCheckoutError("payment_plan_mismatch", "The payment duration does not match the selected plan", 409);
  }
  if (Number(transaction.amount) !== expectedAmount) {
    throw new BuilderCheckoutError("amount_mismatch", "The paid amount does not match the selected plan", 409);
  }
  if (transaction.currency !== expectedCurrency) {
    throw new BuilderCheckoutError("currency_mismatch", "The paid currency does not match the selected plan", 409);
  }
  if (expectedCurrency === BUILDER_CURRENCY && transaction.currency !== BUILDER_CURRENCY) {
    throw new BuilderCheckoutError("currency_mismatch", "Builder payments must be settled in NGN", 409);
  }

  const status = typeof transaction.status === "string" ? transaction.status : "unverified";
  if (status !== "success") {
    return {
      verified: false,
      status,
      failed: ["failed", "abandoned", "reversed"].includes(status),
      reference,
      paidAt: null,
      customerCode: null,
    };
  }

  const gatewayResponse = typeof transaction.gateway_response === "string" ? transaction.gateway_response : null;
  if (gatewayResponse && /declin|insufficient|error/i.test(gatewayResponse)) {
    return { verified: false, status: "failed", failed: true, reference, paidAt: null, customerCode: null };
  }

  return {
    verified: true,
    status: "success",
    failed: false,
    reference,
    paidAt: transaction.paid_at || new Date().toISOString(),
    customerCode: transaction.customer?.customer_code || null,
  };
}

/**
 * Resolve the catalogue entry that a persisted payment record must match.
 *
 * New checkouts always use the current catalogue. A pending purchase is
 * checked against any approved price version so a Paystack charge opened
 * before a catalogue change can still be verified at the amount the
 * customer was shown.
 */
export function planForPayment(payment) {
  if (!payment?.plan_key) return null;
  const current = findBuilderPlan(payment.plan_key);
  if (!current) {
    throw new BuilderCheckoutError("unknown_plan_key", "The payment record references an unknown plan", 409);
  }
  const amount = Number(payment.amount_minor);
  if (amount === Number(current.amountMinor) && (!payment.currency || payment.currency === BUILDER_CURRENCY)) {
    return current;
  }
  const version = findApprovedBuilderPlanVersion(payment.plan_key, amount);
  if (!version || (payment.currency && payment.currency !== BUILDER_CURRENCY)) {
    throw new BuilderCheckoutError("payment_plan_mismatch", "The payment record does not match an approved plan price", 409);
  }
  return Object.freeze({
    ...current,
    amountMinor: amount,
    monthlyEquivalentMinor: monthlyEquivalentMinor({ amountMinor: amount, periodMonths: current.periodMonths }),
    savingsMinor: savingsMinor({ amountMinor: amount, periodMonths: current.periodMonths }),
    savingsPercent: savingsPercent({ amountMinor: amount, periodMonths: current.periodMonths }),
    priceVersion: version.version,
  });
}

/**
 * A workspace may open a Builder checkout at any time, including during its
 * free trial. Finalisation defers a trial-time purchase to the end of the
 * trial so the customer never pays for time already gifted.
 */
export function checkoutEligibility({ subscription, now = new Date() }) {
  const trialEndsAt = subscription?.trial_ends_at ? new Date(subscription.trial_ends_at) : null;
  const trialRunning = Boolean(subscription?.status === "trialing" && trialEndsAt && trialEndsAt > now);
  return {
    allowed: true,
    code: null,
    status: 200,
    message: null,
    extra: trialRunning ? { trial_ends_at: subscription.trial_ends_at } : {},
  };
}

/**
 * One outstanding payable checkout per workspace; reuse only for the same plan.
 * A checkout that is no longer payable and older than the window is reconciled
 * with Paystack before a replacement, whichever plan it was for: an abandoned
 * attempt must never block buying a different plan for good.
 */
export function resolvePendingCheckout({ pending, plan, now = new Date(), windowMs = 30 * 60 * 1000 }) {
  if (!pending) return { action: "none", code: null, checkoutUrl: null, reference: null };
  const matchesPlan = pending.plan_key === plan.planKey &&
    Number(pending.amount_minor) === Number(plan.amountMinor) &&
    pending.currency === BUILDER_CURRENCY;

  const expiresAt = pending.checkout_expires_at ? Date.parse(pending.checkout_expires_at) : NaN;
  const payable = Boolean(pending.checkout_url) && Number.isFinite(expiresAt) && expiresAt > now.getTime();
  if (payable && matchesPlan) {
    return { action: "reuse", code: null, checkoutUrl: pending.checkout_url, reference: pending.provider_reference };
  }
  if (payable) return { action: "conflict", code: "billing_checkout_pending_other_plan", checkoutUrl: null, reference: null };
  const createdAt = Date.parse(pending.created_at || "");
  const stale = Number.isFinite(createdAt) && now.getTime() - createdAt >= windowMs;
  if (!stale) {
    const code = matchesPlan ? "billing_checkout_in_progress" : "billing_checkout_pending_other_plan";
    return { action: "conflict", code, checkoutUrl: null, reference: null };
  }
  return { action: "reconcile", code: null, checkoutUrl: null, reference: pending.provider_reference };
}

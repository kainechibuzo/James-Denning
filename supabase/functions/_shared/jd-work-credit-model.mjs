// Builder work-credit catalogue and checkout rules.
//
// A Builder plan includes 20 specialist rounds each calendar month of the
// paid period. Extra rounds are sold as prepaid packs. One completed
// specialist round (a one-off run, a hire round or a launch-plan part) uses
// one credit. JD's own chat work is part of the Builder plan and is never
// charged. Charging stays off until the platform owner switches it on.
import { BUILDER_CURRENCY, BUILDER_CURRENCY_MINOR_UNIT, BUILDER_MINIMUM_CHARGE_KOBO, BUILDER_PLANS } from "./jd-builder-plans.mjs";
import { BuilderCheckoutError, isSafeReference } from "./jd-builder-checkout.mjs";
import { addMonths } from "./jd-builder-checkout.mjs";

export const WORK_CREDIT_MODEL = "builder-work-credit-v1";
export const MONTHLY_INCLUDED_WORK_CREDITS = 20;
export const WORK_CREDIT_PRODUCT_KEY = "work_credit";
export const WORK_CREDITS_PER_ROUND = 1;
// A month's included rounds cannot run in one burst: 2 an hour, 4 a day.
export const MAX_WORK_CREDITS_PER_HOUR = 2;
export const MAX_WORK_CREDITS_PER_DAY = 4;

export const WORK_BUILDER_PLANS = Object.freeze(BUILDER_PLANS.map((plan) =>
  Object.freeze({ planKey: plan.planKey, months: plan.periodMonths, amountMinor: plan.amountMinor }),
));

export const WORK_CREDIT_PACKS = Object.freeze([
  Object.freeze({ packKey: "work_10", credits: 10, amountMinor: 250_000, currency: BUILDER_CURRENCY }),
  Object.freeze({ packKey: "work_40", credits: 40, amountMinor: 900_000, currency: BUILDER_CURRENCY }),
]);
export const WORK_CREDIT_DEFAULT_PACK_KEY = "work_10";

export function findWorkBuilderPlan(key) {
  return WORK_BUILDER_PLANS.find((plan) => plan.planKey === key) ?? null;
}

export function findWorkCreditPack(key) {
  return WORK_CREDIT_PACKS.find((pack) => pack.packKey === key) ?? null;
}

// A completed specialist round uses one credit; a multi-part project quotes
// each bounded part separately. Other activity is not implicitly chargeable.
export function quoteWorkCredits(rounds) {
  if (!Number.isSafeInteger(rounds) || rounds < 0) {
    throw new RangeError("rounds must be a non-negative safe integer");
  }
  return rounds;
}

/** Find the allowance window within a purchased, fixed-duration plan.
 * Windows are anchored to the original start in UTC, not to the previous
 * clamped date (Jan 31 -> Feb 28 -> Mar 31). The end is exclusive.
 */
export function workAllowanceWindow({ periodStart, months, at }) {
  const start = new Date(periodStart);
  const now = new Date(at);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(now.getTime()) ||
      !Number.isSafeInteger(months) || months < 1 || months > 12) {
    throw new RangeError("invalid allowance period");
  }
  const end = addMonths(start, months);
  if (now < start || now >= end) return null;
  for (let index = 0; index < months; index++) {
    const from = addMonths(start, index);
    const until = addMonths(start, index + 1);
    if (now >= from && now < until) {
      return Object.freeze({ index, startsAt: from.toISOString(), expiresAt: until.toISOString(), allowance: MONTHLY_INCLUDED_WORK_CREDITS });
    }
  }
  throw new RangeError("allowance window not found");
}

/** Allocate a single reservation from included credits before purchased ones.
 * The caller supplies available balances after subtracting all outstanding
 * holds. The database is responsible for enforcing this under a lock.
 */
/** Whether this reservation fits the hour and day pace. */
export function workCreditFitsRateLimit({ usedHour, usedDay, credits = WORK_CREDITS_PER_ROUND,
  hourLimit = MAX_WORK_CREDITS_PER_HOUR, dayLimit = MAX_WORK_CREDITS_PER_DAY } = {}) {
  for (const value of [usedHour, usedDay, credits, hourLimit, dayLimit]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("credits must be non-negative safe integers");
  }
  if (usedHour + credits > hourLimit) return { ok: false, scope: "hour" };
  if (usedDay + credits > dayLimit) return { ok: false, scope: "day" };
  return { ok: true, scope: null };
}

export function allocateWorkCredits({ includedAvailable, purchasedAvailable, credits }) {
  for (const value of [includedAvailable, purchasedAvailable, credits]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("credits must be non-negative safe integers");
  }
  const included = Math.min(includedAvailable, credits);
  const purchased = credits - included;
  if (purchased > purchasedAvailable) return null;
  return Object.freeze({ included, purchased, total: credits });
}

export function requireWorkCreditPack(packKey) {
  if (typeof packKey !== "string" || !packKey) {
    throw new BuilderCheckoutError("missing_credit_pack", "Choose how many specialist rounds to add", 400);
  }
  const pack = findWorkCreditPack(packKey);
  if (!pack) throw new BuilderCheckoutError("unknown_credit_pack", "That top-up amount isn't offered", 422);
  return pack;
}

export function workCreditPackCatalogue() {
  return WORK_CREDIT_PACKS.map((pack) => ({
    pack_key: pack.packKey,
    credits: pack.credits,
    amount_minor: pack.amountMinor,
    currency: pack.currency,
    default: pack.packKey === WORK_CREDIT_DEFAULT_PACK_KEY,
  }));
}

export const isWorkCreditPayment = (payment) => payment?.purpose === "work_credit";

export function workCreditPackForPayment(payment) {
  if (!isWorkCreditPayment(payment)) return null;
  const pack = findWorkCreditPack(payment.credit_pack_key);
  if (!pack || Number(payment.amount_minor) !== pack.amountMinor || payment.currency !== BUILDER_CURRENCY) {
    throw new BuilderCheckoutError("payment_credit_mismatch", "The payment record does not match a work-credit pack", 409);
  }
  return pack;
}

export function buildWorkCreditCheckoutRequest({ pack, email, reference, requestId, callbackUrl, workspaceId }) {
  if (!pack || !findWorkCreditPack(pack.packKey) || findWorkCreditPack(pack.packKey).amountMinor !== pack.amountMinor) {
    throw new BuilderCheckoutError("unknown_credit_pack", "That top-up amount isn't offered", 422);
  }
  const amount = Number(pack.amountMinor);
  if (!Number.isInteger(amount) || amount < BUILDER_MINIMUM_CHARGE_KOBO || amount % BUILDER_CURRENCY_MINOR_UNIT !== 0) {
    throw new BuilderCheckoutError("invalid_credit_amount", "The top-up amount is not valid", 422);
  }
  if (pack.currency !== BUILDER_CURRENCY) {
    throw new BuilderCheckoutError("unsupported_currency", "Top-ups are in Naira only", 422);
  }
  if (!isSafeReference(reference)) {
    throw new BuilderCheckoutError("invalid_reference", "The payment reference is not valid", 400);
  }
  if (typeof email !== "string" || !email.includes("@")) {
    throw new BuilderCheckoutError("invalid_email", "A verified customer email is required", 400);
  }
  let parsedCallback = null;
  try { parsedCallback = new URL(callbackUrl); } catch { parsedCallback = null; }
  if (!parsedCallback || parsedCallback.protocol !== "https:") {
    throw new BuilderCheckoutError("invalid_callback_url", "The checkout callback URL must use HTTPS", 400);
  }
  return {
    email,
    amount,
    currency: BUILDER_CURRENCY,
    reference,
    callback_url: parsedCallback.toString(),
    metadata: {
      product: "james-denning",
      product_key: WORK_CREDIT_PRODUCT_KEY,
      purpose: "work_credit",
      credit_pack_key: pack.packKey,
      work_credits: pack.credits,
      request_id: requestId,
      workspace_id: workspaceId,
    },
  };
}

export function resolvePendingWorkCreditCheckout({ pending, pack, now = new Date(), windowMs = 30 * 60 * 1000 }) {
  if (!pending) return { action: "none", code: null, checkoutUrl: null, reference: null };
  const matches = isWorkCreditPayment(pending) && pending.credit_pack_key === pack.packKey &&
    Number(pending.amount_minor) === pack.amountMinor && pending.currency === BUILDER_CURRENCY;
  const expiresAt = pending.checkout_expires_at ? Date.parse(pending.checkout_expires_at) : NaN;
  const payable = Boolean(pending.checkout_url) && Number.isFinite(expiresAt) && expiresAt > now.getTime();
  if (payable && matches) return { action: "reuse", code: null, checkoutUrl: pending.checkout_url, reference: pending.provider_reference };
  if (payable) return { action: "conflict", code: "billing_checkout_pending_other", checkoutUrl: null, reference: null };
  const createdAt = Date.parse(pending.created_at || "");
  const stale = Number.isFinite(createdAt) && now.getTime() - createdAt >= windowMs;
  if (!stale) return { action: "conflict", code: matches ? "billing_checkout_in_progress" : "billing_checkout_pending_other", checkoutUrl: null, reference: null };
  return { action: "reconcile", code: null, checkoutUrl: null, reference: pending.provider_reference };
}

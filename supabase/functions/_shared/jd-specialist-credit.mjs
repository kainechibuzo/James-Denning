// Prepaid specialist credit: the price of specialist work, the top-up packs
// and the pure rules jd-billing and the webhook use for a credit checkout.
// Shared by the Billing page (what it shows) and the server (what it
// charges). No network, no database, no secrets.
//
// Owners top up a Naira balance, like airtime. A specialist report (a one-off
// run, a hire round or a launch-plan part) is one flat price. Approving work
// holds its cap; a delivered report takes its price; anything else takes
// nothing. JD's own chat work is part of the Builder plan and never charged.
// The database (20261212210000_jd_specialist_prepaid_credit.sql) holds the
// authoritative price, packs and switch; this file mirrors them.
import { BUILDER_CURRENCY, BUILDER_CURRENCY_MINOR_UNIT, BUILDER_MINIMUM_CHARGE_KOBO } from "./jd-builder-plans.mjs";
import { BuilderCheckoutError, isSafeReference } from "./jd-builder-checkout.mjs";

export const CREDIT_CURRENCY = BUILDER_CURRENCY;
/** NGN 500 a report, in kobo. Mirrors jd_specialist_credit_policy.price_per_report_minor. */
export const SPECIALIST_REPORT_PRICE_MINOR = 50_000;
export const CREDIT_PRICING_POLICY = "specialist-report-v1";
export const CREDIT_PRODUCT_KEY = "specialist_credit";

/** Top-up packs, mirrored by jd_specialist_credit_pack_amount. */
export const CREDIT_PACKS = Object.freeze([
  Object.freeze({ packKey: "credit_1000", amountMinor: 100_000, currency: "NGN" }),
  Object.freeze({ packKey: "credit_2500", amountMinor: 250_000, currency: "NGN" }),
  Object.freeze({ packKey: "credit_5000", amountMinor: 500_000, currency: "NGN" }),
  Object.freeze({ packKey: "credit_10000", amountMinor: 1_000_000, currency: "NGN" }),
]);
/** NGN 2,500: enough for a Launch Manager's four parts and its review. */
export const CREDIT_DEFAULT_PACK_KEY = "credit_2500";

/** How many reports an amount pays for at the per-report price. */
export function reportsFor(amountMinor, priceMinor = SPECIALIST_REPORT_PRICE_MINOR) {
  const price = Number(priceMinor);
  if (!(price > 0)) return 0;
  return Math.floor(Math.max(0, Number(amountMinor) || 0) / price);
}

export function findCreditPack(packKey) {
  return CREDIT_PACKS.find((pack) => pack.packKey === packKey) || null;
}

/** The catalogue pack for a key, or a 400/422 BuilderCheckoutError. */
export function requireCreditPack(packKey) {
  if (typeof packKey !== "string" || !packKey) {
    throw new BuilderCheckoutError("missing_credit_pack", "Choose how much credit to add", 400);
  }
  const pack = findCreditPack(packKey);
  if (!pack) throw new BuilderCheckoutError("unknown_credit_pack", "That top-up amount isn't offered", 422);
  return pack;
}

/** The packs as the snapshot returns them. */
export function creditPackCatalogue(priceMinor = SPECIALIST_REPORT_PRICE_MINOR) {
  return CREDIT_PACKS.map((pack) => ({
    pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: pack.currency,
    reports: reportsFor(pack.amountMinor, priceMinor), default: pack.packKey === CREDIT_DEFAULT_PACK_KEY,
  }));
}

/**
 * The Paystack transaction/initialize body for a top-up. The amount and
 * currency come only from the catalogue pack. One-time: no plan, no card kept.
 */
export function buildCreditCheckoutRequest({ pack, email, reference, requestId, callbackUrl, workspaceId }) {
  if (!pack || !findCreditPack(pack.packKey) || findCreditPack(pack.packKey).amountMinor !== pack.amountMinor) {
    throw new BuilderCheckoutError("unknown_credit_pack", "That top-up amount isn't offered", 422);
  }
  const amount = Number(pack.amountMinor);
  if (!Number.isInteger(amount) || amount < BUILDER_MINIMUM_CHARGE_KOBO || amount % BUILDER_CURRENCY_MINOR_UNIT !== 0) {
    throw new BuilderCheckoutError("invalid_credit_amount", "The top-up amount is not valid", 422);
  }
  if (pack.currency !== CREDIT_CURRENCY) {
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
    currency: CREDIT_CURRENCY,
    reference,
    callback_url: parsedCallback.toString(),
    metadata: {
      product: "james-denning",
      product_key: CREDIT_PRODUCT_KEY,
      purpose: "specialist_credit",
      credit_pack_key: pack.packKey,
      request_id: requestId,
      workspace_id: workspaceId,
    },
  };
}

/** True when a persisted payment row is a specialist credit top-up. */
export const isCreditPayment = (payment) => payment?.purpose === "specialist_credit";

/**
 * The pack a persisted top-up must match: the record's amount and currency
 * must be the catalogue's, or nothing is credited.
 */
export function creditPackForPayment(payment) {
  if (!isCreditPayment(payment)) return null;
  const pack = findCreditPack(payment.credit_pack_key);
  if (!pack || Number(payment.amount_minor) !== pack.amountMinor || payment.currency !== CREDIT_CURRENCY) {
    throw new BuilderCheckoutError("payment_credit_mismatch", "The payment record does not match a credit pack", 409);
  }
  return pack;
}

/**
 * One payable checkout per workspace (a database rule shared with plans).
 * Reuse a live link for the same pack; a different live checkout is a
 * conflict; an old one that is no longer payable is checked with Paystack
 * before a new one opens, so an abandoned attempt never blocks a top-up.
 */
export function resolvePendingCreditCheckout({ pending, pack, now = new Date(), windowMs = 30 * 60 * 1000 }) {
  if (!pending) return { action: "none", code: null, checkoutUrl: null, reference: null };
  const matches = isCreditPayment(pending) && pending.credit_pack_key === pack.packKey &&
    Number(pending.amount_minor) === pack.amountMinor && pending.currency === CREDIT_CURRENCY;
  const expiresAt = pending.checkout_expires_at ? Date.parse(pending.checkout_expires_at) : NaN;
  const payable = Boolean(pending.checkout_url) && Number.isFinite(expiresAt) && expiresAt > now.getTime();
  if (payable && matches) return { action: "reuse", code: null, checkoutUrl: pending.checkout_url, reference: pending.provider_reference };
  if (payable) return { action: "conflict", code: "billing_checkout_pending_other", checkoutUrl: null, reference: null };
  const createdAt = Date.parse(pending.created_at || "");
  const stale = Number.isFinite(createdAt) && now.getTime() - createdAt >= windowMs;
  if (!stale) return { action: "conflict", code: matches ? "billing_checkout_in_progress" : "billing_checkout_pending_other", checkoutUrl: null, reference: null };
  return { action: "reconcile", code: null, checkoutUrl: null, reference: pending.provider_reference };
}

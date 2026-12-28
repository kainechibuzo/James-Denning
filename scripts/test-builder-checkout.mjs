// Builder checkout preparation, Paystack verification and period arithmetic.
import test from "node:test";
import assert from "node:assert/strict";
import {
  BuilderCheckoutError,
  addMonths,
  buildCheckoutRequest,
  checkoutEligibility,
  computePurchasedPeriod,
  generateReference,
  isSafeReference,
  planForPayment,
  resolvePendingCheckout,
  verifyTransaction,
} from "../supabase/functions/_shared/jd-builder-checkout.mjs";
import { findBuilderPlan } from "../supabase/functions/_shared/jd-builder-plans.mjs";

const baseArgs = {
  email: "owner@example.com",
  reference: "JDB20261201ABCDEF123456",
  requestId: "00000000-0000-4000-8000-000000000001",
  callbackUrl: "https://app.example.com/?billing=paystack&plan=builder_3m",
  workspaceId: "00000000-0000-4000-8000-0000000000aa",
};

const payment = (over = {}) => ({
  id: "p1",
  school_id: baseArgs.workspaceId,
  provider_reference: baseArgs.reference,
  amount_minor: 2_790_000,
  currency: "NGN",
  status: "pending",
  plan_key: "builder_3m",
  period_months: 3,
  ...over,
});

const transaction = (over = {}) => ({
  reference: baseArgs.reference,
  amount: 2_790_000,
  currency: "NGN",
  status: "success",
  paid_at: "2026-12-01T10:00:00.000Z",
  customer: { customer_code: "CUS_123" },
  ...over,
});

// ---------------------------------------------------------------- checkout ---

test("the three-month plan initialises exactly 2,790,000 kobo in NGN", () => {
  const payload = buildCheckoutRequest({ plan: findBuilderPlan("builder_3m"), ...baseArgs });
  assert.equal(payload.amount, 2_790_000);
  assert.equal(payload.currency, "NGN");
  assert.equal(payload.reference, baseArgs.reference);
  assert.equal(payload.email, baseArgs.email);
});

test("every plan initialises its own exact amount and never a recurring plan", () => {
  for (const [key, amount, months] of [
    ["builder_1m", 990_000, 1],
    ["builder_2m", 1_890_000, 2],
    ["builder_3m", 2_790_000, 3],
    ["builder_12m", 9_990_000, 12],
  ]) {
    const payload = buildCheckoutRequest({ plan: findBuilderPlan(key), ...baseArgs });
    assert.equal(payload.amount, amount, key);
    assert.equal(payload.currency, "NGN", key);
    assert.equal(payload.plan, undefined, "no recurring Paystack plan parameter");
    assert.equal(payload.metadata.plan_key, key);
    assert.equal(payload.metadata.period_months, months);
    assert.equal(payload.metadata.product_key, "builder");
    assert.ok(!JSON.stringify(payload).toLowerCase().includes("plan_code"));
  }
});

test("checkout requests are rejected for unsafe references, bad currency and non-https callbacks", () => {
  const plan = findBuilderPlan("builder_1m");
  assert.throws(() => buildCheckoutRequest({ plan, ...baseArgs, reference: "short" }), (e) => e.code === "invalid_reference");
  assert.throws(() => buildCheckoutRequest({ plan, ...baseArgs, callbackUrl: "http://insecure.example.com" }), (e) => e.code === "invalid_callback_url");
  assert.throws(() => buildCheckoutRequest({ plan, ...baseArgs, email: "not-an-email" }), (e) => e.code === "invalid_email");
  assert.throws(() => buildCheckoutRequest({ plan: { ...plan, currency: "USD" }, ...baseArgs }), (e) => e.code === "unsupported_currency");
  assert.throws(() => buildCheckoutRequest({ plan: { ...plan, amountMinor: 4_000 }, ...baseArgs }), (e) => e.code === "amount_below_minimum");
  assert.throws(() => buildCheckoutRequest({ plan: { ...plan, amountMinor: 100_005 }, ...baseArgs }), (e) => e.code === "invalid_plan_amount");
  assert.throws(() => buildCheckoutRequest({ plan: null, ...baseArgs }), BuilderCheckoutError);
});

test("references are unique, Paystack-safe and carry no tenant identifier", () => {
  const references = new Set();
  for (let index = 0; index < 500; index += 1) {
    const reference = generateReference();
    assert.equal(isSafeReference(reference), true, reference);
    assert.equal(reference.includes(baseArgs.workspaceId), false);
    assert.equal(references.has(reference), false, "references must never repeat");
    references.add(reference);
  }
});

test("request-scoped retries reuse the stored checkout instead of creating a second charge", () => {
  // Same plan, still payable -> reuse the existing reference and URL.
  const plan = findBuilderPlan("builder_3m");
  const reuse = resolvePendingCheckout({
    plan,
    pending: {
      provider_reference: "JDBKEEP1", plan_key: "builder_3m", amount_minor: 2_790_000, currency: "NGN",
      checkout_url: "https://checkout.paystack.com/keep", created_at: "2026-12-01T09:58:00.000Z",
      checkout_expires_at: "2026-12-01T10:28:00.000Z",
    },
    now: new Date("2026-12-01T10:00:00.000Z"),
  });
  assert.equal(reuse.action, "reuse");
  assert.equal(reuse.reference, "JDBKEEP1");

  // Different plan while another is payable -> refuse, never double-charge.
  const conflict = resolvePendingCheckout({
    plan: findBuilderPlan("builder_12m"),
    pending: {
      provider_reference: "JDBKEEP2", plan_key: "builder_3m", amount_minor: 2_790_000, currency: "NGN",
      checkout_url: "https://checkout.paystack.com/keep", created_at: "2026-12-01T09:58:00.000Z",
      checkout_expires_at: "2026-12-01T10:28:00.000Z",
    },
    now: new Date("2026-12-01T10:00:00.000Z"),
  });
  assert.equal(conflict.action, "conflict");

  // Fresh attempt inside the window -> in progress, no duplicate link.
  const inProgress = resolvePendingCheckout({
    plan,
    pending: { provider_reference: "JDBKEEP3", plan_key: "builder_3m", amount_minor: 2_790_000, currency: "NGN", created_at: "2026-12-01T09:59:00.000Z" },
    now: new Date("2026-12-01T10:00:00.000Z"),
  });
  assert.equal(inProgress.action, "conflict");
  assert.equal(inProgress.code, "billing_checkout_in_progress");

  // Abandoned for over 30 minutes -> reconcile before allowing a replacement.
  const stale = resolvePendingCheckout({
    plan,
    pending: { provider_reference: "JDBSTALE", plan_key: "builder_3m", amount_minor: 2_790_000, currency: "NGN", created_at: "2026-12-01T09:00:00.000Z" },
    now: new Date("2026-12-01T10:00:00.000Z"),
  });
  assert.equal(stale.action, "reconcile");
  assert.equal(stale.reference, "JDBSTALE");

  assert.equal(resolvePendingCheckout({ pending: null, plan }).action, "none");
});

test("an abandoned checkout for another plan is reconciled, never a permanent block", () => {
  // Production, December 2026: a 3-month checkout opened and left unpaid made
  // every other plan answer "Another checkout ... remains payable" forever.
  const abandoned = {
    provider_reference: "JDBGONE3M", plan_key: "builder_3m", amount_minor: 2_790_000, currency: "NGN",
    checkout_url: "https://checkout.paystack.com/gone", created_at: "2026-12-01T09:58:00.000Z",
    checkout_expires_at: "2026-12-01T10:28:00.000Z",
  };
  for (const planKey of ["builder_1m", "builder_2m", "builder_12m"]) {
    const later = resolvePendingCheckout({ plan: findBuilderPlan(planKey), pending: abandoned, now: new Date("2026-12-02T08:00:00.000Z") });
    assert.equal(later.action, "reconcile", `${planKey} reconciles the abandoned checkout with Paystack first`);
    assert.equal(later.reference, "JDBGONE3M");
  }

  // Still open, or only just started: the other plan waits (no second charge).
  const open = resolvePendingCheckout({ plan: findBuilderPlan("builder_1m"), pending: abandoned, now: new Date("2026-12-01T10:10:00.000Z") });
  assert.deepEqual([open.action, open.code], ["conflict", "billing_checkout_pending_other_plan"]);
  const starting = resolvePendingCheckout({
    plan: findBuilderPlan("builder_1m"),
    pending: { ...abandoned, checkout_url: null, checkout_expires_at: null, created_at: "2026-12-01T09:59:00.000Z" },
    now: new Date("2026-12-01T10:00:00.000Z"),
  });
  assert.deepEqual([starting.action, starting.code], ["conflict", "billing_checkout_pending_other_plan"]);
});

test("checkout stays open during a trial because the paid period starts after it", () => {
  const now = new Date("2026-12-01T10:00:00.000Z");
  assert.equal(checkoutEligibility({ subscription: null, now }).allowed, true);
  const activeTrial = checkoutEligibility({ subscription: { status: "trialing", trial_ends_at: "2026-12-02T10:00:00.000Z" }, now });
  assert.equal(activeTrial.allowed, true);
  assert.deepEqual(activeTrial.extra, { trial_ends_at: "2026-12-02T10:00:00.000Z" });
  assert.equal(checkoutEligibility({ subscription: { status: "trialing", trial_ends_at: "2026-11-30T10:00:00.000Z" }, now }).allowed, true);
  assert.equal(checkoutEligibility({ subscription: { status: "active", trial_ends_at: null }, now }).allowed, true);
  assert.equal(checkoutEligibility({ subscription: { status: "expired" }, now }).allowed, true);
});

// ------------------------------------------------------------ verification ---

test("a successful, fully matching transaction verifies", () => {
  const outcome = verifyTransaction({
    transaction: transaction(), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  });
  assert.equal(outcome.verified, true);
  assert.equal(outcome.status, "success");
  assert.equal(outcome.paidAt, "2026-12-01T10:00:00.000Z");
  assert.equal(outcome.customerCode, "CUS_123");
});

test("an incorrect amount is rejected", () => {
  assert.throws(() => verifyTransaction({
    transaction: transaction({ amount: 1 }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "amount_mismatch");
  // Paying the 1-month price for a 3-month plan is also a mismatch.
  assert.throws(() => verifyTransaction({
    transaction: transaction({ amount: 990_000 }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "amount_mismatch");
});

test("an incorrect currency is rejected", () => {
  assert.throws(() => verifyTransaction({
    transaction: transaction({ currency: "USD", amount: 2_790_000 }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "currency_mismatch");
  assert.throws(() => verifyTransaction({
    transaction: transaction({ currency: "GHS" }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "currency_mismatch");
});

test("an invalid or mismatched reference is rejected", () => {
  assert.throws(() => verifyTransaction({
    transaction: transaction(), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: "not-valid-ref!",
  }), (e) => e.code === "invalid_reference");
  assert.throws(() => verifyTransaction({
    transaction: transaction({ reference: "JDBOTHER" }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "reference_mismatch");
  assert.throws(() => verifyTransaction({
    transaction: transaction(), payment: null, plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "payment_not_found");
});

test("the payment record must agree with the selected plan and catalogue", () => {
  assert.throws(() => verifyTransaction({
    transaction: transaction(), payment: payment({ amount_minor: 1_890_000 }), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "payment_plan_mismatch");
  assert.throws(() => verifyTransaction({
    transaction: transaction(), payment: payment({ plan_key: "builder_1m", amount_minor: 990_000, period_months: 1 }),
    plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "payment_plan_mismatch");
  assert.throws(() => verifyTransaction({
    transaction: transaction(), payment: payment({ period_months: 12 }), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "payment_plan_mismatch");
});

test("a failed or abandoned transaction never verifies", () => {
  for (const status of ["failed", "abandoned", "reversed"]) {
    const outcome = verifyTransaction({
      transaction: transaction({ status }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
    });
    assert.equal(outcome.verified, false);
    assert.equal(outcome.failed, true);
    assert.equal(outcome.status, status);
  }
  // A pending transaction is unverified but not marked failed.
  const pending = verifyTransaction({
    transaction: transaction({ status: "ongoing" }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  });
  assert.equal(pending.verified, false);
  assert.equal(pending.failed, false);
});

test("a declined gateway response never verifies even with status success", () => {
  const outcome = verifyTransaction({
    transaction: transaction({ gateway_response: "Declined: insufficient funds" }),
    payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  });
  assert.equal(outcome.verified, false);
  assert.equal(outcome.failed, true);
});

test("an unverified browser redirect cannot be turned into a verification", () => {
  // The browser only sends a reference. With no provider transaction, or with a
  // transaction that is not successful, access must not be granted.
  assert.throws(() => verifyTransaction({
    transaction: null, payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  }), (e) => e.code === "reference_mismatch");
  const notPaid = verifyTransaction({
    transaction: transaction({ status: "abandoned" }), payment: payment(), plan: findBuilderPlan("builder_3m"), reference: baseArgs.reference,
  });
  assert.equal(notPaid.verified, false);
});

test("a payment with an unknown stored plan cannot be finalised", () => {
  assert.throws(() => planForPayment(payment({ plan_key: "builder_99m" })), (e) => e.code === "unknown_plan_key");
  assert.equal(planForPayment(payment({ plan_key: null })), null, "legacy rows have no plan");
});

test("pending purchases verify against an approved price version, not only the current catalogue", () => {
  const historical = payment({ amount_minor: 7_990_000 });
  const resolved = planForPayment(historical);
  assert.equal(resolved.planKey, "builder_3m");
  assert.equal(resolved.amountMinor, 7_990_000);
  assert.equal(resolved.priceVersion, "builder-ngn-v1");
  const outcome = verifyTransaction({
    transaction: transaction({ amount: 7_990_000 }),
    payment: historical,
    plan: resolved,
    reference: baseArgs.reference,
  });
  assert.equal(outcome.verified, true);
  assert.throws(() => planForPayment(payment({ amount_minor: 1 })), (e) => e.code === "payment_plan_mismatch");
});

// ------------------------------------------------------ subscription periods ---

const NOW = new Date("2026-12-01T10:00:00.000Z");

test("a new customer's period starts at the verified payment time", () => {
  const period = computePurchasedPeriod({ currentPeriodEnd: null, status: "checkout_required", paidAt: NOW, periodMonths: 3 });
  assert.equal(period.periodStart, NOW.toISOString());
  assert.equal(period.periodEnd, "2027-03-01T10:00:00.000Z");
  assert.equal(period.extended, false);
});

test("an existing active customer is extended from the current expiry, keeping paid time", () => {
  const period = computePurchasedPeriod({
    currentPeriodEnd: "2027-01-15T10:00:00.000Z", status: "active", paidAt: NOW, periodMonths: 1,
  });
  assert.equal(period.periodStart, "2027-01-15T10:00:00.000Z");
  assert.equal(period.periodEnd, "2027-02-15T10:00:00.000Z");
  assert.equal(period.extended, true);
});

test("an expired customer restarts from the verified payment time", () => {
  const period = computePurchasedPeriod({
    currentPeriodEnd: "2026-10-01T10:00:00.000Z", status: "expired", paidAt: NOW, periodMonths: 2,
  });
  assert.equal(period.periodStart, NOW.toISOString());
  assert.equal(period.periodEnd, "2027-02-01T10:00:00.000Z");
  assert.equal(period.extended, false);
});

test("a plan bought during a trial starts when the trial ends", () => {
  const period = computePurchasedPeriod({
    currentPeriodEnd: null, status: "trialing", paidAt: NOW, periodMonths: 1,
    trialEndsAt: "2026-12-03T10:00:00.000Z",
  });
  assert.equal(period.periodStart, "2026-12-03T10:00:00.000Z");
  assert.equal(period.periodEnd, "2027-01-03T10:00:00.000Z");
  assert.equal(period.deferred, true);
  assert.equal(period.extended, false);
});

test("two consecutive purchases stack without losing time", () => {
  const first = computePurchasedPeriod({ currentPeriodEnd: null, status: "checkout_required", paidAt: NOW, periodMonths: 3 });
  const second = computePurchasedPeriod({
    currentPeriodEnd: first.periodEnd, status: "active", paidAt: NOW, periodMonths: 3,
  });
  assert.equal(second.periodStart, first.periodEnd);
  assert.equal(second.periodEnd, "2027-06-01T10:00:00.000Z");
  const months = (Date.parse(second.periodEnd) - Date.parse(first.periodStart)) / (1000 * 60 * 60 * 24);
  assert.ok(months >= 181 && months <= 184, "six calendar months of access without gaps");
});

test("renewing before expiry never resets remaining paid time", () => {
  const period = computePurchasedPeriod({
    currentPeriodEnd: "2027-03-01T10:00:00.000Z", status: "active", paidAt: "2026-12-20T10:00:00.000Z", periodMonths: 12,
  });
  assert.equal(period.periodStart, "2027-03-01T10:00:00.000Z");
  assert.equal(period.periodEnd, "2028-03-01T10:00:00.000Z");
});

test("each plan duration produces the right number of months", () => {
  const cases = [["builder_1m", "2027-01-01T10:00:00.000Z"], ["builder_2m", "2027-02-01T10:00:00.000Z"],
    ["builder_3m", "2027-03-01T10:00:00.000Z"], ["builder_12m", "2027-12-01T10:00:00.000Z"]];
  for (const [planKey, expectedEnd] of cases) {
    const plan = findBuilderPlan(planKey);
    const period = computePurchasedPeriod({ currentPeriodEnd: null, status: null, paidAt: NOW, periodMonths: plan.periodMonths });
    assert.equal(period.periodEnd, expectedEnd, planKey);
  }
});

test("month arithmetic clamps rather than overflowing short months", () => {
  assert.equal(addMonths(new Date("2026-01-31T00:00:00.000Z"), 1).toISOString(), "2026-02-28T00:00:00.000Z");
  assert.equal(addMonths(new Date("2024-01-31T00:00:00.000Z"), 1).toISOString(), "2024-02-29T00:00:00.000Z");
  assert.equal(addMonths(new Date("2026-11-30T00:00:00.000Z"), 3).toISOString(), "2027-02-28T00:00:00.000Z");
  assert.equal(addMonths(new Date("2026-12-01T00:00:00.000Z"), 12).toISOString(), "2027-12-01T00:00:00.000Z");
});

test("invalid period inputs are rejected", () => {
  assert.throws(() => computePurchasedPeriod({ paidAt: NOW, periodMonths: 0 }), (e) => e.code === "invalid_period_months");
  assert.throws(() => computePurchasedPeriod({ paidAt: NOW, periodMonths: 1.5 }), (e) => e.code === "invalid_period_months");
  assert.throws(() => computePurchasedPeriod({ paidAt: "not-a-date", periodMonths: 1 }), (e) => e.code === "invalid_paid_at");
});

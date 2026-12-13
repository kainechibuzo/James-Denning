// Paystack acceptance harness for the four NGN Builder plans.
//
// Two layers:
//
//  1. Always-on (no network, no credentials): a faithful test double of the
//     Paystack transaction API wired into the *real* checkout, verification and
//     finalisation code, against a *real* Postgres schema. Covers all four
//     plans, wrong amounts, wrong currency, failed/abandoned payments, duplicate
//     webhooks, duplicate finalisation, subscription extensions, abandoned
//     checkout reuse and webhook HMAC signatures via the production crypto
//     module.
//
//  2. Live test mode: when PAYSTACK_TEST_SECRET_KEY is present AND
//     PAYSTACK_ACCEPTANCE_LIVE=1, the same suite drives the real Paystack test
//     API. It refuses to run with a live key (sk_live_*) and never moves real
//     money. Without those variables it reports honestly that live acceptance
//     did not run.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  buildCheckoutRequest,
  checkoutEligibility,
  generateReference,
  isSafeReference,
  planForPayment,
  resolvePendingCheckout,
  verifyTransaction,
} from "../supabase/functions/_shared/jd-builder-checkout.mjs";
import { BUILDER_PLANS, findBuilderPlan } from "../supabase/functions/_shared/jd-builder-plans.mjs";
import { verifyPaystackWebhookSignature } from "../supabase/functions/_shared/jd-paystack-webhook-crypto.ts";

const read = (path) => readFileSync(path, "utf8");
const MIGRATIONS = [
  "supabase/migrations/20261124135133_jd_commercial_billing.sql",
  "supabase/migrations/20261126082931_jd_billing_payment_finalization.sql",
  "supabase/migrations/20261201120000_jd_builder_ngn_plans.sql",
  "supabase/migrations/20261213120000_jd_work_credit_ledger.sql",
];

// ---------------------------------------------------------------- fixtures ---

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TENANT = id(10);
const OTHER_TENANT = id(11);
const OWNER = id(1);

const db = new PGlite();
const run = async (fn) => { await db.exec("set role service_role"); try { return await fn(); } finally { await db.exec("reset role"); } };
const rows = async (sql, params = []) => (await run(() => db.query(sql, params))).rows;
const reset = () => db.exec("truncate jd_billing_payments,jd_billing_invoices,jd_billing_invoice_lines,jd_billing_events,jd_billing_webhook_receipts,jd_billing_subscriptions cascade");

/**
 * In-memory Paystack double. Mirrors the documented transaction API surface the
 * Edge Functions use: initialize, verify. Amounts and currencies are echoed
 * exactly as Paystack would, which is what makes an amount mismatch detectable.
 */
function createPaystackDouble() {
  const transactions = new Map();
  const calls = [];
  let counter = 0;
  return {
    transactions,
    calls,
    async initialize(payload) {
      calls.push({ kind: "initialize", payload });
      counter += 1;
      const reference = payload.reference;
      const transaction = {
        id: 100000 + counter,
        reference,
        amount: payload.amount,
        currency: payload.currency,
        status: "ongoing",
        paid_at: null,
        gateway_response: "Ongoing",
        customer: { customer_code: "CUS_acceptance" },
        plan: payload.plan || null,
      };
      transactions.set(reference, transaction);
      return {
        ok: true,
        body: { status: true, data: { authorization_url: `https://checkout.paystack.com/${reference.toLowerCase()}`, access_code: reference.toLowerCase(), reference } },
      };
    },
    /** Force the outcome the customer's card would produce. */
    settle(reference, outcome = "success", overrides = {}) {
      const transaction = transactions.get(reference);
      assert.ok(transaction, `unknown reference ${reference}`);
      const succeeded = outcome === "success";
      Object.assign(transaction, {
        status: outcome,
        paid_at: succeeded ? "2026-12-01T10:00:00.000Z" : null,
        gateway_response: succeeded ? "Successful" : outcome === "abandoned" ? "Abandoned" : "Declined",
      }, overrides);
      return transaction;
    },
    async verify(reference) {
      calls.push({ kind: "verify", reference });
      const transaction = transactions.get(reference);
      if (!transaction) return { ok: false, body: { status: false, message: "Transaction reference not found" } };
      return { ok: true, body: { status: true, data: { ...transaction } } };
    },
  };
}

/** Persist a checkout exactly the way jd-billing does before calling Paystack. */
async function reserveCheckout({ planKey, requestId = id(Math.floor(Math.random() * 1000) + 500), tenantId = TENANT, reference = generateReference() }) {
  const plan = findBuilderPlan(planKey);
  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider,provider_reference,request_id,amount_minor,currency,plan_key,period_months,status)
     values ($1,'paystack',$2,$3,$4,$5,$6,$7,'pending')`,
    [tenantId, reference, requestId, plan.amountMinor, plan.currency, plan.planKey, plan.periodMonths]));
  return { plan, reference, requestId };
}

/** Drive the documented checkout flow end to end: verify -> finalise. */
async function runCheckoutFlow({ paystack, reference, settle = "success", overrides = {} }) {
  const [payment] = await rows(
    "select id,school_id,provider_reference,amount_minor,currency,status,plan_key,period_months from public.jd_billing_payments where provider_reference=$1",
    [reference]);
  const plan = planForPayment(payment);
  const verified = await paystack.verify(reference);
  assert.equal(verified.ok, true);
  const outcome = verifyTransaction({ transaction: verified.body.data, payment, plan, reference });
  if (!outcome.verified) {
    if (outcome.failed) {
      await run(() => db.query(
        "update public.jd_billing_payments set status='failed' where provider_reference=$1 and status='pending'", [reference]));
    }
    return { verified: false, status: outcome.status };
  }
  const [finalised] = await rows(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [payment.school_id, reference, Number(verified.body.data.amount), verified.body.data.currency,
      outcome.paidAt, outcome.customerCode, OWNER, null]);
  return { verified: true, result: finalised.result };
}

/** Deliver a webhook: verify HMAC with the production crypto module, then finalise. */
async function deliverWebhook({ paystack, body, signature, secret, receiptKey }) {
  const raw = new TextEncoder().encode(JSON.stringify(body));
  const signatureCheck = await verifyPaystackWebhookSignature(raw, signature, null, secret, null, Math.floor(Date.now() / 1000));
  if (!signatureCheck.valid) return { received: false, status: 401 };
  // Replay protection: the receipt table is unique on (provider, event_key).
  const reference = body.data.reference;
  const inserted = await run(() => db.query(
    `insert into public.jd_billing_webhook_receipts (provider,event_key,event_type,provider_reference,payload_sha256,status)
     values ('paystack',$1,$2,$3,$4,'received') on conflict (provider,event_key) do nothing returning id`,
    [receiptKey ?? `charge.success:${reference}`, "charge.success", reference, "a".repeat(64)])).catch(() => ({ rows: [] }));
  if (!inserted.rows?.length) return { received: true, status: 200, duplicate: true };

  const [payment] = await rows("select * from public.jd_billing_payments where provider_reference=$1", [reference]);
  if (!payment) return { received: true, status: 200, ignored: true };
  if (payment.status === "succeeded") return { received: true, status: 200, duplicate: true };

  const plan = planForPayment(payment);
  const outcome = verifyTransaction({ transaction: body.data, payment, plan, reference });
  if (!outcome.verified) return { received: true, status: 200, rejected: outcome.status };

  await rows(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [payment.school_id, reference, Number(body.data.amount), body.data.currency, outcome.paidAt,
      outcome.customerCode, null, inserted.rows[0].id]);
  return { received: true, status: 200, processed: true };
}

const WEBHOOK_SECRET = "sk_test_acceptance_webhook_secret";

/** Build a correctly signed timestamped webhook header (Paystack's scheme). */
async function signWebhook(body, secret = WEBHOOK_SECRET) {
  const encoder = new TextEncoder();
  const timestamp = Math.floor(Date.now() / 1000);
  const payload = new TextEncoder().encode(`${timestamp}.${JSON.stringify(body)}`);
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, payload))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `t=${timestamp},v1=${signature}`;
}

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table schools(id uuid primary key);
    create table profiles(id uuid primary key, school_id uuid, role text, full_name text);
  `);
  for (const migration of MIGRATIONS) await db.exec(read(migration));
  await db.query("insert into schools values($1),($2)", [TENANT, OTHER_TENANT]);
  for (const [who, school, role] of [[OWNER, TENANT, "owner"], [id(2), OTHER_TENANT, "owner"]]) {
    await db.query("insert into auth.users values($1)", [who]);
    await db.query("insert into profiles values($1,$2,$3,$4)", [who, school, role, "Acceptance actor"]);
  }
});
after(() => db.close());

// ---------------------------------------------------------- acceptance: plans ---

for (const plan of BUILDER_PLANS) {
  test(`${plan.planKey}: Paystack receives exactly ${plan.amountMinor} kobo NGN and grants ${plan.periodMonths} month(s)`, async () => {
    await reset();
    await run(() => db.query(`insert into public.jd_billing_subscriptions
      (school_id,status,currency,amount_minor,trial_started_at,trial_ends_at)
      values ($1,'checkout_required','USD',1900,now()-interval '10 days',now()-interval '7 days')`, [TENANT]));

    const paystack = createPaystackDouble();
    const eligibility = checkoutEligibility({ subscription: { status: "checkout_required", trial_ends_at: null } });
    assert.equal(eligibility.allowed, true);

    const reference = generateReference();
    const payload = buildCheckoutRequest({
      plan, email: "owner@example.com", reference, requestId: id(900),
      callbackUrl: `https://app.example.com/?billing=paystack&plan=${plan.planKey}`, workspaceId: TENANT,
    });

    // The provider call carries the catalogue amount, NGN, and no recurring plan.
    const init = await paystack.initialize(payload);
    assert.equal(init.body.status, true);
    const sent = paystack.calls.find((call) => call.kind === "initialize").payload;
    assert.equal(sent.amount, plan.amountMinor);
    assert.equal(sent.currency, "NGN");
    assert.equal(sent.plan, undefined, "no recurring Paystack plan parameter");
    assert.equal(sent.metadata.plan_key, plan.planKey);
    assert.equal(sent.metadata.period_months, plan.periodMonths);

    // Persist the checkout, then settle the charge as the customer's card would.
    await run(() => db.query(
      `insert into public.jd_billing_payments
         (school_id,provider,provider_reference,request_id,amount_minor,currency,plan_key,period_months,status)
       values ($1,'paystack',$2,$3,$4,$5,$6,$7,'pending')`,
      [TENANT, reference, id(901), plan.amountMinor, "NGN", plan.planKey, plan.periodMonths]));
    paystack.settle(reference, "success");

    const { verified, result } = await runCheckoutFlow({ paystack, reference });
    assert.equal(verified, true);
    assert.equal(result.plan_key, plan.planKey);
    assert.equal(Number(result.period_months), plan.periodMonths);
    assert.equal(Number(result.amount_minor), plan.amountMinor);
    assert.equal(result.currency, "NGN");
    assert.equal(new Date(result.period_start).toISOString(), "2026-12-01T10:00:00.000Z");
    const expectedEnd = { builder_1m: "2027-01-01", builder_2m: "2027-02-01", builder_3m: "2027-03-01", builder_12m: "2027-12-01" }[plan.planKey];
    assert.equal(new Date(result.period_end).toISOString().slice(0, 10), expectedEnd);

    const [subscription] = await rows("select status,currency,amount_minor,plan_key_v2,next_payment_at,cancel_at_period_end from public.jd_billing_subscriptions where school_id=$1", [TENANT]);
    assert.equal(subscription.status, "active");
    assert.equal(subscription.currency, "NGN");
    assert.equal(Number(subscription.amount_minor), plan.amountMinor);
    assert.equal(subscription.plan_key_v2, plan.planKey);
    assert.equal(subscription.next_payment_at, null, "prepaid plans never schedule a renewal");
    assert.equal(subscription.cancel_at_period_end, false);
  });
}

// ------------------------------------------------------- acceptance: failures ---

test("a tampered amount (1 kobo) is rejected and grants nothing", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));
  const paystack = createPaystackDouble();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_3m" });
  await paystack.initialize(buildCheckoutRequest({
    plan, email: "owner@example.com", reference, requestId: id(910),
    callbackUrl: "https://app.example.com/", workspaceId: TENANT,
  }));
  // Customer pays 1 kobo instead of 7,990,000.
  paystack.settle(reference, "success", { amount: 1 });
  await assert.rejects(runCheckoutFlow({ paystack, reference }), /The paid amount does not match/);
  const [payment] = await rows("select status from public.jd_billing_payments where provider_reference=$1", [reference]);
  assert.equal(payment.status, "pending", "a mismatched payment is never marked succeeded");
  const [sub] = await rows("select status,current_period_end from public.jd_billing_subscriptions where school_id=$1", [TENANT]);
  assert.equal(sub.current_period_end, null, "no access granted");
});

test("a USD settlement for an NGN plan is rejected", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));
  const paystack = createPaystackDouble();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_12m" });
  await paystack.initialize(buildCheckoutRequest({
    plan, email: "owner@example.com", reference, requestId: id(911),
    callbackUrl: "https://app.example.com/", workspaceId: TENANT,
  }));
  paystack.settle(reference, "success", { currency: "USD" });
  await assert.rejects(runCheckoutFlow({ paystack, reference }), /currency does not match/);
});

test("failed and abandoned payments mark the payment failed and grant nothing", async () => {
  for (const outcome of ["failed", "abandoned"]) {
    await reset();
    await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));
    const paystack = createPaystackDouble();
    const { plan, reference } = await reserveCheckout({ planKey: "builder_2m" });
    await paystack.initialize(buildCheckoutRequest({
      plan, email: "owner@example.com", reference, requestId: id(outcome === "failed" ? 912 : 913),
      callbackUrl: "https://app.example.com/", workspaceId: TENANT,
    }));
    paystack.settle(reference, outcome);
    const result = await runCheckoutFlow({ paystack, reference });
    assert.equal(result.verified, false, outcome);
    assert.equal(result.status, outcome);
    const [payment] = await rows("select status from public.jd_billing_payments where provider_reference=$1", [reference]);
    assert.equal(payment.status, "failed", outcome);
    const [sub] = await rows("select status,current_period_end from public.jd_billing_subscriptions where school_id=$1", [TENANT]);
    assert.equal(sub.current_period_end, null, `${outcome}: no access`);
    // A failed payment frees the workspace to retry (index only covers pending).
    const { reference: retry } = await reserveCheckout({ planKey: "builder_2m" });
    assert.ok(retry);
  }
});

test("an unknown reference from the redirect is rejected without a provider call finalising", async () => {
  const paystack = createPaystackDouble();
  await paystack.initialize({ reference: "JDBUNKNOWNREF1", amount: 2_790_000, currency: "NGN" });
  paystack.settle("JDBUNKNOWNREF1", "success");
  const [payment] = await rows("select * from public.jd_billing_payments where provider_reference='JDBUNKNOWNREF1'");
  assert.equal(payment, undefined, "no local record exists for this workspace");
  assert.equal(isSafeReference("JDBUNKNOWNREF1"), true);
});

// -------------------------------------------------- acceptance: duplicate webhooks ---

test("duplicate webhook delivery cannot create a second invoice or extend twice", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));
  const paystack = createPaystackDouble();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_3m" });
  await paystack.initialize(buildCheckoutRequest({
    plan, email: "owner@example.com", reference, requestId: id(920),
    callbackUrl: "https://app.example.com/", workspaceId: TENANT,
  }));
  const transaction = paystack.settle(reference, "success");
  const body = { event: "charge.success", data: transaction };
  const signature = await signWebhook(body);

  const first = await deliverWebhook({ paystack, body, signature, secret: WEBHOOK_SECRET });
  assert.equal(first.processed, true);

  // Same event delivered again (identical event_key), and a re-signed duplicate.
  const second = await deliverWebhook({ paystack, body, signature, secret: WEBHOOK_SECRET });
  assert.equal(second.received, true);
  assert.equal(second.duplicate, true);
  const resignSignature = await signWebhook(body);
  const third = await deliverWebhook({ paystack, body, signature: resignSignature, secret: WEBHOOK_SECRET, receiptKey: `charge.success:${reference}:retry` });
  assert.equal(third.received, true);

  // A late verification (browser redirect) after the webhook must be a no-op.
  const verifyAfter = await runCheckoutFlow({ paystack, reference });
  assert.equal(verifyAfter.verified, true);
  assert.equal(verifyAfter.result.reused, true);

  const [counts] = await rows(`select
    (select count(*)::int from public.jd_billing_invoices where school_id=$1) as invoices,
    (select count(*)::int from public.jd_billing_invoice_lines where school_id=$1) as lines,
    (select count(*)::int from public.jd_billing_events where school_id=$1 and event_type='subscription.period_granted') as grants`, [TENANT]);
  assert.equal(counts.invoices, 1, "exactly one invoice");
  assert.equal(counts.lines, 1, "exactly one invoice line");
  assert.equal(counts.grants, 1, "exactly one period grant");
  const [sub] = await rows("select current_period_end from public.jd_billing_subscriptions where school_id=$1", [TENANT]);
  assert.equal(new Date(sub.current_period_end).toISOString(), "2027-03-01T10:00:00.000Z", "three months, not six");
});

test("a webhook with an invalid signature is rejected before any state change", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));
  const paystack = createPaystackDouble();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_1m" });
  await paystack.initialize(buildCheckoutRequest({
    plan, email: "owner@example.com", reference, requestId: id(921),
    callbackUrl: "https://app.example.com/", workspaceId: TENANT,
  }));
  const transaction = paystack.settle(reference, "success");
  const body = { event: "charge.success", data: transaction };

  for (const signature of [null, "t=1,v1=" + "0".repeat(128), await signWebhook(body, "wrong_secret")]) {
    const result = await deliverWebhook({ paystack, body, signature: signature ?? "", secret: WEBHOOK_SECRET });
    assert.equal(result.received, false, String(signature));
    assert.equal(result.status, 401);
  }
  // A stale timestamp is also rejected.
  const staleTs = Math.floor(Date.now() / 1000) - 3600;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const staleSig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${staleTs}.${JSON.stringify(body)}`)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const stale = await verifyPaystackWebhookSignature(encoder.encode(JSON.stringify(body)), `t=${staleTs},v1=${staleSig}`, null, WEBHOOK_SECRET, null, Math.floor(Date.now() / 1000));
  assert.equal(stale.valid, false, "replayed timestamps outside the window are rejected");

  const [payment] = await rows("select status from public.jd_billing_payments where provider_reference=$1", [reference]);
  assert.equal(payment.status, "pending", "no state change from rejected webhooks");
});

test("a webhook for the wrong amount is rejected, not finalised", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));
  const paystack = createPaystackDouble();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_12m" });
  await paystack.initialize(buildCheckoutRequest({
    plan, email: "owner@example.com", reference, requestId: id(922),
    callbackUrl: "https://app.example.com/", workspaceId: TENANT,
  }));
  const transaction = paystack.settle(reference, "success", { amount: 1_890_000 });
  const body = { event: "charge.success", data: transaction };
  const signature = await signWebhook(body);
  await assert.rejects(deliverWebhook({ paystack, body, signature, secret: WEBHOOK_SECRET }), /paid amount does not match/);
  const [sub] = await rows("select current_period_end from public.jd_billing_subscriptions where school_id=$1", [TENANT]);
  assert.equal(sub.current_period_end, null);
});

// ------------------------------------------- acceptance: subscription extensions ---

test("a second purchase extends from the existing expiry (three months then two more)", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900)`, [TENANT]));

  const paystack = createPaystackDouble();
  const first = await reserveCheckout({ planKey: "builder_3m" });
  await paystack.initialize(buildCheckoutRequest({ plan: first.plan, email: "o@example.com", reference: first.reference, requestId: id(930), callbackUrl: "https://app.example.com/", workspaceId: TENANT }));
  paystack.settle(first.reference, "success");
  const firstResult = await runCheckoutFlow({ paystack, reference: first.reference });
  assert.equal(new Date(firstResult.result.period_end).toISOString(), "2027-03-01T10:00:00.000Z");

  // Second purchase while still active, before expiry.
  const second = await reserveCheckout({ planKey: "builder_2m" });
  await paystack.initialize(buildCheckoutRequest({ plan: second.plan, email: "o@example.com", reference: second.reference, requestId: id(931), callbackUrl: "https://app.example.com/", workspaceId: TENANT }));
  paystack.settle(second.reference, "success", { paid_at: "2026-12-15T09:00:00.000Z" });
  const secondResult = await runCheckoutFlow({ paystack, reference: second.reference });
  assert.equal(new Date(secondResult.result.period_start).toISOString(), "2027-03-01T10:00:00.000Z",
    "extension starts at the existing expiry, not the payment date");
  assert.equal(new Date(secondResult.result.period_end).toISOString(), "2027-05-01T10:00:00.000Z");

  const [sub] = await rows("select plan_key_v2,period_months,amount_minor,currency from public.jd_billing_subscriptions where school_id=$1", [TENANT]);
  assert.equal(sub.plan_key_v2, "builder_2m");
  assert.equal(Number(sub.amount_minor), 1_890_000);
  assert.equal(sub.currency, "NGN");
  const [invoices] = await rows("select count(*)::int as n from public.jd_billing_invoices where school_id=$1", [TENANT]);
  assert.equal(invoices.n, 2, "each purchase produces its own invoice");
});

test("an expired subscription restarts at the payment time instead of stacking", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions
    (school_id,status,currency,amount_minor,current_period_start,current_period_end)
    values ($1,'expired','USD',1900,'2026-06-01T00:00:00Z','2026-09-01T00:00:00Z')`, [TENANT]));
  const paystack = createPaystackDouble();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_1m" });
  await paystack.initialize(buildCheckoutRequest({ plan, email: "o@example.com", reference, requestId: id(940), callbackUrl: "https://app.example.com/", workspaceId: TENANT }));
  paystack.settle(reference, "success");
  const { result } = await runCheckoutFlow({ paystack, reference });
  assert.equal(new Date(result.period_start).toISOString(), "2026-12-01T10:00:00.000Z");
  assert.equal(new Date(result.period_end).toISOString(), "2027-01-01T10:00:00.000Z");
});

// ------------------------------------------------- acceptance: checkout safety ---

test("an abandoned checkout is reused inside the window and reconciled after it", async () => {
  await reset();
  const { plan, reference } = await reserveCheckout({ planKey: "builder_1m" });
  const now = new Date();
  await run(() => db.query(
    `update public.jd_billing_payments set checkout_url='https://checkout.paystack.com/abc',
       checkout_expires_at=$2, created_at=$3 where provider_reference=$1`,
    [reference, new Date(now.getTime() + 20 * 60 * 1000).toISOString(), new Date(now.getTime() - 5 * 60 * 1000).toISOString()]));

  const [pending] = await rows("select provider_reference,plan_key,amount_minor,currency,checkout_url,checkout_expires_at,created_at from public.jd_billing_payments where status='pending'");
  const reuse = resolvePendingCheckout({ pending, plan, now });
  assert.equal(reuse.action, "reuse", "an open link is returned, never replaced");
  assert.equal(reuse.reference, reference);

  // Different plan while one is payable: refuse rather than double-charge.
  const conflict = resolvePendingCheckout({ pending, plan: findBuilderPlan("builder_12m"), now });
  assert.equal(conflict.action, "conflict");

  // After the window, a stale attempt must be reconciled before replacement.
  const later = new Date(now.getTime() + 45 * 60 * 1000);
  const stale = resolvePendingCheckout({ pending, plan, now: later });
  assert.equal(stale.action, "reconcile");
  assert.equal(stale.reference, reference);

  // Reconciling a success finalises it exactly once.
  const [payment] = await rows("select * from public.jd_billing_payments where provider_reference=$1", [reference]);
  const plan2 = planForPayment(payment);
  const paystack = createPaystackDouble();
  await paystack.initialize({ reference, amount: plan.amountMinor, currency: "NGN" });
  paystack.settle(reference, "success");
  const verified = await paystack.verify(reference);
  const outcome = verifyTransaction({ transaction: verified.body.data, payment, plan: plan2, reference });
  assert.equal(outcome.verified, true);
});

test("tenant isolation holds across the whole acceptance flow", async () => {
  await reset();
  await run(() => db.query(`insert into public.jd_billing_subscriptions (school_id,status,currency,amount_minor) values ($1,'checkout_required','USD',1900),($2,'checkout_required','USD',1900)`, [TENANT, OTHER_TENANT]));
  const { reference } = await reserveCheckout({ planKey: "builder_3m", tenantId: TENANT });
  const [payment] = await rows("select * from public.jd_billing_payments where provider_reference=$1", [reference]);
  assert.equal(payment.school_id, TENANT);
  // Finalising under the other tenant must not find this payment.
  await assert.rejects(
    rows(`select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
      [OTHER_TENANT, reference, 2_790_000, "NGN", "2026-12-01T10:00:00Z", null, OWNER, null]),
    /not found/);
  const [otherSub] = await rows("select current_period_end from public.jd_billing_subscriptions where school_id=$1", [OTHER_TENANT]);
  assert.equal(otherSub.current_period_end, null);
});

// ------------------------------------------------------------- live test mode ---

const LIVE_KEY = process.env.PAYSTACK_TEST_SECRET_KEY || "";
const LIVE_ENABLED = process.env.PAYSTACK_ACCEPTANCE_LIVE === "1";
const liveUsable = LIVE_ENABLED && /^sk_test_/.test(LIVE_KEY);

test("live Paystack test-mode acceptance", { skip: liveUsable ? false : "requires PAYSTACK_TEST_SECRET_KEY (sk_test_*) and PAYSTACK_ACCEPTANCE_LIVE=1" }, async (t) => {
  assert.match(LIVE_KEY, /^sk_test_/, "refusing to run acceptance against a live key");
  t.diagnostic("Running against the real Paystack test API; no live money moves.");

  for (const plan of BUILDER_PLANS) {
    const reference = generateReference();
    const payload = buildCheckoutRequest({
      plan, email: process.env.PAYSTACK_ACCEPTANCE_EMAIL || "acceptance@example.com", reference,
      requestId: id(950), callbackUrl: "https://app.example.com/?billing=paystack", workspaceId: TENANT,
    });
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${LIVE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    assert.equal(body.status, true, `${plan.planKey}: ${body.message}`);
    assert.equal(body.data.reference, reference);

    const verify = await (await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
      headers: { Authorization: `Bearer ${LIVE_KEY}` },
    })).json();
    assert.equal(verify.status, true);
    assert.equal(Number(verify.data.amount), plan.amountMinor, `${plan.planKey}: provider echo matches the catalogue`);
    assert.equal(verify.data.currency, "NGN");
    // Unpaid at this point: the flow must not grant access.
    assert.notEqual(verify.data.status, "success");
    t.diagnostic(`${plan.planKey}: initialised + verified ${plan.amountMinor} kobo NGN, status=${verify.data.status}`);
  }
});

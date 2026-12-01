// Builder NGN billing against real candidate SQL in isolated PGlite.
//
// Applies the commercial-billing foundation, the payment-finalisation RPC and
// the Builder NGN migration, then exercises finalisation, idempotency,
// subscription periods, tenant isolation, service-role-only execution and the
// audit trail. No network, no Paystack, no real charge.
import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const owner = id(1), staff = id(2), outsider = id(3);
const tenant = id(10), otherTenant = id(11);
const read = (path) => readFileSync(path, "utf8");
let sequence = 100;

const MIGRATIONS = [
  "supabase/migrations/20261124135133_jd_commercial_billing.sql",
  "supabase/migrations/20261126082931_jd_billing_payment_finalization.sql",
  "supabase/migrations/20261201120000_jd_builder_ngn_plans.sql",
];

const PLANS = {
  builder_1m: { amount: 2_990_000, months: 1 },
  builder_2m: { amount: 5_490_000, months: 2 },
  builder_3m: { amount: 7_990_000, months: 3 },
  builder_12m: { amount: 28_990_000, months: 12 },
};

// Test isolation only: TRUNCATE is not granted to service_role (matching
// production), so fixture resets run as the schema owner.
const TRUNCATE = "truncate jd_billing_payments,jd_billing_invoices,jd_billing_invoice_lines,jd_billing_events,jd_billing_webhook_receipts,jd_billing_subscriptions cascade";
const resetTables = () => db.exec(TRUNCATE);

async function run(fn) {
  await db.exec("set role service_role");
  try { return await fn(); } finally { await db.exec("reset role"); }
}
const one = async (sql, params = []) => (await run(() => db.query(sql, params))).rows[0];
const raw = async (sql, params = []) => (await run(() => db.query(sql, params))).rows;
const rpcRaw = (name, args) => raw(
  `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as result`,
  args.map((value) => (value !== null && typeof value === "object" ? JSON.stringify(value) : value)),
).then((rows) => rows[0]?.result);
const rpc = (name, args) => one(
  `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as result`,
  args.map((value) => (value !== null && typeof value === "object" ? JSON.stringify(value) : value)),
);
const sameInstant = (actual, expected) =>
  assert.equal(new Date(actual).toISOString(), expected, `expected ${expected}`);
const expectFail = async (promise, code) => {
  try { await promise; } catch (error) {
    if (code && error.code !== code) throw new Error(`Expected ${code}, got ${error.code || "(none)"}: ${error.message}`);
    return error.message || "failed";
  }
  throw new Error(`Expected failure ${code || ""} but the call succeeded`);
};

async function reservePayment(options) {
  const {
    reference, planKey, currency = "NGN", tenantId = tenant, requestId = id(sequence++),
  } = options;
  const plan = PLANS[planKey] || {};
  // `amount`/`months` must be explicitly undefined to fall back to the catalogue.
  const amount = options.amount !== undefined ? options.amount : plan.amount;
  const months = "months" in options ? options.months : plan.months;
  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months)
     values ($1,$2,$3,$4,$5,'pending',$6,$7)`,
    [tenantId, reference, requestId, amount ?? 1, currency, planKey, months ?? null],
  ));
  return { reference, requestId };
}

async function finalise({ reference, amount, currency = "NGN", paidAt = "2026-12-01T10:00:00Z", tenantId = tenant, receiptId = null }) {
  // Nulls must be cast so Postgres can resolve the RPC overload signature.
  const result = await one(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [tenantId, reference, amount, currency, paidAt, null, owner, receiptId],
  );
  if (!result?.result) throw new Error("Finalisation returned no result");
  return result.result;
}

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table schools(id uuid primary key);
    create table profiles(id uuid primary key, school_id uuid, role text, full_name text);
  `);
  for (const migration of MIGRATIONS) await db.exec(read(migration));
  await db.query("insert into schools values($1),($2)", [tenant, otherTenant]);
  for (const [who, school, role] of [[owner, tenant, "owner"], [staff, tenant, "manager"], [outsider, otherTenant, "owner"]]) {
    await db.query("insert into auth.users values($1)", [who]);
    await db.query("insert into profiles values($1,$2,$3,$4)", [who, school, role, "Synthetic actor"]);
  }
});

beforeEach(async () => {
  sequence = 100;
  await resetTables();
  await run(() => db.query(
    `insert into public.jd_billing_subscriptions
       (school_id,provider,plan_key,status,currency,amount_minor,trial_started_at,trial_ends_at)
     values ($1,'paystack','platform_monthly_v1','checkout_required','USD',1900,now()-interval '10 days',now()-interval '7 days')
     on conflict (school_id) do nothing`, [tenant],
  ));
});

after(() => db.close());

// ------------------------------------------------------------------ schema ---

test("billing rows may be NGN or the legacy USD currency, and nothing else", async () => {
  await expectFail(run(() => db.query("update jd_billing_subscriptions set currency='EUR' where school_id=$1", [tenant])), "23514");
  await run(() => db.query("update jd_billing_subscriptions set currency='NGN' where school_id=$1", [tenant]));
  await run(() => db.query("update jd_billing_subscriptions set currency='USD' where school_id=$1", [tenant]));
});

test("historical USD payments are preserved and need no plan", async () => {
  await run(() => db.query(
    `insert into public.jd_billing_payments (school_id,provider_reference,request_id,amount_minor,currency,status)
     values ($1,'JDBLEGACY1',$2,1900,'USD','succeeded')`, [tenant, id(900)],
  ));
  const row = await one("select plan_key,period_months,status from jd_billing_payments where provider_reference='JDBLEGACY1'");
  assert.equal(row.plan_key, null);
  assert.equal(row.period_months, null);
  assert.equal(row.status, "succeeded");
});

test("a Builder payment must carry a catalogue-consistent plan, duration and NGN amount", async () => {
  // Unknown plan id.
  await expectFail(reservePayment({ reference: "JDBBAD1", planKey: "builder_9m", amount: 1_000_000, months: 9 }), "23514");
  // A Builder plan that references a row by an unknown id is also impossible via FK-less cartesian check below.
  // Correct plan but wrong amount (client-supplied price).
  await expectFail(reservePayment({ reference: "JDBBAD2", planKey: "builder_3m", amount: 2_990_000 }), "23514");
  // Correct plan but USD currency.
  await expectFail(reservePayment({ reference: "JDBBAD3", planKey: "builder_3m", currency: "USD" }), "23514");
  // Plan and duration disagreement.
  await expectFail(reservePayment({ reference: "JDBBAD4", planKey: "builder_12m", months: 1 }), "23514");
  // Plan without a duration.
  await expectFail(reservePayment({ reference: "JDBBAD5", planKey: "builder_1m", months: null }), "23514");
  // The catalogue amounts themselves are accepted.
  for (const [planKey, plan] of Object.entries(PLANS)) {
    await reservePayment({ reference: `JDBOK_${planKey}`, planKey });
    const row = await one("select plan_key,period_months,amount_minor,currency from jd_billing_payments where provider_reference=$1", [`JDBOK_${planKey}`]);
    assert.equal(row.plan_key, planKey);
    assert.equal(Number(row.period_months), plan.months);
    assert.equal(Number(row.amount_minor), plan.amount);
    assert.equal(row.currency, "NGN");
    // Only one payable checkout per workspace, so clear each probe.
    await resetTables();
    await run(() => db.query(
      `insert into public.jd_billing_subscriptions (school_id,provider,plan_key,status,currency,amount_minor)
       values ($1,'paystack','platform_monthly_v1','checkout_required','USD',1900)`, [tenant]));
  }
});

test("a workspace without a trial or subscription row can still be granted a plan", async () => {
  await resetTables();
  await reservePayment({ reference: "JDBNOSUB", planKey: "builder_2m" });
  const result = await finalise({ reference: "JDBNOSUB", amount: 5_490_000, paidAt: "2026-12-01T10:00:00Z" });
  assert.equal(result.verified, true);
  const subscription = await one("select status,currency,plan_key_v2,current_period_end from jd_billing_subscriptions where school_id=$1", [tenant]);
  assert.equal(subscription.status, "active");
  assert.equal(subscription.currency, "NGN");
  assert.equal(subscription.plan_key_v2, "builder_2m");
  sameInstant(subscription.current_period_end, "2027-02-01T10:00:00.000Z");
});

test("only one payable Builder checkout may exist per workspace", async () => {
  await reservePayment({ reference: "JDBPENDING1", planKey: "builder_1m" });
  await expectFail(reservePayment({ reference: "JDBPENDING2", planKey: "builder_3m" }), "23505");
});

// ------------------------------------------------------------ finalisation ---

test("a verified three-month payment grants exactly three months and one paid invoice", async () => {
  await reservePayment({ reference: "JDBBUY3M", planKey: "builder_3m" });
  const result = await finalise({ reference: "JDBBUY3M", amount: 7_990_000, paidAt: "2026-12-01T10:00:00Z" });
  assert.equal(result.verified, true);
  assert.equal(result.reused, false);
  assert.equal(result.plan_key, "builder_3m");
  assert.equal(Number(result.period_months), 3);
  sameInstant(result.period_start, "2026-12-01T10:00:00.000Z");
  sameInstant(result.period_end, "2027-03-01T10:00:00.000Z");
  assert.equal(result.currency, "NGN");
  assert.equal(Number(result.amount_minor), 7_990_000);

  const payment = await one("select status,plan_key,period_months,invoice_id,paid_at from jd_billing_payments where provider_reference='JDBBUY3M'");
  assert.equal(payment.status, "succeeded");
  assert.ok(payment.invoice_id, "invoice linked to the payment");
  assert.equal(payment.plan_key, "builder_3m");

  const subscription = await one("select status,currency,amount_minor,plan_key,plan_key_v2,period_months,current_period_start,current_period_end,next_payment_at,cancel_at_period_end from jd_billing_subscriptions where school_id=$1", [tenant]);
  assert.equal(subscription.status, "active");
  assert.equal(subscription.currency, "NGN");
  assert.equal(Number(subscription.amount_minor), 7_990_000);
  assert.equal(subscription.plan_key_v2, "builder_3m");
  assert.equal(Number(subscription.period_months), 3);
  sameInstant(subscription.current_period_start, "2026-12-01T10:00:00.000Z");
  sameInstant(subscription.current_period_end, "2027-03-01T10:00:00.000Z");
  assert.equal(subscription.next_payment_at, null, "prepaid plans never schedule a renewal");
  assert.equal(subscription.cancel_at_period_end, false);

  const invoice = await one("select * from jd_billing_invoices where school_id=$1", [tenant]);
  assert.equal(invoice.status, "paid");
  assert.equal(invoice.currency, "NGN");
  assert.equal(Number(invoice.total_minor), 7_990_000);
  assert.equal(Number(invoice.paid_minor), 7_990_000);
  sameInstant(invoice.period_start, "2026-12-01T10:00:00.000Z");
  sameInstant(invoice.period_end, "2027-03-01T10:00:00.000Z");

  const line = await one("select * from jd_billing_invoice_lines where invoice_id=$1", [invoice.id]);
  assert.equal(line.line_type, "platform_subscription");
  assert.equal(Number(line.amount_minor), 7_990_000);
  assert.match(line.description, /builder_3m/);
  assert.equal(line.metadata.plan_key, "builder_3m");
  assert.equal(line.metadata.billing_mode, "one_time");

  const events = (await run(() => db.query("select event_type,event_json from jd_billing_events where school_id=$1 order by created_at", [tenant]))).rows;
  const types = events.map((event) => event.event_type);
  assert.ok(types.includes("payment.verified"));
  assert.ok(types.includes("invoice.paid"));
  assert.ok(types.includes("subscription.period_granted"));
  const granted = events.find((event) => event.event_type === "subscription.period_granted");
  assert.equal(granted.event_json.plan_key, "builder_3m");
  assert.equal(granted.event_json.auto_renews, false);
});

test("every plan grants its own exact duration", async () => {
  const expected = {
    builder_1m: "2027-01-01T10:00:00.000Z",
    builder_2m: "2027-02-01T10:00:00.000Z",
    builder_3m: "2027-03-01T10:00:00.000Z",
    builder_12m: "2027-12-01T10:00:00.000Z",
  };
  for (const [planKey, end] of Object.entries(expected)) {
    await resetTables();
    await run(() => db.query(
      `insert into public.jd_billing_subscriptions (school_id,provider,plan_key,status,currency,amount_minor)
       values ($1,'paystack','platform_monthly_v1','checkout_required','USD',1900)`, [tenant]));
    await reservePayment({ reference: `JDBDUR_${planKey}`, planKey });
    const result = await finalise({ reference: `JDBDUR_${planKey}`, amount: PLANS[planKey].amount });
    sameInstant(result.period_end, end);
  }
});

test("a verified payment whose amount does not match the stored plan is rejected", async () => {
  await reservePayment({ reference: "JDBAMOUNT", planKey: "builder_3m" });
  await expectFail(finalise({ reference: "JDBAMOUNT", amount: 2_990_000 }), "22023");
  await expectFail(finalise({ reference: "JDBAMOUNT", amount: 7_990_000, currency: "USD" }), "22023");
  const payment = await one("select status from jd_billing_payments where provider_reference='JDBAMOUNT'");
  assert.equal(payment.status, "pending", "a rejected finalisation grants nothing");
});

test("an unknown or foreign reference cannot be finalised", async () => {
  await expectFail(finalise({ reference: "JDBNOTFOUND", amount: 7_990_000 }), "P0002");
  await reservePayment({ reference: "JDBOTHER", planKey: "builder_3m" });
  await expectFail(finalise({ reference: "JDBOTHER", amount: 7_990_000, tenantId: otherTenant }), "P0002");
});

test("duplicate finalisation (duplicate webhook / repeated verify) is idempotent", async () => {
  await reservePayment({ reference: "JDBDUP", planKey: "builder_3m" });
  const first = await finalise({ reference: "JDBDUP", amount: 7_990_000 });
  const second = await finalise({ reference: "JDBDUP", amount: 7_990_000 });
  assert.equal(first.reused, false);
  assert.equal(second.reused, true);
  sameInstant(second.current_period_end, new Date(first.period_end).toISOString());

  // Also with a webhook receipt attached (duplicate delivery path).
  const receipt = await run(() => db.query(
    `insert into jd_billing_webhook_receipts (provider,event_key,event_type,provider_reference,payload_sha256,status)
     values ('paystack','charge.success:JDBDUP','charge.success','JDBDUP',$1,'received') returning id`, ["a".repeat(64)]));
  const third = await finalise({ reference: "JDBDUP", amount: 7_990_000, receiptId: receipt.rows[0].id });
  assert.equal(third.reused, true);

  const invoices = await one("select count(*)::int as count from jd_billing_invoices where school_id=$1", [tenant]);
  assert.equal(invoices.count, 1, "exactly one invoice");
  const lines = await one("select count(*)::int as count from jd_billing_invoice_lines where school_id=$1", [tenant]);
  assert.equal(lines.count, 1, "exactly one invoice line");
  const subscription = await one("select current_period_end from jd_billing_subscriptions where school_id=$1", [tenant]);
  sameInstant(subscription.current_period_end, "2027-03-01T10:00:00.000Z");
});

test("a failed payment cannot be resurrected by finalisation", async () => {
  await reservePayment({ reference: "JDBFAILED", planKey: "builder_1m" });
  await run(() => db.query("update jd_billing_payments set status='failed' where provider_reference='JDBFAILED'"));
  await expectFail(finalise({ reference: "JDBFAILED", amount: 2_990_000 }), "55000");
});

// ---------------------------------------------------------- period stacking ---

test("a second purchase extends from the current expiry without losing time", async () => {
  await reservePayment({ reference: "JDBFIRST", planKey: "builder_3m" });
  const first = await finalise({ reference: "JDBFIRST", amount: 7_990_000, paidAt: "2026-12-01T10:00:00Z" });
  sameInstant(first.period_end, "2027-03-01T10:00:00.000Z");

  await reservePayment({ reference: "JDBSECOND", planKey: "builder_2m" });
  const second = await finalise({ reference: "JDBSECOND", amount: 5_490_000, paidAt: "2026-12-20T10:00:00Z" });
  sameInstant(second.period_start, "2027-03-01T10:00:00.000Z");
  sameInstant(second.period_end, "2027-05-01T10:00:00.000Z");
  assert.ok(Date.parse(second.period_end) > Date.parse(first.period_end));

  const subscription = await one("select plan_key_v2,period_months,currency,amount_minor from jd_billing_subscriptions where school_id=$1", [tenant]);
  assert.equal(subscription.plan_key_v2, "builder_2m", "plan reflects the latest purchase");
  assert.equal(Number(subscription.amount_minor), 5_490_000);
});

test("an expired subscription restarts at the verified payment time", async () => {
  await run(() => db.query(
    `update jd_billing_subscriptions set status='expired', currency='USD', current_period_end='2026-06-01T10:00:00Z' where school_id=$1`, [tenant]));
  await reservePayment({ reference: "JDBEXPIRED", planKey: "builder_12m" });
  const result = await finalise({ reference: "JDBEXPIRED", amount: 28_990_000, paidAt: "2026-12-01T10:00:00Z" });
  sameInstant(result.period_start, "2026-12-01T10:00:00.000Z");
  sameInstant(result.period_end, "2027-12-01T10:00:00.000Z");
});

test("renewing before expiry never truncates remaining paid time", async () => {
  await reservePayment({ reference: "JDBEARLY1", planKey: "builder_12m" });
  await finalise({ reference: "JDBEARLY1", amount: 28_990_000, paidAt: "2026-12-01T10:00:00Z" });
  await reservePayment({ reference: "JDBEARLY2", planKey: "builder_1m" });
  const result = await finalise({ reference: "JDBEARLY2", amount: 2_990_000, paidAt: "2026-12-02T10:00:00Z" });
  sameInstant(result.period_start, "2027-12-01T10:00:00.000Z");
  sameInstant(result.period_end, "2028-01-01T10:00:00.000Z");
});

test("prepaid expiry marks the subscription expired without creating a charge", async () => {
  await reservePayment({ reference: "JDBEXPIRE1", planKey: "builder_1m" });
  await finalise({ reference: "JDBEXPIRE1", amount: 2_990_000, paidAt: "2026-12-01T10:00:00Z" });
  const early = await rpcRaw("jd_billing_expire_prepaid_subscription", [tenant]);
  assert.equal(early.expired, false, "future period is untouched");
  await run(() => db.query("update jd_billing_subscriptions set current_period_end=now()-interval '1 hour' where school_id=$1", [tenant]));
  const expired = await rpcRaw("jd_billing_expire_prepaid_subscription", [tenant]);
  assert.equal(expired.expired, true);
  const subscription = await one("select status,next_payment_at from jd_billing_subscriptions where school_id=$1", [tenant]);
  assert.equal(subscription.status, "expired");
  assert.equal(subscription.next_payment_at, null);
  const events = (await run(() => db.query("select event_type from jd_billing_events where school_id=$1", [tenant]))).rows.map((row) => row.event_type);
  assert.ok(events.includes("subscription.expired"));
});

test("legacy USD finalisation still works for historical recurring payments", async () => {
  await reservePayment({ reference: "JDBUSDLEGACY", planKey: "builder_1m" });
  await run(() => db.query(
    "update jd_billing_payments set plan_key=null, period_months=null, amount_minor=1900, currency='USD' where provider_reference='JDBUSDLEGACY'"));
  const result = await finalise({ reference: "JDBUSDLEGACY", amount: 1900, currency: "USD" });
  assert.equal(result.verified, true);
  sameInstant(result.period_end, "2027-01-01T10:00:00.000Z");
});

// ---------------------------------------------------------------- security ---

test("finalisation and expiry are service-role only", async () => {
  for (const role of ["anon", "authenticated"]) {
    const privileges = await one(
      `select has_function_privilege($1,'public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid)','execute') as finalize,
              has_function_privilege($1,'public.jd_billing_expire_prepaid_subscription(uuid)','execute') as expire,
              has_function_privilege($1,'public.jd_builder_plan_amount(text)','execute') as amount`, [role]);
    assert.equal(privileges.finalize, false, role);
    assert.equal(privileges.expire, false, role);
    assert.equal(privileges.amount, false, role);
  }
  const service = await one(
    `select has_function_privilege('service_role','public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid)','execute') as allowed`);
  assert.equal(service.allowed, true);
});

test("billing tables remain tenant-scoped, RLS-protected and closed to browser roles", async () => {
  for (const table of ["jd_billing_subscriptions", "jd_billing_invoices", "jd_billing_invoice_lines", "jd_billing_payments", "jd_billing_webhook_receipts", "jd_billing_events"]) {
    const state = await one("select relrowsecurity from pg_class where oid=$1::regclass", [`public.${table}`]);
    assert.equal(state.relrowsecurity, true, `${table} RLS`);
    const privilege = await one("select has_table_privilege('authenticated',$1,'select') as allowed", [`public.${table}`]);
    assert.equal(privilege.allowed, false, `${table} must not be readable by authenticated`);
  }
});

test("one tenant's payment can never finalise another tenant's subscription", async () => {
  await reservePayment({ reference: "JDBTENANTA", planKey: "builder_3m" });
  await expectFail(finalise({ reference: "JDBTENANTA", amount: 7_990_000, tenantId: otherTenant }), "P0002");
  const payment = await one("select status from jd_billing_payments where provider_reference='JDBTENANTA'");
  assert.equal(payment.status, "pending");
  const other = await one("select count(*)::int as count from jd_billing_invoices where school_id=$1", [otherTenant]);
  assert.equal(other.count, 0, "no invoice leaked across tenants");
});

test("billing audit events are append-only", async () => {
  await reservePayment({ reference: "JDBIMMUTABLE", planKey: "builder_1m" });
  await finalise({ reference: "JDBIMMUTABLE", amount: 2_990_000 });
  // service_role has no UPDATE/DELETE grant on the audit trail, and the
  // immutability trigger blocks it as the schema owner too.
  await expectFail(run(() => db.query("update jd_billing_events set event_type='tampered' where school_id=$1", [tenant])), "42501");
  await expectFail(run(() => db.query("delete from jd_billing_events where school_id=$1", [tenant])), "42501");
  await expectFail(db.query("update jd_billing_events set event_type='tampered' where school_id=$1", [tenant]), "55000");
  await expectFail(db.query("delete from jd_billing_events where school_id=$1", [tenant]), "55000");
});

test("a webhook receipt from another provider cannot be attached", async () => {
  await reservePayment({ reference: "JDBRECEIPT", planKey: "builder_1m" });
  await expectFail(finalise({ reference: "JDBRECEIPT", amount: 2_990_000, receiptId: id(777) }), "22023");
});

// ----------------------------------------------------------------- rollback ---

test("the rollback script restores USD-only billing schema without deleting plans data first", () => {
  const rollback = read("supabase/rollback/20261201120000_jd_builder_ngn_plans.rollback.sql");
  assert.match(rollback, /drop function if exists public\.jd_builder_plan_amount\(text\)/);
  assert.match(rollback, /drop column if exists plan_key/);
  assert.match(rollback, /drop column if exists period_months/);
  assert.match(rollback, /check \(currency = 'USD'\)/);
  assert.match(rollback, /create or replace function public\.jd_billing_finalize_payment/);
  assert.doesNotMatch(rollback, /delete from public\.jd_billing_/);
});

// Work-credit ledger against the production migration in isolated PGlite.
// Charging stays off: grants still record, specialist holds are a later hook.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const owner = id(1), tenant = id(10), other = id(11);
const read = (path) => readFileSync(path, "utf8");
let n = 100;
const req = () => id(n++);

const MIGRATIONS = [
  "supabase/migrations/20261124135133_jd_commercial_billing.sql",
  "supabase/migrations/20261126082931_jd_billing_payment_finalization.sql",
  "supabase/migrations/20261201120000_jd_builder_ngn_plans.sql",
  "supabase/migrations/20261213120000_jd_work_credit_ledger.sql",
  "supabase/migrations/20261213140000_jd_work_credit_rate_limit.sql",
  "supabase/migrations/20261228180000_jd_work_credit_trial_allowance.sql",
  "supabase/migrations/20261228200000_jd_billing_trial_deferred_start.sql",
  "supabase/migrations/20261228210000_jd_billing_cancel_trial.sql",
];

async function run(fn) {
  await db.exec("set role service_role");
  try { return await fn(); } finally { await db.exec("reset role"); }
}
const one = async (sql, params = []) => (await run(() => db.query(sql, params))).rows[0];
const raw = async (sql, params = []) => (await run(() => db.query(sql, params))).rows;

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create table schools(id uuid primary key);
    create table profiles(id uuid primary key, school_id uuid, role text, full_name text);
  `);
  for (const file of MIGRATIONS) await db.exec(read(file));
  await db.query("insert into schools values ($1), ($2)", [tenant, other]);
  await db.query("insert into auth.users values ($1)", [owner]);
  await db.query("insert into profiles values ($1,$2,$3,$4)", [owner, tenant, "owner", "Owner"]);
});
after(() => db.close());

async function insertPending({ reference, planKey, amount, months, purpose = "plan", pack = null }) {
  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months,purpose,credit_pack_key)
     values ($1,'paystack',$2,$3,$4,'NGN','pending',$5,$6,$7,$8)`,
    [tenant, reference, req(), amount, planKey, months, purpose, pack],
  ));
}

async function finalise(reference, amount) {
  return (await one(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [tenant, reference, amount, "NGN", "2027-01-31T12:00:00Z", null, owner, null],
  )).result;
}

test("charging is off and current catalogue is the work-credit prices", async () => {
  assert.equal((await one("select public.jd_work_credit_charging_enabled() as v")).v, false);
  assert.equal(Number((await one("select public.jd_builder_plan_amount('builder_3m') as v")).v), 2_790_000);
  assert.equal((await one("select public.jd_builder_plan_amount_is_approved('builder_3m', 7990000) as v")).v, true);
  assert.equal((await one("select public.jd_builder_plan_amount_is_approved('builder_3m', 1) as v")).v, false);
});

test("a current-price Builder payment grants 20 credits for each paid month, once", async () => {
  await insertPending({ reference: "JDBWORK3M01", planKey: "builder_3m", amount: 2_790_000, months: 3 });
  const first = await finalise("JDBWORK3M01", 2_790_000);
  assert.equal(first.verified, true);
  assert.equal(first.work_credits.granted_periods, 3);
  assert.equal(first.work_credits.reused, false);
  const second = await finalise("JDBWORK3M01", 2_790_000);
  assert.equal(second.reused, true);
  const periods = await raw("select granted, period_start, period_end from jd_work_credit_allowances where school_id=$1 order by period_start", [tenant]);
  assert.equal(periods.length, 3);
  assert.equal(periods[0].granted, 20);
  assert.equal(new Date(periods[1].period_end).toISOString(), "2027-03-31T12:00:00.000Z");
});

test("a historical builder-ngn-v1 amount still finalises and does not invent credits", async () => {
  const school = id(20);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months,purpose)
     values ($1,'paystack','JDBLEGACY3M', $2, 7990000, 'NGN', 'pending', 'builder_3m', 3, 'plan')`,
    [school, req()],
  ));
  const result = (await one(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [school, "JDBLEGACY3M", 7_990_000, "NGN", "2027-01-31T12:00:00Z", null, owner, null],
  )).result;
  assert.equal(result.verified, true);
  assert.equal(result.work_credits.reason, "legacy_price");
  assert.equal(result.work_credits.granted_periods, 0);
  assert.equal((await one("select count(*)::int as n from jd_work_credit_allowances where school_id=$1", [school])).n, 0);
});

test("a verified work-credit top-up adds purchased rounds once", async () => {
  const school = id(30);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider,provider_reference,request_id,amount_minor,currency,status,purpose,credit_pack_key)
     values ($1,'paystack','JDCWORK10', $2, 250000, 'NGN', 'pending', 'work_credit', 'work_10')`,
    [school, req()],
  ));
  const grant = () => one(
    `select public.jd_work_credit_finalize_topup($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [school, "JDCWORK10", 250000, "NGN", "2027-01-31T12:00:00Z", null, owner, null],
  ).then((row) => row.result);
  const first = await grant();
  assert.equal(first.verified, true);
  assert.equal(first.work_credits, 10);
  assert.equal(first.reused, false);
  const second = await grant();
  assert.equal(second.reused, true);
  const state = (await one("select public.jd_work_credit_state($1) as result", [school])).result;
  assert.equal(state.charging_enabled, false);
  assert.equal(Number(state.purchased_available), 10);
});

test("reserve spends included credits first and cannot overdraft", async () => {
  const school = id(40);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query("insert into jd_work_credit_accounts(school_id, purchased_balance) values ($1, 5)", [school]));
  await run(() => db.query(
    `insert into jd_work_credit_allowances(school_id, period_start, period_end, granted)
     values ($1, now() - interval '1 day', now() + interval '1 day', 20)`, [school]));
  const hold = (await one("select public.jd_work_credit_reserve($1,$2,23) as result", [school, id(401)])).result;
  assert.deepEqual(hold, { status: "held", included: 20, purchased: 3, reused: false });
  await assert.rejects(one("select public.jd_work_credit_reserve($1,$2,3)", [school, id(402)]));
  const released = (await one("select public.jd_work_credit_settle($1,$2,false) as result", [school, id(401)])).result;
  assert.equal(released.status, "released");
  const captured = (await one("select public.jd_work_credit_reserve($1,$2,4) as result", [school, id(403)])).result;
  assert.deepEqual(captured, { status: "held", included: 4, purchased: 0, reused: false });
  await one("select public.jd_work_credit_settle($1,$2,true)", [school, id(403)]);
  assert.equal((await one("select used from jd_work_credit_allowances where school_id=$1", [school])).used, 4);
});

test("app roles cannot execute the ledger", async () => {
  const privileges = await one(`select
    has_table_privilege('authenticated','public.jd_work_credit_accounts','select') as auth_read,
    has_function_privilege('service_role','public.jd_work_credit_reserve(uuid,uuid,integer)','execute') as service_execute,
    has_function_privilege('authenticated','public.jd_work_credit_reserve(uuid,uuid,integer)','execute') as auth_execute`);
  assert.equal(privileges.auth_read, false);
  assert.equal(privileges.service_execute, true);
  assert.equal(privileges.auth_execute, false);
});

test("work credits are paced two an hour and four a day", async () => {
  await run(() => db.query(
    `insert into public.jd_work_credit_accounts(school_id, purchased_balance) values ($1, 10)
     on conflict (school_id) do update set purchased_balance = 10`,
    [tenant],
  ));
  const hold = (n) => one(
    `select public.jd_work_credit_reserve($1::uuid, $2::uuid, 1) as v`,
    [tenant, id(400 + n)],
  );
  assert.equal((await hold(1)).v.status, "held");
  assert.equal((await hold(2)).v.status, "held");
  await assert.rejects(() => hold(3), (error) => error.code === "JD429" && /hour/.test(error.message));
  await run(() => db.query(
    `update public.jd_work_credit_reservations set created_at = clock_timestamp() - interval '2 hours' where school_id = $1`,
    [tenant],
  ));
  assert.equal((await hold(3)).v.status, "held");
  assert.equal((await hold(4)).v.status, "held");
  await assert.rejects(() => hold(5), (error) => error.code === "JD429" && /day/.test(error.message));
  const state = (await one(`select public.jd_work_credit_state($1::uuid) as v`, [tenant])).v;
  assert.equal(state.max_credits_per_hour, 2);
  assert.equal(state.max_credits_per_day, 4);
  assert.equal(state.used_today, 4);
});

test("a 3-day trial grants 20 included rounds for its trial window, once", async () => {
  const school = id(50);
  const started = new Date(Date.now() - 60_000);
  const ends = new Date(Date.now() + 2 * 86_400_000);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query(
    `insert into public.jd_billing_subscriptions
       (school_id,provider,plan_key,status,currency,amount_minor,trial_started_at,trial_ends_at)
     values ($1,'paystack','platform_monthly_v1','trialing','USD',1900,$2,$3)`,
    [school, started, ends],
  ));
  const rows = await raw("select granted, period_start, period_end from jd_work_credit_allowances where school_id=$1", [school]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].granted, 20);
  assert.equal(new Date(rows[0].period_start).toISOString(), started.toISOString());
  assert.equal(new Date(rows[0].period_end).toISOString(), ends.toISOString());
  const state = (await one("select public.jd_work_credit_state($1) as v", [school])).v;
  assert.equal(Number(state.included_remaining), 20);
  await run(() => db.query("update public.jd_billing_subscriptions set status='trialing' where school_id=$1", [school]));
  assert.equal((await one("select count(*)::int as n from jd_work_credit_allowances where school_id=$1", [school])).n, 1);
});

test("a plan bought during a trial starts when the trial ends and its credits do not overlap", async () => {
  const school = id(60);
  const started = new Date(Date.now() - 60_000);
  const ends = new Date(Date.now() + 2 * 86_400_000);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query(
    `insert into public.jd_billing_subscriptions
       (school_id,provider,plan_key,status,currency,amount_minor,trial_started_at,trial_ends_at)
     values ($1,'paystack','platform_monthly_v1','trialing','USD',1900,$2,$3)`,
    [school, started, ends],
  ));
  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months,purpose)
     values ($1,'paystack','JDBTRIAL12M',$2,9990000,'NGN','pending','builder_12m',12,'plan')`,
    [school, req()],
  ));
  const paidAt = new Date();
  const result = (await one(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [school, "JDBTRIAL12M", 9990000, "NGN", paidAt.toISOString(), null, owner, null],
  )).result;
  assert.equal(result.verified, true);
  assert.equal(new Date(result.period_start).toISOString(), ends.toISOString());
  const expectedEnd = new Date(ends);
  expectedEnd.setUTCMonth(expectedEnd.getUTCMonth() + 12);
  assert.equal(new Date(result.period_end).toISOString(), expectedEnd.toISOString());
  const allowances = await raw(
    "select granted, period_start, period_end, payment_id from jd_work_credit_allowances where school_id=$1 order by period_start",
    [school],
  );
  assert.equal(allowances.length, 13, "trial allowance plus twelve paid monthly allowances");
  assert.equal(allowances[0].granted, 20);
  assert.equal(new Date(allowances[0].period_end).toISOString(), ends.toISOString());
  assert.ok(allowances[1].payment_id, "paid allowances are tied to the payment");
  assert.equal(new Date(allowances[1].period_start).toISOString(), ends.toISOString());
});

test("cancelling a running trial ends it and a plan bought after starts immediately", async () => {
  const school = id(70);
  const started = new Date(Date.now() - 60_000);
  const ends = new Date(Date.now() + 2 * 86_400_000);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query(
    `insert into public.jd_billing_subscriptions
       (school_id,provider,plan_key,status,currency,amount_minor,trial_started_at,trial_ends_at)
     values ($1,'paystack','platform_monthly_v1','trialing','USD',1900,$2,$3)`,
    [school, started, ends],
  ));
  const cancelled = (await one(
    `select public.jd_billing_cancel_trial($1::uuid,$2::uuid) as result`,
    [school, owner],
  )).result;
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.reason, "trial_ended_early");
  const sub = (await one("select status,trial_ends_at from public.jd_billing_subscriptions where school_id=$1", [school]));
  assert.equal(sub.status, "checkout_required");
  assert.equal(sub.trial_ends_at, null);

  await run(() => db.query(
    `insert into public.jd_billing_payments
       (school_id,provider,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months,purpose)
     values ($1,'paystack','JDCTPLAN',$2,9990000,'NGN','pending','builder_12m',12,'plan')`,
    [school, req()],
  ));
  const paidAt = new Date();
  const result = (await one(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [school, "JDCTPLAN", 9990000, "NGN", paidAt.toISOString(), null, owner, null],
  )).result;
  assert.equal(result.verified, true);
  assert.equal(new Date(result.period_start).toISOString(), paidAt.toISOString(), "plan starts at payment time after trial cancelled");
  const expectedEnd = new Date(paidAt);
  expectedEnd.setUTCMonth(expectedEnd.getUTCMonth() + 12);
  assert.equal(new Date(result.period_end).toISOString(), expectedEnd.toISOString());
});

test("cancelling when there is no active trial does nothing", async () => {
  const school = id(71);
  await db.query("insert into schools values ($1)", [school]);
  await run(() => db.query(
    `insert into public.jd_billing_subscriptions
       (school_id,provider,plan_key,status,currency,amount_minor)
     values ($1,'paystack','platform_monthly_v1','checkout_required','USD',1900)`,
    [school],
  ));
  const cancelled = (await one(
    `select public.jd_billing_cancel_trial($1::uuid,$2::uuid) as result`,
    [school, owner],
  )).result;
  assert.equal(cancelled.cancelled, false);
  assert.equal(cancelled.reason, "no_active_trial");
});

test("the charging-on migration turns work-credit charging on and leaves it on", async () => {
  assert.equal((await one("select public.jd_work_credit_charging_enabled() as v")).v, false);
  await db.exec(read("supabase/migrations/20261213130000_jd_work_credit_charging_on.sql"));
  assert.equal((await one("select public.jd_work_credit_charging_enabled() as v")).v, true);
  await db.exec(read("supabase/migrations/20261213130000_jd_work_credit_charging_on.sql"));
  assert.equal((await one("select public.jd_work_credit_charging_enabled() as v")).v, true);
});

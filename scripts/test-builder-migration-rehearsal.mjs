// Migration rehearsal: 20261201120000_jd_builder_ngn_plans.sql
//
// Production (thklwiybjuhrjqrrxyid) created the commercial-billing CHECK
// constraints inline, so they carry Postgres-generated names
// (jd_billing_subscriptions_check, jd_billing_payments_currency_check, ...).
// The repository snapshot of 20261124135133_jd_commercial_billing.sql uses
// explicit names instead, which means a rehearsal against the repository file
// alone would NOT catch a name mismatch on the live database.
//
// This harness reconstructs the *deployed* shape (inline constraints) plus the
// live billing rows observed on 2026-12-01, then applies the Builder migration
// in a single transaction exactly as the Supabase migration runner does.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = (path) => readFileSync(path, "utf8");
const MIGRATION = "supabase/migrations/20261201120000_jd_builder_ngn_plans.sql";
const ROLLBACK = "supabase/rollback/20261201120000_jd_builder_ngn_plans.rollback.sql";

// The live subscription row, verbatim (trialing, USD 19 legacy default).
const LIVE_SUBSCRIPTION = {
  id: "0aa8cafa-3204-4c5b-87e6-96aa8535c129",
  school_id: "20968524-17de-47d3-9567-6ac48a4bb0a9",
  provider: "paystack",
  plan_key: "platform_monthly_v1",
  status: "trialing",
  currency: "USD",
  amount_minor: 1900,
  trial_started_at: "2026-11-26 21:31:23.179217+00",
  trial_ends_at: "2026-11-29 21:31:23.179217+00",
  cancel_at_period_end: false,
  version: 1,
};

// The deployed table definitions, reproduced with INLINE (unnamed) constraints.
const DEPLOYED_SHAPE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table schools(id uuid primary key);
  create table profiles(id uuid primary key, school_id uuid, role text, full_name text);

  create table public.jd_billing_subscriptions (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null unique references public.schools(id) on delete restrict,
    provider text not null default 'paystack' check (provider = 'paystack'),
    plan_key text not null default 'platform_monthly_v1',
    status text not null default 'trialing'
      check (status in ('trialing','checkout_required','active','past_due','cancelled','expired','incomplete')),
    currency text not null default 'USD' check (currency = 'USD'),
    amount_minor bigint not null default 1900 check (amount_minor >= 0),
    trial_started_at timestamptz,
    trial_ends_at timestamptz,
    current_period_start timestamptz,
    current_period_end timestamptz,
    cancel_at_period_end boolean not null default false,
    provider_customer_code text,
    provider_plan_code text,
    provider_subscription_code text,
    next_payment_at timestamptz,
    last_payment_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (trial_ends_at is null or trial_started_at is not null and trial_ends_at > trial_started_at),
    unique(provider, provider_subscription_code)
  );

  create table public.jd_billing_invoices (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null references public.schools(id) on delete restrict,
    invoice_number text not null,
    idempotency_key uuid not null,
    currency text not null default 'USD' check (currency = 'USD'),
    status text not null default 'draft'
      check (status in ('draft','open','paid','past_due','void','uncollectible')),
    period_start timestamptz,
    period_end timestamptz,
    issued_at timestamptz,
    due_at timestamptz,
    subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
    tax_minor bigint not null default 0 check (tax_minor >= 0),
    total_minor bigint not null default 0 check (total_minor >= 0),
    paid_minor bigint not null default 0 check (paid_minor >= 0 and paid_minor <= total_minor),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(school_id, invoice_number),
    unique(school_id, idempotency_key),
    check (period_end is null or period_start is not null and period_end > period_start)
  );

  create table public.jd_billing_invoice_lines (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null references public.schools(id) on delete restrict,
    invoice_id uuid not null references public.jd_billing_invoices(id) on delete restrict,
    line_type text not null check (line_type in ('platform_subscription','employee_usage','adjustment')),
    description text not null check (length(trim(description)) between 1 and 500),
    quantity_micros bigint not null default 1 check (quantity_micros >= 0),
    unit_amount_micros bigint not null default 0 check (unit_amount_micros >= 0),
    amount_minor bigint not null check (amount_minor >= 0),
    source_usage_job_id uuid,
    metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz not null default now(),
    check ((line_type = 'employee_usage' and source_usage_job_id is not null) or line_type <> 'employee_usage')
  );

  create table public.jd_billing_payments (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null references public.schools(id) on delete restrict,
    invoice_id uuid references public.jd_billing_invoices(id) on delete restrict,
    provider text not null default 'paystack' check (provider = 'paystack'),
    provider_reference text not null,
    request_id uuid not null,
    checkout_url text,
    checkout_expires_at timestamptz,
    amount_minor bigint not null check (amount_minor > 0),
    currency text not null default 'USD' check (currency = 'USD'),
    status text not null default 'pending'
      check (status in ('pending','succeeded','failed','reversed','refunded')),
    provider_customer_code text,
    paid_at timestamptz,
    verified_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(provider, provider_reference),
    unique(school_id, request_id)
  );
  create unique index jd_billing_one_pending_payment_per_school
    on public.jd_billing_payments(school_id) where status='pending';

  create table public.jd_billing_webhook_receipts (
    id uuid primary key default gen_random_uuid(),
    provider text not null default 'paystack' check (provider = 'paystack'),
    event_key text not null,
    event_type text not null,
    provider_reference text,
    payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
    status text not null default 'received' check (status in ('received','processed','ignored','failed')),
    received_at timestamptz not null default now(),
    processed_at timestamptz,
    error_code text,
    unique(provider, event_key)
  );

  create table public.jd_billing_events (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null references public.schools(id) on delete restrict,
    request_id uuid not null default gen_random_uuid(),
    source_webhook_receipt_id uuid references public.jd_billing_webhook_receipts(id) on delete restrict,
    actor_id uuid references auth.users(id) on delete set null,
    event_type text not null,
    event_json jsonb not null default '{}'::jsonb check (jsonb_typeof(event_json) = 'object'),
    created_at timestamptz not null default now()
  );
  create unique index jd_billing_events_request on public.jd_billing_events(school_id, request_id);

  alter table public.jd_billing_subscriptions enable row level security;
  alter table public.jd_billing_invoices enable row level security;
  alter table public.jd_billing_invoice_lines enable row level security;
  alter table public.jd_billing_payments enable row level security;
  alter table public.jd_billing_webhook_receipts enable row level security;
  alter table public.jd_billing_events enable row level security;
  revoke all on public.jd_billing_subscriptions, public.jd_billing_invoices,
    public.jd_billing_invoice_lines, public.jd_billing_payments,
    public.jd_billing_webhook_receipts, public.jd_billing_events
    from public, anon, authenticated;
  grant select, insert, update, delete on public.jd_billing_subscriptions,
    public.jd_billing_invoices, public.jd_billing_invoice_lines,
    public.jd_billing_payments, public.jd_billing_webhook_receipts,
    public.jd_billing_events to service_role;
`;

const FINALISATION_PREDECESSOR = "supabase/migrations/20261126082931_jd_billing_payment_finalization.sql";

const db = new PGlite();
const run = async (fn) => { await db.exec("set role service_role"); try { return await fn(); } finally { await db.exec("reset role"); } };
const rows = async (sql, params = []) => (await run(() => db.query(sql, params))).rows;

/** Apply SQL the way the Supabase migration runner does: one transaction, rollback on error. */
async function applyAsMigration(sql) {
  await db.exec("begin");
  try {
    await db.exec(sql);
    await db.exec("commit");
    return { ok: true };
  } catch (error) {
    await db.exec("rollback");
    return { ok: false, error };
  }
}

const currencyConstraints = async () =>
  (await rows(`
    select c.conrelid::regclass::text as tbl, c.conname, pg_get_constraintdef(c.oid) as def
    from pg_constraint c
    where c.conrelid in ('public.jd_billing_subscriptions'::regclass,'public.jd_billing_invoices'::regclass,'public.jd_billing_payments'::regclass)
      and c.contype='c' and c.conkey = array[(select a.attnum from pg_attribute a where a.attrelid=c.conrelid and a.attname='currency' and not a.attisdropped)]
    order by 1`));

before(async () => {
  await db.exec(DEPLOYED_SHAPE);
  // The deployed predecessor finalisation RPC (explicit names, USD-only).
  await db.exec(read(FINALISATION_PREDECESSOR));
  await db.query("insert into schools values($1)", [LIVE_SUBSCRIPTION.school_id]);
  await db.query(`
    insert into public.jd_billing_subscriptions
      (id,school_id,provider,plan_key,status,currency,amount_minor,trial_started_at,trial_ends_at,cancel_at_period_end,version)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [LIVE_SUBSCRIPTION.id, LIVE_SUBSCRIPTION.school_id, LIVE_SUBSCRIPTION.provider, LIVE_SUBSCRIPTION.plan_key,
      LIVE_SUBSCRIPTION.status, LIVE_SUBSCRIPTION.currency, LIVE_SUBSCRIPTION.amount_minor,
      LIVE_SUBSCRIPTION.trial_started_at, LIVE_SUBSCRIPTION.trial_ends_at, LIVE_SUBSCRIPTION.cancel_at_period_end,
      LIVE_SUBSCRIPTION.version]);
});
after(() => db.close());

test("the deployed constraint names match what the migration targets", async () => {
  const found = await currencyConstraints();
  const names = found.map((row) => row.conname).sort();
  // Postgres derives <table>_<column>_check for single-column checks, so the
  // production names and the repository snapshot agree. The migration still
  // resolves them by definition (see the renaming test below).
  assert.deepEqual(names, [
    "jd_billing_invoices_currency_check",
    "jd_billing_payments_currency_check",
    "jd_billing_subscriptions_currency_check",
  ]);
  assert.equal(found.every((row) => row.def.includes("'USD'")), true);
});

test("the migration applies cleanly to the deployed shape and live data in one transaction", async () => {
  const result = await applyAsMigration(read(MIGRATION));
  assert.equal(result.ok, true, result.error?.message || "migration failed");
});

test("currency constraints are widened to NGN + USD on all three billing tables", async () => {
  const found = await currencyConstraints();
  assert.equal(found.length, 3, "exactly one currency check per table");
  for (const row of found) {
    assert.match(row.def, /'NGN'/, `${row.tbl} must allow NGN`);
    assert.match(row.def, /'USD'/, `${row.tbl} must still allow USD`);
  }
});

test("no unrelated CHECK constraint was dropped", async () => {
  const all = await rows(`
    select conrelid::regclass::text as tbl, count(*)::int as n
    from pg_constraint
    where conrelid in ('public.jd_billing_subscriptions'::regclass,'public.jd_billing_invoices'::regclass,'public.jd_billing_payments'::regclass)
      and contype='c'
    group by 1 order by 1`);
  const byTable = Object.fromEntries(all.map((row) => [row.tbl, row.n]));
  // subscriptions: provider,status,currency,amount,version,trial-window = 6
  // invoices: currency,status,subtotal,tax,total,paid,period-window = 7
  // payments: provider,amount,currency,status (4) + the two new Builder checks
  assert.equal(byTable.jd_billing_subscriptions, 6);
  assert.equal(byTable.jd_billing_invoices, 7);
  assert.equal(byTable.jd_billing_payments, 6);

  // The two additions are exactly the Builder guards, not silent extras.
  const paymentChecks = (await rows(`select conname from pg_constraint
    where conrelid='public.jd_billing_payments'::regclass and contype='c' and conname like '%builder%'`)).map((r) => r.conname).sort();
  assert.deepEqual(paymentChecks, [
    "jd_billing_payments_builder_plan_amount_check",
    "jd_billing_payments_builder_plan_check",
  ]);
});

test("the existing billing record is unchanged, and no USD row was rewritten", async () => {
  const [after] = await rows(
    "select plan_key,status,currency,amount_minor,trial_started_at,trial_ends_at,current_period_start,current_period_end,version,plan_key_v2,period_months from public.jd_billing_subscriptions");
  assert.equal(after.plan_key, LIVE_SUBSCRIPTION.plan_key);
  assert.equal(after.status, LIVE_SUBSCRIPTION.status);
  assert.equal(after.currency, "USD");
  assert.equal(Number(after.amount_minor), 1900);
  assert.equal(after.current_period_start, null);
  assert.equal(after.current_period_end, null);
  assert.equal(after.version, 1);
  assert.equal(after.plan_key_v2, null, "legacy row must not be assigned a Builder plan");
  assert.equal(after.period_months, null);
  // Timestamps are byte-identical (no timezone shifting during the ALTERs).
  assert.equal(new Date(after.trial_started_at).toISOString(), "2026-11-26T21:31:23.179Z");
  assert.equal(new Date(after.trial_ends_at).toISOString(), "2026-11-29T21:31:23.179Z");

  const naive = await rows("select column_name, data_type from information_schema.columns where table_schema='public' and table_name in ('jd_billing_subscriptions','jd_billing_payments') and column_name in ('plan_key','period_months','plan_key_v2','currency') order by table_name, column_name");
  assert.ok(naive.length >= 5);
});

test("historical NULL plan rows are still accepted; Builder rows are constrained", async () => {
  // Legacy USD payment: no plan, no duration -> allowed.
  await run(() => db.query(`insert into public.jd_billing_payments
    (school_id,provider_reference,request_id,amount_minor,currency,status)
    values ($1,'JDBREHEARSAL_LEGACY',$2,1900,'USD','failed')`,
    [LIVE_SUBSCRIPTION.school_id, "00000000-0000-4000-8000-00000000aa01"]));

  // Builder row with the catalogue amount -> allowed.
  await run(() => db.query(`insert into public.jd_billing_payments
    (school_id,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months)
    values ($1,'JDBREHEARSAL_BUILDER',$2,7990000,'NGN','pending','builder_3m',3)`,
    [LIVE_SUBSCRIPTION.school_id, "00000000-0000-4000-8000-00000000aa02"]));

  // Wrong amount for the plan -> rejected (client price manipulation).
  await assert.rejects(
    run(() => db.query(`insert into public.jd_billing_payments
      (school_id,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months)
      values ($1,'JDBREHEARSAL_BADAMT',$2,2990000,'NGN','pending','builder_3m',3)`,
      [LIVE_SUBSCRIPTION.school_id, "00000000-0000-4000-8000-00000000aa03"])),
    /jd_billing_payments_builder_plan_amount_check/);

  // Builder plan in USD -> rejected.
  await assert.rejects(
    run(() => db.query(`insert into public.jd_billing_payments
      (school_id,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months)
      values ($1,'JDBREHEARSAL_USD',$2,7990000,'USD','pending','builder_3m',3)`,
      [LIVE_SUBSCRIPTION.school_id, "00000000-0000-4000-8000-00000000aa04"])),
    /jd_billing_payments_builder_plan_check/);

  // Unknown plan id -> rejected.
  await assert.rejects(
    run(() => db.query(`insert into public.jd_billing_payments
      (school_id,provider_reference,request_id,amount_minor,currency,status,plan_key,period_months)
      values ($1,'JDBREHEARSAL_UNKNOWN',$2,1000,'NGN','pending','builder_9m',9)`,
      [LIVE_SUBSCRIPTION.school_id, "00000000-0000-4000-8000-00000000aa05"])),
    /jd_billing_payments_builder_plan_check/);
});

test("the NGN constraint rejects an unsupported currency", async () => {
  await assert.rejects(
    run(() => db.query("update public.jd_billing_subscriptions set currency='GHS' where school_id=$1", [LIVE_SUBSCRIPTION.school_id])),
    /jd_billing_subscriptions_currency_check/);
  await run(() => db.query("update public.jd_billing_subscriptions set currency='USD' where school_id=$1", [LIVE_SUBSCRIPTION.school_id]));
});

test("a live legacy USD trial can still finalise the old way and keeps its record", async () => {
  // Only one pending payment per workspace is allowed; retire the rehearsal row.
  await run(() => db.query("update public.jd_billing_payments set status='failed' where provider_reference='JDBREHEARSAL_BUILDER'"));
  await run(() => db.query(`insert into public.jd_billing_payments
    (school_id,provider_reference,request_id,amount_minor,currency,status)
    values ($1,'JDBREHEARSAL_USDOK',$2,1900,'USD','pending')`,
    [LIVE_SUBSCRIPTION.school_id, "00000000-0000-4000-8000-00000000aa06"]));
  const [result] = await rows(
    `select public.jd_billing_finalize_payment($1::uuid,$2::text,$3::bigint,$4::text,$5::timestamptz,$6::text,$7::uuid,$8::uuid) as result`,
    [LIVE_SUBSCRIPTION.school_id, "JDBREHEARSAL_USDOK", 1900, "USD", "2026-12-01T10:00:00Z", null, null, null]);
  assert.equal(result.result.verified, true);
  assert.equal(result.result.currency, "USD");
});

test("the rollback fails closed while NGN rows exist, without deleting them", async () => {
  // The restored schema cannot represent NGN, so Postgres rejects re-adding the
  // USD-only check. That is the documented, intended behaviour: no data loss.
  const blocked = await applyAsMigration(read(ROLLBACK));
  assert.equal(blocked.ok, false, "rollback must not silently adopt NGN rows");
  assert.match(blocked.error?.message || "", /jd_billing_payments_currency_check/);
  const [survived] = await rows("select count(*)::int as n from public.jd_billing_payments where currency='NGN'");
  assert.equal(survived.n, 1, "the NGN row is still present after the blocked rollback");
});

test("after NGN rows are reviewed/exported, the rollback restores USD-only billing", async () => {
  // Operator step documented in the rollback header: remove or export NGN rows
  // first, because the original schema could not represent them.
  await run(() => db.query("delete from public.jd_billing_payments where currency='NGN'"));
  const applied = await applyAsMigration(read(ROLLBACK));
  assert.equal(applied.ok, true, applied.error?.message || "rollback failed");
  const found = await currencyConstraints();
  assert.equal(found.length, 3);
  for (const row of found) {
    assert.match(row.def, /currency = 'USD'/);
    assert.doesNotMatch(row.def, /NGN/);
  }
  const [sub] = await rows("select currency, amount_minor, plan_key from public.jd_billing_subscriptions where id=$1", [LIVE_SUBSCRIPTION.id]);
  assert.equal(sub.currency, "USD");
  assert.equal(Number(sub.amount_minor), 1900);
  assert.equal(sub.plan_key, "platform_monthly_v1");
  // Builder columns are gone; the legacy USD payment row survived.
  const [legacy] = await rows("select status,currency from public.jd_billing_payments where provider_reference='JDBREHEARSAL_LEGACY'");
  assert.equal(legacy.currency, "USD");
});

test("re-applying the migration after a rollback succeeds (forward-only is re-runnable)", async () => {
  const applied = await applyAsMigration(read(MIGRATION));
  assert.equal(applied.ok, true, applied.error?.message || "second apply failed");
  const found = await currencyConstraints();
  assert.equal(found.every((row) => /'NGN'/.test(row.def) && /'USD'/.test(row.def)), true);
});

test("the definition-based drop also handles a differently-named currency check", async () => {
  // Simulate a database built from a different baseline where the USD-only
  // constraint was created with an explicit, non-standard name. A name-only
  // migration would silently leave it in place and NGN writes would fail.
  // DDL needs the schema owner, not service_role.
  await db.exec(`
    alter table public.jd_billing_payments drop constraint jd_billing_payments_currency_check;
    alter table public.jd_billing_payments add constraint custom_billing_currency_guard check (currency = 'USD');
  `);
  const current = await currencyConstraints();
  assert.ok(current.some((row) => row.conname === "custom_billing_currency_guard"), "precondition");

  // Re-apply just the constraint section of the migration.
  const migration = read(MIGRATION);
  const start = migration.indexOf("do $currency$");
  const end = migration.indexOf("-- 2. Plan and duration persisted against the payment");
  assert.ok(start > 0 && end > start, "constraint section must be locatable");
  const applied = await applyAsMigration(migration.slice(start, end));
  assert.equal(applied.ok, true, applied.error?.message || "constraint section failed");

  const after = await currencyConstraints();
  assert.equal(after.some((row) => row.conname === "custom_billing_currency_guard"), false,
    "a leftover USD-only guard must be removed regardless of its name");
  assert.equal(after.every((row) => /'NGN'/.test(row.def)), true);
});

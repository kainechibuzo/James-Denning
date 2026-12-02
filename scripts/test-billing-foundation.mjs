import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [migration, rollback, endpoint, config, finalisation, finalisationRollback, builderMigration, builderRollback] = await Promise.all([
  readFile(new URL("../supabase/migrations/20261124135133_jd_commercial_billing.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/rollback/20261120084500_jd_commercial_billing.rollback.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/functions/jd-billing/index.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/config/billing.mjs", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/20261126082931_jd_billing_payment_finalization.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/rollback/20261120130000_jd_billing_payment_finalization.rollback.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/20261201120000_jd_builder_ngn_plans.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/rollback/20261201120000_jd_builder_ngn_plans.rollback.sql", import.meta.url), "utf8"),
]);

test("commercial billing tables are tenant-scoped and unavailable to browser roles", () => {
  for (const table of ["jd_billing_subscriptions", "jd_billing_invoices", "jd_billing_invoice_lines", "jd_billing_payments", "jd_billing_webhook_receipts", "jd_billing_events"]) {
    assert.match(migration, new RegExp(`create table public\\.${table}\\b`));
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(migration, /from public, anon, authenticated/);
  assert.match(migration, /grant select, insert, update, delete[\s\S]*to service_role/);
});

test("trial start is owner/admin-only, one-time per tenant, and request-idempotent", () => {
  assert.match(migration, /jd_billing_start_trial\(p_actor_id uuid, p_request_id uuid\)/);
  assert.match(migration, /security invoker/);
  assert.doesNotMatch(migration, /security definer/i);
  assert.match(migration, /unique\(school_id, request_id\)/);
  assert.match(migration, /source_webhook_receipt_id uuid references public\.jd_billing_webhook_receipts/);
  assert.match(migration, /role in \('owner','admin'\)/);
  assert.match(migration, /on conflict \(school_id\) do nothing/);
  assert.match(migration, /unique index jd_billing_events_request/);
  assert.match(migration, /interval '3 days'/);
  assert.match(migration, /grant execute on function public\.jd_billing_start_trial\(uuid,uuid\) to service_role/);
  assert.match(rollback, /drop function public\.jd_billing_start_trial\(uuid,uuid\)/);
});

test("billing endpoint derives identity from verified JWT and never trusts browser tenant IDs", () => {
  assert.match(endpoint, /auth\.auth\.getUser\(token\)/);
  assert.match(endpoint, /\.eq\("id", authData\.user\.id\)/);
  assert.match(endpoint, /\["owner", "admin"\]\.includes\(profile\.role\)/);
  assert.match(endpoint, /\.eq\("school_id", profile\.school_id\)/);
  assert.doesNotMatch(endpoint, /body\.school_id|body\.tenant_id|body\.actor_id/);
});

test("Paystack checkout is server-initialised and transaction verification is strict", () => {
  assert.match(endpoint, /PAYSTACK_SECRET_KEY/);
  assert.match(endpoint, /api\.paystack\.co\/transaction\/initialize/);
  assert.match(endpoint, /api\.paystack\.co\/transaction\/verify/);
  assert.match(endpoint, /verifyTransaction\(\{ transaction: verifyResult\.data/);
  assert.match(endpoint, /requireBuilderPlan\(body\.planKey\)/);
  assert.match(endpoint, /billing_checkout_in_progress/);
  assert.match(config, /checkoutEnabled: false/);
  assert.match(config, /paymentCollectionEnabled: false/);
  assert.match(config, /employeeUsageChargingEnabled: false/);
});

test("the recurring Paystack plan dependency is removed from Builder checkout", () => {
  assert.doesNotMatch(endpoint, /PAYSTACK_PLATFORM_PLAN_CODE/);
  assert.doesNotMatch(endpoint, /api\.paystack\.co\/plan\//);
  assert.doesNotMatch(endpoint, /plan: planCode/);
  assert.match(endpoint, /JD_BILLING_CHECKOUT_ENABLED/);
  assert.match(endpoint, /buildCheckoutRequest\(/);
  assert.match(endpoint, /amount_minor: plan\.amountMinor/);
  assert.match(endpoint, /currency: plan\.currency/);
  assert.match(endpoint, /\.eq\("school_id", profile\.school_id\)\.eq\("status", "pending"\)/);
  assert.match(endpoint, /resolvePendingCheckout\(/);
});

test("pending checkout attempts are unique per workspace and stale attempts are reconciled before replacement", () => {
  assert.ok(migration.includes("create unique index jd_billing_one_pending_payment_per_school"));
  assert.ok(migration.includes("where status='pending'"));
  assert.ok(endpoint.includes("resolvePendingCheckout({ pending: pendingCheckout, plan })"));
  assert.ok(endpoint.includes("30 * 60 * 1000"), "abandoned window is preserved");
  assert.ok(endpoint.includes("/transaction/verify/"));
  assert.ok(endpoint.includes("reconcilePendingCheckout("));
  assert.ok(endpoint.includes("jd_billing_finalize_payment"));
  assert.ok(endpoint.includes("billing_stale_checkout_unresolved"));
});

test("payment and subscription state are finalised atomically with an append-only audit event", () => {
  assert.match(builderMigration, /create or replace function public\.jd_billing_finalize_payment/);
  assert.match(builderMigration, /for update/);
  assert.match(builderMigration, /payment\.amount_minor<>p_amount_minor/);
  assert.match(builderMigration, /update public\.jd_billing_payments/);
  assert.match(builderMigration, /update public\.jd_billing_subscriptions/);
  assert.match(builderMigration, /insert into public\.jd_billing_events/);
  assert.match(builderMigration, /to service_role/);
  assert.match(builderMigration, /jd_billing_finalize_payment\(uuid,text,bigint,text,timestamptz,text,uuid,uuid\)/);
  assert.match(builderMigration, /school_id,actor_id,source_webhook_receipt_id/);
  assert.match(endpoint, /rpc\("jd_billing_finalize_payment"/);
  assert.match(builderRollback, /create or replace function public\.jd_billing_finalize_payment/);
});

test("verified payments create one paid platform invoice in the same transaction", () => {
  assert.match(builderMigration, /insert into public\.jd_billing_invoices/);
  assert.match(builderMigration, /insert into public\.jd_billing_invoice_lines/);
  assert.match(builderMigration, /invoice_id=invoice\.id/);
  assert.match(builderMigration, /'invoice\.paid'/);
  assert.match(finalisation, /jd_billing_invoice_lines_one_platform_per_invoice/);
  assert.match(finalisationRollback, /drop index if exists public\.jd_billing_invoice_lines_one_platform_per_invoice/);
});

test("Builder finalisation reads the persisted plan and duration, never caller pricing", () => {
  assert.match(builderMigration, /payment\.plan_key is not null/);
  assert.match(builderMigration, /catalogue_amount := public\.jd_builder_plan_amount\(payment\.plan_key\)/);
  assert.match(builderMigration, /catalogue_months := public\.jd_builder_plan_months\(payment\.plan_key\)/);
  assert.match(builderMigration, /payment\.period_months/);
  assert.match(builderMigration, /make_interval\(months => catalogue_months\)/);
  // The finalisation signature keeps its original parameters: plan and
  // duration are never accepted from the caller.
  assert.match(builderMigration, /create or replace function public\.jd_billing_finalize_payment\(\s*p_school_id uuid,\s*p_reference text,\s*p_amount_minor bigint,\s*p_currency text,\s*p_paid_at timestamptz,\s*p_customer_code text default null,\s*p_actor_id uuid default null,\s*p_source_webhook_receipt_id uuid default null\s*\)/);
  assert.doesNotMatch(builderMigration, /jd_billing_finalize_payment\([^)]*p_plan_key/);
});

test("a paid prepaid period never resets remaining time and never schedules a renewal", () => {
  assert.match(builderMigration, /subscription\.current_period_end > effective_paid_at then\s+period_start := subscription\.current_period_end/);
  assert.match(builderMigration, /else\s+period_start := effective_paid_at/);
  assert.match(builderMigration, /next_payment_at=case when is_builder then null else next_payment_at end/);
  assert.match(builderMigration, /cancel_at_period_end=case when is_builder then false else cancel_at_period_end end/);
});

test("duplicate finalisation is idempotent in SQL", () => {
  assert.match(builderMigration, /if payment\.status='succeeded' then/);
  assert.match(builderMigration, /'reused',true/);
  assert.match(builderMigration, /on conflict \(school_id,idempotency_key\) do nothing/);
});

test("subscription cancellation is provider-confirmed, tenant-scoped and keeps the paid period", () => {
  assert.match(finalisation, /jd_billing_mark_subscription_cancelled/);
  assert.match(finalisation, /provider_subscription_code is distinct from p_subscription_code/);
  assert.match(finalisation, /cancel_at_period_end=paid_period_remaining/);
  assert.match(finalisation, /subscription\.cancelled/);
  assert.match(finalisationRollback, /drop function public\.jd_billing_mark_subscription_cancelled/);
});

test("release documentation matches the applied production state", async () => {
  // The docs claimed the NGN migration was "rehearsed, not applied" and that
  // checkout was disabled, long after both were false. A stale status note next
  // to an applied migration is how someone later re-runs or skips it.
  const { readFile } = await import("node:fs/promises");
  const doc = await readFile(new URL("../documentation/JD_COMMERCIAL_BILLING.md", import.meta.url), "utf8");
  const migrations = await readFile(new URL("../supabase/migrations/README.md", import.meta.url), "utf8");

  for (const text of [doc, migrations]) {
    assert.doesNotMatch(text, /rehearsed, not applied/i, "docs must not claim the migration is unapplied");
    assert.doesNotMatch(text, /JD_BILLING_CHECKOUT_ENABLED=false.*(default)/i, "checkout is enabled in production");
  }

  // The production status section must exist and state the live facts.
  assert.match(doc, /## Production status/);
  assert.match(doc, /Applied\./);
  assert.match(doc, /\| `JD_BILLING_CHECKOUT_ENABLED` \| `true` \|/);
  // The webhook gap must stay documented until receipts actually arrive.
  assert.match(doc, /jd_billing_webhook_receipts/);
  assert.match(doc, /payment\.webhook_verified/);
  // Documentation must not claim a migration-history stamp it does not have.
  assert.match(doc, /not in Supabase's migration history/);
});

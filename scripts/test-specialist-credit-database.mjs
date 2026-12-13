// Prepaid specialist credit (December 2026). Rehearses
// 20261212210000_jd_specialist_prepaid_credit.sql in isolated PGlite on top of
// the real billing chain (plans, payments, invoices) and the real specialist
// chain (quotes, approvals, runs, hires): NGN 500 a report, top-ups that add
// to the balance once, holds on approval, a charge only for a delivered
// report, hires that draw on their own hold, waiting for credit, reports-a-day
// caps, the summary without chat time, privileges, rollback and re-apply.
// Only pgmq, pg_cron and the worker wake-up are stubbed.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const MIGRATION = 'supabase/migrations/20261212210000_jd_specialist_prepaid_credit.sql';
const ROLLBACK = 'supabase/migration_rollbacks/20261212210000_jd_specialist_prepaid_credit.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), outsider = id(4), tenant = id(10), otherTenant = id(11);
const db = new PGlite();
let n = 1000;
const req = () => id(n++);
const TASK = 'Map the five closest competitors for our Lagos attendance app and compare their prices.';
const BRIEF = 'Turn our attendance app idea into screens, components and starter code a developer can build from.';
const PLAN4 = ['Screens and routes', 'Key user flows', 'Component inventory', 'Starter code'];
const PRICE = 50000;
const CHANGED = ['jd_billing_finalize_payment', 'jd_specialist_proposal_create', 'jd_specialist_proposal_approve',
  'jd_specialist_run_settle', 'jd_specialist_run_status', 'jd_specialist_hire_receipt', 'jd_specialist_hire_create',
  'jd_specialist_hire_dispatch', 'jd_specialist_hire_add_work', 'jd_specialist_hire_list', 'jd_read_billing_summary'];
const before_ = {};
let legacyOpen, legacyFinished;

const extract = (source, pattern, label) => {
  const match = source.match(pattern);
  assert.ok(match, `could not extract ${label}`);
  return match[0];
};
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const functionDefs = async () => Object.fromEntries((await db.query(
  `select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = any($1::text[])`, [CHANGED])).rows.map((row) => [row.proname, row.def]));

async function initialise() {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create table schools(id uuid primary key);
    create table profiles(id uuid primary key, school_id uuid, role text not null, full_name text, email text);
    create schema extensions;
    create function extensions.digest(data bytea, algorithm text) returns bytea language sql immutable as $$select sha256(data)$$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table public.jd_organisation_blueprints(id uuid primary key);
    create schema pgmq; create sequence pgmq.message_seq;
    create table pgmq.sent(msg_id bigint primary key, queue_name text not null, message jsonb not null);
    create function pgmq.send(queue_name text, msg jsonb) returns bigint language plpgsql as $$
      declare v bigint := nextval('pgmq.message_seq'); begin insert into pgmq.sent values (v, queue_name, msg); return v; end $$;
    create schema cron;
    create table cron.job(jobid bigserial primary key, jobname text unique, schedule text, command text);
    create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
      insert into cron.job(jobname, schedule, command) values (job_name, schedule, command)
      on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
    create function cron.unschedule(job_name text) returns boolean language sql as $$
      delete from cron.job where jobname = job_name returning true $$;
    create function public.jd_dispatch_tick() returns jsonb language sql as $$ select jsonb_build_object('tick', 'dispatched') $$;
  `);
  // The real billing chain: subscriptions, payments, invoices, the plan finaliser.
  for (const file of ['20261124135133_jd_commercial_billing.sql', '20261126082931_jd_billing_payment_finalization.sql', '20261201120000_jd_builder_ngn_plans.sql']) {
    await db.exec(read(`supabase/migrations/${file}`));
  }
  const automation = read('supabase/migrations/20261111085143_jd_autonomous_automation.sql');
  for (const table of ['jd_conversations', 'jd_messages', 'jd_automation_runs', 'jd_automation_steps', 'jd_approvals', 'jd_audit_events']) {
    await db.exec(extract(automation, new RegExp(`create table if not exists public\\.${table} \\([\\s\\S]*?\\n\\);`), table));
  }
  await db.exec(`
    alter table public.jd_messages add column if not exists created_by_agent boolean not null default false;
    alter table public.jd_automation_runs add column if not exists created_by_agent boolean not null default true;
    alter table public.jd_conversations add column if not exists project_id uuid;
  `);
  const jobs = read('supabase/migrations/20261111085150_jd_durable_execution_jobs.sql');
  await db.exec(extract(jobs, /create table if not exists public\.jd_execution_jobs \([\s\S]*?\n\);/, 'jd_execution_jobs'));
  await db.exec(extract(jobs, /create or replace function public\.jd_enqueue_execution_job\(p_run_id uuid\)[\s\S]*?\n\$\$;/, 'jd_enqueue_execution_job'));
  await db.exec(read('supabase/migrations/20261121084947_jd_conversation_interactions.sql'));
  const portfolio = read('supabase/migrations/20261129222357_jd_business_portfolio.sql');
  await db.exec(extract(portfolio, /create table if not exists public\.jd_businesses \([\s\S]*?\n\);/, 'jd_businesses'));
  await db.exec('alter table public.jd_conversations add column if not exists business_id uuid references public.jd_businesses(id) on delete set null;');
  await db.exec(extract(portfolio, /create or replace function public\.jd_link_conversation_business\([\s\S]*?\n\$\$;/, 'jd_link_conversation_business'));
  const control = read('supabase/migrations/20261123164820_jd_workforce_control_centre.sql');
  await db.exec(extract(control, /create table public\.jd_workforce_teams \([\s\S]*?\n\);/, 'jd_workforce_teams'));
  const assignments = read('supabase/migrations/20261123133630_jd_workforce_assignments.sql');
  await db.exec(extract(assignments, /create table public\.jd_workforce_assignments \([\s\S]*?\n\);/, 'jd_workforce_assignments'));
  await db.exec('alter table public.jd_workforce_assignments add column employee_id uuid, add column team_id uuid;');
  for (const file of [
    '20261122073215_jd_skills_catalog.sql',
    '20261122190743_jd_skills_autonomous.sql',
    '20261122222208_jd_discovery_autonomy.sql',
    '20261124135136_jd_specialist_run_approval_billing.sql',
    '20261124175427_jd_specialist_quote_only_estimates.sql',
    '20261202120000_jd_agentic_naira_pricing.sql',
    '20261202133000_jd_specialist_safe_settlement_recovery.sql',
    '20261206200000_jd_specialist_hires.sql',
    '20261207230000_jd_specialist_run_feed.sql',
    '20261208090000_jd_specialist_hire_continuous.sql',
    '20261208200000_jd_specialist_run_report_downloads.sql',
    '20261208210000_jd_specialist_hire_previous_report.sql',
    '20261209100000_jd_outreach_specialist_role.sql',
  ]) await db.exec(read(`supabase/migrations/${file}`));

  await db.query('insert into schools values ($1), ($2)', [tenant, otherTenant]);
  for (const [who, school, role] of [[owner, tenant, 'owner'], [admin, tenant, 'admin'], [manager, tenant, 'manager'], [outsider, otherTenant, 'owner']]) {
    await db.query('insert into auth.users values ($1)', [who]);
    await db.query('insert into profiles(id, school_id, role, full_name) values ($1, $2, $3, $4)', [who, school, role, 'Synthetic actor']);
  }
  await db.query(`insert into jd_billing_subscriptions(school_id, provider, plan_key, status, currency, amount_minor, current_period_start, current_period_end)
    values ($1, 'paystack', 'platform_monthly_v1', 'active', 'USD', 1900, clock_timestamp() - interval '1 day', clock_timestamp() + interval '20 days')`, [tenant]);
  await db.query("insert into jd_workspace_autonomy(school_id, mode, spend_ceiling_seconds, agentic_rate_minor_per_hour, currency, updated_by) values ($1, 'autonomous', 86400, 150000, 'NGN', $2)", [tenant, owner]);

  // Hires approved before this migration, priced by the hour.
  legacyOpen = await rpc('jd_specialist_hire_create', [owner, req(), 'software_engineer', BRIEF, null, 'continuous', 900, 4 * 3600, inDays(7), 'Africa/Lagos', 150000, ['Screens and routes', 'Key user flows', 'Component inventory'], 'role']);
  legacyFinished = await rpc('jd_specialist_hire_create', [owner, req(), 'research_analyst', BRIEF, null, 'daily', 900, 3600, inDays(3), 'Africa/Lagos', 150000, null, null]);
  await db.query("update jd_specialist_hires set status = 'finished', status_reason = 'ended', next_run_at = null where id = $1", [legacyFinished.hire_id]);

  Object.assign(before_, await functionDefs());
  await db.exec(read(MIGRATION));
}

before(initialise);
after(() => db.close());

async function rpc(name, args) {
  await db.exec('set role service_role');
  try {
    const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) as result`;
    return (await db.query(sql, args.map((x) => (x !== null && typeof x === 'object' && !(x instanceof Date) ? JSON.stringify(x) : x)))).rows[0].result;
  } finally {
    await db.exec('reset role');
  }
}
const expectFail = async (promise, code, pattern) => {
  try { await promise; } catch (error) {
    if (code && error.code !== code) throw Error(`Expected ${code}, got ${error.code || '(none)'}: ${error.message}`);
    if (pattern) assert.match(error.message, pattern);
    return error;
  }
  throw Error(`Expected failure ${code || ''} but the call succeeded`);
};
function inDays(days) { return new Date(Date.now() + days * 86400000).toISOString(); }
const charging = (on) => db.query('update jd_specialist_credit_policy set charging_enabled = $1', [on]);
const credit = () => rpc('jd_specialist_credit_state', [tenant]);
const entries = async () => (await db.query('select kind, amount_minor::int, balance_after_minor::int, idempotency_key from jd_specialist_credit_entries where school_id = $1 order by created_at', [tenant])).rows;
const hireRow = (hireId) => one('select * from jd_specialist_hires where id = $1', [hireId]);
const due = (hireId) => db.query("update jd_specialist_hires set next_run_at = clock_timestamp() - interval '1 second' where id = $1", [hireId]);
// Owner-side reset between tests: no money left over, nothing open.
async function resetCredit() {
  await db.query("update jd_specialist_hires set status = 'stopped', status_reason = 'stopped_by_user', waiting_reason = null, next_run_at = null where school_id = $1 and status in ('active','paused')", [tenant]);
  await db.query("update jd_specialist_run_proposals set status = 'expired' where school_id = $1 and status in ('awaiting_approval','approved','linked','running')", [tenant]);
  await db.query("update jd_automation_runs set status = 'completed' where school_id = $1 and status in ('queued','planning','running')", [tenant]);
  await db.query('update jd_specialist_credit_accounts set balance_minor = 0 where school_id = $1', [tenant]);
}

// A paid Paystack checkout for a credit pack, finalised the way jd-billing does.
let paymentSeq = 0;
async function pendingTopUp(pack = 'credit_2500', amount = {credit_1000: 100000, credit_2500: 250000, credit_5000: 500000, credit_10000: 1000000}[pack]) {
  const reference = `JDCTEST${String(++paymentSeq).padStart(6, '0')}`;
  await db.query(`insert into jd_billing_payments(school_id, provider, provider_reference, request_id, amount_minor, currency, status, purpose, credit_pack_key)
    values ($1, 'paystack', $2, gen_random_uuid(), $3, 'NGN', 'pending', 'specialist_credit', $4)`, [tenant, reference, amount, pack]);
  return {reference, amount};
}
async function topUp(pack = 'credit_2500') {
  const {reference, amount} = await pendingTopUp(pack);
  return rpc('jd_specialist_credit_finalize_topup', [tenant, reference, amount, 'NGN', new Date().toISOString(), 'CUS_test', owner, null]);
}

// A one-off specialist run, through the real quote, approval, start and settlement.
async function quote(role = 'research_analyst', seconds = 900) {
  return rpc('jd_specialist_proposal_create', [owner, req(), role, TASK, seconds, seconds]);
}
const approve = (proposal) => rpc('jd_specialist_proposal_approve', [owner, req(), proposal.proposal_id, 'approve']);
async function launch(proposal) {
  const submission = await rpc('jd_submit_chat_request', [tenant, owner, null, `run-${n++}`, 'Specialist run', 'routine', null, null, 'chat']);
  const run = submission.run.id;
  await rpc('jd_specialist_proposal_link_run', [owner, req(), proposal.proposal_id, run]);
  return run;
}
async function finish(run, role, outcome = 'completed') {
  await rpc('jd_specialist_run_start', [owner, run, role, `call-${n++}`]);
  const settled = await rpc('jd_specialist_run_settle', [owner, run, outcome]);
  await db.query("update jd_automation_runs set status = $2, completed_at = clock_timestamp(), updated_at = clock_timestamp() - interval '5 minutes' where id = $1",
    [run, outcome === 'completed' ? 'completed' : 'failed']);
  return settled;
}
async function hireRound(hireId, role, outcome = 'completed') {
  await due(hireId);
  const round = await rpc('jd_specialist_hire_dispatch', [hireId]);
  if (round.outcome !== 'dispatched') return {round};
  const settled = await finish(round.run_id, role, outcome);
  return {round, settled};
}
const hire = (over = {}) => {
  const o = {request: req(), role: 'software_engineer', cadence: 'continuous', round: 900, daily: 4 * 3600, ends: inDays(7), plan: PLAN4, source: 'role', ...over};
  return rpc('jd_specialist_hire_create', [owner, o.request, o.role, BRIEF, null, o.cadence, o.round, o.daily, o.ends, 'Africa/Lagos', 150000, o.plan, o.source]);
};

test('charging starts off: a quote is one report at NGN 500, and nothing is held or taken', async () => {
  const policy = await one('select charging_enabled, price_per_report_minor::int as price, currency from jd_specialist_credit_policy');
  assert.deepEqual(policy, {charging_enabled: false, price: PRICE, currency: 'NGN'});

  for (const seconds of [900, 3600]) {
    const q = await quote('research_analyst', seconds);
    assert.equal(q.status, 'awaiting_approval');
    assert.equal(Number(q.estimated_amount_minor), PRICE, 'the price does not depend on the time cap');
    assert.equal(q.charging_enabled, false);
    assert.equal(q.credit_sufficient, true, 'with charging off nothing is blocked');
    assert.equal(q.pricing_policy, 'specialist-report-v1');
    assert.equal(q.hiring_enabled, false);
    assert.equal(q.execution_enabled, false);
  }
  const q = await quote();
  const approved = await approve(q);
  assert.equal(approved.status, 'approved');
  assert.equal(approved.credit_source, null);
  assert.equal(approved.charging_enabled, false);
  const run = await launch(q);
  const settled = await finish(run, 'research_analyst');
  assert.equal(settled.status, 'completed');
  assert.equal(Number(settled.actual_amount_minor), PRICE, 'a delivered report is valued at the per-report price');
  assert.equal(Number(settled.charged_minor), 0);
  assert.equal(settled.charging_enabled, false);
  const status = await rpc('jd_specialist_run_status', [owner, run]);
  assert.equal(Number(status.actual_amount_minor), PRICE);
  assert.equal(status.charging_enabled, false);
  assert.deepEqual(await entries(), []);
  const state = await credit();
  assert.deepEqual([state.balance_minor, state.reserved_minor, state.available_minor], [0, 0, 0]);

  const summary = await rpc('jd_read_billing_summary', [owner]);
  assert.equal(summary.charging_enabled, false);
  assert.equal(summary.pricing_policy, 'specialist-report-v1');
  assert.equal(summary.reports_completed, 1);
  assert.equal(Number(summary.would_cost_minor), PRICE);
  assert.equal(Number(summary.charged_minor), 0);
  assert.equal(Number(summary.amount_minor_actual), PRICE);
  assert.equal(summary.chat_time_included, true);
  assert.equal(summary.hiring_enabled, false);
  assert.equal(summary.execution_enabled, false);
  assert.deepEqual(summary.credit, {...summary.credit, balance_minor: 0, charging_enabled: false, price_per_report_minor: PRICE});
  const def = (await one("select pg_get_functiondef('public.jd_read_billing_summary(uuid)'::regprocedure) as def")).def;
  assert.doesNotMatch(def, /jd_agent_time_ledger/, 'JD\'s own chat time is never counted');
  await resetCredit();
});

test('a top-up adds its pack to the balance once, gets an invoice, and can never be finalised as a plan', async () => {
  // A top-up row must be a catalogue pack in NGN, never a plan.
  await expectFail(db.query(`insert into jd_billing_payments(school_id, provider, provider_reference, request_id, amount_minor, currency, status, purpose, credit_pack_key, plan_key, period_months)
    values ($1, 'paystack', 'JDCBADPLAN01', gen_random_uuid(), 2990000, 'NGN', 'failed', 'specialist_credit', 'credit_2500', 'builder_1m', 1)`, [tenant]), '23514');
  await expectFail(db.query(`insert into jd_billing_payments(school_id, provider, provider_reference, request_id, amount_minor, currency, status, purpose, credit_pack_key)
    values ($1, 'paystack', 'JDCBADPACK01', gen_random_uuid(), 250000, 'NGN', 'failed', 'specialist_credit', 'airtime')`, [tenant]), '23514');
  await expectFail(db.query(`insert into jd_billing_payments(school_id, provider, provider_reference, request_id, amount_minor, currency, status, purpose, credit_pack_key)
    values ($1, 'paystack', 'JDCBADUSD01', gen_random_uuid(), 250000, 'USD', 'failed', 'specialist_credit', 'credit_2500')`, [tenant]), '23514');
  await expectFail(db.query(`insert into jd_billing_payments(school_id, provider, provider_reference, request_id, amount_minor, currency, status, credit_pack_key)
    values ($1, 'paystack', 'JDCBADPLAN02', gen_random_uuid(), 250000, 'NGN', 'failed', 'credit_2500')`, [tenant]), '23514');

  const {reference, amount} = await pendingTopUp('credit_2500');
  // Only one payment may be pending: a plan checkout waits for the top-up.
  await expectFail(db.query(`insert into jd_billing_payments(school_id, provider, provider_reference, request_id, amount_minor, currency, status, plan_key, period_months)
    values ($1, 'paystack', 'JDBPENDING01', gen_random_uuid(), 2990000, 'NGN', 'pending', 'builder_1m', 1)`, [tenant]), '23505');
  // The plan finaliser refuses a top-up outright.
  await expectFail(rpc('jd_billing_finalize_payment', [tenant, reference, amount, 'NGN', new Date().toISOString(), null, owner, null]), '22023', /finalised separately/);
  await expectFail(rpc('jd_specialist_credit_finalize_topup', [tenant, reference, amount + 100, 'NGN', null, null, owner, null]), '22023');
  await expectFail(rpc('jd_specialist_credit_finalize_topup', [tenant, reference, amount, 'USD', null, null, owner, null]), '22023');
  await expectFail(rpc('jd_specialist_credit_finalize_topup', [otherTenant, reference, amount, 'NGN', null, null, owner, null]), 'P0002');

  const first = await rpc('jd_specialist_credit_finalize_topup', [tenant, reference, amount, 'NGN', new Date().toISOString(), 'CUS_test', owner, null]);
  assert.equal(first.verified, true);
  assert.equal(first.reused, false);
  assert.equal(first.purpose, 'specialist_credit');
  assert.equal(Number(first.balance_minor), 250000);
  assert.match(first.invoice_number, /^JDC-\d{6}-[0-9A-F]{32}$/);
  const again = await rpc('jd_specialist_credit_finalize_topup', [tenant, reference, amount, 'NGN', new Date().toISOString(), 'CUS_test', owner, null]);
  assert.equal(again.reused, true);
  assert.equal(Number(again.balance_minor), 250000, 'a duplicate webhook or second verify adds nothing');

  const payment = await one('select status, invoice_id from jd_billing_payments where provider_reference = $1', [reference]);
  assert.equal(payment.status, 'succeeded');
  const invoice = await one('select status, currency, total_minor::int, period_end from jd_billing_invoices where id = $1', [payment.invoice_id]);
  assert.deepEqual(invoice, {status: 'paid', currency: 'NGN', total_minor: 250000, period_end: null});
  const line = await one('select line_type, amount_minor::int from jd_billing_invoice_lines where invoice_id = $1', [payment.invoice_id]);
  assert.deepEqual(line, {line_type: 'specialist_credit', amount_minor: 250000});
  const subscription = await one('select status, plan_key from jd_billing_subscriptions where school_id = $1', [tenant]);
  assert.deepEqual(subscription, {status: 'active', plan_key: 'platform_monthly_v1'}, 'a top-up never touches the plan');
  assert.deepEqual((await entries()).map((e) => [e.kind, e.amount_minor, e.balance_after_minor]), [['topup', 250000, 250000]]);
  // Top-ups work whether or not charging is on (this one ran with it off).
  assert.equal((await credit()).charging_enabled, false);
  await resetCredit();
});

test('with charging on, approval holds NGN 500, a delivered report takes it, and a run that fails takes nothing', async () => {
  await charging(true);
  const earlier = (await entries()).length;
  try {
    await topUp('credit_1000'); // NGN 1,000: two reports
    const a = await quote();
    assert.equal(a.charging_enabled, true);
    assert.equal(a.credit_sufficient, true);
    const held = await approve(a);
    assert.equal(held.credit_source, 'account');
    assert.equal(Number(held.credit_hold_minor), PRICE);
    let state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor, state.available_minor], [100000, PRICE, 50000]);

    const settledA = await finish(await launch(a), 'research_analyst');
    assert.equal(settledA.status, 'completed');
    assert.equal(Number(settledA.charged_minor), PRICE);
    assert.equal(settledA.charging_enabled, true);
    state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor, state.available_minor], [50000, 0, 50000]);

    // Settling again (a retried worker) takes nothing more.
    const runA = (await one('select run_id from jd_specialist_run_proposals where id = $1', [a.proposal_id])).run_id;
    const replay = await rpc('jd_specialist_run_settle', [owner, runA, 'completed']);
    assert.equal(Number(replay.charged_minor), PRICE);
    assert.equal((await credit()).balance_minor, 50000);

    // Failed, timed out and unknown runs release their hold.
    for (const outcome of ['failed', 'timed_out', 'unknown']) {
      const q = await quote();
      await approve(q);
      assert.equal((await credit()).reserved_minor, PRICE);
      const settled = await finish(await launch(q), 'research_analyst', outcome);
      assert.notEqual(settled.status, 'completed');
      assert.equal(Number(settled.charged_minor), 0);
      assert.equal(Number(settled.actual_amount_minor), 0);
      state = await credit();
      assert.deepEqual([state.balance_minor, state.reserved_minor], [50000, 0], outcome);
    }
    // A run the worker abandoned is reconciled to nothing, hold released.
    const orphan = await quote();
    await approve(orphan);
    const orphanRun = await launch(orphan);
    await rpc('jd_specialist_run_start', [owner, orphanRun, 'research_analyst', 'call-orphan']);
    await db.query("update jd_specialist_run_proposals set started_at = clock_timestamp() - interval '5 minutes' where id = $1", [orphan.proposal_id]);
    await db.query("update jd_automation_runs set status = 'failed' where id = $1", [orphanRun]);
    assert.equal((await credit()).reserved_minor, PRICE);
    assert.equal(await rpc('jd_specialist_run_reconcile_terminal', [100]), 1);
    assert.deepEqual([(await credit()).balance_minor, (await credit()).reserved_minor], [50000, 0]);

    // An approval left unused holds nothing once it expires.
    const idle = await quote();
    await approve(idle);
    assert.equal((await credit()).available_minor, 0);
    // ...and while it holds the last NGN 500, the next approval is refused.
    const short = await quote();
    assert.equal(short.credit_sufficient, false);
    assert.equal(Number(short.credit_available_minor), 0);
    await expectFail(approve(short), 'JD402', /Not enough specialist credit/);
    assert.equal((await one('select status from jd_specialist_run_proposals where id = $1', [short.proposal_id])).status, 'awaiting_approval', 'a refused approval changes nothing');
    await db.query("update jd_specialist_run_proposals set expires_at = clock_timestamp() - interval '1 second' where id = $1", [idle.proposal_id]);
    assert.equal((await credit()).available_minor, 50000);

    // The ledger: the top-up and one charge, each once, never below zero.
    assert.deepEqual((await entries()).slice(earlier).map((e) => [e.kind, e.amount_minor, e.balance_after_minor]), [['topup', 100000, 100000], ['capture', -50000, 50000]]);
    const summary = await rpc('jd_read_billing_summary', [owner]);
    assert.equal(summary.charging_enabled, true);
    assert.equal(Number(summary.charged_minor), PRICE);
    assert.equal(summary.credit.balance_minor, 50000);
  } finally {
    await charging(false);
    await resetCredit();
  }
});

test('a hire holds its whole cap; its rounds draw on it, never hold twice, and what is left is released', async () => {
  await charging(true);
  try {
    await topUp('credit_2500');
    await topUp('credit_1000'); // NGN 3,500
    // Four parts and a final review: five reports, NGN 2,500.
    const receipt = await hire();
    assert.equal(Number(receipt.max_total_amount_minor), 5 * PRICE);
    assert.equal(receipt.max_reports_total, 5);
    assert.equal(receipt.max_reports_per_day, 16, '4 hours of 15-minute rounds: up to 16 reports a day');
    assert.equal(Number(receipt.max_daily_amount_minor), 16 * PRICE);
    assert.equal(Number(receipt.credit_reserved_minor), 5 * PRICE);
    assert.equal(Number(receipt.credit_held_minor), 5 * PRICE);
    assert.equal(receipt.charging_enabled, true);
    let state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor, state.available_minor], [350000, 250000, 100000]);

    // A hire bigger than what is left is refused, and nothing is created.
    const count = Number((await one('select count(*) from jd_specialist_hires')).count);
    await expectFail(hire({plan: ['One', 'Two', 'Three', 'Four', 'Five']}), 'JD402', /Not enough specialist credit/);
    assert.equal(Number((await one('select count(*) from jd_specialist_hires')).count), count);

    // Part 1 delivered: NGN 500 taken from the hire's hold, no new hold.
    const first = await hireRound(receipt.hire_id, 'software_engineer');
    const proposal = await one('select funding_hire_id, credit_source, credit_hold_minor::int, credit_captured_minor::int from jd_specialist_run_proposals where id = $1', [first.round.proposal_id]);
    assert.deepEqual(proposal, {funding_hire_id: receipt.hire_id, credit_source: 'hire', credit_hold_minor: PRICE, credit_captured_minor: PRICE});
    state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor, state.available_minor], [300000, 200000, 100000]);
    // Part 2 fails: nothing taken, and the hire tries part 2 again on the same hold.
    const second = await hireRound(receipt.hire_id, 'software_engineer', 'failed');
    assert.equal(Number(second.settled.charged_minor), 0);
    state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor], [300000, 200000]);
    const retry = await hireRound(receipt.hire_id, 'software_engineer');
    assert.equal(retry.round.part_number, 2);
    const row = await hireRow(receipt.hire_id);
    assert.deepEqual([Number(row.credit_reserved_minor), Number(row.credit_captured_minor)], [250000, 100000]);
    // A round under way stays held after the hire is stopped; the rest is released.
    await due(receipt.hire_id);
    const third = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
    assert.equal(third.outcome, 'dispatched');
    await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'stop']);
    state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor], [250000, PRICE], 'only the round under way is still held');
    await finish(third.run_id, 'software_engineer');
    state = await credit();
    assert.deepEqual([state.balance_minor, state.reserved_minor, state.available_minor], [200000, 0, 200000]);
    const done = await rpc('jd_specialist_hire_receipt', [receipt.hire_id]);
    assert.equal(done.reports_done, 3);
    assert.equal(Number(done.credit_captured_minor), 150000);
    assert.equal(Number(done.credit_held_minor), 0);
  } finally {
    await charging(false);
    await resetCredit();
  }
});

test('a hire approved before paid charging cannot debit credit without fresh approval', async () => {
  const receipt = await hire({cadence: 'hourly', plan: null, source: null, role: 'research_analyst', daily: 3600, ends: inDays(2)});
  assert.equal(Number(receipt.credit_reserved_minor), 0);
  await charging(true);
  try {
    await topUp('credit_1000');
    const waiting = await hireRound(receipt.hire_id, 'research_analyst');
    assert.equal(waiting.round.reason, 'credit_approval_required');
    assert.equal((await hireRow(receipt.hire_id)).waiting_reason, 'credit_approval_required');
    assert.equal((await credit()).balance_minor, 100000);
    assert.equal(Number((await one('select count(*) from jd_specialist_hire_rounds where hire_id = $1', [receipt.hire_id])).count), 0);
  } finally { await charging(false); await resetCredit(); }
});

test('daily caps count reports, not seconds', async () => {
  const receipt = await hire({cadence: 'hourly', plan: null, source: null, role: 'research_analyst', round: 900, daily: 1800});
  assert.equal(receipt.max_reports_per_day, 2);
  assert.equal(Number(receipt.max_daily_amount_minor), 2 * PRICE);
  for (let i = 0; i < 2; i += 1) assert.equal((await hireRound(receipt.hire_id, 'research_analyst')).round.outcome, 'dispatched');
  // Two short reports (seconds each) still use up the day's two.
  const third = await hireRound(receipt.hire_id, 'research_analyst');
  assert.equal(third.round.outcome, 'waiting');
  assert.equal(third.round.reason, 'daily_cap_reached');
  assert.equal(third.round.reports_today, 2);
  assert.equal((await rpc('jd_specialist_hire_receipt', [receipt.hire_id])).reports_today, 2);
  await resetCredit();
});

test('work cannot be added to an old unpaid hire after charging starts', async () => {
  const receipt = await hire({plan: ['Screens and routes', 'Key user flows']});
  const added = await rpc('jd_specialist_hire_add_work', [owner, req(), receipt.hire_id, ['Component inventory', 'Starter code']]);
  assert.equal(Number(added.credit_reserved_minor), 0);
  await charging(true);
  try {
    await topUp('credit_1000');
    await expectFail(rpc('jd_specialist_hire_add_work', [owner, req(), receipt.hire_id, ['Test plan']]), '40001', /new paid approval/);
    assert.equal((await credit()).balance_minor, 100000);
  } finally { await charging(false); await resetCredit(); }
});

test('open hires are restated per report; finished ones keep their records', async () => {
  const open = await hireRow(legacyOpen.hire_id);
  assert.equal(Number(open.price_per_report_minor), PRICE);
  assert.equal(Number(open.max_total_amount_minor), 4 * PRICE, 'three parts and a review');
  assert.equal(Number(open.max_daily_amount_minor), 16 * PRICE);
  assert.equal(Number(open.rate_minor_per_hour), 150000, 'the hourly rate is kept for older servers');
  const finished = await hireRow(legacyFinished.hire_id);
  assert.equal(finished.price_per_report_minor, null);
  assert.equal(Number(finished.max_total_amount_minor), Number(legacyFinished.max_total_amount_minor));
  const list = await rpc('jd_specialist_hire_list', [owner]);
  assert.equal(Number(list.price_per_report_minor), PRICE);
  assert.equal(list.charging_enabled, false);
  assert.equal(list.pricing_policy, 'specialist-report-v1');
  assert.equal(list.credit.currency, 'NGN');
  assert.equal(Number(list.rate_minor_per_hour), 150000);
});

test('credit tables and functions are closed to clients', async () => {
  for (const sql of ['select * from jd_specialist_credit_accounts', 'select * from jd_specialist_credit_entries', 'select * from jd_specialist_credit_policy',
    `select public.jd_specialist_credit_state('${tenant}')`, `select public.jd_specialist_credit_hold('${tenant}')`,
    `select public.jd_specialist_credit_finalize_topup('${tenant}', 'JDCX0000001', 100000, 'NGN', null, null, null, null)`]) {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      try { await expectFail(db.query(sql), '42501'); } finally { await db.exec('reset role'); }
    }
  }
  for (const table of ['jd_specialist_credit_accounts', 'jd_specialist_credit_entries', 'jd_specialist_credit_policy']) {
    assert.equal((await one('select relrowsecurity from pg_class where relname = $1', [table])).relrowsecurity, true, table);
  }
});

test('the rollback refuses while credit exists, restores every function, and the migration re-applies', async () => {
  await topUp('credit_1000');
  await expectFail(db.exec(read(ROLLBACK)), '55000', /settle it before rolling back/);
  await db.exec(`
    delete from jd_specialist_credit_entries; update jd_specialist_credit_accounts set balance_minor = 0;
    update jd_billing_invoices set status = 'void' where invoice_number like 'JDC-%';
    delete from jd_billing_invoice_lines where line_type = 'specialist_credit';
    update jd_billing_payments set invoice_id = null where purpose = 'specialist_credit';
    delete from jd_billing_invoices where invoice_number like 'JDC-%';
    delete from jd_billing_payments where purpose = 'specialist_credit';
    update jd_specialist_run_proposals set credit_source = null, credit_hold_minor = 0, credit_captured_minor = 0;
    update jd_specialist_hires set credit_captured_minor = 0, credit_reserved_minor = 0;
  `);
  await db.exec(read(ROLLBACK));
  const restored = await functionDefs();
  for (const name of CHANGED) assert.equal(restored[name], before_[name], `${name} is back to its previous body`);
  assert.equal((await one("select to_regclass('public.jd_specialist_credit_accounts') as t")).t, null);
  assert.equal((await one("select count(*)::int as c from information_schema.columns where table_name = 'jd_billing_payments' and column_name = 'purpose'")).c, 0);
  await db.exec(read(MIGRATION));
  const q = await quote();
  assert.equal(Number(q.estimated_amount_minor), PRICE);
  assert.equal((await one('select charging_enabled from jd_specialist_credit_policy')).charging_enabled, false, 're-applied switched off');
});

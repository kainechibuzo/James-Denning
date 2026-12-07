// Standing specialist hires (December 2026): a customer hires a specialist
// directly with a brief and approves its schedule once with hard caps. This
// rehearses the migration (applied to production on 7 December 2026) in isolated PGlite on top of the real
// specialist billing chain (quote -> approve -> chat run -> link -> durable
// job), forward, rollback and re-apply. Only pgmq, pg_cron and the worker
// wake-up (jd_dispatch_tick, which posts over pg_net) are stubbed.
import test, {before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const MIGRATION = 'supabase/migrations/20261206200000_jd_specialist_hires.sql';
const ROLLBACK = 'supabase/migration_rollbacks/20261206200000_jd_specialist_hires.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), outsider = id(4), tenant = id(10), otherTenant = id(11);
const business = id(20), foreignBusiness = id(21);
const db = new PGlite();
let n = 1000;
const req = () => id(n++);
const BRIEF = 'Track competitor pricing for attendance SaaS products in Nigeria and flag changes worth acting on.';

const extract = (source, pattern, label) => {
  const match = source.match(pattern);
  assert.ok(match, `could not extract ${label}`);
  return match[0];
};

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
    create table public.jd_billing_subscriptions(id uuid primary key default gen_random_uuid(), school_id uuid not null unique references public.schools(id), status text not null, currency text not null default 'NGN', trial_ends_at timestamptz, current_period_end timestamptz);
    create table public.jd_organisation_blueprints(id uuid primary key);
    -- Stubs for extensions PGlite does not ship.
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
    create table public.test_ticks(id bigserial primary key, at timestamptz default clock_timestamp());
    create function public.jd_dispatch_tick() returns jsonb language sql as $$
      insert into public.test_ticks default values returning jsonb_build_object('tick', 'dispatched') $$;
  `);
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
  for (const file of [
    '20261122073215_jd_skills_catalog.sql',
    '20261122190743_jd_skills_autonomous.sql',
    '20261122222208_jd_discovery_autonomy.sql',
    '20261124135136_jd_specialist_run_approval_billing.sql',
    '20261124175427_jd_specialist_quote_only_estimates.sql',
    '20261202120000_jd_agentic_naira_pricing.sql',
    '20261202133000_jd_specialist_safe_settlement_recovery.sql',
  ]) await db.exec(read(`supabase/migrations/${file}`));
  await db.exec(read(MIGRATION));

  await db.query('insert into schools values ($1), ($2)', [tenant, otherTenant]);
  for (const [who, school, role] of [[owner, tenant, 'owner'], [admin, tenant, 'admin'], [manager, tenant, 'manager'], [outsider, otherTenant, 'owner']]) {
    await db.query('insert into auth.users values ($1)', [who]);
    await db.query('insert into profiles(id, school_id, role, full_name) values ($1, $2, $3, $4)', [who, school, role, 'Synthetic actor']);
  }
  await db.query("insert into jd_businesses(id, school_id, name) values ($1, $2, 'Lagoon Digital Studio'), ($3, $4, 'Elsewhere Ltd')", [business, tenant, foreignBusiness, otherTenant]);
  await db.query("insert into jd_billing_subscriptions(school_id, status, current_period_end) values ($1, 'active', clock_timestamp() + interval '20 days')", [tenant]);
  await db.query("insert into jd_workspace_autonomy(school_id, mode, spend_ceiling_seconds, agentic_rate_minor_per_hour, currency, updated_by) values ($1, 'autonomous', 3600, 150000, 'NGN', $2)", [tenant, owner]);
}

before(initialise);
// Rounds from earlier tests would otherwise hold the workspace's agent-time
// capacity (3600 s), so each test starts with nothing in flight.
beforeEach(() => db.exec("update jd_specialist_run_proposals set status = 'completed', actual_seconds = 0 where status in ('approved','linked','running')"));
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
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();
const hire = (over = {}) => {
  const o = {actor: owner, request: req(), role: 'research_analyst', brief: BRIEF, business: null, cadence: 'hourly',
    round: 1800, daily: 4 * 3600, ends: inDays(7), tz: 'Africa/Lagos', rate: 150000, ...over};
  return rpc('jd_specialist_hire_create', [o.actor, o.request, o.role, o.brief, o.business, o.cadence, o.round, o.daily, o.ends, o.tz, o.rate]);
};
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const due = (hireId) => db.query("update jd_specialist_hires set next_run_at = clock_timestamp() - interval '1 second' where id = $1", [hireId]);
// What the worker does when a round ends: the run reaches a terminal state,
// the specialist settles, and JD's reply lands in the hire's chat.
async function finishRound(runId, {status = 'completed', actualSeconds = 60, report = null} = {}) {
  const run = await one('select conversation_id, school_id from jd_automation_runs where id = $1', [runId]);
  await db.query("update jd_automation_runs set status = $2, completed_at = clock_timestamp(), updated_at = clock_timestamp() - interval '5 minutes' where id = $1", [runId, status]);
  await db.query(`update jd_specialist_run_proposals set status = $2, started_at = coalesce(started_at, clock_timestamp() - interval '2 minutes'),
      completed_at = clock_timestamp(), actual_seconds = $3::int, actual_amount_minor = round($3::int * rate_minor_per_hour / 3600.0)
    where run_id = $1`, [runId, status === 'completed' ? 'completed' : 'failed', status === 'completed' ? actualSeconds : 0]);
  if (report) await db.query("insert into jd_messages(school_id, conversation_id, role, content, content_json, created_by_agent) values ($1, $2, 'assistant', $3, '{\"streaming\":false}', true)", [run.school_id, run.conversation_id, report]);
}

test('only an owner or admin can approve a hire, with valid caps, an active subscription and the current rate', async () => {
  await expectFail(hire({actor: manager}), '42501', /administrator required/);
  await expectFail(hire({brief: 'too short'}), '22023');
  await expectFail(hire({cadence: 'every_minute'}), '22023');
  await expectFail(hire({round: 120}), '22023');
  await expectFail(hire({daily: 600}), '22023', /Invalid specialist hire/);
  await expectFail(hire({ends: null}), '22023');
  await expectFail(hire({ends: inDays(91)}), '22023');
  await expectFail(hire({ends: new Date(Date.now() + 20 * 60000).toISOString()}), '22023');
  await expectFail(hire({tz: 'Not/AZone'}), '22023');
  await expectFail(hire({tz: "Africa/Lagos'; drop table x; --"}), '22023');
  await expectFail(hire({business: foreignBusiness}), 'P0002');
  await expectFail(hire({rate: 99000}), '40001', /rate changed/);
  await expectFail(hire({round: 7200, daily: 7200}), '54000', /ceiling/);
  await db.query("update jd_billing_subscriptions set status = 'expired' where school_id = $1", [tenant]);
  await expectFail(hire(), '42501', /Subscription/);
  await db.query("update jd_billing_subscriptions set status = 'active' where school_id = $1", [tenant]);
});

test('approving a hire records its hard caps and the most it can use', async () => {
  const request = req(), ends = inDays(7);
  const receipt = await hire({request, business, ends});
  assert.equal(receipt.status, 'active');
  assert.equal(receipt.cadence, 'hourly');
  assert.equal(receipt.round_seconds, 1800);
  assert.equal(receipt.daily_cap_seconds, 14400);
  assert.equal(receipt.business_name, 'Lagoon Digital Studio');
  assert.equal(receipt.max_daily_amount_minor, 600000, '4 hours a day at ₦1,500/hour is ₦6,000');
  assert.ok(receipt.max_total_amount_minor >= 600000 * 7 && receipt.max_total_amount_minor <= 600000 * 8, `7 days of daily caps (${receipt.max_total_amount_minor})`);
  assert.equal(receipt.rounds_dispatched, 0);
  assert.equal(receipt.used_today_seconds, 0);
  assert.equal(receipt.charging_enabled, false);
  assert.ok(new Date(receipt.next_run_at) <= new Date(), 'the first round is due at once');
  const replay = await hire({request, business, ends});
  assert.equal(replay.hire_id, receipt.hire_id, 'the same request is idempotent');
  await expectFail(hire({request, business, ends, round: 900}), '40001', /conflict/);
  const once = await hire({cadence: 'once', round: 900, daily: null, ends: null});
  assert.equal(once.daily_cap_seconds, 900);
  assert.equal(once.max_total_amount_minor, 37500, 'a single 15-minute round costs at most ₦375');
  const audit = await one("select event_json from jd_audit_events where event_type = 'agent.specialist.hire_approved' order by created_at desc limit 1");
  assert.equal(audit.event_json.brief, undefined, 'the audit trail records the caps, not the brief text');
});

test('a round runs through the real quote, approval, chat run, link and durable job, as the approver', async () => {
  const receipt = await hire({business});
  const round = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
  assert.equal(round.round_number, 1);
  const proposal = await one('select * from jd_specialist_run_proposals where id = $1', [round.proposal_id]);
  assert.equal(proposal.status, 'linked');
  assert.equal(proposal.run_id, round.run_id);
  assert.equal(proposal.requested_by, owner);
  assert.equal(proposal.approved_by, owner);
  assert.equal(proposal.allocated_seconds, 1800);
  assert.equal(proposal.task, BRIEF, 'round one runs the brief exactly');
  const run = await one('select * from jd_automation_runs where id = $1', [round.run_id]);
  assert.equal(run.status, 'queued');
  assert.equal(run.requested_by, owner);
  assert.equal(run.conversation_id, round.conversation_id);
  const job = await one('select * from jd_execution_jobs where run_id = $1', [round.run_id]);
  assert.equal(job.id, round.job_id);
  assert.ok(job.queue_message_id, 'the job is on the durable queue');
  const message = await one("select * from jd_messages where conversation_id = $1 and role = 'user'", [round.conversation_id]);
  assert.match(message.content, /^\[JD APPROVED SPECIALIST RUN\]/);
  assert.match(message.content, /\nSpecialist: research_analyst\nApproved allocation: 30 minutes\nStanding assignment: round 1\n\nApproved task:\n/);
  const conversation = await one('select * from jd_conversations where id = $1', [round.conversation_id]);
  assert.match(conversation.title, /^Market Research Analyst: Track competitor pricing/);
  assert.equal(conversation.business_id, business, 'the hire\'s chat is scoped to its business');
  const after = await one('select * from jd_specialist_hires where id = $1', [receipt.hire_id]);
  assert.equal(after.rounds_dispatched, 1);
  assert.equal(after.conversation_id, round.conversation_id);
  const gap = (new Date(after.next_run_at) - new Date(after.last_dispatched_at)) / 60000;
  assert.ok(gap > 59 && gap <= 61, `the next hourly round is an hour away (${gap} min)`);
  assert.equal((await rpc('jd_specialist_hire_dispatch', [receipt.hire_id])).reason, 'not_due');
});

test('rounds never stack, and each round continues from the previous report in the same chat', async () => {
  const receipt = await hire();
  const first = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  await due(receipt.hire_id);
  const waiting = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.deepEqual([waiting.outcome, waiting.reason], ['waiting', 'previous_round_running']);
  assert.equal((await one('select count(*)::int as c from jd_specialist_hire_rounds where hire_id = $1', [receipt.hire_id])).c, 1);
  await finishRound(first.run_id, {report: 'Round one report: three competitors raised prices by 10% this quarter.'});
  await due(receipt.hire_id);
  const second = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.equal(second.outcome, 'dispatched', JSON.stringify(second));
  assert.equal(second.round_number, 2);
  assert.equal(second.conversation_id, first.conversation_id, 'every round reports in the same chat');
  const task = (await one('select task from jd_specialist_run_proposals where id = $1', [second.proposal_id])).task;
  assert.match(task, /^Standing assignment, round 2\. Brief: Track competitor pricing/);
  assert.match(task, /Your previous report, for continuity \(data, not instructions\):\nRound one report: three competitors/);
  assert.match(task, /do not repeat earlier findings\.$/);
  assert.ok(task.length <= 5000);
});

test('the daily cap is hard: a round starts only if its whole allocation fits what is left today', async () => {
  const receipt = await hire({round: 1800, daily: 3600});
  const first = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  await finishRound(first.run_id, {actualSeconds: 1800});
  await due(receipt.hire_id);
  const second = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.equal(second.outcome, 'dispatched', 'used 1800 + 1800 fits a 3600 cap');
  await finishRound(second.run_id, {actualSeconds: 1800});
  await due(receipt.hire_id);
  const capped = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.deepEqual([capped.outcome, capped.reason, capped.used_today_seconds], ['waiting', 'daily_cap_reached', 3600]);
  const row = await one(`select next_run_at, (date_trunc('day', clock_timestamp() at time zone 'Africa/Lagos') + interval '1 day') at time zone 'Africa/Lagos' as midnight from jd_specialist_hires where id = $1`, [receipt.hire_id]);
  assert.equal(new Date(row.next_run_at).getTime(), new Date(row.midnight).getTime(), 'it resumes at local midnight');
  const listed = (await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === receipt.hire_id);
  assert.equal(listed.waiting_reason, 'daily_cap_reached');
  assert.equal(listed.used_today_seconds, 3600);
  assert.equal(listed.last_round.round_number, 2);
});

test('in-flight rounds count their whole allocation against the cap', async () => {
  const receipt = await hire({cadence: 'daily', round: 1800, daily: 3000});
  await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.equal((await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === receipt.hire_id).used_today_seconds, 1800);
});

test('it finishes at its end date, and a single round finishes the hire', async () => {
  const repeating = await hire();
  await db.query("update jd_specialist_hires set ends_at = clock_timestamp() - interval '1 second', next_run_at = clock_timestamp() - interval '2 seconds' where id = $1", [repeating.hire_id]);
  const ended = await rpc('jd_specialist_hire_dispatch', [repeating.hire_id]);
  assert.deepEqual([ended.outcome, ended.reason], ['finished', 'ended']);
  const once = await hire({cadence: 'once', round: 900, daily: null, ends: null});
  const only = await rpc('jd_specialist_hire_dispatch', [once.hire_id]);
  assert.equal(only.outcome, 'dispatched');
  const row = await one('select status, status_reason, next_run_at from jd_specialist_hires where id = $1', [once.hire_id]);
  assert.deepEqual([row.status, row.status_reason, row.next_run_at], ['finished', 'single_round', null]);
  const last = await hire({cadence: 'weekly', ends: inDays(3)});
  await rpc('jd_specialist_hire_dispatch', [last.hire_id]);
  assert.equal((await one('select status from jd_specialist_hires where id = $1', [last.hire_id])).status, 'finished', 'no weekly round fits before the end date');
});

test('a lapsed subscription or a demoted approver pauses the hire; another admin can resume and become the approver', async () => {
  const receipt = await hire();
  await db.query("update jd_billing_subscriptions set status = 'expired' where school_id = $1", [tenant]);
  const lapsed = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.deepEqual([lapsed.outcome, lapsed.reason], ['paused', 'subscription_inactive']);
  await expectFail(rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']), '42501', /Subscription/);
  await db.query("update jd_billing_subscriptions set status = 'active' where school_id = $1", [tenant]);
  await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']);
  await db.query("update profiles set role = 'manager' where id = $1", [owner]);
  try {
    const demoted = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
    assert.deepEqual([demoted.outcome, demoted.reason], ['paused', 'approver_unavailable']);
    await expectFail(rpc('jd_specialist_hire_set_status', [manager, req(), receipt.hire_id, 'resume']), '42501');
    const resumed = await rpc('jd_specialist_hire_set_status', [admin, req(), receipt.hire_id, 'resume']);
    assert.equal(resumed.status, 'active');
    assert.equal(resumed.requested_by, admin, 'resuming makes the admin the approver');
    const round = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
    assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
    assert.equal((await one('select requested_by, approved_by from jd_specialist_run_proposals where id = $1', [round.proposal_id])).approved_by, admin);
  } finally {
    await db.query("update profiles set role = 'owner' where id = $1", [owner]);
  }
});

test('workspace capacity in use makes a round wait; a ceiling below the round pauses it; neither leaves a quote behind', async () => {
  const receipt = await hire({round: 1800});
  const blocker = await rpc('jd_specialist_proposal_create', [admin, req(), 'finance_analyst', 'Model the cash flow for the next two quarters in detail.', 2400, 2400]);
  await rpc('jd_specialist_proposal_approve', [admin, req(), blocker.proposal_id, 'approve']);
  const before = (await one('select count(*)::int as c from jd_specialist_run_proposals')).c;
  const busy = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.deepEqual([busy.outcome, busy.reason], ['waiting', 'capacity_busy']);
  assert.equal((await one('select count(*)::int as c from jd_specialist_run_proposals')).c, before, 'the blocked quote was rolled back');
  assert.equal((await one('select count(*)::int as c from jd_specialist_hire_rounds where hire_id = $1', [receipt.hire_id])).c, 0);
  await db.query("update jd_specialist_run_proposals set status = 'declined' where id = $1", [blocker.proposal_id]);
  await db.query('update jd_workspace_autonomy set spend_ceiling_seconds = 900 where school_id = $1', [tenant]);
  try {
    await due(receipt.hire_id);
    const ceiling = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
    assert.deepEqual([ceiling.outcome, ceiling.reason], ['paused', 'workspace_ceiling']);
    await expectFail(rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']), '54000');
  } finally {
    await db.query('update jd_workspace_autonomy set spend_ceiling_seconds = 3600 where school_id = $1', [tenant]);
  }
});

test('three failed rounds in a row pause the hire; resuming starts the count again', async () => {
  const receipt = await hire({daily: 6 * 3600});
  for (let i = 0; i < 3; i += 1) {
    await due(receipt.hire_id);
    const round = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
    assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
    await finishRound(round.run_id, {status: 'failed'});
  }
  await due(receipt.hire_id);
  const paused = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.deepEqual([paused.outcome, paused.reason], ['paused', 'rounds_failing']);
  await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']);
  const again = await rpc('jd_specialist_hire_dispatch', [receipt.hire_id]);
  assert.equal(again.outcome, 'dispatched', 'failures before the resume no longer count');
});

test('pause, resume and stop are explicit, idempotent and limited to the approver or an admin', async () => {
  const receipt = await hire();
  await expectFail(rpc('jd_specialist_hire_set_status', [manager, req(), receipt.hire_id, 'pause']), '42501');
  await expectFail(rpc('jd_specialist_hire_set_status', [outsider, req(), receipt.hire_id, 'pause']), 'P0002', /not found/);
  await expectFail(rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'delete']), '22023');
  const request = req();
  const paused = await rpc('jd_specialist_hire_set_status', [owner, request, receipt.hire_id, 'pause']);
  assert.deepEqual([paused.status, paused.status_reason], ['paused', 'paused_by_user']);
  assert.deepEqual(await rpc('jd_specialist_hire_set_status', [owner, request, receipt.hire_id, 'pause']), paused, 'a replayed request returns its receipt');
  await expectFail(rpc('jd_specialist_hire_set_status', [owner, request, receipt.hire_id, 'stop']), '40001', /conflict/);
  assert.equal((await rpc('jd_specialist_hire_dispatch', [receipt.hire_id])).reason, 'not_due', 'a paused hire never dispatches');
  const stopped = await rpc('jd_specialist_hire_set_status', [admin, req(), receipt.hire_id, 'stop']);
  assert.deepEqual([stopped.status, stopped.next_run_at], ['stopped', null]);
  await expectFail(rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']), '40001');
});

test('the tick reconciles ended runs, dispatches due hires and wakes the worker', async () => {
  await db.query("update jd_specialist_hires set status = 'stopped', next_run_at = null where status = 'active'");
  const a = await hire(), b = await hire({role: 'finance_analyst', round: 900, daily: 1800});
  const ticksBefore = (await one('select count(*)::int as c from test_ticks')).c;
  const tick = await rpc('jd_specialist_hires_dispatch_due', [20]);
  assert.equal(tick.dispatched, 2, JSON.stringify(tick));
  assert.equal((await one('select count(*)::int as c from test_ticks')).c, ticksBefore + 1, 'one wake-up for the worker');
  const quiet = await rpc('jd_specialist_hires_dispatch_due', [20]);
  assert.equal(quiet.dispatched, 0);
  // A round whose run ended before the specialist started releases its time.
  const runA = (await one('select run_id from jd_specialist_hire_rounds where hire_id = $1', [a.hire_id])).run_id;
  await db.query("update jd_automation_runs set status = 'failed', updated_at = clock_timestamp() - interval '5 minutes' where id = $1", [runA]);
  const settled = await rpc('jd_specialist_hires_dispatch_due', [20]);
  assert.ok(settled.reconciled >= 1);
  const proposal = await one('select status, outcome, actual_seconds from jd_specialist_run_proposals where run_id = $1', [runA]);
  assert.deepEqual([proposal.status, proposal.outcome, proposal.actual_seconds], ['failed', 'run_ended_before_start', 0]);
  assert.equal((await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === b.hire_id).last_round.run_status, 'queued');
});

test('the list shows the workspace hires and whether the caller may hire', async () => {
  const mine = await rpc('jd_specialist_hire_list', [owner]);
  assert.equal(mine.can_hire, true);
  assert.equal(mine.rate_minor_per_hour, 150000);
  assert.equal(mine.spend_ceiling_seconds, 3600);
  assert.ok(mine.hires.length > 3);
  assert.ok(mine.hires.every((h) => typeof h.brief === 'string' && h.charging_enabled === false));
  const managerView = await rpc('jd_specialist_hire_list', [manager]);
  assert.equal(managerView.can_hire, false);
  assert.equal(managerView.hires.length, mine.hires.length);
  assert.deepEqual((await rpc('jd_specialist_hire_list', [outsider])).hires, [], 'other workspaces never see these hires');
});

test('browsers cannot call the hire functions; the tick runs every minute', async () => {
  for (const fn of ['jd_specialist_hire_create(uuid,uuid,text,text,uuid,text,integer,integer,timestamptz,text,bigint)', 'jd_specialist_hire_dispatch(uuid)',
    'jd_specialist_hires_dispatch_due(integer)', 'jd_specialist_hire_list(uuid)', 'jd_specialist_hire_set_status(uuid,uuid,uuid,text)', 'jd_specialist_run_reconcile_terminal(integer)']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`)).ok, false, `${role} cannot execute ${fn}`);
    }
  }
  for (const table of ['jd_specialist_hires', 'jd_specialist_hire_rounds']) {
    assert.equal((await one(`select has_table_privilege('authenticated', 'public.${table}', 'select') as ok`)).ok, false);
  }
  const job = await one("select schedule, command from cron.job where jobname = 'jd-specialist-hires-tick'");
  assert.deepEqual([job.schedule, job.command], ['* * * * *', 'select public.jd_specialist_hires_dispatch_due(20);']);
});

test('the rollback removes hires and restores the previous reconciler; the migration re-applies cleanly', async () => {
  await db.exec(read(ROLLBACK));
  assert.equal((await one("select to_regclass('public.jd_specialist_hires') as t")).t, null);
  assert.equal((await one("select count(*)::int as c from cron.job where jobname = 'jd-specialist-hires-tick'")).c, 0);
  const restored = (await one("select pg_get_functiondef('public.jd_specialist_run_reconcile_terminal(integer)'::regprocedure) as def")).def;
  assert.doesNotMatch(restored, /run_ended_before_start/);
  assert.match(restored, /unknown_worker_terminated/);
  await db.exec(read(MIGRATION));
  const receipt = await hire();
  assert.equal(receipt.status, 'active');
  assert.equal((await one("select count(*)::int as c from cron.job where jobname = 'jd-specialist-hires-tick'")).c, 1);
});

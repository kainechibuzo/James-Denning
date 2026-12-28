// Continuous specialist hires (December 2026). Rehearses
// 20261208090000_jd_specialist_hire_continuous.sql in isolated PGlite on top
// of the real specialist billing chain, the hires migration and the run feed:
// a hire works through its plan one part per round, back to back, reviews the
// parts, waits on standby, and starts again when the owner adds work, inside
// the same caps as every hire. Then privileges, rollback and re-apply. Only
// pgmq, pg_cron and the worker wake-up (jd_dispatch_tick) are stubbed.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const HIRES = 'supabase/migrations/20261206200000_jd_specialist_hires.sql';
const FEED = 'supabase/migrations/20261207230000_jd_specialist_run_feed.sql';
const MIGRATION = 'supabase/migrations/20261208090000_jd_specialist_hire_continuous.sql';
const RETRY_TIMED_OUT = 'supabase/migrations/20261228190000_jd_specialist_hire_retry_timed_out_part.sql';
const ROLLBACK = 'supabase/migration_rollbacks/20261208090000_jd_specialist_hire_continuous.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), outsider = id(4), tenant = id(10), otherTenant = id(11);
const db = new PGlite();
let n = 1000;
const req = () => id(n++);
const BRIEF = 'Turn our attendance app idea into screens, components and starter code a developer can build from.';
const PLAN = ['Screens and routes', 'Key user flows', 'Component inventory'];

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
    create table public.jd_billing_subscriptions(id uuid primary key default gen_random_uuid(), school_id uuid not null unique references public.schools(id), status text not null, currency text not null default 'NGN', trial_ends_at timestamptz, current_period_end timestamptz, updated_at timestamptz default clock_timestamp());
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
  ]) await db.exec(read(`supabase/migrations/${file}`));
  await db.exec(read(HIRES));
  await db.exec(read(FEED));
  await db.exec(read(MIGRATION));
  await db.exec(read(RETRY_TIMED_OUT));

  await db.query('insert into schools values ($1), ($2)', [tenant, otherTenant]);
  for (const [who, school, role] of [[owner, tenant, 'owner'], [admin, tenant, 'admin'], [manager, tenant, 'manager'], [outsider, otherTenant, 'owner']]) {
    await db.query('insert into auth.users values ($1)', [who]);
    await db.query('insert into profiles(id, school_id, role, full_name) values ($1, $2, $3, $4)', [who, school, role, 'Synthetic actor']);
  }
  await db.query("insert into jd_billing_subscriptions(school_id, status, current_period_end) values ($1, 'active', clock_timestamp() + interval '20 days')", [tenant]);
  // A generous agent-time limit: rounds left in flight by one test would
  // otherwise hold the workspace's capacity and make the next test's wait.
  await db.query("insert into jd_workspace_autonomy(school_id, mode, spend_ceiling_seconds, agentic_rate_minor_per_hour, currency, updated_by) values ($1, 'autonomous', 86400, 150000, 'NGN', $2)", [tenant, owner]);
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
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();
const hire = (over = {}) => {
  const o = {actor: owner, request: req(), role: 'software_engineer', brief: BRIEF, business: null, cadence: 'continuous',
    round: 900, daily: 4 * 3600, ends: inDays(7), tz: 'Africa/Lagos', rate: 150000, plan: PLAN, source: 'role', ...over};
  return rpc('jd_specialist_hire_create', [o.actor, o.request, o.role, o.brief, o.business, o.cadence, o.round, o.daily, o.ends, o.tz, o.rate, o.plan, o.source]);
};
// The earlier server's call: eleven arguments, no plan.
const hireWithoutPlan = (over = {}) => {
  const o = {actor: owner, request: req(), role: 'research_analyst', brief: BRIEF, business: null, cadence: 'hourly',
    round: 900, daily: 4 * 3600, ends: inDays(7), tz: 'Africa/Lagos', rate: 150000, ...over};
  return rpc('jd_specialist_hire_create', [o.actor, o.request, o.role, o.brief, o.business, o.cadence, o.round, o.daily, o.ends, o.tz, o.rate]);
};
const addWork = (hireId, items, over = {}) => {
  const o = {actor: owner, request: req(), ...over};
  return rpc('jd_specialist_hire_add_work', [o.actor, o.request, hireId, items]);
};
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const due = (hireId) => db.query("update jd_specialist_hires set next_run_at = clock_timestamp() - interval '1 second' where id = $1", [hireId]);
const dispatch = (hireId) => rpc('jd_specialist_hire_dispatch', [hireId]);
const taskOf = async (round) => (await one('select task from jd_specialist_run_proposals where id = $1', [round.proposal_id])).task;
const roundRow = (round) => one('select kind, part_number, part_title, round_number from jd_specialist_hire_rounds where run_id = $1', [round.run_id]);
const hireRow = (hireId) => one('select * from jd_specialist_hires where id = $1', [hireId]);
const minutesFromNow = (at) => (new Date(at).getTime() - Date.now()) / 60000;
// What the worker does when a round ends: the run reaches a terminal state and
// the specialist settles.
async function finishRound(runId, {status = 'completed', actualSeconds = 60} = {}) {
  await db.query("update jd_automation_runs set status = $2, completed_at = clock_timestamp(), updated_at = clock_timestamp() - interval '5 minutes' where id = $1", [runId, status]);
  await db.query(`update jd_specialist_run_proposals set status = $2, started_at = coalesce(started_at, clock_timestamp() - interval '2 minutes'),
      completed_at = clock_timestamp(), actual_seconds = $3::int, actual_amount_minor = round($3::int * rate_minor_per_hour / 3600.0)
    where run_id = $1`, [runId, status === 'completed' ? 'completed' : 'failed', status === 'completed' ? actualSeconds : 0]);
}
// Dispatch the next round and finish it.
async function runRound(hireId, finish = {}) {
  await due(hireId);
  const round = await dispatch(hireId);
  assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
  await finishRound(round.run_id, finish);
  return round;
}

test('a continuous hire needs a plan; other cadences keep none, and the earlier call still works', async () => {
  await expectFail(hire({plan: null}), '22023', /work plan/);
  await expectFail(hire({source: null}), '22023', /work plan/);
  await expectFail(hire({source: 'guess'}), '22023', /work plan/);
  await expectFail(hire({plan: []}), '22023', /work plan/);
  await expectFail(hire({plan: Array.from({length: 25}, (_, i) => `Part number ${i + 1}`)}), '22023', /work plan/);
  await expectFail(hire({plan: ['Screens and routes', 'x']}), '22023', /work plan/);
  await expectFail(hire({plan: ['Screens and routes', 42]}), '22023', /work plan/);
  await expectFail(hire({plan: ['Screens and routes', 'y'.repeat(501)]}), '22023', /work plan/);

  const request = req(), ends = inDays(7);
  const receipt = await hire({request, ends, plan: ['  Screens   and routes ', 'Key user\nflows', 'Component inventory']});
  assert.equal(receipt.cadence, 'continuous');
  assert.deepEqual(receipt.plan, PLAN, 'each part is squashed to one line');
  assert.equal(receipt.plan_source, 'role');
  assert.deepEqual(receipt.progress, {parts_total: 3, parts_done: 0, reviewed_through: 0});
  assert.equal(receipt.status, 'active');
  assert.ok(new Date(receipt.next_run_at) <= new Date(), 'the first part is due at once');
  assert.ok(receipt.max_total_amount_minor >= receipt.max_daily_amount_minor * 7, 'the most it can use is still its daily cap on each day');
  const replay = await hire({request, ends});
  assert.equal(replay.hire_id, receipt.hire_id, 'the same request is idempotent, with the plan compared after squashing');
  await expectFail(hire({request, ends, plan: ['Screens and routes', 'Starter code']}), '40001', /conflict/);

  const hourly = await hire({cadence: 'hourly', plan: PLAN, source: 'role'});
  assert.deepEqual([hourly.plan, hourly.plan_source, hourly.progress], [[], null, null], 'other cadences ignore a plan');
  const earlier = await hireWithoutPlan();
  assert.deepEqual([earlier.status, earlier.cadence, earlier.plan], ['active', 'hourly', []], 'a call without a plan still resolves');
  await expectFail(hireWithoutPlan({cadence: 'continuous'}), '22023', /work plan/);
  const audit = await one("select event_json from jd_audit_events where event_type = 'agent.specialist.hire_approved' and event_json->>'hire_id' = $1", [receipt.hire_id]);
  assert.equal(audit.event_json.plan, undefined, 'the audit trail counts the parts instead of copying them');
  assert.equal(audit.event_json.plan_parts, 3);
});

test('each round takes the next part, back to back, with the whole plan around it', async () => {
  const receipt = await hire();
  const first = await dispatch(receipt.hire_id);
  assert.deepEqual([first.outcome, first.kind, first.part_number, first.parts_total], ['dispatched', 'part', 1, 3], JSON.stringify(first));
  assert.deepEqual(await roundRow(first), {kind: 'part', part_number: 1, part_title: 'Screens and routes', round_number: 1});
  const task = await taskOf(first);
  assert.ok(task.startsWith(`Continuous work, part 1 of 3: Screens and routes\nBrief: ${BRIEF}\n\n`), task);
  assert.match(task, /The plan, one part per round: 1\) Screens and routes \(this round\); 2\) Key user flows; 3\) Component inventory\n/);
  assert.match(task, /Work only on part 1, in full depth and ready to use\./);
  assert.doesNotMatch(task, /Your previous report, for continuity/, 'a part carries the plan, not a quote of the last report');
  const message = await one("select content from jd_messages where conversation_id = $1 and role = 'user'", [first.conversation_id]);
  assert.match(message.content, /\nApproved allocation: 15 minutes\nStanding assignment: round 1\nWork plan: part 1 of 3\n\nApproved task:\nContinuous work, part 1 of 3/);
  const after = await hireRow(receipt.hire_id);
  const gap = (new Date(after.next_run_at) - new Date(after.last_dispatched_at)) / 60000;
  assert.ok(gap > 0.9 && gap <= 1.05, `the next part is looked at a minute later (${gap} min)`);

  await due(receipt.hire_id);
  const busy = await dispatch(receipt.hire_id);
  assert.deepEqual([busy.outcome, busy.reason], ['waiting', 'previous_round_running']);
  const waitMinutes = minutesFromNow((await hireRow(receipt.hire_id)).next_run_at);
  assert.ok(waitMinutes > 0.9 && waitMinutes <= 1.05, `a continuous hire looks again within a minute, not five (${waitMinutes})`);

  await finishRound(first.run_id);
  await due(receipt.hire_id);
  const second = await dispatch(receipt.hire_id);
  assert.deepEqual([second.kind, second.part_number, second.round_number], ['part', 2, 2]);
  assert.equal(second.conversation_id, first.conversation_id, 'every part reports in the same chat');
  assert.match(await taskOf(second), /1\) Screens and routes \(done\); 2\) Key user flows \(this round\); 3\) Component inventory/);
  const listed = (await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === receipt.hire_id);
  assert.deepEqual(listed.progress, {parts_total: 3, parts_done: 2, reviewed_through: 0}, 'a part in progress counts as reached');
  assert.deepEqual([listed.last_round.kind, listed.last_round.part_number, listed.last_round.part_title], ['part', 2, 'Key user flows']);
  assert.deepEqual(listed.plan, PLAN);
});

// The live hires (hourly, every 6 hours, daily, weekly) go through the same
// dispatch function: their rounds must read exactly as before.
test('other hires keep their rounds: the brief, then the previous report, no plan line', async () => {
  const receipt = await hireWithoutPlan({cadence: 'every_6_hours'});
  const first = await dispatch(receipt.hire_id);
  assert.equal(first.outcome, 'dispatched', JSON.stringify(first));
  assert.equal(first.kind, undefined, 'no part in the outcome');
  assert.deepEqual(await roundRow(first), {kind: 'round', part_number: null, part_title: null, round_number: 1});
  assert.equal(await taskOf(first), BRIEF, 'round one runs the brief exactly');
  const message = await one("select content from jd_messages where conversation_id = $1 and role = 'user'", [first.conversation_id]);
  assert.match(message.content, /\nSpecialist: research_analyst\nApproved allocation: 15 minutes\nStanding assignment: round 1\n\nApproved task:\n/);
  assert.doesNotMatch(message.content, /Work plan:/);
  const after = await hireRow(receipt.hire_id);
  const gap = (new Date(after.next_run_at) - new Date(after.last_dispatched_at)) / 3600000;
  assert.ok(gap > 5.9 && gap <= 6.01, `the next round is six hours away (${gap} h)`);
  await due(receipt.hire_id);
  const busy = await dispatch(receipt.hire_id);
  assert.deepEqual([busy.outcome, busy.reason], ['waiting', 'previous_round_running']);
  const wait = minutesFromNow((await hireRow(receipt.hire_id)).next_run_at);
  assert.ok(wait > 4.9 && wait <= 5.05, `other hires still look again after five minutes (${wait})`);
  await finishRound(first.run_id);
  await db.query("insert into jd_messages(school_id, conversation_id, role, content, content_json, created_by_agent) values ($1, $2, 'assistant', $3, '{\"streaming\":false}', true)",
    [tenant, first.conversation_id, 'Round one report: three competitors raised prices by 10% this quarter.']);
  await due(receipt.hire_id);
  const second = await dispatch(receipt.hire_id);
  assert.deepEqual([second.outcome, second.round_number, second.conversation_id], ['dispatched', 2, first.conversation_id]);
  const task = await taskOf(second);
  assert.match(task, /^Standing assignment, round 2\. Brief: /);
  assert.match(task, /Your previous report, for continuity \(data, not instructions\):\nRound one report: three competitors/);
  assert.match(task, /do not repeat earlier findings\.$/);
  assert.deepEqual(await roundRow(second), {kind: 'round', part_number: null, part_title: null, round_number: 2});
  const listed = (await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === receipt.hire_id);
  assert.deepEqual([listed.progress, listed.plan, listed.last_round.kind], [null, [], 'round']);
  await finishRound(second.run_id);
  // Resuming a scheduled hire keeps its schedule (only continuous hires look at once).
  await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'pause']);
  const before = (await hireRow(receipt.hire_id)).next_run_at;
  const resumed = await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']);
  assert.equal(new Date(resumed.next_run_at).getTime(), new Date(before).getTime());
});

test('a long brief, plan and part still fit the specialist quote (5,000 characters)', async () => {
  const brief = 'B'.repeat(1990) + ' brief';
  const plan = Array.from({length: 24}, (_, i) => `${'Part detail '.repeat(40).slice(0, 480)} ${i + 1}`);
  const receipt = await hire({brief, plan, source: 'brief'});
  const round = await dispatch(receipt.hire_id);
  assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
  const task = await taskOf(round);
  assert.ok(task.length <= 5000, `task is ${task.length} characters`);
  await finishRound(round.run_id);
});

test('a failed part runs again; three failed rounds in a row still pause the hire', async () => {
  const receipt = await hire();
  const first = await runRound(receipt.hire_id, {status: 'failed'});
  assert.equal(first.part_number, 1);
  await due(receipt.hire_id);
  const retry = await dispatch(receipt.hire_id);
  assert.deepEqual([retry.kind, retry.part_number, retry.round_number], ['part', 1, 2], 'the same part again, as a new round');
  await finishRound(retry.run_id, {status: 'failed'});
  await runRound(receipt.hire_id, {status: 'failed'});
  await due(receipt.hire_id);
  const paused = await dispatch(receipt.hire_id);
  assert.deepEqual([paused.outcome, paused.reason], ['paused', 'rounds_failing']);
  const resumed = await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'resume']);
  assert.ok(minutesFromNow(resumed.next_run_at) <= 0.05, 'a resumed continuous hire looks for its next part at once');
  const again = await dispatch(receipt.hire_id);
  assert.deepEqual([again.outcome, again.part_number], ['dispatched', 1]);
  await finishRound(again.run_id);
});

test('a timed-out part runs again instead of being marked done', async () => {
  const receipt = await hire();
  for (const part of [1, 2, 3]) assert.equal((await runRound(receipt.hire_id)).part_number, part);
  // Round 2 ended at the specialist deadline with no report; round 3 still completed.
  await db.query("update jd_specialist_run_proposals set status = 'timed_out', outcome = 'timed_out', actual_seconds = 0 where id = (select proposal_id from jd_specialist_hire_rounds where hire_id = $1 and round_number = 2)", [receipt.hire_id]);
  const listed = (await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === receipt.hire_id);
  assert.equal(listed.progress.parts_done, 1, 'a completed part after the timed-out one does not skip it');
  await due(receipt.hire_id);
  const retried = await dispatch(receipt.hire_id);
  assert.deepEqual([retried.outcome, retried.kind, retried.part_number, retried.round_number], ['dispatched', 'part', 2, 4]);
  assert.match(await taskOf(retried), /1\) Screens and routes \(done\); 2\) Key user flows \(this round\); 3\) Component inventory/);
  await finishRound(retried.run_id);
  await due(receipt.hire_id);
  const review = await dispatch(receipt.hire_id);
  assert.deepEqual([review.kind, review.part_number], ['review', 3], 'the retried part closes the gap and the plan moves on');
});

test('after the last part one review pulls the parts together, then it waits on standby', async () => {
  const receipt = await hire();
  for (const part of [1, 2, 3]) assert.equal((await runRound(receipt.hire_id)).part_number, part);
  await due(receipt.hire_id);
  const review = await dispatch(receipt.hire_id);
  assert.deepEqual([review.kind, review.part_number], ['review', 3], JSON.stringify(review));
  assert.deepEqual(await roundRow(review), {kind: 'review', part_number: 3, part_title: null, round_number: 4});
  const task = await taskOf(review);
  assert.ok(task.startsWith(`Continuous work, final review of 3 parts.\nBrief: ${BRIEF}\n\nThe plan: 1) Screens and routes; 2) Key user flows; 3) Component inventory\n\n`), task);
  assert.match(task, /Pull them together for the owner: one short numbered section per part/);
  const message = await one("select content from jd_messages where conversation_id = $1 and role = 'user' order by created_at desc limit 1", [review.conversation_id]);
  assert.match(message.content, /\nStanding assignment: round 4\nWork plan: final review of 3 parts\n/);

  // A failed review runs again before standby.
  await finishRound(review.run_id, {status: 'failed'});
  await due(receipt.hire_id);
  const reviewAgain = await dispatch(receipt.hire_id);
  assert.deepEqual([reviewAgain.kind, reviewAgain.part_number], ['review', 3]);
  await finishRound(reviewAgain.run_id);

  await due(receipt.hire_id);
  const standby = await dispatch(receipt.hire_id);
  assert.deepEqual([standby.outcome, standby.reason, standby.parts_done, standby.parts_total], ['waiting', 'standby', 3, 3]);
  const row = await hireRow(receipt.hire_id);
  assert.deepEqual([row.status, row.waiting_reason], ['active', 'standby']);
  assert.equal(new Date(row.next_run_at).getTime(), new Date(row.ends_at).getTime(), 'nothing is due until its end date');
  const roundsBefore = (await one('select count(*)::int as c from jd_specialist_hire_rounds where hire_id = $1', [receipt.hire_id])).c;
  const tick = await rpc('jd_specialist_hires_dispatch_due', [20]);
  assert.ok(!tick.outcomes.some((outcome) => outcome.hire_id === receipt.hire_id), 'the tick leaves a hire on standby alone');
  assert.equal((await one('select count(*)::int as c from jd_specialist_hire_rounds where hire_id = $1', [receipt.hire_id])).c, roundsBefore);
  const listed = (await rpc('jd_specialist_hire_list', [owner])).hires.find((h) => h.hire_id === receipt.hire_id);
  assert.deepEqual([listed.waiting_reason, listed.progress], ['standby', {parts_total: 3, parts_done: 3, reviewed_through: 3}]);
});

test('adding work starts it again at once; it is idempotent and only for owners and admins', async () => {
  const receipt = await hire();
  for (let i = 0; i < 4; i += 1) await runRound(receipt.hire_id); // three parts and the review
  await due(receipt.hire_id);
  assert.equal((await dispatch(receipt.hire_id)).reason, 'standby');

  await expectFail(addWork(receipt.hire_id, ['Starter code'], {actor: manager}), '42501');
  await expectFail(addWork(receipt.hire_id, ['Starter code'], {actor: outsider}), 'P0002', /not found/);
  await expectFail(addWork(receipt.hire_id, []), '22023', /work plan/);
  await expectFail(addWork(receipt.hire_id, [7]), '22023', /work plan/);
  await expectFail(addWork(receipt.hire_id, Array.from({length: 11}, (_, i) => `Extra part ${i + 1}`)), '22023', /work plan/);

  const request = req();
  const added = await addWork(receipt.hire_id, ['  Starter code for the   clock-in screen '], {request});
  assert.deepEqual(added.plan, [...PLAN, 'Starter code for the clock-in screen']);
  assert.equal(added.waiting_reason, null);
  assert.ok(minutesFromNow(added.next_run_at) <= 0.05, 'on standby, it starts again at once');
  assert.deepEqual(added.progress, {parts_total: 4, parts_done: 3, reviewed_through: 3});
  assert.deepEqual(await addWork(receipt.hire_id, ['Starter code for the clock-in screen'], {request}), added, 'a replayed request returns its receipt');
  await expectFail(addWork(receipt.hire_id, ['Something else entirely'], {request}), '40001', /conflict/);
  const audit = await one("select event_json from jd_audit_events where event_type = 'agent.specialist.hire_work_added' order by created_at desc limit 1");
  assert.deepEqual([audit.event_json.parts_added, audit.event_json.parts_total, audit.event_json.woke], [1, 4, true]);

  const fourth = await dispatch(receipt.hire_id);
  assert.deepEqual([fourth.kind, fourth.part_number, fourth.parts_total], ['part', 4, 4]);
  assert.match(await taskOf(fourth), /^Continuous work, part 4 of 4: Starter code for the clock-in screen\n[\s\S]*3\) Component inventory \(done\); 4\) Starter code for the clock-in screen \(this round\)/);
  await finishRound(fourth.run_id);
  await due(receipt.hire_id);
  assert.equal((await dispatch(receipt.hire_id)).reason, 'standby', 'one new part since the review needs no new review');

  await addWork(receipt.hire_id, ['Empty and error states', 'Offline sync rules']);
  await runRound(receipt.hire_id);
  await runRound(receipt.hire_id);
  await due(receipt.hire_id);
  const review = await dispatch(receipt.hire_id);
  assert.deepEqual([review.kind, review.part_number], ['review', 6], 'two new parts get a review of all six');
  await finishRound(review.run_id);

  await addWork(receipt.hire_id, Array.from({length: 10}, (_, i) => `More work ${i + 1}`)); // 16 parts
  await expectFail(addWork(receipt.hire_id, Array.from({length: 9}, (_, i) => `Even more ${i + 1}`)), '22023', /full/);
});

test('paused, a continuous hire keeps added work for later; other hires and ended hires take none', async () => {
  const receipt = await hire();
  await runRound(receipt.hire_id);
  await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'pause']);
  const before = await hireRow(receipt.hire_id);
  const added = await addWork(receipt.hire_id, ['Accessibility pass'], {actor: admin});
  assert.deepEqual([added.status, added.plan.length], ['paused', 4]);
  assert.equal(new Date(added.next_run_at).getTime(), new Date(before.next_run_at).getTime(), 'nothing is scheduled while paused');
  const resumed = await rpc('jd_specialist_hire_set_status', [admin, req(), receipt.hire_id, 'resume']);
  assert.ok(minutesFromNow(resumed.next_run_at) <= 0.05);
  const next = await dispatch(receipt.hire_id);
  assert.deepEqual([next.kind, next.part_number], ['part', 2]);
  await finishRound(next.run_id);

  const hourly = await hireWithoutPlan();
  await expectFail(addWork(hourly.hire_id, ['More please']), '40001', /Only a continuous hire/);
  await rpc('jd_specialist_hire_set_status', [owner, req(), receipt.hire_id, 'stop']);
  await expectFail(addWork(receipt.hire_id, ['Too late']), '40001', /already ended/);
});

test('the daily cap, capacity and the end date bound a continuous hire like any other', async () => {
  const capped = await hire({round: 1800, daily: 3600});
  await runRound(capped.hire_id, {actualSeconds: 1800});
  await runRound(capped.hire_id, {actualSeconds: 1800});
  await due(capped.hire_id);
  const cap = await dispatch(capped.hire_id);
  assert.deepEqual([cap.outcome, cap.reason, cap.used_today_seconds], ['waiting', 'daily_cap_reached', 3600]);
  assert.equal((await hireRow(capped.hire_id)).waiting_reason, 'daily_cap_reached');

  const ending = await hire();
  await db.query("update jd_specialist_hires set ends_at = clock_timestamp() - interval '1 second', next_run_at = clock_timestamp() - interval '2 seconds' where id = $1", [ending.hire_id]);
  const ended = await dispatch(ending.hire_id);
  assert.deepEqual([ended.outcome, ended.reason], ['finished', 'ended']);

  // A part whose next look would fall after the end date finishes the hire.
  const last = await hire({ends: new Date(Date.now() + 61 * 60000).toISOString()});
  await db.query("update jd_specialist_hires set ends_at = clock_timestamp() + interval '30 seconds' where id = $1", [last.hire_id]);
  const final = await dispatch(last.hire_id);
  assert.equal(final.outcome, 'dispatched');
  assert.equal((await hireRow(last.hire_id)).status, 'finished');
  await finishRound(final.run_id);
});

test('the list says this database takes continuous hires', async () => {
  const listing = await rpc('jd_specialist_hire_list', [owner]);
  assert.equal(listing.continuous_capable, true);
  assert.ok(Array.isArray(listing.runs), 'the run feed is still there');
  assert.ok(listing.hires.every((h) => Array.isArray(h.plan)));
  assert.equal((await rpc('jd_specialist_hire_list', [manager])).continuous_capable, true);
});

test('browsers cannot call the hire functions', async () => {
  for (const fn of ['jd_specialist_hire_create(uuid,uuid,text,text,uuid,text,integer,integer,timestamptz,text,bigint,jsonb,text)',
    'jd_specialist_hire_add_work(uuid,uuid,uuid,jsonb)', 'jd_specialist_hire_progress(uuid)', 'jd_specialist_hire_plan_items(jsonb,integer)',
    'jd_specialist_hire_dispatch(uuid)', 'jd_specialist_hire_set_status(uuid,uuid,uuid,text)', 'jd_specialist_hire_list(uuid)', 'jd_specialist_hire_receipt(uuid)']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`)).ok, false, `${role} cannot execute ${fn}`);
    }
    assert.equal((await one(`select has_function_privilege('service_role', 'public.${fn}', 'execute') as ok`)).ok, true, `the server can execute ${fn}`);
  }
  assert.equal((await one("select count(*)::int as c from pg_proc where proname = 'jd_specialist_hire_create'")).c, 1, 'one create function, so calls never become ambiguous');
});

test('the rollback stops continuous hires, restores the earlier functions, and the migration re-applies', async () => {
  const continuous = await hire();
  const round = await dispatch(continuous.hire_id);
  await finishRound(round.run_id);
  const hourly = await hireWithoutPlan();
  await db.exec(read(ROLLBACK));

  const stopped = await one('select status, status_reason, cadence, next_run_at from jd_specialist_hires where id = $1', [continuous.hire_id]);
  assert.deepEqual([stopped.status, stopped.status_reason, stopped.cadence, stopped.next_run_at], ['stopped', 'continuous_rolled_back', 'hourly', null]);
  assert.equal((await one('select status from jd_specialist_hires where id = $1', [hourly.hire_id])).status, 'active', 'other hires carry on');
  assert.equal((await one("select count(*)::int as c from information_schema.columns where table_name = 'jd_specialist_hires' and column_name in ('plan','plan_source')")).c, 0);
  assert.equal((await one("select count(*)::int as c from information_schema.columns where table_name = 'jd_specialist_hire_rounds' and column_name in ('kind','part_number','part_title')")).c, 0);
  assert.equal((await one('select count(*)::int as c from jd_specialist_hire_rounds where hire_id = $1', [continuous.hire_id])).c, 1, 'its rounds stay');
  assert.equal((await one("select public.jd_specialist_hire_interval('continuous') as i")).i, null);
  for (const fn of ['jd_specialist_hire_add_work', 'jd_specialist_hire_progress', 'jd_specialist_hire_plan_items']) {
    assert.equal((await one('select count(*)::int as c from pg_proc where proname = $1', [fn])).c, 0, `${fn} is gone`);
  }
  const create = await one("select pg_get_function_identity_arguments('public.jd_specialist_hire_create'::regproc) as args");
  assert.doesNotMatch(create.args, /jsonb/, 'the eleven-argument create is back');
  const dispatchDef = (await one("select pg_get_functiondef('public.jd_specialist_hire_dispatch(uuid)'::regprocedure) as def")).def;
  assert.doesNotMatch(dispatchDef, /continuous/);
  const listing = await rpc('jd_specialist_hire_list', [owner]);
  assert.equal(listing.continuous_capable, undefined);
  assert.ok(Array.isArray(listing.runs), 'the hire list keeps its run feed');
  await expectFail(hireWithoutPlan({cadence: 'continuous'}), '22023');
  const earlier = await hireWithoutPlan();
  assert.equal(earlier.status, 'active', 'the earlier create works after the rollback');
  assert.equal((await rpc('jd_specialist_hire_dispatch', [earlier.hire_id])).outcome, 'dispatched');

  await db.exec(read(MIGRATION));
  const again = await hire();
  assert.deepEqual([again.cadence, again.plan.length], ['continuous', 3]);
  assert.equal((await dispatch(again.hire_id)).kind, 'part');
});

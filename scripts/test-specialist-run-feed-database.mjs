// Every specialist and team run on the Specialists page (December 2026).
// Rehearses 20261207230000_jd_specialist_run_feed.sql in isolated PGlite on
// top of the real specialist billing chain and the hires migration: one-off
// runs approved in a chat, hire rounds dispatched for real, the lead-specialist
// runs team cards started in November, specialist runs from before per-run
// approval, JD's team plans and multi-agent deployments. Then visibility
// (owners and admins see the workspace, managers their own chats), privacy,
// ordering, the hire list that carries the feed, privileges, and rollback.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const HIRES = 'supabase/migrations/20261206200000_jd_specialist_hires.sql';
const MIGRATION = 'supabase/migrations/20261207230000_jd_specialist_run_feed.sql';
const ROLLBACK = 'supabase/migration_rollbacks/20261207230000_jd_specialist_run_feed.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), outsider = id(4), tenant = id(10), otherTenant = id(11);
const business = id(20);
const db = new PGlite();
let n = 1000;
const req = () => id(n++);
const BRIEF = 'Track competitor pricing for attendance SaaS products in Nigeria and flag changes worth acting on.';
const SECRET_REPORT = 'Round one report: three competitors raised prices by 10% this quarter.';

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
  // Team deployments: the real assignments table, plus the team it may name.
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
  await db.exec(read(MIGRATION));

  await db.query('insert into schools values ($1), ($2)', [tenant, otherTenant]);
  for (const [who, school, role] of [[owner, tenant, 'owner'], [admin, tenant, 'admin'], [manager, tenant, 'manager'], [outsider, otherTenant, 'owner']]) {
    await db.query('insert into auth.users values ($1)', [who]);
    await db.query('insert into profiles(id, school_id, role, full_name) values ($1, $2, $3, $4)', [who, school, role, 'Synthetic actor']);
  }
  await db.query("insert into jd_businesses(id, school_id, name) values ($1, $2, 'Lagoon Digital Studio')", [business, tenant]);
  await db.query("insert into jd_billing_subscriptions(school_id, status, current_period_end) values ($1, 'active', clock_timestamp() + interval '20 days')", [tenant]);
  // A generous agent-time limit: the seeded runs in flight would otherwise use
  // up the workspace's capacity and hold back the real hire round below.
  await db.query("insert into jd_workspace_autonomy(school_id, mode, spend_ceiling_seconds, agentic_rate_minor_per_hour, currency, updated_by) values ($1, 'autonomous', 86400, 150000, 'NGN', $2)", [tenant, owner]);
}

async function rpc(name, args) {
  await db.exec('set role service_role');
  try {
    const sql = `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) as result`;
    return (await db.query(sql, args)).rows[0].result;
  } finally {
    await db.exec('reset role');
  }
}
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const expectFail = async (promise, code) => {
  try { await promise; } catch (error) {
    assert.equal(error.code, code, error.message);
    return error;
  }
  throw Error(`Expected failure ${code} but the call succeeded`);
};
const feed = (actor, limit = 50) => rpc('jd_specialist_run_feed', [actor, limit]);
const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]));

// Seed helpers. Ages are minutes before now, so the order is deterministic.
async function conversation({by = owner, school = tenant, businessId = null, title = 'Synthetic chat'} = {}) {
  return (await one('insert into jd_conversations(school_id, created_by, title, business_id) values ($1, $2, $3, $4) returning id', [school, by, title, businessId])).id;
}
async function run({chat, by = owner, school = tenant, status = 'completed', text = 'Synthetic request', age = 60, took = 30, result = {}}) {
  const terminal = ['completed', 'partially_completed', 'failed', 'cancelled'].includes(status);
  return (await one(`insert into jd_automation_runs(school_id, conversation_id, requested_by, status, request_text, result_json, created_at, started_at, completed_at)
    values ($1, $2, $3, $4, $5, $6, clock_timestamp() - make_interval(mins => $7::int), clock_timestamp() - make_interval(mins => $7::int),
      case when $8::boolean then clock_timestamp() - make_interval(mins => $7::int) + make_interval(secs => $9::int) end) returning id`,
  [school, chat, by, status, text, JSON.stringify(result), age, terminal, took])).id;
}
async function proposal({runId, by = owner, school = tenant, role = 'research_analyst', task, status = 'completed', actual = null, outcome = null, age = 60, currency = 'NGN'}) {
  const settled = ['completed', 'timed_out', 'failed'].includes(status);
  return (await one(`insert into jd_specialist_run_proposals(school_id, request_id, requested_by, run_id, specialist_role, task, allocated_seconds, spend_cap_seconds,
      rate_minor_per_hour, estimated_amount_minor, currency, subscription_status, status, approved_by, approved_at, started_at, completed_at, actual_seconds,
      actual_amount_minor, outcome, created_at)
    values ($1, $2, $3, $4, $5, $6, 1800, 1800, 150000, 75000, $7, 'active', $8, $3, clock_timestamp() - make_interval(mins => $9::int),
      case when $8 in ('running','completed','timed_out','failed') then clock_timestamp() - make_interval(mins => $9::int) end,
      case when $10::boolean then clock_timestamp() - make_interval(mins => $9::int) + interval '1 minute' end,
      $11::int, case when $11::int is null then null else round($11::int * 150000 / 3600.0) end, $12, clock_timestamp() - make_interval(mins => $9::int))
    returning id`, [school, req(), by, runId, role, task, currency, status, age, settled, actual, outcome])).id;
}
async function step({runId, school = tenant, status = 'completed', output = {}, error = null, age = 60, took = 16, index = 0}) {
  return (await one(`insert into jd_automation_steps(school_id, run_id, step_index, tool_key, risk_level, status, output_json, error_message, created_at, started_at, completed_at)
    values ($1, $2, $3, 'delegate_to_specialist_agent', 'medium', $4, $5, $6, clock_timestamp() - make_interval(mins => $7::int), clock_timestamp() - make_interval(mins => $7::int),
      case when $4 in ('completed','failed','skipped') then clock_timestamp() - make_interval(mins => $7::int) + make_interval(secs => $8::int) end) returning id`,
  [school, runId, index, status, JSON.stringify(output), error, age, took])).id;
}

const ids = {};
before(async () => {
  await initialise();
  const chat = await conversation({businessId: business});
  // One-off specialists approved in a chat, in every state a run can be in.
  ids.finished = await proposal({runId: await run({chat, age: 300}), role: 'finance_analyst', task: 'Model our cash flow for the next two quarters in detail.', actual: 17, age: 300});
  ids.beforeStart = await proposal({runId: await run({chat, status: 'failed', age: 290}), role: 'software_engineer', task: 'Architecture, data model and a staged build plan for: An attendance SaaS.', status: 'failed', actual: 0, outcome: 'run_ended_before_start', age: 290});
  ids.timedOut = await proposal({runId: await run({chat, age: 280}), role: 'product_designer', task: 'Turn our attendance app idea into the screens a parent sees first.', status: 'timed_out', actual: 1800, outcome: 'timed_out', age: 280});
  ids.working = await proposal({runId: await run({chat, status: 'running', age: 5}), role: 'security_reviewer', task: 'Review how we store pupil data and list the risks to fix first.', status: 'running', age: 5});
  ids.starting = await proposal({runId: await run({chat, status: 'queued', age: 2}), role: 'quality_assurance', task: 'Write a test plan and launch checklist for our mobile app.', status: 'linked', age: 2});
  ids.neverStarted = await proposal({runId: await run({chat, status: 'completed', age: 270}), role: 'operations_planner', task: 'Plan the weekly operations rhythm for our two school sites.', status: 'linked', age: 270});
  ids.settling = await proposal({runId: await run({chat, status: 'completed', age: 3}), role: 'business_advisor', task: 'Choose which of our three pricing models to launch with and why.', status: 'running', age: 3});
  // A quote nobody approved is not a run.
  await one(`insert into jd_specialist_run_proposals(school_id, request_id, requested_by, specialist_role, task, allocated_seconds, spend_cap_seconds, rate_minor_per_hour,
      estimated_amount_minor, currency, subscription_status, status) values ($1, $2, $3, 'research_analyst', 'An unapproved quote for market research work.', 1800, 1800, 150000, 75000, 'NGN', 'active', 'quote_only') returning id`, [tenant, req(), owner]);
  // The lead specialist a team card started in November 2026.
  ids.lead = await proposal({runId: await run({chat, age: 400}), role: 'software_engineer', currency: 'USD', actual: 31, age: 400,
    task: '[Full Product Launch Team — lead specialist Software Engineer] Run the launch plan for our attendance SaaS and coordinate the other specialists.'});
  // Specialist runs from before per-run approval.
  ids.legacyDone = await step({runId: await run({chat, text: 'Use agents', age: 9000}), age: 9000, took: 16,
    output: {tool_output: JSON.stringify({ok: true, result: {report: SECRET_REPORT, status: 'completed', agent_id: 'jd-specialist-finance_analyst', agent_role: 'finance_analyst'}})}});
  ids.legacyRefused = await step({runId: await run({chat, text: 'Use it again first', status: 'partially_completed', age: 8000}), age: 8000, took: 0, status: 'failed',
    error: 'No valid, approved, priced specialist authorisation is linked to this run', output: {tool_output: JSON.stringify({ok: false, error: 'not authorised'})}});
  ids.legacyGarbled = await step({runId: await run({chat, text: 'Use research analyst', age: 7000}), age: 7000, status: 'failed', error: 'Action outcome could not be verified', output: {tool_output: 'not json {'}});
  // A team plan: the request it was for, then the team card's prompt.
  const planChat = await conversation({title: 'Attendance launch'});
  await db.query("insert into jd_messages(school_id, conversation_id, role, content, created_at) values ($1, $2, 'user', 'Plan the launch of our attendance app for schools in Lagos.', clock_timestamp() - interval '61 minutes')", [tenant, planChat]);
  const prompt = '[JD TEAM PLANNING PREVIEW] Write the actual work plan for my request above for the Market Research & Strategy Team (2 proposed specialists: Market size & competitor analysis, Business model & pricing strategy): who owns what, in what order.';
  const planRun = await run({chat: planChat, text: prompt, age: 60, took: 94});
  await db.query("insert into jd_messages(school_id, conversation_id, role, content, created_at) values ($1, $2, 'user', $3, (select created_at from jd_automation_runs where id = $4))", [tenant, planChat, prompt, planRun]);
  ids.plan = planRun;
  ids.failedPlan = await run({chat: planChat, status: 'failed', age: 50, result: {error_code: 'provider_request_rejected'},
    text: '[JD TEAM PLANNING PREVIEW] Create a planning outline only for the Full Product Launch Team (4 proposed specialists: Research, UX, Architecture, QA). Outline sequenced tasks.'});
  // A multi-agent deployment of a saved team: one report back, one failure.
  const team = (await one("insert into jd_workforce_teams(school_id, name, purpose, created_by) values ($1, 'Launch Squad', 'Prepare the attendance app launch end to end.', $2) returning id", [tenant, owner])).id;
  const deployRun = await run({chat, age: 40, took: 70});
  for (const [name, status, ref] of [['Market Research Analyst', 'report_returned', 'research_analyst'], ['Finance & Forecast Analyst', 'failed', 'finance_analyst']]) {
    await db.query(`insert into jd_workforce_assignments(school_id, run_id, objective, agent_kind, agent_ref, agent_name, task, task_hash, status, verification_status, team_id, employee_id, created_at)
      values ($1, $2, 'Size the Lagos market and model launch cash flow.', 'builtin', $3, $4, 'Synthetic task', md5($3), $5, 'pending_jd_verification', $6, $7, clock_timestamp() - interval '39 minutes')`,
    [tenant, deployRun, ref, name, status, team, req()]);
  }
  ids.deploy = deployRun;
  // A real hire round, dispatched through the quote, approval, run and job.
  const hire = await rpc('jd_specialist_hire_create', [owner, req(), 'research_analyst', BRIEF, business, 'hourly', 1800, 14400, new Date(Date.now() + 7 * 86400000).toISOString(), 'Africa/Lagos', 150000]);
  const round = await rpc('jd_specialist_hire_dispatch', [hire.hire_id]);
  assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
  ids.hire = hire.hire_id;
  ids.round = round;
  // A manager's own chat, and another workspace's run.
  const managerChat = await conversation({by: manager});
  ids.managers = await proposal({runId: await run({chat: managerChat, by: manager, age: 100}), by: manager, role: 'research_analyst', task: 'Research what parents pay for school attendance apps today.', actual: 12, age: 100});
  const elsewhere = await conversation({by: outsider, school: otherTenant});
  ids.elsewhere = (await one(`insert into jd_specialist_run_proposals(school_id, request_id, requested_by, run_id, specialist_role, task, allocated_seconds, spend_cap_seconds, rate_minor_per_hour,
      estimated_amount_minor, currency, subscription_status, status, actual_seconds) values ($1, $2, $3, $4, 'research_analyst', 'Another workspace and its private research brief.', 1800, 1800, 150000, 75000, 'NGN', 'active', 'completed', 9) returning id`,
  [otherTenant, req(), outsider, await run({chat: elsewhere, by: outsider, school: otherTenant})])).id;
});
after(() => db.close());

test('every approved specialist run is listed with a plain status, its time and its chat', async () => {
  const result = await feed(owner);
  const items = byId(result.items);
  const finished = items[`p:${ids.finished}`];
  assert.deepEqual([finished.kind, finished.status, finished.specialist_role, finished.used_seconds, finished.billable, finished.allocated_seconds],
    ['specialist', 'finished', 'finance_analyst', 17, true, 1800]);
  assert.equal(finished.task, 'Model our cash flow for the next two quarters in detail.');
  assert.equal(finished.business_name, 'Lagoon Digital Studio', 'a run names the business its chat is for');
  assert.match(finished.conversation_id, /^[0-9a-f-]{36}$/);
  assert.equal(finished.outcome, undefined, 'a finished run carries no failure reason');
  assert.deepEqual([items[`p:${ids.beforeStart}`].status, items[`p:${ids.beforeStart}`].outcome, items[`p:${ids.beforeStart}`].used_seconds], ['failed', 'run_ended_before_start', 0]);
  assert.deepEqual([items[`p:${ids.timedOut}`].status, items[`p:${ids.timedOut}`].outcome], ['time_limit', 'timed_out']);
  assert.deepEqual([items[`p:${ids.working}`].status, items[`p:${ids.working}`].used_seconds], ['running', undefined], 'time is shown once it is settled');
  assert.equal(items[`p:${ids.starting}`].status, 'queued');
  assert.deepEqual([items[`p:${ids.neverStarted}`].status, items[`p:${ids.neverStarted}`].outcome], ['failed', 'run_ended_before_start'], 'a run that ended before its specialist started says so at once');
  assert.equal(items[`p:${ids.settling}`].status, 'finishing', 'a run that ended while its specialist was settling is finishing, not failed');
  assert.ok(!result.items.some((item) => /unapproved quote/.test(item.task || '')), 'a quote nobody approved is not a run');
});

test('a hire round shows its round number and the hire brief, never the previous report', async () => {
  const items = byId((await feed(owner)).items);
  const round = items[`p:${ids.round.proposal_id}`];
  assert.deepEqual([round.kind, round.hire_id, round.round_number, round.status, round.specialist_role], ['hire_round', ids.hire, 1, 'queued', 'research_analyst']);
  assert.equal(round.task, BRIEF);
  assert.equal(round.conversation_id, ids.round.conversation_id);
  // Round 2's task carries round 1's report for continuity; the list shows the brief.
  await db.query("update jd_automation_runs set status = 'completed', completed_at = clock_timestamp() where id = $1", [ids.round.run_id]);
  await db.query("update jd_specialist_run_proposals set status = 'completed', completed_at = clock_timestamp(), actual_seconds = 42 where run_id = $1", [ids.round.run_id]);
  await db.query("insert into jd_messages(school_id, conversation_id, role, content, content_json, created_by_agent) values ($1, $2, 'assistant', $3, '{\"streaming\":false}', true)", [tenant, ids.round.conversation_id, SECRET_REPORT]);
  await db.query("update jd_specialist_hires set next_run_at = clock_timestamp() - interval '1 second' where id = $1", [ids.hire]);
  const second = await rpc('jd_specialist_hire_dispatch', [ids.hire]);
  assert.equal(second.outcome, 'dispatched', JSON.stringify(second));
  assert.match((await one('select task from jd_specialist_run_proposals where id = $1', [second.proposal_id])).task, /three competitors raised prices/, 'the round itself does carry the report');
  const result = await feed(owner);
  const rounds = result.items.filter((item) => item.hire_id === ids.hire);
  assert.deepEqual(rounds.map((item) => [item.round_number, item.status]), [[2, 'queued'], [1, 'finished']]);
  assert.ok(rounds.every((item) => item.task === BRIEF));
  assert.doesNotMatch(JSON.stringify(result), /three competitors raised prices/, 'no report text leaves the database');
});

test('team work is listed: lead-specialist runs, JD team plans and multi-agent deployments', async () => {
  const items = byId((await feed(owner)).items);
  const lead = items[`p:${ids.lead}`];
  assert.deepEqual([lead.kind, lead.team_name, lead.specialist_role, lead.status, lead.used_seconds], ['team', 'Full Product Launch Team', 'software_engineer', 'finished', 31]);
  assert.equal(lead.task, 'Run the launch plan for our attendance SaaS and coordinate the other specialists.', 'the team prefix is not repeated in the task');
  const plan = items[`t:${ids.plan}`];
  assert.deepEqual([plan.kind, plan.team_name, plan.team_size, plan.status, plan.used_seconds, plan.billable], ['team_plan', 'Market Research & Strategy Team', 2, 'finished', 94, false]);
  assert.equal(plan.task, 'Plan the launch of our attendance app for schools in Lagos.', 'a team plan shows the request it was for');
  const failedPlan = items[`t:${ids.failedPlan}`];
  assert.deepEqual([failedPlan.team_name, failedPlan.team_size, failedPlan.status, failedPlan.outcome], ['Full Product Launch Team', 4, 'failed', 'provider_request_rejected']);
  const deploy = items[`w:${ids.deploy}`];
  assert.deepEqual([deploy.kind, deploy.team_name, deploy.team_size, deploy.status, deploy.outcome], ['team', 'Launch Squad', 2, 'partial', 'some_members_failed']);
  assert.deepEqual(deploy.members, [{name: 'Market Research Analyst', status: 'report_returned'}, {name: 'Finance & Forecast Analyst', status: 'failed'}]);
  assert.equal(deploy.task, 'Size the Lagos market and model launch cash flow.');
});

test('specialist runs from before per-run approval are listed without a price, and a garbled record cannot break the list', async () => {
  const items = byId((await feed(owner)).items);
  const done = items[`s:${ids.legacyDone}`];
  assert.deepEqual([done.kind, done.specialist_role, done.status, done.used_seconds, done.billable, done.task], ['specialist', 'finance_analyst', 'finished', 16, false, 'Use agents']);
  const refused = items[`s:${ids.legacyRefused}`];
  assert.deepEqual([refused.status, refused.outcome, refused.specialist_role], ['failed', 'not_approved', undefined]);
  const garbled = items[`s:${ids.legacyGarbled}`];
  assert.deepEqual([garbled.status, garbled.outcome, garbled.specialist_role], ['failed', 'step_failed', undefined]);
});

test('work in progress comes first, then the newest; the list is bounded and counts everything', async () => {
  const result = await feed(owner);
  const active = new Set(['queued', 'running', 'finishing']);
  const firstDone = result.items.findIndex((item) => !active.has(item.status));
  assert.ok(firstDone > 0 && result.items.slice(firstDone).every((item) => !active.has(item.status)), 'active runs lead the list');
  for (const part of [result.items.slice(0, firstDone), result.items.slice(firstDone)]) {
    const times = part.map((item) => Date.parse(item.created_at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a), 'newest first within each group');
  }
  assert.equal(result.total, result.items.length);
  assert.equal(result.limit, 50);
  const bounded = await feed(owner, 3);
  assert.deepEqual([bounded.items.length, bounded.total, bounded.limit], [3, result.total, 3]);
  assert.equal((await feed(owner, 1000)).limit, 100, 'never more than 100 runs at once');
  assert.ok(result.items.every((item) => !item.task || item.task.length <= 240));
});

test('owners and admins see the workspace; a manager sees their own chats; other workspaces never leak', async () => {
  const ownerView = await feed(owner);
  const adminView = await feed(admin);
  assert.equal(adminView.total, ownerView.total);
  assert.ok(ownerView.items.some((item) => item.id === `p:${ids.managers}`), "owners see a manager's run");
  const managerView = await feed(manager);
  assert.deepEqual(managerView.items.map((item) => item.id), [`p:${ids.managers}`], 'a manager sees only the runs from their own chats');
  assert.ok(!JSON.stringify(ownerView).includes('Another workspace'), "another workspace's runs never appear");
  const outsiderView = await feed(outsider);
  assert.deepEqual(outsiderView.items.map((item) => item.id), [`p:${ids.elsewhere}`]);
  await db.query("insert into auth.users values ($1)", [id(5)]);
  await db.query("insert into profiles(id, school_id, role) values ($1, $2, 'staff')", [id(5), tenant]);
  await expectFail(feed(id(5)), '42501');
});

test('the hire list the page already reads carries the runs', async () => {
  const listing = await rpc('jd_specialist_hire_list', [owner]);
  assert.ok(Array.isArray(listing.hires) && listing.hires.length >= 1);
  assert.equal(listing.can_hire, true);
  assert.equal(listing.charging_enabled, false);
  const direct = await feed(owner);
  assert.deepEqual(listing.runs, direct.items);
  assert.equal(listing.runs_total, direct.total);
  assert.deepEqual((await rpc('jd_specialist_hire_list', [manager])).runs.map((item) => item.id), [`p:${ids.managers}`]);
});

test('browsers cannot call the feed', async () => {
  for (const fn of ['jd_specialist_run_feed(uuid,integer)', 'jd_specialist_hire_list(uuid)']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`)).ok, false, `${role} cannot execute ${fn}`);
    }
    assert.equal((await one(`select has_function_privilege('service_role', 'public.${fn}', 'execute') as ok`)).ok, true);
  }
});

test('the rollback restores the hires-only list; the migration re-applies cleanly', async () => {
  await db.exec(read(ROLLBACK));
  assert.equal((await one("select to_regprocedure('public.jd_specialist_run_feed(uuid,integer)') as f")).f, null);
  assert.equal((await one("select to_regclass('public.jd_automation_runs_team_plan_recent_idx') as i")).i, null);
  const restored = await rpc('jd_specialist_hire_list', [owner]);
  assert.equal(restored.runs, undefined);
  assert.ok(restored.hires.length >= 1);
  assert.equal((await one("select has_function_privilege('authenticated', 'public.jd_specialist_hire_list(uuid)', 'execute') as ok")).ok, false);
  await db.exec(read(MIGRATION));
  assert.ok((await rpc('jd_specialist_hire_list', [owner])).runs.length > 5);
});

// Downloadable reports for every specialist and team run (December 2026).
// Rehearses 20261208200000_jd_specialist_run_report_downloads.sql in isolated
// PGlite on top of the real specialist billing chain, hires, the run feed and
// continuous hires: each run on the Specialists page names the job holding
// its report only when the run returned one (a specialist's completed step,
// or the plan JD wrote) and the person looking can open that job the way the
// chat does (owners and admins, or whoever started the run). Everything else
// the feed says is unchanged, reports never leave the database, browsers
// cannot call it, and the rollback and re-apply are clean.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const HIRES = 'supabase/migrations/20261206200000_jd_specialist_hires.sql';
const FEED = 'supabase/migrations/20261207230000_jd_specialist_run_feed.sql';
const CONTINUOUS = 'supabase/migrations/20261208090000_jd_specialist_hire_continuous.sql';
const MIGRATION = 'supabase/migrations/20261208200000_jd_specialist_run_report_downloads.sql';
const ROLLBACK = 'supabase/migration_rollbacks/20261208200000_jd_specialist_run_report_downloads.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), outsider = id(4), tenant = id(10), otherTenant = id(11);
const business = id(20);
const db = new PGlite();
let n = 1000;
const req = () => id(n++);
const BRIEF = 'Track competitor pricing for attendance SaaS products in Nigeria and flag changes worth acting on.';
const SECRET_REPORT = 'Confidential report: three competitors raised prices by 10% this quarter.';
const PLAN_TEXT = 'Confidential plan: research first, then pricing, then the launch checklist.';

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
  await db.exec(read(FEED));
  await db.exec(read(CONTINUOUS));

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

// A run's durable job, and the step or reply that holds its report.
async function job({runId, school = tenant, by = owner, status = 'completed'}) {
  return (await one('insert into jd_execution_jobs(school_id, run_id, requested_by, status, idempotency_key) values ($1, $2, $3, $4, $5) returning id',
    [school, runId, by, status, `synthetic-${runId}`])).id;
}
const reportOutput = (role, report = SECRET_REPORT) => ({tool_output: JSON.stringify({ok: true, result: {agent_id: `jd-specialist-${role}`, agent_role: role, status: 'report_returned', report}})});
async function reply({chat, jobId, content, school = tenant}) {
  await db.query("insert into jd_messages(school_id, conversation_id, role, content, content_json) values ($1, $2, 'assistant', $3, $4)",
    [school, chat, content, JSON.stringify({job_id: jobId, status: 'completed', streaming: false})]);
}

const ids = {};
const baseline = {};
before(async () => {
  await initialise();
  const chat = await conversation({businessId: business});
  // A specialist approved in a chat that returned its report.
  let runId = await run({chat, age: 300});
  ids.finished = await proposal({runId, role: 'finance_analyst', task: 'Model our cash flow for the next two quarters in detail.', actual: 17, age: 300});
  await step({runId, age: 300, output: reportOutput('finance_analyst')});
  ids.finishedJob = await job({runId});
  // Finished, but no report step (a November team card's lead specialist).
  runId = await run({chat, age: 290});
  ids.noStep = await proposal({runId, role: 'software_engineer', task: '[Full Product Launch Team — lead specialist Software Engineer] Run the launch plan.', actual: 31, age: 290});
  await job({runId});
  // Stopped: its step failed, so there is no report.
  runId = await run({chat, status: 'failed', age: 280});
  ids.failed = await proposal({runId, role: 'product_designer', task: 'Turn our attendance app idea into the screens a parent sees first.', status: 'failed', actual: 0, outcome: 'provider_request_rejected', age: 280});
  await step({runId, age: 280, status: 'failed', error: 'Provider rejected the request', output: {tool_output: JSON.stringify({ok: false})}});
  await job({runId, status: 'failed'});
  // Still working.
  runId = await run({chat, status: 'running', age: 4});
  ids.working = await proposal({runId, role: 'security_reviewer', task: 'Review how we store pupil data and list the risks to fix first.', status: 'running', age: 4});
  await job({runId, status: 'queued'});
  // A report with no job to read it from (never happens today; never offered).
  runId = await run({chat, age: 270});
  ids.noJob = await proposal({runId, role: 'operations_planner', task: 'Plan the weekly operations rhythm for our two school sites.', actual: 9, age: 270});
  await step({runId, age: 270, output: reportOutput('operations_planner')});
  // Before per-run approval: two specialists in one run, one of them failed.
  runId = await run({chat, text: 'Use agents', age: 9000});
  ids.legacyDone = await step({runId, age: 9000, index: 0, output: reportOutput('research_analyst')});
  ids.legacyFailed = await step({runId, age: 8999, index: 1, status: 'failed', error: 'Action outcome could not be verified', output: {tool_output: 'not json {'}});
  ids.legacyJob = await job({runId});
  // Team plans: the plan JD wrote is the report.
  const planChat = await conversation({title: 'Attendance launch'});
  await db.query("insert into jd_messages(school_id, conversation_id, role, content, created_at) values ($1, $2, 'user', 'Plan the launch of our attendance app for schools in Lagos.', clock_timestamp() - interval '61 minutes')", [tenant, planChat]);
  const prompt = (team) => `[JD TEAM PLANNING PREVIEW] Write the actual work plan for my request above for the ${team} (2 proposed specialists: Market size & competitor analysis, Business model & pricing strategy): who owns what, in what order.`;
  ids.plan = await run({chat: planChat, text: prompt('Market Research & Strategy Team'), age: 60, took: 94});
  ids.planJob = await job({runId: ids.plan});
  await reply({chat: planChat, jobId: ids.planJob, content: PLAN_TEXT});
  ids.failedPlan = await run({chat: planChat, status: 'failed', age: 50, result: {error_code: 'provider_request_rejected'}, text: prompt('Lean MVP Builder Team')});
  await reply({chat: planChat, jobId: await job({runId: ids.failedPlan, status: 'failed'}), content: 'The model provider rejected the request.'});
  ids.silentPlan = await run({chat: planChat, age: 45, text: prompt('Operations & Execution Team')});
  await job({runId: ids.silentPlan});
  ids.blankPlan = await run({chat: planChat, age: 44, text: prompt('Full Product Launch Team')});
  await reply({chat: planChat, jobId: await job({runId: ids.blankPlan}), content: '   '});
  // A multi-agent deployment: a report per member, so no single report.
  const team = (await one("insert into jd_workforce_teams(school_id, name, purpose, created_by) values ($1, 'Launch Squad', 'Prepare the attendance app launch end to end.', $2) returning id", [tenant, owner])).id;
  ids.deploy = await run({chat, age: 40, took: 70});
  await db.query(`insert into jd_workforce_assignments(school_id, run_id, objective, agent_kind, agent_ref, agent_name, task, task_hash, status, verification_status, team_id, employee_id)
    values ($1, $2, 'Size the Lagos market.', 'builtin', 'research_analyst', 'Market Research Analyst', 'Synthetic task', md5('a'), 'report_returned', 'pending_jd_verification', $3, $4)`, [tenant, ids.deploy, team, req()]);
  await job({runId: ids.deploy});
  // A real hire round, dispatched with its quote, approval, run and job, then finished.
  const hire = await rpc('jd_specialist_hire_create', [owner, req(), 'research_analyst', BRIEF, business, 'hourly', 1800, 14400, new Date(Date.now() + 7 * 86400000).toISOString(), 'Africa/Lagos', 150000]);
  const round = await rpc('jd_specialist_hire_dispatch', [hire.hire_id]);
  assert.equal(round.outcome, 'dispatched', JSON.stringify(round));
  const roundRun = (await one('select run_id, proposal_id from jd_specialist_hire_rounds where hire_id = $1', [hire.hire_id]));
  ids.round = roundRun.proposal_id;
  ids.roundJob = (await one('select id from jd_execution_jobs where run_id = $1', [roundRun.run_id])).id;
  await step({runId: roundRun.run_id, age: 1, output: reportOutput('research_analyst')});
  await db.query("update jd_automation_runs set status = 'completed', completed_at = clock_timestamp() where id = $1", [roundRun.run_id]);
  await db.query("update jd_specialist_run_proposals set status = 'completed', completed_at = clock_timestamp(), actual_seconds = 21 where id = $1", [roundRun.proposal_id]);
  // A manager's own run, and one an admin started in that manager's chat.
  const managerChat = await conversation({by: manager});
  runId = await run({chat: managerChat, by: manager, age: 100});
  ids.managers = await proposal({runId, by: manager, role: 'research_analyst', task: 'Research what parents pay for school attendance apps today.', actual: 12, age: 100});
  await step({runId, age: 100, output: reportOutput('research_analyst')});
  ids.managersJob = await job({runId, by: manager});
  runId = await run({chat: managerChat, by: admin, age: 90});
  ids.adminInManagerChat = await proposal({runId, by: admin, role: 'finance_analyst', task: 'Cost out the SMS alerts for the attendance app.', actual: 8, age: 90});
  await step({runId, age: 90, output: reportOutput('finance_analyst')});
  ids.adminInManagerChatJob = await job({runId, by: admin});
  // Another workspace.
  const elsewhere = await conversation({by: outsider, school: otherTenant});
  runId = await run({chat: elsewhere, by: outsider, school: otherTenant});
  await one(`insert into jd_specialist_run_proposals(school_id, request_id, requested_by, run_id, specialist_role, task, allocated_seconds, spend_cap_seconds, rate_minor_per_hour,
      estimated_amount_minor, currency, subscription_status, status, actual_seconds) values ($1, $2, $3, $4, 'research_analyst', 'Another workspace and its private research brief.', 1800, 1800, 150000, 75000, 'NGN', 'active', 'completed', 9) returning id`,
  [otherTenant, req(), outsider, runId]);
  await step({runId, school: otherTenant, output: reportOutput('research_analyst')});
  ids.elsewhereJob = await job({runId, school: otherTenant, by: outsider});
  // What the feed said before this migration, for each person.
  for (const [name, actor] of [['owner', owner], ['admin', admin], ['manager', manager], ['outsider', outsider]]) baseline[name] = await feed(actor);
  await db.exec(read(MIGRATION));
});
after(() => db.close());

const reportJobs = (view) => Object.fromEntries(view.items.filter((item) => item.report_job_id).map((item) => [item.id, item.report_job_id]));
const withoutReports = (view) => ({...view, items: view.items.map(({report_job_id, ...item}) => item)});

test('a run that returned a report names the job holding it; every other run names none', async () => {
  const jobs = reportJobs(await feed(owner, 100));
  assert.deepEqual(jobs, {
    [`p:${ids.finished}`]: ids.finishedJob,
    [`s:${ids.legacyDone}`]: ids.legacyJob,
    [`t:${ids.plan}`]: ids.planJob,
    [`p:${ids.round}`]: ids.roundJob,
    [`p:${ids.managers}`]: ids.managersJob,
    [`p:${ids.adminInManagerChat}`]: ids.adminInManagerChatJob,
  });
  // Not offered: no report step, a failed step, still working, no job, the
  // failed half of an old run, a failed, silent or blank team plan, and a
  // multi-agent deployment.
  const view = await feed(owner, 100);
  for (const runId of [`p:${ids.noStep}`, `p:${ids.failed}`, `p:${ids.working}`, `p:${ids.noJob}`, `s:${ids.legacyFailed}`,
    `t:${ids.failedPlan}`, `t:${ids.silentPlan}`, `t:${ids.blankPlan}`, `w:${ids.deploy}`]) {
    const item = view.items.find((entry) => entry.id === runId);
    assert.ok(item, `${runId} is listed`);
    assert.equal(item.report_job_id, undefined, `${runId} has no report to download`);
  }
});

test('a manager downloads only the reports of runs they started, as the chat allows', async () => {
  assert.deepEqual(reportJobs(await feed(manager)), {[`p:${ids.managers}`]: ids.managersJob});
  const managerView = await feed(manager);
  assert.ok(managerView.items.some((item) => item.id === `p:${ids.adminInManagerChat}`), "the admin's run in the manager's chat is still listed");
  assert.equal(reportJobs(await feed(admin))[`p:${ids.adminInManagerChat}`], ids.adminInManagerChatJob, 'the admin who started it can download it');
  assert.deepEqual(reportJobs(await feed(outsider)), {[(await feed(outsider)).items[0].id]: ids.elsewhereJob}, 'other workspaces only ever see their own');
  assert.ok(!Object.values(reportJobs(await feed(owner, 100))).includes(ids.elsewhereJob));
});

test('everything else the feed says is unchanged', async () => {
  for (const [name, actor] of [['owner', owner], ['admin', admin], ['manager', manager], ['outsider', outsider]]) {
    assert.deepEqual(withoutReports(await feed(actor)), baseline[name], `${name}'s feed is unchanged apart from report_job_id`);
  }
  const short = await feed(owner, 2);
  assert.equal(short.items.length, 2);
  assert.equal(short.total, baseline.owner.total, 'the total still counts every run');
  assert.equal(short.limit, 2);
});

test('reports never leave the database through the feed or the hire list', async () => {
  const listing = await rpc('jd_specialist_hire_list', [owner]);
  const direct = await feed(owner);
  assert.deepEqual(listing.runs, direct.items, 'the hire list carries the same runs');
  assert.equal(listing.runs_total, direct.total);
  assert.equal(listing.continuous_capable, true);
  for (const view of [listing, direct, await feed(manager), await feed(admin, 100)]) {
    const text = JSON.stringify(view);
    assert.ok(!text.includes(SECRET_REPORT) && !text.includes(PLAN_TEXT) && !text.includes('tool_output'), 'no report, plan or step output');
  }
  // Each run says only what the page shows, plus the job holding its report.
  const fields = new Set(['id', 'kind', 'status', 'specialist_role', 'team_name', 'team_size', 'members', 'hire_id', 'round_number', 'task', 'created_at',
    'started_at', 'completed_at', 'allocated_seconds', 'used_seconds', 'billable', 'outcome', 'conversation_id', 'business_id', 'business_name', 'report_job_id']);
  for (const item of (await feed(owner, 100)).items) {
    assert.deepEqual(Object.keys(item).filter((key) => !fields.has(key)), [], `${item.id} carries no internal fields (run, requester, step)`);
  }
});

test('browsers cannot call the feed', async () => {
  for (const role of ['anon', 'authenticated']) {
    assert.equal((await one(`select has_function_privilege('${role}', 'public.jd_specialist_run_feed(uuid,integer)', 'execute') as ok`)).ok, false);
  }
  assert.equal((await one("select has_function_privilege('service_role', 'public.jd_specialist_run_feed(uuid,integer)', 'execute') as ok")).ok, true);
  await db.query("insert into auth.users values ($1)", [id(5)]);
  await db.query("insert into profiles(id, school_id, role) values ($1, $2, 'staff')", [id(5), tenant]);
  await expectFail(feed(id(5)), '42501');
});

test('the rollback restores the feed without report jobs; the migration re-applies cleanly', async () => {
  await db.exec(read(ROLLBACK));
  const restored = await feed(owner);
  assert.deepEqual(reportJobs(restored), {});
  assert.deepEqual(restored, baseline.owner, 'the feed as it was before the migration, field for field');
  assert.equal((await one("select has_function_privilege('authenticated', 'public.jd_specialist_run_feed(uuid,integer)', 'execute') as ok")).ok, false);
  await db.exec(read(MIGRATION));
  assert.equal(reportJobs(await feed(owner, 100))[`p:${ids.finished}`], ids.finishedJob);
});

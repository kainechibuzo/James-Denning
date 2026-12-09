// The Outreach & Distribution Agent as a ninth specialist (December 2026).
// Rehearses 20261209100000_jd_outreach_specialist_role.sql in isolated PGlite
// on top of the real specialist billing chain, hires, continuous hires and
// the latest hire dispatch: outreach_specialist can be quoted and hired like
// the other eight, unknown roles are still refused, nothing else in either
// function changes, browsers still cannot call them, and the rollback refuses
// while outreach quotes or hires exist, then restores the eight-role bodies.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const MIGRATION = 'supabase/migrations/20261209100000_jd_outreach_specialist_role.sql';
const ROLLBACK = 'supabase/migration_rollbacks/20261209100000_jd_outreach_specialist_role.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), tenant = id(10);
const db = new PGlite();
let n = 2000;
const req = () => id(n++);
const BRIEF = 'Find 20 logistics buyers in Lagos and write the first email, two follow-ups and a WhatsApp post to reach them.';
const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex');
// The text between a function's dollar quotes, as pg_proc.prosrc holds it.
const body = (source, name) => {
  const start = source.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, `${name} is defined`);
  const open = source.indexOf('$$', start);
  return source.slice(open + 2, source.indexOf('$$', open + 2));
};
// The bodies production runs before this migration (checked against the live database).
const LIVE_BEFORE = {jd_specialist_proposal_create: '5fa1fd2773ace41fefb50898b0a31ff7', jd_specialist_hire_create: '3d7df27a0216282990182a86bbcd5762'};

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
    '20261206200000_jd_specialist_hires.sql',
    '20261207230000_jd_specialist_run_feed.sql',
    '20261208090000_jd_specialist_hire_continuous.sql',
    '20261208200000_jd_specialist_run_report_downloads.sql',
    '20261208210000_jd_specialist_hire_previous_report.sql',
  ]) await db.exec(read(`supabase/migrations/${file}`));

  await db.query('insert into schools values ($1)', [tenant]);
  await db.query('insert into auth.users values ($1)', [owner]);
  await db.query("insert into profiles(id, school_id, role, full_name) values ($1, $2, 'owner', 'Synthetic owner')", [owner, tenant]);
  await db.query("insert into jd_billing_subscriptions(school_id, status, current_period_end) values ($1, 'active', clock_timestamp() + interval '20 days')", [tenant]);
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
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const expectFail = async (promise, code, pattern) => {
  try { await promise; } catch (error) {
    if (code && error.code !== code) throw Error(`Expected ${code}, got ${error.code || '(none)'}: ${error.message}`);
    if (pattern) assert.match(error.message, pattern);
    return error;
  }
  throw Error(`Expected failure ${code || ''} but the call succeeded`);
};
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();
const quote = (role) => rpc('jd_specialist_proposal_create', [owner, req(), role, BRIEF, 1800, 1800]);
const hire = (role, over = {}) => {
  const o = {cadence: 'daily', plan: null, source: null, ...over};
  return rpc('jd_specialist_hire_create', [owner, req(), role, BRIEF, null, o.cadence, 900, 4 * 3600, inDays(7), 'Africa/Lagos', 150000, o.plan, o.source]);
};
const liveMd5 = async (name) => (await one('select md5(prosrc) as m from pg_proc where proname = $1', [name])).m;

test('before the migration the eight-role database refuses the outreach role, and its bodies match production', async () => {
  for (const [name, expected] of Object.entries(LIVE_BEFORE)) assert.equal(await liveMd5(name), expected, `${name} matches the production body`);
  await expectFail(quote('outreach_specialist'), '22023', /Invalid specialist quote inputs/);
  await expectFail(hire('outreach_specialist'), '22023', /Invalid specialist hire/);
});

test('after the migration the Outreach agent is quoted and hired like any specialist; unknown roles are still refused', async () => {
  await db.exec(read(MIGRATION));
  const migration = read(MIGRATION);
  for (const name of Object.keys(LIVE_BEFORE)) {
    assert.equal(await liveMd5(name), md5(body(migration, name)), `${name} runs exactly the migration's body`);
    const before = body(read(name === 'jd_specialist_proposal_create' ? 'supabase/migrations/20261202120000_jd_agentic_naira_pricing.sql' : 'supabase/migrations/20261208090000_jd_specialist_hire_continuous.sql'), name);
    assert.equal(body(migration, name), before.replace("'security_reviewer','quality_assurance')", "'security_reviewer','quality_assurance','outreach_specialist')"),
      `${name} differs from before only by the new role`);
  }
  const quoted = await quote('outreach_specialist');
  assert.equal(quoted.role, 'outreach_specialist');
  assert.equal(quoted.status, 'awaiting_approval');
  assert.equal(quoted.estimated_amount_minor, 75000, 'priced like every specialist: 30 minutes at the workspace rate');
  const daily = await hire('outreach_specialist');
  assert.equal(daily.status, 'active');
  const continuous = await hire('outreach_specialist', {cadence: 'continuous', plan: ['Who to reach', 'Prospect list', 'Email sequence'], source: 'role'});
  assert.equal(continuous.status, 'active');
  assert.equal((await one("select count(*)::int as n from jd_specialist_hires where specialist_role = 'outreach_specialist'")).n, 2);
  await expectFail(quote('astrologer'), '22023');
  await expectFail(hire('astrologer'), '22023');
  await expectFail(db.query(`insert into jd_specialist_run_proposals(school_id, request_id, requested_by, specialist_role, task, allocated_seconds, spend_cap_seconds, rate_minor_per_hour, estimated_amount_minor, subscription_status, status)
    values ($1, $2, $3, 'astrologer', $4, 1800, 1800, 150000, 75000, 'active', 'quote_only')`, [tenant, req(), owner, BRIEF]), '23514');
  for (const fn of ['jd_specialist_proposal_create(uuid,uuid,text,text,integer,integer)', 'jd_specialist_hire_create(uuid,uuid,text,text,uuid,text,integer,integer,timestamptz,text,bigint,jsonb,text)']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`)).ok, false, `${role} cannot call ${fn}`);
    }
    assert.equal((await one(`select has_function_privilege('service_role', 'public.${fn}', 'execute') as ok`)).ok, true);
  }
});

test('the rollback refuses while outreach quotes or hires exist, then restores the eight-role functions, and the migration re-applies', async () => {
  await expectFail(db.exec(read(ROLLBACK)), '55000', /outreach_specialist quotes or hires exist/);
  await db.exec("delete from jd_specialist_hire_rounds where hire_id in (select id from jd_specialist_hires where specialist_role = 'outreach_specialist')");
  await db.exec("delete from jd_specialist_hires where specialist_role = 'outreach_specialist'");
  await db.exec("delete from jd_specialist_run_proposals where specialist_role = 'outreach_specialist'");
  await db.exec(read(ROLLBACK));
  for (const [name, expected] of Object.entries(LIVE_BEFORE)) assert.equal(await liveMd5(name), expected, `${name} is back to the production body`);
  await expectFail(quote('outreach_specialist'), '22023');
  await db.exec(read(MIGRATION));
  assert.equal((await quote('outreach_specialist')).role, 'outreach_specialist');
});

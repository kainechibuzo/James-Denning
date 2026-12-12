// JD Cloud plans and the company builder's businesses (December 2026).
// Rehearses 20261211100000_jd_cloud_plans_and_launch.sql in isolated PGlite
// on top of the JD Cloud and web search migrations it builds on: the price
// list matches the app's, quotes are made from it and are idempotent, only
// owners and admins decide, approval switches the plan's limits on with
// nothing charged, every limit (tables, rows, outreach contacts) follows the
// plan, a plan that would not hold the data cannot be chosen, browsers can
// call nothing, and the rollback restores the beta functions exactly.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {CLOUD_PLANS} from '../supabase/functions/_shared/jd-cloud-plans.mjs';

const read = (path) => readFileSync(path, 'utf8');
const SEARCH = 'supabase/migrations/20261209101000_jd_agent_web_search.sql';
const CLOUD = 'supabase/migrations/20261209102000_jd_cloud_business_data.sql';
const PLANS = 'supabase/migrations/20261211100000_jd_cloud_plans_and_launch.sql';
const PLANS_ROLLBACK = 'supabase/migration_rollbacks/20261211100000_jd_cloud_plans_and_launch.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), staff = id(4), outsider = id(5);
const tenant = id(10), otherTenant = id(11);
const business = id(20), secondBusiness = id(21), foreignBusiness = id(22);
const server = id(30);
const request = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const db = new PGlite();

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
    create table profiles(id uuid primary key, school_id uuid, role text not null, full_name text);
    create table public.jd_organisation_blueprints(id uuid primary key);
  `);
  const portfolio = read('supabase/migrations/20261129222357_jd_business_portfolio.sql');
  await db.exec(extract(portfolio, /create table if not exists public\.jd_businesses \([\s\S]*?\n\);/, 'jd_businesses'));
  const automation = read('supabase/migrations/20261111085143_jd_autonomous_automation.sql');
  for (const table of ['jd_conversations', 'jd_automation_runs']) {
    await db.exec(extract(automation, new RegExp(`create table if not exists public\\.${table} \\([\\s\\S]*?\\n\\);`), table));
  }
  const connect = read('supabase/migrations/20261114091134_jd_connect_mcp_platform.sql');
  for (const table of ['jd_connector_servers', 'jd_connector_approvals']) {
    await db.exec(extract(connect, new RegExp(`create table if not exists public\\.${table} \\([\\s\\S]*?\\n\\);`), table));
  }
  await db.exec(read('supabase/migrations/20261119055738_jd_connector_outcome_unknown.sql').match(/alter table public\.jd_connector_approvals[\s\S]*?'outcome_unknown'\)\);/)[0]);
  await db.exec(read(SEARCH));
  await db.exec(read(CLOUD));
  await db.exec(read(PLANS));

  await db.query('insert into schools values ($1), ($2)', [tenant, otherTenant]);
  for (const [who, school, role] of [[owner, tenant, 'owner'], [admin, tenant, 'admin'], [manager, tenant, 'manager'], [staff, tenant, 'staff'], [outsider, otherTenant, 'owner']]) {
    await db.query('insert into auth.users values ($1)', [who]);
    await db.query('insert into profiles(id, school_id, role, full_name) values ($1, $2, $3, $4)', [who, school, role, 'Synthetic actor']);
  }
  await db.query("insert into jd_businesses(id, school_id, name) values ($1, $2, 'NaijaHaul Logistics'), ($3, $2, 'Lagoon Studio'), ($4, $5, 'Elsewhere Ltd')",
    [business, tenant, secondBusiness, foreignBusiness, otherTenant]);
  await db.query("insert into jd_connector_servers(id, school_id, name, endpoint_url, host, created_by) values ($1, $2, 'Resend', 'https://mcp.resend.com/mcp', 'mcp.resend.com', $3)", [server, tenant, owner]);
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
const expectFail = async (promise, code, pattern) => {
  try { await promise; } catch (error) {
    assert.equal(error.code, code, error.message);
    if (pattern) assert.match(error.message, pattern);
    return error;
  }
  throw Error(`Expected failure ${code} but the call succeeded`);
};
const overview = (actor = owner, biz = business) => rpc('jd_cloud_overview', [actor, biz]);
const cols = JSON.stringify([{key: 'item', label: 'Item', type: 'text'}]);
const newTable = (name, biz = business, actor = owner) => rpc('jd_cloud_table_save', [actor, biz, null, name, '', cols]);
const quote = (plan, n, {actor = owner, biz = business, source = 'cloud'} = {}) => rpc('jd_cloud_plan_quote', [actor, biz, plan, request(n), source]);
const decide = (quoteId, decision, actor = owner) => rpc('jd_cloud_plan_decide', [actor, quoteId, decision]);
const seedRows = (table, count, biz = business) => db.query(`insert into jd_cloud_rows(school_id, business_id, table_id, data)
  select $1, $2, $3, jsonb_build_object('item', 'seed ' || g) from generate_series(1, ${count}) g`, [tenant, biz, table])
  .then(() => db.query('update jd_cloud_tables set row_count = (select count(*) from jd_cloud_rows r where r.table_id = $1) where id = $1', [table]));

before(initialise);
after(() => db.close());

test('the database price list is the one the app and JD show', async () => {
  const catalogue = (await one('select public.jd_cloud_plan_catalogue() as c')).c;
  assert.deepEqual(catalogue.map((plan) => [plan.key, plan.name, plan.amount_minor, plan.currency, plan.period, plan.table_limit, plan.row_limit]),
    CLOUD_PLANS.map((plan) => [plan.key, plan.name, plan.amountMinor, plan.currency, plan.period, plan.tableLimit, plan.rowLimit]));
  assert.deepEqual(catalogue.map((plan) => [plan.key, plan.amount_minor, plan.table_limit, plan.row_limit]),
    [['free', 0, 5, 1000], ['growth', 500000, 20, 10000], ['scale', 1500000, 50, 100000]], 'Free, ₦5,000 and ₦15,000 a month');
});

test('a business starts on Free: Contacts plus 4 tables and 1,000 rows', async () => {
  const first = await overview();
  assert.equal(first.plan.key, 'free');
  assert.equal(first.plan.billing_status, 'not_charged');
  assert.equal(first.plan.started_at, null);
  assert.deepEqual([first.usage.tables, first.usage.table_limit, first.usage.rows, first.usage.row_limit], [1, 5, 0, 1000]);
  assert.equal(first.plans.length, 3);
  assert.equal(first.quote, null);
  for (const name of ['Orders', 'Products', 'Suppliers', 'Deliveries']) await newTable(name);
  const refused = await expectFail(newTable('One too many'), '54000', /5 tables, the most its Free plan holds/);
  assert.match(refused.message, /bigger JD Cloud plan/);
  // Rows: 1,000 across the business, counted at save time.
  const orders = (await overview()).tables.find((t) => t.name === 'Orders').id;
  await seedRows(orders, 998);
  const saved = await rpc('jd_cloud_rows_save', [owner, business, orders, JSON.stringify([{data: {item: 'a'}}, {data: {item: 'b'}}, {data: {item: 'c'}}]), 'manual', null]);
  assert.equal(saved.inserted, 2);
  assert.match(saved.skipped[0].reason, /1,000 rows, the most its Free plan holds/);
  assert.equal((await overview()).usage.rows, 1000);
});

test('owners, admins and managers ask for a quote; it is made from the price list and is idempotent', async () => {
  const q = await quote('growth', 1, {actor: manager, source: 'limit'});
  assert.equal(q.status, 'awaiting_approval');
  assert.deepEqual([q.plan, q.plan_name, q.from_plan, q.amount_minor, q.currency, q.period, q.table_limit, q.row_limit], ['growth', 'Growth', 'free', 500000, 'NGN', 'month', 20, 10000]);
  assert.equal(q.business_name, 'NaijaHaul Logistics');
  assert.deepEqual(q.usage, {tables: 5, rows: 1000});
  assert.equal(q.fits, true);
  assert.equal(q.billing, 'not_charged');
  assert.equal(q.can_decide, false, 'a manager can ask but not approve');
  assert.equal((await quote('growth', 1, {actor: manager})).quote_id, q.quote_id, 'a retried request returns the same quote');
  await expectFail(quote('scale', 1), '40001', /another quote/);
  await expectFail(quote('free', 2), '22023', /Growth or Scale/);
  await expectFail(quote('platinum', 2), '22023', /Growth or Scale/);
  await expectFail(quote('growth', 2, {actor: staff}), '42501', /owner, admin or manager/);
  await expectFail(quote('growth', 2, {actor: outsider}), '42501', /Business not found/);
  await expectFail(quote('growth', 2, {biz: foreignBusiness}), '42501', /Business not found/);
  await expectFail(rpc('jd_cloud_plan_quote', [owner, business, 'growth', null, 'cloud']), '22023', /request identifier/);
  await expectFail(quote('growth', 2, {source: 'browser'}), '22023', /quote source/);
  assert.equal((await overview(admin)).quote.quote_id, q.quote_id, 'the open quote shows on the business');
  assert.equal((await overview(admin)).quote.can_decide, true);
});

test('only an owner or admin decides; approving switches the plan on at once and charges nothing', async () => {
  const q = (await overview()).quote;
  await expectFail(decide(q.quote_id, 'approve', manager), '42501', /owner or admin/);
  await expectFail(decide(q.quote_id, 'approve', outsider), '42501', /Business not found/);
  await expectFail(decide(q.quote_id, 'maybe'), '22023', /Invalid decision/);
  await expectFail(decide(request(99), 'approve'), 'P0002', /Quote not found/);
  const receipt = await decide(q.quote_id, 'approve', admin);
  assert.equal(receipt.status, 'approved');
  assert.equal(receipt.current_plan, 'growth');
  assert.equal((await decide(q.quote_id, 'approve')).status, 'approved', 'approving twice returns the same receipt');
  await expectFail(decide(q.quote_id, 'decline'), '40001', /already decided/);
  const plan = await one('select plan_key, amount_minor, billing_status, approved_by, quote_id from jd_cloud_business_plans where business_id = $1', [business]);
  assert.deepEqual(plan, {plan_key: 'growth', amount_minor: 500000, billing_status: 'not_charged', approved_by: admin, quote_id: q.quote_id});
  const after = await overview();
  assert.equal(after.plan.key, 'growth');
  assert.ok(after.plan.started_at);
  assert.deepEqual([after.usage.table_limit, after.usage.row_limit], [20, 10000]);
  assert.equal(after.quote, null);
  // The new limits apply straight away.
  await newTable('Now there is room');
  const orders = after.tables.find((t) => t.name === 'Orders').id;
  assert.equal((await rpc('jd_cloud_rows_save', [owner, business, orders, JSON.stringify([{data: {item: 'more'}}]), 'manual', null])).inserted, 1);
});

test('a newer quote replaces an open one; declined, replaced and expired quotes cannot be approved', async () => {
  const first = await quote('scale', 10);
  const second = await quote('scale', 11, {source: 'chat'});
  assert.notEqual(first.quote_id, second.quote_id);
  assert.equal((await one('select status from jd_cloud_plan_quotes where id = $1', [first.quote_id])).status, 'superseded');
  await expectFail(decide(first.quote_id, 'approve'), '40001', /newer quote replaced/);
  assert.equal((await decide(second.quote_id, 'decline')).status, 'declined');
  assert.equal((await decide(second.quote_id, 'decline')).status, 'declined', 'declining twice is the same decision');
  await expectFail(decide(second.quote_id, 'approve'), '40001', /already decided/);
  assert.equal((await overview()).plan.key, 'growth', 'declining changes nothing');
  await expectFail(quote('growth', 12), '22023', /already on the Growth plan/);

  const stale = await quote('scale', 13);
  await db.query("update jd_cloud_plan_quotes set expires_at = clock_timestamp() - interval '1 minute' where id = $1", [stale.quote_id]);
  assert.equal((await rpc('jd_cloud_quote_receipt', [stale.quote_id, owner])).status, 'expired');
  await expectFail(decide(stale.quote_id, 'approve'), '40001', /expired/);
  assert.equal((await overview()).quote, null, 'an expired quote is not offered');

  // A quote whose price no longer matches the list must be quoted again.
  const priced = await quote('scale', 14);
  await db.query('update jd_cloud_plan_quotes set amount_minor = 100 where id = $1', [priced.quote_id]);
  await expectFail(decide(priced.quote_id, 'approve'), '40001', /plan changed since the quote/);
});

test('a plan that would not hold the business data cannot be chosen; cancelling returns to Free only when it fits', async () => {
  // NaijaHaul has 6 tables and 1,001 rows: Free no longer holds it.
  await expectFail(rpc('jd_cloud_plan_cancel', [owner, business]), '54000', /more than the Free plan holds/);
  await expectFail(rpc('jd_cloud_plan_cancel', [manager, business]), '42501', /owner or admin/);
  // Lagoon Studio on Scale, then a Growth quote while it has more than Growth holds.
  assert.equal((await overview(owner, secondBusiness)).usage.tables, 1, 'Contacts');
  const scale = await quote('scale', 20, {biz: secondBusiness});
  assert.equal((await decide(scale.quote_id, 'approve')).status, 'approved');
  for (let n = 1; n <= 20; n += 1) await newTable(`Table ${n}`, secondBusiness);
  const down = await quote('growth', 21, {biz: secondBusiness});
  assert.equal(down.fits, false);
  assert.deepEqual(down.usage, {tables: 21, rows: 0});
  await expectFail(decide(down.quote_id, 'approve'), '54000', /21 tables and 0 rows, more than the Growth plan holds/);
  assert.equal((await overview(owner, secondBusiness)).plan.key, 'scale');
  // Tidy up, then go back to Free.
  await db.query("delete from jd_cloud_tables where business_id = $1 and name like 'Table %'", [secondBusiness]);
  const cancelled = await rpc('jd_cloud_plan_cancel', [admin, secondBusiness]);
  assert.equal(cancelled.changed, true);
  assert.equal(cancelled.plan.key, 'free');
  assert.equal((await rpc('jd_cloud_plan_cancel', [admin, secondBusiness])).changed, false, 'already on Free');
  assert.equal((await one('select status from jd_cloud_plan_quotes where id = $1', [down.quote_id])).status, 'superseded', 'open quotes close with the cancellation');
  assert.equal((await overview(owner, secondBusiness)).usage.table_limit, 5);
});

test('outreach contacts saved after a send respect the plan row limit', async () => {
  // Lagoon Studio is on Free: fill it to 999 rows, then settle a sent batch with two new recipients.
  const contacts = (await overview(owner, secondBusiness)).tables.find((t) => t.system_key === 'contacts').id;
  await db.query(`insert into jd_cloud_rows(school_id, business_id, table_id, data, dedupe_key)
    select $1, $2, $3, jsonb_build_object('name', 'Seed ' || g, 'status', 'new'), 'seed:' || g from generate_series(1, 999) g`, [tenant, secondBusiness, contacts]);
  const approval = id(40);
  await db.query(`insert into jd_connector_approvals(id, school_id, server_id, requested_by, tool_name, arguments_ciphertext, status)
    values ($1, $2, $3, $4, 'send-batch-emails', 'sealed', 'executed')`, [approval, tenant, server, owner]);
  const batch = id(41);
  await db.query(`insert into jd_outreach_batches(id, school_id, business_id, requested_by, server_id, approval_id, subject, recipients, recipient_count, status)
    values ($1, $2, $3, $4, $5, $6, 'Hello', $7::jsonb, 2, 'awaiting_approval')`,
  [batch, tenant, secondBusiness, owner, server, approval, JSON.stringify([{email: 'one@example.ng'}, {email: 'two@example.ng'}])]);
  const settled = await rpc('jd_outreach_batch_settle', [owner, batch]);
  assert.equal(settled.status, 'sent');
  assert.equal(settled.contacts_added, 1, 'only one more contact fits in the Free plan');
  assert.equal((await overview(owner, secondBusiness)).usage.rows, 1000);
});

test('the company builder marks the businesses it creates', async () => {
  await db.query("insert into jd_businesses(school_id, name, created_via) values ($1, 'Launched Co', 'launch')", [tenant]);
  await expectFail(db.query("insert into jd_businesses(school_id, name, created_via) values ($1, 'Odd Co', 'browser')", [tenant]), '23514');
});

test('browsers can call none of the plan functions and read none of the plan tables', async () => {
  const functions = (await db.query(`select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'jd_cloud_%' or p.proname like 'jd_outreach_batch_%')`)).rows.map((r) => r.sig);
  assert.equal(functions.length, 25, 'the 17 JD Cloud functions and 8 for plans');
  for (const sig of functions) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', $1, 'execute') as ok`, [sig])).ok, false, `${role} cannot run ${sig}`);
    }
    assert.equal((await one("select has_function_privilege('service_role', $1, 'execute') as ok", [sig])).ok, true, `the server runs ${sig}`);
  }
  for (const table of ['jd_cloud_plan_quotes', 'jd_cloud_business_plans']) {
    assert.equal((await one(`select has_table_privilege('authenticated', 'public.${table}', 'select') as ok`)).ok, false, `${table} is private`);
    assert.equal((await one(`select relrowsecurity as on from pg_class where oid = 'public.${table}'::regclass`)).on, true, `${table} has row-level security`);
  }
});

test('the rollback restores the beta functions exactly, keeps business data, and the migration re-applies', async () => {
  const body = (source, name) => {
    const start = source.indexOf(`create or replace function public.${name}(`);
    const open = source.indexOf('$$', start) + 2;
    return source.slice(open, source.indexOf('$$', open));
  };
  const md5 = (text) => createHash('md5').update(text).digest('hex');
  const rowsBefore = (await one('select count(*)::int as n from jd_cloud_rows')).n;
  await db.query("delete from jd_businesses where name = 'Launched Co'");
  await db.query("insert into jd_businesses(school_id, name, created_via) values ($1, 'Launched Again', 'launch')", [tenant]);
  await db.exec(read(PLANS_ROLLBACK));
  for (const name of ['jd_cloud_overview', 'jd_cloud_table_save', 'jd_cloud_rows_save', 'jd_outreach_batch_settle']) {
    const live = (await one('select md5(prosrc) as m from pg_proc where proname = $1', [name])).m;
    assert.equal(live, md5(body(read(CLOUD), name)), `${name} is the beta definition again`);
  }
  assert.equal((await one("select count(*)::int as n from pg_proc where proname like 'jd_cloud_plan%' or proname in ('jd_cloud_limits','jd_cloud_quote_receipt')")).n, 0);
  assert.equal((await one("select count(*)::int as n from pg_class where relname in ('jd_cloud_plan_quotes','jd_cloud_business_plans')")).n, 0);
  assert.equal((await one('select count(*)::int as n from jd_cloud_rows')).n, rowsBefore, 'no business data is touched');
  assert.equal((await one("select created_via from jd_businesses where name = 'Launched Again'")).created_via, 'manual');
  assert.deepEqual([(await overview()).usage.table_limit, (await overview()).usage.row_limit], [20, 10000]);
  await db.exec(read(PLANS));
  assert.equal((await overview()).plan.key, 'free', 'plans start again from Free');
});

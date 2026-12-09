// JD Cloud's business data and the specialists' live web search ledger
// (December 2026). Rehearses 20261209101000_jd_agent_web_search.sql and
// 20261209102000_jd_cloud_business_data.sql in isolated PGlite on the real
// workspace, business, run and JD Connect approval tables: who may read and
// write a business's data, how rows are checked, how contacts merge and stay
// opted out, the beta limits, the export, the outreach batch lifecycle tied
// to its approval, the search allowance, that browsers can call nothing, and
// that the rollbacks are guarded and clean.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const SEARCH = 'supabase/migrations/20261209101000_jd_agent_web_search.sql';
const SEARCH_ROLLBACK = 'supabase/migration_rollbacks/20261209101000_jd_agent_web_search.rollback.sql';
const CLOUD = 'supabase/migrations/20261209102000_jd_cloud_business_data.sql';
const CLOUD_ROLLBACK = 'supabase/migration_rollbacks/20261209102000_jd_cloud_business_data.rollback.sql';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = id(1), admin = id(2), manager = id(3), staff = id(4), outsider = id(5);
const tenant = id(10), otherTenant = id(11);
const business = id(20), secondBusiness = id(21), foreignBusiness = id(22);
const server = id(30);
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
const contactsTable = async (biz = business) => (await overview(owner, biz)).tables.find((t) => t.system_key === 'contacts');
const save = (table, rows, {actor = owner, biz = business, source = 'manual', ref = null} = {}) =>
  rpc('jd_cloud_rows_save', [actor, biz, table, JSON.stringify(rows), source, ref]);
const list = (table, {actor = owner, biz = business, search = null, limit = 50, offset = 0} = {}) =>
  rpc('jd_cloud_rows_list', [actor, biz, table, search, limit, offset]);

before(initialise);
after(() => db.close());

test('owners, admins and managers open a business data space with a built-in Contacts table; others cannot', async () => {
  const first = await overview(owner);
  assert.equal(first.business.name, 'NaijaHaul Logistics');
  assert.deepEqual(first.tables.map((t) => [t.name, t.system_key]), [['Contacts', 'contacts']]);
  assert.deepEqual(first.tables[0].columns.map((c) => c.key), ['name', 'email', 'phone', 'company', 'role', 'website', 'city', 'status', 'basis', 'source', 'tags', 'notes', 'last_contacted']);
  assert.deepEqual(first.usage, {rows: 0, row_limit: 10000, tables: 1, table_limit: 20, opted_out: 0, searches_24h: 0, emails_sent_30d: 0});
  for (const actor of [admin, manager]) assert.equal((await overview(actor)).tables.length, 1, 'opening it again never adds a second Contacts table');
  await expectFail(overview(staff), '42501', /owner, admin or manager/);
  await expectFail(overview(outsider), '42501', /Business not found/);
  await expectFail(overview(owner, foreignBusiness), '42501', /Business not found/);
  assert.equal((await one('select count(*)::int as n from jd_cloud_tables')).n, 1);
});

test('contacts are checked, merge by email or phone, and opting out is sticky', async () => {
  const contacts = (await contactsTable()).id;
  const first = await save(contacts, [
    {data: {name: 'Ada Obi', email: ' ADA@Example.NG ', company: 'Ikeja Freight', website: 'ikejafreight.ng'}},
    {data: {name: 'Tunde', phone: '+234 803 123 4567'}},
    {data: {email: 'not-an-email'}},
    {data: {company: 'No identity Ltd'}},
    {data: {name: 'Bad status', status: 'vip'}},
  ], {source: 'import'});
  assert.equal(first.inserted, 2);
  assert.equal(first.updated, 0);
  assert.deepEqual(first.skipped.map((s) => s.index), [3, 4, 5]);
  assert.match(first.skipped[0].reason, /Email must be an email address/);
  assert.match(first.skipped[1].reason, /needs a name, an email or a phone/);
  assert.match(first.skipped[2].reason, /Status must be one of: new, contacted, replied, customer, opted_out/);
  assert.equal(first.row_count, 2);

  const rows = (await list(contacts)).rows;
  const ada = rows.find((r) => r.data.email === 'ada@example.ng');
  assert.equal(ada.data.status, 'new', 'new contacts start as new');
  assert.equal(ada.data.website, 'https://ikejafreight.ng', 'web addresses gain https://');
  assert.equal(ada.source, 'import');

  // The same email again fills in and updates the existing contact.
  const merged = await save(contacts, [{data: {email: 'ada@example.ng', role: 'Head of operations', company: 'Ikeja Freight Ltd'}}]);
  assert.deepEqual([merged.inserted, merged.updated], [0, 1]);
  const after = (await list(contacts, {search: 'Head of operations'})).rows;
  assert.equal(after.length, 1);
  assert.equal(after[0].data.name, 'Ada Obi', 'existing values are kept');
  assert.equal(after[0].data.company, 'Ikeja Freight Ltd', 'newer values win');
  assert.equal((await save(contacts, [{data: {name: 'Tunde B', phone: '0803-123-4567x'}}])).skipped.length, 1, 'phone numbers are checked');
  const samePhone = await save(contacts, [{data: {city: 'Ikeja', phone: '+2348031234567'}}]);
  assert.deepEqual([samePhone.inserted, samePhone.updated], [0, 1], 'phone keys compare digits: the same number written differently is the same contact');
  assert.equal((await save(contacts, [{data: {name: 'Kemi', phone: '+234 805 000 1111'}}])).inserted, 1, 'a different number is a new contact');

  // Opting out: the list holds the address, matching contacts are marked, and imports cannot undo it.
  const suppressed = await rpc('jd_cloud_suppress', [owner, business, ['Ada@Example.ng', 'gone@example.ng', 'junk'], 'unsubscribed', false]);
  assert.equal(suppressed.changed, 2);
  assert.equal((await list(contacts, {search: 'ada@example.ng'})).rows[0].data.status, 'opted_out');
  await save(contacts, [{data: {email: 'ada@example.ng', status: 'new', notes: 'Asked to be contacted again?'}}], {source: 'import'});
  assert.equal((await list(contacts, {search: 'ada@example.ng'})).rows[0].data.status, 'opted_out', 'an import cannot opt someone back in');
  const gone = await save(contacts, [{data: {email: 'gone@example.ng', name: 'Gone'}}]);
  assert.equal(gone.inserted, 1);
  assert.equal((await list(contacts, {search: 'gone@example.ng'})).rows[0].data.status, 'opted_out', 'a new contact on the opt-out list starts opted out');
  // Marking a contact opted out by hand adds them to the list.
  const tunde = (await list(contacts, {search: 'Tunde'})).rows.find((r) => r.data.name === 'Tunde');
  await save(contacts, [{id: tunde.id, data: {...tunde.data, email: 'tunde@example.ng', status: 'opted_out'}}]);
  assert.equal((await one("select count(*)::int as n from jd_cloud_suppressions where address = 'tunde@example.ng' and reason = 'owner'")).n, 1);
  // Allowing an address again is deliberate and reopens the contact.
  await rpc('jd_cloud_suppress', [owner, business, ['gone@example.ng'], null, true]);
  assert.equal((await list(contacts, {search: 'gone@example.ng'})).rows[0].data.status, 'new');
  assert.equal((await overview()).usage.opted_out, 2);
});

test('owners design their own tables with typed columns; values are checked by type', async () => {
  await expectFail(rpc('jd_cloud_table_save', [owner, business, null, 'Orders', '', JSON.stringify([{key: 'Bad Key', label: 'X', type: 'text'}])]), '22023', /Column keys/);
  await expectFail(rpc('jd_cloud_table_save', [owner, business, null, 'Orders', '', JSON.stringify([{key: 'size', label: 'Size', type: 'select', options: []}])]), '22023', /between 1 and 30 choices/);
  await expectFail(rpc('jd_cloud_table_save', [owner, business, null, 'contacts', '', JSON.stringify([{key: 'a', label: 'A', type: 'text'}])]), '23505');
  const columns = [
    {key: 'customer', label: 'Customer', type: 'text'},
    {key: 'amount', label: 'Amount', type: 'number'},
    {key: 'due', label: 'Due date', type: 'date'},
    {key: 'paid', label: 'Paid', type: 'checkbox'},
    {key: 'channel', label: 'Channel', type: 'select', options: ['WhatsApp', 'Walk-in', 'Website']},
    {key: 'ignored', label: 'Ignored', type: 'text', extra: 'dropped'},
  ];
  const orders = await rpc('jd_cloud_table_save', [manager, business, null, ' Orders ', 'Customer orders', JSON.stringify(columns)]);
  assert.equal(orders.name, 'Orders');
  assert.deepEqual(orders.columns[5], {key: 'ignored', label: 'Ignored', type: 'text'}, 'unknown column fields are dropped');
  await expectFail(rpc('jd_cloud_table_save', [owner, business, null, 'ORDERS', '', JSON.stringify(columns)]), '23505', /already exists/);

  const saved = await save(orders.id, [
    {data: {customer: 'Bisi', amount: '\u20a61,500.50', due: '2026-12-20', paid: 'yes', channel: 'WhatsApp', unknown: 'x'}},
    {data: {customer: 'Chidi', amount: 'NGN 20,000', due: '2026-12-20T10:00:00Z', paid: false}},
    {data: {customer: 'Bad', amount: 'lots'}},
    {data: {customer: 'Bad', due: '2026-02-30'}},
    {data: {customer: 'Bad', channel: 'Fax'}},
    {data: {customer: 'Bad', paid: 'maybe'}},
    {data: {unknown: 'only unknown keys'}},
  ]);
  assert.equal(saved.inserted, 2);
  assert.deepEqual(saved.skipped.map((s) => s.reason), [
    'Amount must be a number', 'Due date must be a real date', 'Channel must be one of: WhatsApp, Walk-in, Website', 'Paid must be yes or no', 'The row has no values',
  ]);
  const rows = (await list(orders.id)).rows;
  const bisi = rows.find((r) => r.data.customer === 'Bisi');
  assert.deepEqual(bisi.data, {customer: 'Bisi', amount: 1500.50, due: '2026-12-20', paid: true, channel: 'WhatsApp'});
  assert.deepEqual(rows.find((r) => r.data.customer === 'Chidi').data, {customer: 'Chidi', amount: 20000, due: '2026-12-20', paid: false});
  // Edits replace a row's values; renaming a table keeps its rows.
  await save(orders.id, [{id: bisi.id, data: {customer: 'Bisi A', amount: 1600}}]);
  assert.deepEqual((await list(orders.id, {search: 'Bisi A'})).rows[0].data, {customer: 'Bisi A', amount: 1600});
  const renamed = await rpc('jd_cloud_table_save', [owner, business, orders.id, 'Sales orders', 'Renamed', null]);
  assert.equal(renamed.row_count, 2);
  // Search treats % and _ literally.
  await save(orders.id, [{data: {customer: '100%_sure'}}]);
  assert.deepEqual((await list(orders.id, {search: '%_'})).rows.map((r) => r.data.customer), ['100%_sure']);
  const page = await list(orders.id, {limit: 2, offset: 0});
  assert.equal(page.total, 3);
  assert.equal(page.rows.length, 2);
  // Delete rows and tables; Contacts stays.
  const removed = await rpc('jd_cloud_rows_delete', [owner, business, orders.id, [bisi.id]]);
  assert.deepEqual(removed, {deleted: 1, row_count: 2});
  const contacts = (await contactsTable()).id;
  await expectFail(rpc('jd_cloud_table_delete', [owner, business, contacts]), '22023', /cannot be deleted/);
  await expectFail(rpc('jd_cloud_table_save', [owner, business, contacts, 'Contacts', 'People', JSON.stringify([{key: 'x', label: 'X', type: 'text'}])]), '22023', /keeps its columns/);
  assert.equal((await rpc('jd_cloud_table_save', [owner, business, contacts, 'ignored', 'People we work with', null])).description, 'People we work with');
  const deleted = await rpc('jd_cloud_table_delete', [owner, business, orders.id]);
  assert.deepEqual(deleted, {deleted: true, rows: 2});
  assert.equal((await one('select count(*)::int as n from jd_cloud_rows where table_id = $1', [orders.id])).n, 0);
});

test('one business never reaches another business or workspace', async () => {
  const contacts = (await contactsTable()).id;
  const other = (await contactsTable(secondBusiness)).id;
  assert.notEqual(contacts, other);
  await expectFail(list(contacts, {biz: secondBusiness}), '42501', /Table not found/);
  await expectFail(save(contacts, [{data: {name: 'X'}}], {biz: secondBusiness}), '42501', /Table not found/);
  await expectFail(save(contacts, [{data: {name: 'X'}}], {actor: outsider}), '42501');
  await expectFail(rpc('jd_cloud_rows_delete', [owner, secondBusiness, contacts, [id(999)]]), '42501');
  await expectFail(rpc('jd_cloud_export', [outsider, business]), '42501');
  assert.equal((await list(other, {biz: secondBusiness})).total, 0, "the second business's contacts are its own");
});

test('the beta limits hold: 20 tables a business, 500 rows a save, 10,000 rows a business', async () => {
  const cols = JSON.stringify([{key: 'item', label: 'Item', type: 'text'}]);
  const existing = (await overview(owner, secondBusiness)).usage.tables;
  for (let n = existing; n < 20; n += 1) await rpc('jd_cloud_table_save', [owner, secondBusiness, null, `Table ${n}`, '', cols]);
  await expectFail(rpc('jd_cloud_table_save', [owner, secondBusiness, null, 'One too many', '', cols]), '54000', /20 tables/);
  const table = (await overview(owner, secondBusiness)).tables.find((t) => t.name === 'Table 1').id;
  await expectFail(save(table, Array.from({length: 501}, (_, i) => ({data: {item: `r${i}`}})), {biz: secondBusiness}), '22023', /between 1 and 500/);
  // Fill the business to just under 10,000 rows directly, then save across the limit.
  await db.query(`insert into jd_cloud_rows(school_id, business_id, table_id, data)
    select $1, $2, $3, jsonb_build_object('item', 'seed ' || g) from generate_series(1, 9998) g`, [tenant, secondBusiness, table]);
  const result = await save(table, [{data: {item: 'a'}}, {data: {item: 'b'}}, {data: {item: 'c'}}], {biz: secondBusiness});
  assert.equal(result.inserted, 2);
  assert.match(result.skipped[0].reason, /10,000 rows/);
  assert.equal((await overview(owner, secondBusiness)).usage.rows, 10000);
});

test('the export holds every table, row and opted-out address', async () => {
  const exported = await rpc('jd_cloud_export', [admin, business]);
  assert.equal(exported.format, 'jd-cloud-export-v1');
  assert.equal(exported.business.name, 'NaijaHaul Logistics');
  const contacts = exported.tables.find((t) => t.system_key === 'contacts');
  assert.ok(contacts.rows.some((r) => r.data.email === 'ada@example.ng' && r.data.status === 'opted_out'));
  assert.deepEqual(exported.opted_out.map((s) => s.address).sort(), ['ada@example.ng', 'tunde@example.ng']);
});

test('an outreach batch holds back opted-out people, waits for its approval and marks contacts once sent', async () => {
  const recipients = [
    {email: 'ada@example.ng', name: 'Ada Obi'},
    {email: 'new.buyer@shipco.ng', name: 'Ngozi Eze', company: 'ShipCo'},
    {email: 'NEW.BUYER@shipco.ng'},
    {email: 'bad address'},
    {email: 'existing@client.ng'},
  ];
  const contacts = (await contactsTable()).id;
  await save(contacts, [{data: {name: 'Existing', email: 'existing@client.ng', status: 'customer'}}]);
  const prepared = await rpc('jd_outreach_batch_prepare', [manager, business, null, 'Faster deliveries in Ikeja', JSON.stringify(recipients), true]);
  assert.ok(prepared.batch_id);
  assert.deepEqual(prepared.allowed.map((r) => r.email), ['new.buyer@shipco.ng', 'existing@client.ng']);
  assert.deepEqual(prepared.blocked, [{email: 'ada@example.ng', reason: 'unsubscribed'}, {email: 'bad address', reason: 'invalid'}]);
  await expectFail(rpc('jd_outreach_batch_prepare', [manager, business, null, '', JSON.stringify(recipients), true]), '22023');
  await expectFail(rpc('jd_outreach_batch_prepare', [manager, business, null, 'Hi', JSON.stringify(Array.from({length: 51}, (_, i) => ({email: `p${i}@x.ng`}))), true]), '22023', /between 1 and 50/);
  const nobody = await rpc('jd_outreach_batch_prepare', [manager, business, null, 'Hi', JSON.stringify([{email: 'ada@example.ng'}]), true]);
  assert.equal(nobody.batch_id, null, 'no batch when everyone is held back');

  // Attaching needs the approval JD Connect created for this person and connector.
  const approval = (await one("insert into jd_connector_approvals(school_id, server_id, requested_by, tool_name, arguments_ciphertext) values ($1, $2, $3, 'send-batch-emails', 'cipher') returning id", [tenant, server, manager])).id;
  const foreignApproval = (await one("insert into jd_connector_approvals(school_id, server_id, requested_by, tool_name, arguments_ciphertext) values ($1, $2, $3, 'send-batch-emails', 'cipher') returning id", [tenant, server, owner])).id;
  await expectFail(rpc('jd_outreach_batch_attach', [owner, prepared.batch_id, server, approval]), '42501', /Batch not found/);
  await expectFail(rpc('jd_outreach_batch_attach', [manager, prepared.batch_id, server, foreignApproval]), '42501', /Approval not found/);
  assert.equal((await rpc('jd_outreach_batch_attach', [manager, prepared.batch_id, server, approval])).status, 'awaiting_approval');
  await expectFail(rpc('jd_outreach_batch_attach', [manager, prepared.batch_id, server, approval]), '55000');

  // While the approval is pending nothing changes; once executed it is sent.
  assert.equal((await rpc('jd_outreach_batch_settle', [manager, prepared.batch_id])).status, 'awaiting_approval');
  await expectFail(rpc('jd_outreach_batch_settle', [staff, prepared.batch_id]), '42501');
  await db.query("update jd_connector_approvals set status = 'executed' where id = $1", [approval]);
  const sent = await rpc('jd_outreach_batch_settle', [owner, prepared.batch_id]);
  assert.deepEqual([sent.status, sent.recipient_count, sent.contacts_updated, sent.contacts_added], ['sent', 2, 1, 1]);
  const after = (await list(contacts, {limit: 100})).rows;
  const added = after.find((r) => r.data.email === 'new.buyer@shipco.ng');
  assert.deepEqual([added.data.name, added.data.company, added.data.status, added.data.basis, added.source], ['Ngozi Eze', 'ShipCo', 'contacted', 'not_recorded', 'outreach']);
  assert.match(added.data.last_contacted, /^\d{4}-\d{2}-\d{2}$/);
  const existing = after.find((r) => r.data.email === 'existing@client.ng');
  assert.equal(existing.data.status, 'customer', 'a customer stays a customer');
  assert.ok(existing.data.last_contacted);
  const again = await rpc('jd_outreach_batch_settle', [manager, prepared.batch_id]);
  assert.deepEqual([again.status, again.contacts_added], ['sent', 0], 'settling twice changes nothing');
  assert.equal((await overview()).usage.emails_sent_30d, 2);

  // A denied approval records the refusal and touches no contacts; a batch with no approval is cancelled.
  const second = await rpc('jd_outreach_batch_prepare', [manager, business, null, 'Second try', JSON.stringify([{email: 'someone@new.ng'}]), true]);
  const deniedApproval = (await one("insert into jd_connector_approvals(school_id, server_id, requested_by, tool_name, arguments_ciphertext, status) values ($1, $2, $3, 'send-batch-emails', 'cipher', 'denied') returning id", [tenant, server, manager])).id;
  await rpc('jd_outreach_batch_attach', [manager, second.batch_id, server, deniedApproval]);
  assert.equal((await rpc('jd_outreach_batch_settle', [manager, second.batch_id])).status, 'denied');
  assert.equal((await list(contacts, {search: 'someone@new.ng'})).total, 0);
  const third = await rpc('jd_outreach_batch_prepare', [manager, business, null, 'Third', JSON.stringify([{email: 'third@new.ng'}]), false]);
  assert.equal((await rpc('jd_outreach_batch_attach', [manager, third.batch_id, null, null])).status, 'cancelled');
});

test('live web searches are reserved against the business and JD-wide 24-hour allowances', async () => {
  const runId = (await one("insert into jd_automation_runs(school_id, requested_by, request_text) values ($1, $2, 'Research the logistics market') returning id", [tenant, owner])).id;
  const reserve = (queries, {school = tenant, biz = business, run = runId, businessLimit = 4, platformLimit = 6} = {}) =>
    rpc('jd_agent_web_search_reserve', [school, biz, run, queries, businessLimit, platformLimit]);
  const first = await reserve(['logistics companies Ikeja', '  freight   forwarders Lagos ', 'x']);
  assert.deepEqual(first.reserved.map((r) => r.query), ['logistics companies Ikeja', 'freight forwarders Lagos'], 'queries are tidied; too-short ones are dropped');
  assert.deepEqual([first.used, first.limit, first.platform_remaining], [0, 4, 4]);
  const second = await reserve(['a b c', 'd e f', 'g h i']);
  assert.equal(second.reserved.length, 2, 'the business allowance caps the rest');
  assert.equal((await reserve(['j k l'])).reserved.length, 0);
  // Failed searches do not count against the allowance.
  const settled = await rpc('jd_agent_web_search_settle', [tenant, JSON.stringify([
    {id: first.reserved[0].id, status: 'success', results: 5},
    {id: first.reserved[1].id, status: 'failed', results: 0},
    {id: second.reserved[0].id, status: 'bogus', results: 1},
  ])]);
  assert.equal(settled, 2, 'the success and the failure are recorded; unknown statuses are ignored');
  assert.equal((await reserve(['m n o'])).reserved.length, 1, 'the failed search gave its place back');
  // Another business has its own allowance, but JD's platform cap is shared.
  const other = await reserve(['p q r', 's t u', 'v w x'], {biz: secondBusiness});
  assert.equal(other.reserved.length, 2, 'four of JD-wide six are taken (the failure does not count), so two are left');
  assert.equal(other.platform_remaining, 0);
  // Another workspace's settlement cannot touch these rows; bad inputs are refused.
  assert.equal(await rpc('jd_agent_web_search_settle', [otherTenant, JSON.stringify([{id: second.reserved[1].id, status: 'success', results: 3}])]), 0);
  await expectFail(reserve(['ok query'], {biz: foreignBusiness}), '42501', /Business not found/);
  await expectFail(reserve([]), '22023');
  await expectFail(reserve(['a b c'], {businessLimit: 501}), '22023');
  assert.equal((await overview()).usage.searches_24h, 4, 'the overview counts searches that did not fail');
});

test('browsers can call none of it and read none of it', async () => {
  const functions = (await db.query(`select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'jd_cloud_%' or p.proname like 'jd_outreach_batch_%' or p.proname like 'jd_agent_web_search_%')`)).rows.map((r) => r.sig);
  assert.equal(functions.length, 19);
  for (const sig of functions) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', $1, 'execute') as ok`, [sig])).ok, false, `${role} cannot run ${sig}`);
    }
    assert.equal((await one("select has_function_privilege('service_role', $1, 'execute') as ok", [sig])).ok, true, `the server runs ${sig}`);
  }
  for (const table of ['jd_cloud_tables', 'jd_cloud_rows', 'jd_cloud_suppressions', 'jd_outreach_batches', 'jd_agent_web_searches']) {
    assert.equal((await one(`select has_table_privilege('authenticated', 'public.${table}', 'select') as ok`)).ok, false, `${table} is private`);
    assert.equal((await one(`select relrowsecurity as on from pg_class where oid = 'public.${table}'::regclass`)).on, true, `${table} has row-level security`);
  }
});

test('the rollbacks refuse while business data exists, then remove everything cleanly, and the migrations re-apply', async () => {
  await expectFail(db.exec(read(CLOUD_ROLLBACK)), '55000', /export and remove/);
  await db.exec('delete from jd_outreach_batches; delete from jd_cloud_suppressions; delete from jd_cloud_rows;');
  await db.exec(read(CLOUD_ROLLBACK));
  await db.exec(read(SEARCH_ROLLBACK));
  assert.equal((await one("select count(*)::int as n from pg_proc where proname like 'jd_cloud_%' or proname like 'jd_outreach_batch_%' or proname like 'jd_agent_web_search_%'")).n, 0);
  assert.equal((await one("select count(*)::int as n from pg_class where relname in ('jd_cloud_tables','jd_cloud_rows','jd_cloud_suppressions','jd_outreach_batches','jd_agent_web_searches')")).n, 0);
  await db.exec(read(SEARCH));
  await db.exec(read(CLOUD));
  assert.equal((await overview()).tables.length, 1, 'a fresh Contacts table after re-applying');
});

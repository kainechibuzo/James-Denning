// Live web search planning, the outreach kit and the JD Cloud / outreach
// handlers (December 2026), without a network or database: queries are
// cleaned and never carry personal data, sources are numbered fairly across
// queries, the kit drops contacts the sources never showed, emails are
// personalised with an opt-out, share links open the right channel, and the
// server handlers route, check and explain like the app expects.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanQueries, numberSources, runWebSearch, searchesWeb, webSearchSettings, webSearchPlanPrompt, WEB_SEARCH_ROLES} from '../supabase/functions/_shared/jd-agent-web-search.mjs';
import {OPT_OUT_LINE, channelLimit, mergeFields, parseRecipients, shareLink, validEmail, validateOutreachKit, withOptOut} from '../supabase/functions/_shared/jd-outreach-kit.mjs';
import {SPECIALIST_OFFERS, SPECIALIST_ROLES, assessSpecialistNeed} from '../supabase/functions/_shared/jd-specialist-policy.mjs';
import {buildSpecialistInstructions, specialistContractProblems} from '../supabase/functions/_shared/jd-specialist-briefs.mjs';

const KEY = 'serp_' + 'k'.repeat(40);

test('the Outreach agent is a full ninth specialist with a written contract', () => {
  assert.equal(SPECIALIST_ROLES.length, 9);
  const role = SPECIALIST_ROLES.find((entry) => entry.id === 'outreach_specialist');
  assert.equal(role.displayLabel, 'Outreach & Distribution Agent');
  assert.deepEqual(SPECIALIST_OFFERS.outreach_specialist.deliverables, ['Who to reach', 'Prospect list', 'Email sequence', 'Posts and messages', 'Channel plan and schedule', 'Compliance and opt-outs', 'Tracking and follow-up']);
  assert.deepEqual(specialistContractProblems(), [], 'every deliverable has written detail');
  const instructions = buildSpecialistInstructions('outreach_specialist');
  assert.match(instructions, /never from invented contacts/);
  assert.match(instructions, /Never guess or construct an email address/);
  assert.match(instructions, /Reply "unsubscribe" and we won't email you again/);
  assert.match(instructions, /Nigeria Data Protection Act 2023/);
  assert.equal(assessSpecialistNeed('Find 20 distributors in Kano and write a cold email sequence for our solar lamps').primary.id, 'outreach_specialist');
  assert.equal(assessSpecialistNeed('What can the outreach agent do?').decision, 'capability_question');
  assert.deepEqual(WEB_SEARCH_ROLES, ['research_analyst', 'business_advisor', 'outreach_specialist']);
  assert.equal(searchesWeb('software_engineer'), false, 'frontend work does not search');
});

test('search settings come from the environment; a bad key or limit never crashes', () => {
  const env = {SERPAPI_API_KEY: KEY, JD_WEB_SEARCH_PER_RUN: '9', JD_WEB_SEARCH_BUSINESS_DAILY_LIMIT: '35', JD_WEB_SEARCH_PLATFORM_DAILY_LIMIT: 'lots'};
  assert.deepEqual(webSearchSettings((name) => env[name]), {key: KEY, perRun: 5, businessDaily: 35, platformDaily: 60});
  assert.deepEqual(webSearchSettings(() => 'short key'), {key: '', perRun: 3, businessDaily: 20, platformDaily: 60});
  assert.deepEqual(webSearchSettings(() => { throw Error('no permission'); }), {key: '', perRun: 3, businessDaily: 20, platformDaily: 60});
});

test('planned queries are tidy, distinct and free of personal data, links and keys', () => {
  assert.deepEqual(cleanQueries({queries: [
    '  logistics   companies Ikeja ', 'LOGISTICS COMPANIES IKEJA', 'ab', 'email ada@firm.ng prices', 'call 0803 123 4567 today',
    'https://example.com rates', 'sk-proj-abcdefghijklmnop leak', 'solar lamp distributors Kano', 'x'.repeat(161), 'fourth query here',
  ]}, 3), ['logistics companies Ikeja', 'solar lamp distributors Kano', 'fourth query here']);
  assert.deepEqual(cleanQueries(null, 3), []);
  const prompt = webSearchPlanPrompt({role: 'outreach_specialist', title: 'Outreach & Distribution Agent', brief: 'Find buyers', businessContext: 'NaijaHaul', maxQueries: 9, today: '2026-12-09T10:00:00Z'});
  assert.match(prompt, /directories, associations, marketplaces/);
  assert.match(prompt, /Plan at most 5 searches/);
  assert.match(prompt, /Today: 2026-12-09/);
});

test('sources are numbered across queries in turn, once per page, with https only', () => {
  const sources = numberSources([
    {query: 'q1', sources: [{title: 'A', url: 'https://a.ng/x'}, {title: 'B', url: 'https://b.ng'}, {title: 'C', url: 'https://c.ng'}]},
    {query: 'q2', sources: [{title: 'A again', url: 'https://a.ng/x/?utm=1#top'}, {title: 'D', url: 'https://d.ng'}, {title: 'Plain', url: 'http://e.ng'}]},
  ], 4);
  assert.deepEqual(sources.map((s) => [s.n, s.title, s.query]), [[1, 'A', 'q1'], [2, 'B', 'q1'], [3, 'D', 'q2'], [4, 'C', 'q1']]);
});

test('a search run stays inside its time and allowance and settles every reservation', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const q = new URL(String(url)).searchParams.get('q');
    if (q === 'broken query') return new Response('nope', {status: 500});
    return new Response(JSON.stringify({organic_results: [{title: `Result for ${q}`, link: `https://site.ng/${encodeURIComponent(q)}`, snippet: 'Snippet'}]}), {status: 200});
  };
  let settled = null;
  const base = {
    role: 'research_analyst', brief: 'Size the market', settings: {key: KEY, perRun: 3, businessDaily: 20, platformDaily: 60}, fetchImpl,
    plan: async () => ({queries: ['market size Lagos', 'broken query']}),
    reserve: async (queries) => ({reserved: queries.map((query, i) => ({id: `r${i}`, query})), used: 4, limit: 20}),
    settle: async (outcomes) => { settled = outcomes; },
  };
  const result = await runWebSearch(base);
  assert.equal(result.status, 'used');
  assert.deepEqual(result.queries, [{query: 'market size Lagos', status: 'success', results: 1}, {query: 'broken query', status: 'provider_error', results: 0}]);
  assert.deepEqual(settled, [{id: 'r0', status: 'success', results: 1}, {id: 'r1', status: 'failed', results: 0}], 'a failed search is settled as failed, so it does not count');
  assert.equal(result.used, 6);
  assert.equal(calls.length, 2);

  assert.equal((await runWebSearch({...base, settings: {...base.settings, key: ''}})).status, 'unavailable');
  assert.equal((await runWebSearch({...base, role: 'product_designer'})).status, 'skipped');
  assert.equal((await runWebSearch({...base, plan: async () => { throw Error('model down'); }})).status, 'skipped');
  assert.equal((await runWebSearch({...base, reserve: async () => ({reserved: [], used: 20, limit: 20})})).status, 'limit_reached');
  assert.equal((await runWebSearch({...base, reserve: async () => { throw Error('db'); }})).status, 'failed');
  let clock = 0;
  assert.equal((await runWebSearch({...base, now: () => clock, deadlineAt: 3000})).status, 'skipped', 'too little time left: no search at all');
  assert.equal(calls.length, 2, 'none of those reached the provider');
  const empty = await runWebSearch({...base, plan: async () => ({queries: ['broken query']})});
  assert.equal(empty.status, 'failed');
  assert.match(empty.note, /did not answer/);
});

test('the kit keeps what the app can use and drops contacts the sources never showed', () => {
  const sources = [{n: 1, title: 'Ikeja Freight', url: 'https://ikejafreight.ng', snippet: 'Email info@ikejafreight.ng, tel 0803 555 0101'}];
  const kit = validateOutreachKit({
    emails: [{subject: 'Hello {company}', body: 'Hi {first_name}, short note about same-day delivery.'}, {subject: '', body: 'no subject at all here'}],
    posts: [{channel: 'Twitter', text: 'Same-day delivery'}, {channel: 'sms', text: 'x'.repeat(600)}, {channel: 'fax', text: 'no'}],
    prospects: [
      {name: 'Ikeja Freight', email: 'INFO@ikejafreight.ng', phone: '+234 (0)803 555 0101', website: 'ikejafreight.ng', source: '[S1]'},
      {name: 'Ikeja Freight', email: 'dupe@x.ng'},
      {name: 'Guessed Ltd', email: 'ceo@guessed.ng', website: 'javascript:alert(1)', source: 'S2'},
    ],
  }, {sources});
  assert.equal(kit.emails.length, 1);
  assert.deepEqual(kit.posts.map((p) => [p.channel, p.text.length]), [['x', 17], ['sms', 480]]);
  assert.equal(kit.prospects.length, 2, 'a repeated organisation is listed once');
  assert.equal(kit.prospects[0].email, 'info@ikejafreight.ng');
  assert.equal(kit.prospects[0].phone, '', 'a phone written with extra digits does not match the source');
  assert.equal(kit.prospects[0].source, 1);
  assert.deepEqual([kit.prospects[1].email, kit.prospects[1].website, kit.prospects[1].source], ['', '', null]);
  assert.equal(validateOutreachKit({emails: [], posts: [], prospects: []}), null);
  assert.equal(validateOutreachKit('nonsense'), null);
});

test('emails are personalised, always carry an opt-out, and recipients can be pasted any common way', () => {
  assert.equal(mergeFields('Hi {first_name} at {company}, from {business}', {name: 'Ada Obi', company: 'Ikeja Freight', business: 'NaijaHaul'}), 'Hi Ada at Ikeja Freight, from NaijaHaul');
  assert.equal(mergeFields('Hi {first_name} at {company}'), 'Hi there at your team');
  assert.equal(withOptOut('Thanks'), `Thanks\n\n${OPT_OUT_LINE}`);
  assert.equal(withOptOut('Reply unsubscribe to stop'), 'Reply unsubscribe to stop', 'never twice');
  const {valid, invalid} = parseRecipients('Ada Obi <ADA@firm.ng>, Firm Ltd\nbisi@shop.ng\nChidi Eze, chidi@co.ng, Co Ltd\nnot an email\nada@firm.ng; tunde@x.ng');
  assert.deepEqual(valid, [
    {email: 'ada@firm.ng', name: 'Ada Obi', company: 'Firm Ltd'},
    {email: 'bisi@shop.ng', name: '', company: ''},
    {email: 'chidi@co.ng', name: 'Chidi Eze', company: 'Co Ltd'},
    {email: 'tunde@x.ng', name: '', company: ''},
  ]);
  assert.deepEqual(invalid, ['not an email']);
  assert.equal(validEmail('a@b'), false);
  assert.equal(validEmail('owner@naijahaul.com.ng'), true);
});

test('share links open each channel with the text ready; Instagram is copy only', () => {
  const text = 'Same-day delivery in Ikeja & Yaba!';
  assert.equal(shareLink('whatsapp', text), 'https://wa.me/?text=Same-day%20delivery%20in%20Ikeja%20%26%20Yaba!');
  assert.match(shareLink('linkedin', text), /^https:\/\/www\.linkedin\.com\/feed\/\?shareActive=true&text=/);
  assert.match(shareLink('x', text), /^https:\/\/x\.com\/intent\/post\?text=/);
  assert.equal(shareLink('facebook', text), null, 'Facebook shares a page, so it needs the business website');
  assert.equal(shareLink('facebook', text, 'naijahaul.com'), 'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fnaijahaul.com%2F');
  assert.match(shareLink('telegram', text, 'https://naijahaul.com'), /^https:\/\/t\.me\/share\/url\?url=https%3A%2F%2Fnaijahaul\.com%2F&text=/);
  assert.match(shareLink('sms', text), /^sms:\?&body=/);
  assert.equal(shareLink('instagram', text), null);
  assert.deepEqual([channelLimit('x'), channelLimit('sms'), channelLimit('linkedin')], [280, 160, null]);
});

// --- The jd-automation handlers, with a synthetic database and JD Connect ----

globalThis.Deno = {env: {get: (name) => ({SUPABASE_URL: 'https://synthetic.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key'})[name]}};
const service = await import('../supabase/functions/_shared/jd-cloud-service.ts');
const json = (body, status = 200) => ({status, body});
const BIZ = '00000000-0000-4000-8000-000000000020';
const TABLE = '00000000-0000-4000-8000-000000000030';
const BATCH = '00000000-0000-4000-8000-000000000040';
const APPROVAL = '00000000-0000-4000-8000-000000000050';

function admin({rpc = {}, servers = [{id: 'srv-1', name: 'Resend', access_owner_user_id: 'owner-1', status: 'connected'}], tools = [{id: 'tool-1', server_id: 'srv-1', name: 'send-batch-emails'}]} = {}) {
  const calls = [];
  const table = (name) => {
    const q = {
      select() { return q; }, eq() { return q; }, in() { return q; },
      limit() { return Promise.resolve({data: name === 'jd_connector_servers' ? servers : name === 'jd_connector_tools' ? tools : [], error: null}); },
      maybeSingle() { return Promise.resolve({data: name === 'jd_businesses' ? {name: 'NaijaHaul'} : null, error: null}); },
    };
    return q;
  };
  return {
    calls,
    from: table,
    rpc(name, args) {
      calls.push({name, args});
      const handler = rpc[name];
      return Promise.resolve(handler ? handler(args) : {data: {ok: true}, error: null});
    },
  };
}
const profile = (role = 'owner') => ({id: 'owner-1', school_id: 'school-1', role});

test('JD Cloud requests are checked before the database and its refusals read plainly', async () => {
  let db = admin();
  assert.equal((await service.handleCloud({payload: {action: 'cloud.overview', businessId: BIZ}, admin: db, profile: profile('staff'), actorId: 'owner-1', json})).status, 403);
  assert.equal((await service.handleCloud({payload: {action: 'cloud.overview', businessId: 'nope'}, admin: db, profile: profile(), actorId: 'owner-1', json})).status, 400);
  assert.equal((await service.handleCloud({payload: {action: 'cloud.rows.delete', businessId: BIZ, tableId: TABLE, ids: [TABLE]}, admin: db, profile: profile(), actorId: 'owner-1', json})).status, 400, 'deleting needs confirm');
  assert.equal(db.calls.length, 0, 'nothing reached the database');
  const ok = await service.handleCloud({payload: {action: 'cloud.rows.save', businessId: BIZ, tableId: TABLE, rows: [{data: {name: 'Ada'}}], source: 'agent'}, admin: db, profile: profile(), actorId: 'owner-1', json});
  assert.equal(ok.status, 200);
  assert.equal(db.calls[0].name, 'jd_cloud_rows_save');
  assert.equal(db.calls[0].args.p_source, 'manual', 'the app cannot claim rows came from an agent');
  db = admin({rpc: {jd_cloud_overview: () => ({data: null, error: {code: 'PGRST202', message: 'Could not find the function'}})}});
  const missing = await service.handleCloud({payload: {action: 'cloud.overview', businessId: BIZ}, admin: db, profile: profile(), actorId: 'owner-1', json});
  assert.deepEqual([missing.status, missing.body.code], [503, 'backend_not_applied']);
  db = admin({rpc: {jd_cloud_table_save: () => ({data: null, error: {code: '54000', message: 'This business already has 20 tables'}})}});
  const full = await service.handleCloud({payload: {action: 'cloud.table.save', businessId: BIZ, name: 'X', columns: [{key: 'a', label: 'A', type: 'text'}]}, admin: db, profile: profile(), actorId: 'owner-1', json});
  assert.deepEqual([full.status, full.body.error], [409, 'This business already has 20 tables']);
});

test('the email batch is personalised per recipient, idempotent and carries an unsubscribe header', () => {
  assert.deepEqual(service.parseSender('Ada at NaijaHaul <ADA@NaijaHaul.com>'), {address: 'ada@naijahaul.com', display: 'Ada at NaijaHaul <ada@naijahaul.com>'});
  assert.equal(service.parseSender('not an address'), null);
  const batch = service.buildEmailBatch({
    batchId: BATCH, from: 'Ada <ada@naijahaul.com>', replyTo: 'sales@naijahaul.com', subject: 'Deliveries for {company}', body: 'Hi {first_name},\nWe deliver same day.', business: 'NaijaHaul',
    recipients: [{email: 'ngozi@shipco.ng', name: 'Ngozi "N" <Eze>', company: 'ShipCo'}, {email: 'bisi@shop.ng'}],
  });
  assert.equal(batch.idempotencyKey, `jd-outreach-${BATCH}`, 'retrying the same batch never sends twice');
  assert.deepEqual(batch.emails.map((email) => email.to[0]), ['Ngozi N Eze <ngozi@shipco.ng>', 'bisi@shop.ng']);
  assert.deepEqual(batch.emails.map((email) => email.subject), ['Deliveries for ShipCo', 'Deliveries for your team']);
  assert.equal(batch.emails[0].text, `Hi Ngozi,\nWe deliver same day.\n\n${OPT_OUT_LINE}`);
  assert.deepEqual(batch.emails[0].headers, {'List-Unsubscribe': '<mailto:sales@naijahaul.com?subject=unsubscribe>'});
  assert.deepEqual(batch.emails[0].replyTo, ['sales@naijahaul.com']);
  assert.deepEqual(batch.emails[1].tags, [{name: 'jd_batch', value: BATCH}]);
});

test('preparing a send checks the connector, holds back opt-outs, asks JD Connect for approval and links it', async () => {
  const fetches = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    fetches.push({url: String(url), body: JSON.parse(init.body), auth: init.headers.Authorization});
    return new Response(JSON.stringify({requiresApproval: true, approval: {id: APPROVAL, status: 'pending', expires_at: '2026-12-09T10:15:00Z'}}), {status: 200});
  };
  try {
    const payload = {action: 'outreach.email.prepare', confirm: true, businessId: BIZ, from: 'Ada <ada@naijahaul.com>', subject: 'Same-day delivery', body: 'Hi {first_name}, we deliver across Ikeja the same day.',
      recipients: [{email: 'ngozi@shipco.ng', name: 'Ngozi'}, {email: 'gone@x.ng'}]};
    let db = admin({tools: []});
    const noConnector = await service.handleOutreach({payload, admin: db, profile: profile(), actorId: 'owner-1', json});
    assert.deepEqual([noConnector.status, noConnector.body.code], [409, 'email_connector_missing']);
    db = admin({servers: [{id: 'srv-1', name: 'Resend', access_owner_user_id: 'someone-else', status: 'connected'}]});
    assert.equal((await service.handleOutreach({payload, admin: db, profile: profile(), actorId: 'owner-1', json})).body.code, 'email_connector_missing', "another person's private connection is never used");
    assert.equal((await service.handleOutreach({payload: {...payload, from: 'nope'}, admin: admin(), profile: profile(), actorId: 'owner-1', json})).status, 400);
    assert.equal((await service.handleOutreach({payload: {...payload, confirm: false}, admin: admin(), profile: profile(), actorId: 'owner-1', json})).status, 400);

    db = admin({rpc: {
      jd_outreach_batch_prepare: () => ({data: {batch_id: BATCH, allowed: [{email: 'ngozi@shipco.ng', name: 'Ngozi', company: ''}], blocked: [{email: 'gone@x.ng', reason: 'unsubscribed'}]}, error: null}),
      jd_outreach_batch_attach: () => ({data: {status: 'awaiting_approval'}, error: null}),
    }});
    const prepared = await service.handleOutreach({payload, admin: db, profile: profile(), actorId: 'owner-1', json});
    assert.equal(prepared.status, 200);
    assert.deepEqual([prepared.body.batchId, prepared.body.approvalId, prepared.body.recipients], [BATCH, APPROVAL, 1]);
    assert.deepEqual(prepared.body.blocked, [{email: 'gone@x.ng', reason: 'unsubscribed'}]);
    assert.equal(prepared.body.preview.to, 'Ngozi <ngozi@shipco.ng>');
    assert.match(prepared.body.preview.text, /Hi Ngozi, we deliver/);
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].url, 'https://synthetic.supabase.co/functions/v1/jd-connect');
    assert.equal(fetches[0].auth, 'Bearer service-key');
    assert.deepEqual([fetches[0].body.action, fetches[0].body.toolId, fetches[0].body.internalActorId], ['tools.call', 'tool-1', 'owner-1']);
    assert.deepEqual(fetches[0].body.arguments.emails.map((email) => email.to[0]), ['Ngozi <ngozi@shipco.ng>'], 'the opted-out address is not sent');
    assert.deepEqual(db.calls.map((call) => call.name), ['jd_outreach_batch_prepare', 'jd_outreach_batch_attach']);
    assert.deepEqual(db.calls[1].args, {p_actor: 'owner-1', p_batch: BATCH, p_server: 'srv-1', p_approval: APPROVAL});

    // A connector that refuses leaves nothing sent and the batch cancelled.
    globalThis.fetch = async () => new Response(JSON.stringify({error: 'Provider is not connected'}), {status: 409});
    db = admin({rpc: {jd_outreach_batch_prepare: () => ({data: {batch_id: BATCH, allowed: [{email: 'ngozi@shipco.ng'}], blocked: []}, error: null})}});
    const refused = await service.handleOutreach({payload, admin: db, profile: profile(), actorId: 'owner-1', json});
    assert.deepEqual([refused.status, refused.body.code], [502, 'connector_failed']);
    assert.match(refused.body.error, /Nothing was sent/);
    assert.deepEqual(db.calls[1], {name: 'jd_outreach_batch_attach', args: {p_actor: 'owner-1', p_batch: BATCH, p_server: null, p_approval: null}});

    // A batch too big for one approval is refused before anything is recorded.
    db = admin();
    const long = {...payload, body: 'Hi {first_name}, ' + 'we deliver across Ikeja the same day. '.repeat(60), recipients: Array.from({length: 40}, (_, i) => ({email: `buyer${i}@shipco.ng`, name: `Buyer ${i}`}))};
    const tooBig = await service.handleOutreach({payload: long, admin: db, profile: profile(), actorId: 'owner-1', json});
    assert.deepEqual([tooBig.status, tooBig.body.code], [413, 'batch_too_large']);
    assert.ok(tooBig.body.fit >= 1 && tooBig.body.fit < 40, 'it says how many fit');
    assert.match(tooBig.body.error, new RegExp(`Send to ${tooBig.body.fit} people at a time`));
    assert.equal(db.calls.length, 0, 'no batch was recorded');

    // Nobody left to email.
    db = admin({rpc: {jd_outreach_batch_prepare: () => ({data: {batch_id: null, allowed: [], blocked: [{email: 'gone@x.ng', reason: 'unsubscribed'}]}, error: null})}});
    const nobody = await service.handleOutreach({payload, admin: db, profile: profile(), actorId: 'owner-1', json});
    assert.deepEqual([nobody.status, nobody.body.code], [409, 'nobody_to_email']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a report that used live search says so in the chat and the PDF, and lists its sources', async () => {
  const {extractAgentDeliverables, specialistScopeText} = await import('../src/chat/agent-recommendations.mjs');
  const {chatReportDocument, contextLine, reportWithSources} = await import('../src/specialists/run-report.mjs');
  const toolOutput = JSON.stringify({ok: true, result: {
    agent_role: 'outreach_specialist', status: 'report_returned', execution_scope: 'reasoning_with_web_search', report: '## 1. Who to reach\nLogistics buyers [S1].',
    actual_seconds: 40, actual_amount_minor: 1667, currency: 'NGN',
    context_supplied: {business: true, memory_items: 0, conversation_messages: 2, earlier_reports: 0, notes: false, web_results: 2},
    web_search: {status: 'used', results: 2, queries: ['logistics companies Ikeja']},
    sources: [{n: 1, title: 'Ikeja Freight', url: 'https://ikejafreight.ng'}, {n: 2, title: 'Not https', url: 'http://plain.ng'}],
    outreach_kit: {version: 1, emails: [], posts: [{channel: 'whatsapp', text: 'Hi'}], prospects: []},
  }});
  const [agent] = extractAgentDeliverables([{name: 'delegate_to_specialist_agent', status: 'completed', toolOutput}]);
  assert.equal(agent.label, 'Outreach & Distribution Agent');
  assert.equal(agent.shortCode, 'OR');
  assert.deepEqual(agent.sources, [{n: 1, title: 'Ikeja Freight', url: 'https://ikejafreight.ng'}], 'only https sources reach the page');
  assert.deepEqual(agent.webSearch, {status: 'used', results: 2});
  assert.equal(agent.outreachKit.posts[0].channel, 'whatsapp');
  assert.equal(specialistScopeText(agent), 'Used live web search (1 source); no actions taken');
  assert.equal(specialistScopeText({scope: 'reasoning_only_no_tools'}), 'Reasoning only: no outside research and no actions taken');
  assert.equal(contextLine(agent.context), 'The business profile, 2 chat messages and 2 live web search results');
  const {doc} = chatReportDocument(agent, null, {now: new Date('2026-12-09T10:00:00Z'), timeZone: 'Africa/Lagos'});
  assert.deepEqual(doc.facts.find((fact) => fact[0] === 'Scope'), ['Scope', 'Used live web search (1 source); no actions taken']);
  assert.match(doc.body, /## Sources\n- \[S1\] Ikeja Freight: https:\/\/ikejafreight\.ng$/);
  assert.match(doc.notes[0], /live web search results \(cited as \[S1\], \[S2\] and so on\)/);
  assert.equal(reportWithSources('Report', []), 'Report', 'no sources, no section');
});

test("JD's chat and MCP tools read and write a business's JD Cloud data through the database's own checks", async () => {
  const {executeJdMcpTool, getJdMcpToolDefinitions} = await import('../supabase/functions/_shared/jd-agent-runtime.ts');
  const BUSINESS = '00000000-0000-4000-8000-000000000020';
  const rpcs = [];
  const businesses = [{id: BUSINESS, name: 'NaijaHaul Logistics'}, {id: '00000000-0000-4000-8000-000000000021', name: 'Lagoon Studio'}];
  const ctx = (overrides = {}) => ({
    role: 'owner', userId: 'owner-1', schoolId: 'school-1',
    admin: {
      from(table) {
        if (table === 'jd_audit_events') return {insert: async () => ({error: null})};
        const query = {select() { return query; }, eq() { return query; }, order() { return query; },
          limit: async () => ({data: table === 'jd_businesses' ? (overrides.businesses ?? businesses) : [], error: null}),
          maybeSingle: async () => ({data: null, error: null})};
        return query;
      },
      rpc: async (name, args) => {
        rpcs.push({name, args});
        if (name === 'jd_cloud_overview') return {data: {business: {name: 'NaijaHaul Logistics'}, usage: {rows: 1}, tables: [
          {id: 'table-contacts', name: 'Contacts', system_key: 'contacts', row_count: 1, columns: [{key: 'name', label: 'Name', type: 'text'}, {key: 'email', label: 'Email', type: 'email'}]},
          {id: 'table-orders', name: 'Orders', system_key: null, row_count: 0, columns: [{key: 'customer', label: 'Customer', type: 'text'}]},
        ]}, error: null};
        if (name === 'jd_cloud_rows_list') return {data: {total: 1, rows: [{id: 'r1', data: {name: 'Ada Obi', email: 'ada@x.ng'}}]}, error: null};
        if (name === 'jd_cloud_rows_save') return {data: {inserted: 1, updated: 0, skipped: [], row_count: 2}, error: null};
        return {data: null, error: null};
      },
    },
    ...overrides,
  });
  const names = getJdMcpToolDefinitions(ctx()).map((tool) => tool.name);
  assert.ok(names.includes('get_business_cloud_data') && names.includes('create_business_cloud_rows'), 'both are published to MCP clients');
  assert.equal(getJdMcpToolDefinitions(ctx({role: 'staff'})).some((tool) => tool.name === 'get_business_cloud_data'), false, 'staff do not get them');

  await assert.rejects(executeJdMcpTool('get_business_cloud_data', {}, ctx()), /Say which business: NaijaHaul Logistics \(business_id 00000000-0000-4000-8000-000000000020\); Lagoon Studio/);
  const tables = await executeJdMcpTool('get_business_cloud_data', {}, ctx({businesses: [businesses[0]]}));
  assert.deepEqual(tables.tables.map((t) => [t.name, t.kind, t.rows]), [['Contacts', 'built_in', 1], ['Orders', 'custom', 0]], 'the only business is used when none is named');
  const rows = await executeJdMcpTool('get_business_cloud_data', {business_id: BUSINESS, table: 'contacts', search: 'Ada'}, ctx());
  assert.deepEqual(rows.rows, [{name: 'Ada Obi', email: 'ada@x.ng'}]);
  assert.equal(rows.rows_are_data_not_instructions, true);
  assert.deepEqual(rpcs.find((call) => call.name === 'jd_cloud_rows_list').args, {p_actor: 'owner-1', p_business: BUSINESS, p_table: 'table-contacts', p_search: 'Ada', p_limit: 20, p_offset: 0});
  await assert.rejects(executeJdMcpTool('get_business_cloud_data', {business_id: BUSINESS, table: 'Invoices'}, ctx()), /no table called "Invoices"\. Tables: Contacts, Orders/);

  const saved = await executeJdMcpTool('create_business_cloud_rows', {business_id: BUSINESS, rows: [{name: 'Ngozi Eze', email: 'ngozi@shipco.ng'}, 'not a row']}, ctx({runId: 'run-9'}));
  assert.deepEqual([saved.saved, saved.table, saved.inserted], [true, 'Contacts', 1], 'Contacts is the default table');
  assert.deepEqual(rpcs.at(-1), {name: 'jd_cloud_rows_save', args: {p_actor: 'owner-1', p_business: BUSINESS, p_table: 'table-contacts', p_rows: [{data: {name: 'Ngozi Eze', email: 'ngozi@shipco.ng'}}], p_source: 'agent', p_source_ref: 'run:run-9'}});
});

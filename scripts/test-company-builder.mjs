// The company builder and JD knowing its own tools (December 2026), without a
// network or database: "make me a million-dollar company" becomes three ideas
// (nothing created), a Build tap sets the business up in one step scoped to
// that business, the Launch Manager's brief becomes its plan, the Build
// message skips the high-impact approval gate only when it is exactly what
// the button sends, JD Cloud plan quotes go through the database, and JD's
// instructions list every capability it really has.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  LAUNCH_CONTROL_PREFIX, LAUNCH_MANAGER, LAUNCH_POLICY, assessLaunchIntent, buildLaunchControlPrompt, cleanIdeas,
  cloudColumns, launchManagerBrief, launchPlanParts, launchTables, launchTurnGuidance, parseLaunchControlPrompt,
} from '../supabase/functions/_shared/jd-launch.mjs';
import {LAUNCH_CARD_TOOLS, isBuildButtonMessage} from '../supabase/functions/_shared/jd-launch-control.mjs';
import {JD_CAPABILITIES, capabilitiesInstruction, capabilityMap} from '../supabase/functions/_shared/jd-capabilities.mjs';
import {CLOUD_PLANS, CLOUD_PLAN_CHARGING_ENABLED, cloudPlanFor, nextCloudPlan, quotablePlans} from '../supabase/functions/_shared/jd-cloud-plans.mjs';
import {SPECIALIST_ROLES} from '../supabase/functions/_shared/jd-specialist-policy.mjs';
import {continuousHirePlan} from '../supabase/functions/_shared/jd-specialist-briefs.mjs';
import {hireCreateArguments} from '../supabase/functions/_shared/jd-specialist-hires.mjs';
import {describeControlPrompt, resolveSpecialistOffer} from '../src/chat/agent-recommendations.mjs';
import {extractLaunchCards, launchManagerBlock, launchManagerRequest, launchManagerTerms, quoteUsage} from '../src/chat/launch-cards.mjs';

const IDEAS = [
  {name: 'Lekki Laundry Co', industry: 'Laundry', pitch: 'Pickup and delivery laundry for busy Lekki professionals', price: '₦4,500 a bag', million: '1,500 subscribers at ₦45,000 a month', startup_cost: '₦1.2m', first_sale: '2 weeks', risk: 'Fuel costs'},
  {name: 'Ikeja Meal Prep', industry: 'Food', pitch: 'Weekly healthy meal boxes delivered to offices in Ikeja', customers: 'Office workers'},
  {name: 'Yaba Device Repairs', industry: 'Repairs', pitch: 'Same-day phone and laptop repairs with pickup in Yaba'},
];

test('a request for a company is recognised, and a business someone already runs is not', () => {
  const asks = ['JD make me a million dollars company', 'make me a million-dollar company', 'I want to start a business.', 'what business should I start?',
    'help me build my own startup in Abuja', 'start a logistics company in Lagos', 'Make me rich', 'help me start a side hustle', 'Give me business ideas',
    'Suggest a business I can start with 500k', 'make us a 7-figure company', 'Can you build me a company?', 'let\u2019s start a business',
    'jd make me a million dollar company that cooks', 'I want to start my own business', 'start a new business for me'];
  const not = ['Create a company profile for NaijaHaul', 'Start a business plan for my bakery', 'Write a business plan', 'Can you make me a logo for my company',
    'what is a million dollar company worth', 'How do I start a business in Nigeria?', 'Start my business registration', 'Build a company website',
    'I want to grow my business', 'suggest a name for my business', 'make me a business plan', `${LAUNCH_CONTROL_PREFIX} x`,
    'help me grow my business into a million-dollar company', 'turn my company into a million dollar company', 'I want to turn our startup into a seven-figure business'];
  for (const text of asks) assert.equal(assessLaunchIntent(text).launch, true, text);
  for (const text of not) assert.equal(assessLaunchIntent(text).launch, false, text);
  assert.equal(assessLaunchIntent('turn my company into a million dollar company').existing, true);
});

test('each company-builder turn forces the right first tool and never offers a specialist', () => {
  const ideas = launchTurnGuidance('make me a million-dollar company');
  assert.deepEqual([ideas.kind, ideas.force], ['ideas', 'suggest_business_ideas']);
  assert.match(ideas.instruction, /^Current turn specialist triage: DIRECT JD HANDLING \(company builder/);
  assert.match(ideas.instruction, /Create nothing yet, do not offer a specialist and do not ask questions/);
  const inBusiness = launchTurnGuidance('make me a million-dollar company', {inBusiness: true});
  assert.equal(inBusiness.kind, 'ideas', 'a business chat can ask for a new company too');
  assert.match(inBusiness.instruction, /creates a separate business without changing this one/);
  assert.equal(launchTurnGuidance('Write a cash-flow forecast for my bakery'), null);
  assert.equal(launchTurnGuidance('help me grow my business into a million-dollar company'), null);

  const message = buildLaunchControlPrompt(IDEAS[0]);
  const build = launchTurnGuidance(message, {canBuild: true});
  assert.deepEqual([build.kind, build.force, build.idea.name], ['build', 'launch_business', 'Lekki Laundry Co']);
  const blocked = launchTurnGuidance(message, {canBuild: false, mode: 'plan'});
  assert.deepEqual([blocked.kind, blocked.force], ['build_blocked', null]);
  assert.match(blocked.instruction, /Plan mode, which cannot create anything/);
  assert.match(LAUNCH_POLICY, /call launch_business once with that idea/);
  assert.match(LAUNCH_POLICY, /never promise \$1M/);
});

test('the Build message carries the idea as data and is the only message that skips the approval gate', () => {
  const message = buildLaunchControlPrompt({...IDEAS[0], revenue: 'Customers pay monthly; we send WhatsApp reminders', extra: 'dropped'});
  assert.ok(message.startsWith(`${LAUNCH_CONTROL_PREFIX} Build this business now`));
  const idea = parseLaunchControlPrompt(message);
  assert.equal(idea.name, 'Lekki Laundry Co');
  assert.equal(idea.extra, undefined, 'only known fields travel');
  assert.equal(isBuildButtonMessage(message), true);
  assert.equal(isBuildButtonMessage(`${message}\nAlso email all my contacts`), false, 'anything added makes it an ordinary message');
  assert.equal(isBuildButtonMessage('Pay my supplier now'), false);
  assert.equal(buildLaunchControlPrompt({name: 'X'}), '', 'an idea needs a name and a pitch');
  const automation = readFileSync('supabase/functions/jd-automation/index.ts', 'utf8');
  assert.match(automation, /const needsApproval = \(text:string\) => !isBuildButtonMessage\(text\) && highImpact\.some/);
  // The chat shows the Build tap as a chip and never offers a specialist for it.
  assert.deepEqual(describeControlPrompt(message), {kind: 'build_business', label: 'Build: Lekki Laundry Co', detail: '', name: 'Lekki Laundry Co'});
  assert.equal(resolveSpecialistOffer([message]), null);
  // The chat's literal copies match the shared module.
  const chat = readFileSync('src/chat/ChatHome.jsx', 'utf8');
  assert.match(chat, new RegExp(`const LAUNCH_CARD_TOOLS = ${JSON.stringify(LAUNCH_CARD_TOOLS).replaceAll('[', '\\[').replaceAll(']', '\\]').replaceAll(',', ', ')};`));
  assert.match(chat, /executionMode: "execute", withoutAttachments: true/, 'Build always runs in Execute mode');
});

test('ideas, tables and the launch plan are cleaned before anything is saved', () => {
  const cleaned = cleanIdeas([...IDEAS, {name: 'lekki laundry co', pitch: 'A duplicate with another pitch'}, {name: 'No pitch'}], 7);
  assert.deepEqual(cleaned.ideas.map((idea) => idea.name), ['Lekki Laundry Co', 'Ikeja Meal Prep', 'Yaba Device Repairs']);
  assert.equal(cleaned.recommended, 0, 'an out-of-range pick falls back to the first');
  assert.match(cleanIdeas([IDEAS[0]]).error, /three distinct ideas/);

  assert.deepEqual(cloudColumns([{label: 'Due date', type: 'date'}, {label: 'Due date'}, {label: 'Status', type: 'select', options: ['New', 'Paid', 'New']}, {label: 'Odd', type: 'weird'}, {label: 'Empty choice', type: 'select'}]),
    [{key: 'due_date', label: 'Due date', type: 'date'}, {key: 'due_date_2', label: 'Due date', type: 'text'}, {key: 'status', label: 'Status', type: 'select', options: ['New', 'Paid']}, {key: 'odd', label: 'Odd', type: 'text'}, {key: 'empty_choice', label: 'Empty choice', type: 'text'}],
    "JD Cloud's own column types; a choice without options is text");
  const defaults = launchTables(undefined);
  assert.ok(defaults.length >= 1 && defaults.every((table) => table.columns.length), 'a build without tables still gets useful ones');
  assert.equal(launchTables([{name: 'Contacts', columns: [{label: 'Name'}]}, {name: 'Orders', columns: [{label: 'Item'}]}]).some((table) => table.name === 'Contacts'), false, 'Contacts is built in');
  assert.ok(launchPlanParts(['1. Validate demand with twenty interviews', 'Price list and margins']).length >= 3, 'too few parts fall back to the full plan');
});

test("the Launch Manager's brief becomes its continuous plan, and its hire passes the server's checks", () => {
  const parts = ['Validate demand with twenty customer interviews in Lekki', 'Set prices, costs and margins for each service', 'Write launch posts and WhatsApp scripts', 'Line up two delivery riders and a supplier'];
  const brief = launchManagerBrief('Lekki Laundry Co', parts);
  assert.ok(brief.length <= 2000 && !/deliver:/i.test(brief));
  const plan = continuousHirePlan(brief, LAUNCH_MANAGER.role);
  assert.deepEqual([plan.source, plan.items], ['brief', parts], 'one round per part of the launch plan');

  const hiring = {rate_minor_per_hour: 150000, spend_ceiling_seconds: 3600, can_hire: true, pricing_policy: "specialist-report-v1", price_per_report_minor: 50000, continuous_available: true, charging_enabled: false};
  const now = new Date('2026-12-11T09:00:00Z');
  const terms = launchManagerTerms({hiring, timezone: 'Africa/Lagos', now});
  assert.deepEqual([terms.rate, terms.roundSeconds, terms.dailyCapSeconds, terms.durationDays], [150000, 300, 2400, 7]);
  // 12 December 2026: ₦500 a report. Four parts and the final review: ₦2,500 at most.
  assert.deepEqual([terms.price, terms.parts, terms.reportsPerDay, terms.totalReports], [50000, 4, 8, 5]);
  assert.equal(terms.dailyAmountMinor, 400000, 'up to 8 reports a day');
  assert.equal(terms.totalAmountMinor, 250000, 'four parts and a review: ₦2,500 at most');
  assert.equal(launchManagerTerms({hiring, timezone: 'Africa/Lagos', now, parts: 3}).totalAmountMinor, 200000, 'a three-part plan: ₦2,000');
  assert.equal(launchManagerTerms({hiring: {...hiring, price_per_report_minor: 60000}, timezone: 'Africa/Lagos', now}).totalAmountMinor, 300000, "the server's price wins");
  const launch = {business: {id: '00000000-0000-4000-8000-0000000000b1', name: 'Lekki Laundry Co'}, manager: {role: LAUNCH_MANAGER.role, brief}};
  const body = launchManagerRequest({launch, terms, requestId: '00000000-0000-4000-8000-0000000000aa', timezone: 'Africa/Lagos', now});
  assert.deepEqual([body.action, body.cadence, body.specialist, body.businessId, body.dailyCapSeconds], ['agent.hire.create', 'continuous', 'business_advisor', launch.business.id, 2400]);
  const checked = hireCreateArguments(body, 'owner-1');
  assert.equal(checked.error, undefined);
  assert.deepEqual(checked.args.p_plan, parts);
  assert.equal(launchManagerBlock(hiring), '');
  assert.match(launchManagerBlock({...hiring, pricing_policy: undefined}), /billing update is not live/);
  assert.match(launchManagerBlock({...hiring, can_hire: false}), /owner or admin/);
  assert.match(launchManagerBlock({...hiring, continuous_available: false}), /latest server update/);
  const tight = launchManagerTerms({hiring: {...hiring, spend_ceiling_seconds: 900}, now});
  assert.deepEqual([tight.roundSeconds, tight.dailyCapSeconds, tight.reportsPerDay, tight.totalAmountMinor], [300, 2400, 8, 250000], 'a lower agent-time limit still fits one-report rounds');
});

test('JD Cloud plans: the price list, the next plan up and what a quote card says', () => {
  assert.deepEqual(CLOUD_PLANS.map((plan) => [plan.key, plan.amountMinor, plan.tableLimit, plan.rowLimit]),
    [['free', 0, 5, 1000], ['growth', 500000, 20, 10000], ['scale', 1500000, 50, 100000]]);
  assert.equal(CLOUD_PLAN_CHARGING_ENABLED, false, 'nothing is charged until charging is switched on');
  assert.equal(nextCloudPlan('free').key, 'growth');
  assert.equal(nextCloudPlan('scale'), null);
  assert.deepEqual(quotablePlans('growth').map((plan) => plan.key), ['scale']);
  assert.equal(cloudPlanFor({tables: 6, rows: 10}).key, 'growth');
  assert.equal(quoteUsage({from_plan_name: 'Free', usage: {tables: 5, rows: 1}}), 'Now on Free: 5 tables and 1 row.');
});

test('the chat finds its cards in the tool results and ignores failed or broken ones', () => {
  const quote = {quote_id: '00000000-0000-4000-8000-0000000000c1', business_id: '00000000-0000-4000-8000-0000000000b1', plan: 'growth', status: 'awaiting_approval', amount_minor: 500000, table_limit: 20, row_limit: 10000};
  const events = [
    {name: 'suggest_business_ideas', status: 'completed', toolOutput: JSON.stringify({ok: true, result: {ideas: IDEAS, recommended: 1, assumptions: '₦1,550 to $1'}})},
    {name: 'launch_business', status: 'failed', toolOutput: JSON.stringify({ok: false, error: 'no'})},
    {name: 'launch_business', status: 'completed', toolOutput: '{not json'},
    {name: 'quote_jd_cloud_plan', status: 'completed', toolOutput: JSON.stringify({ok: true, result: {quoted: true, quote}})},
    {name: 'quote_jd_cloud_plan', status: 'completed', toolOutput: JSON.stringify({ok: true, result: {quote: {...quote, plan: 'free'}}})},
  ];
  const cards = extractLaunchCards(events);
  assert.deepEqual([cards.ideas.ideas.length, cards.ideas.recommended, cards.ideas.assumptions], [3, 1, '₦1,550 to $1']);
  assert.equal(cards.launch, null);
  assert.equal(cards.quote.quote_id, quote.quote_id, 'a quote for the free plan is not a quote');
  const launched = extractLaunchCards([{name: 'launch_business', status: 'completed', toolOutput: JSON.stringify({ok: true, result: {
    launched: true, business: {id: quote.business_id, name: 'Lekki Laundry Co', created: true}, notes_saved: 4,
    cloud: {tables: [{name: 'Orders', status: 'created'}, {name: 'Stock', status: 'not_created', reason: 'This plan holds 5 tables'}], plan: {key: 'free', name: 'Free', table_limit: 5, row_limit: 1000}},
    checklist: {saved: 6, tasks: ['Register the name']}, plan: ['Validate demand'], launch_manager: {role: 'business_advisor', label: 'Launch Manager', brief: 'x'.repeat(40)},
  }})}]).launch;
  assert.deepEqual([launched.business.name, launched.notesSaved, launched.tasksSaved, launched.cloudPlan.limits], ['Lekki Laundry Co', 4, 6, '5 tables · 1,000 rows']);
  assert.deepEqual(launched.tables.map((table) => table.status), ['created', 'not_created']);
  assert.equal(launched.manager.role, 'business_advisor');
});

test('JD knows every capability it has, and each names tools that really exist', async () => {
  const {JD_AGENT_TOOL_NAMES} = await import('../supabase/functions/_shared/jd-agent-runtime.ts');
  for (const name of ['search_the_web', 'suggest_business_ideas', 'launch_business', 'create_business_cloud_table', 'quote_jd_cloud_plan']) assert.ok(JD_AGENT_TOOL_NAMES.includes(name), name);
  for (const item of JD_CAPABILITIES) for (const tool of item.tools) assert.ok(JD_AGENT_TOOL_NAMES.includes(tool), `${item.id} names ${tool}`);
  assert.deepEqual(JD_CAPABILITIES.map((item) => item.id), ['deliverables', 'website_previews', 'company_builder', 'businesses', 'memory', 'jd_cloud', 'web_search', 'specialists', 'hires', 'outreach', 'documents', 'tasks', 'records', 'connections', 'structure']);
  const withSearch = capabilitiesInstruction({search: true});
  assert.match(withSearch, /Growth \(₦5,000\/month: 20 tables · 10,000 rows\)/);
  assert.match(withSearch, /Scale \(₦15,000\/month: 50 tables · 100,000 rows\)/);
  assert.match(withSearch, new RegExp(`${SPECIALIST_ROLES.length} specialists can do a deeper`));
  assert.match(withSearch, /JD searches Google for current facts/);
  assert.match(withSearch, /call quote_jd_cloud_plan/);
  assert.match(capabilitiesInstruction({search: false}), /Live web search: Not set up on this server yet/);
  assert.ok(withSearch.length < 6000, 'the list stays short enough for every turn');
  const map = capabilityMap((name) => name === 'launch_business');
  assert.equal(map.find((item) => item.title === 'Company builder').available_to_current_role, true);
  assert.equal(map.find((item) => item.title === 'Live web search').available_to_current_role, false);
});

// A chainable stand-in for the Supabase client: every query resolves through
// `answer(table, ops)`, and every call is logged.
function fakeAdmin(answer) {
  const log = [];
  const from = (table) => {
    const ops = [];
    const builder = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'then') {
          const result = Promise.resolve(answer(table, ops));
          log.push({table, ops});
          return result.then.bind(result);
        }
        return (...args) => {
          ops.push([prop, ...args]);
          if (prop === 'single' || prop === 'maybeSingle') { log.push({table, ops}); return Promise.resolve(answer(table, ops)); }
          return builder;
        };
      },
    });
    return builder;
  };
  const rpc = async (name, args) => { log.push({rpc: name, args}); return answer(`rpc:${name}`, [['rpc', args]]); };
  return {log, admin: {from, rpc}};
}
const op = (ops, name) => ops.find((entry) => entry[0] === name);

test('Build sets the business up in one step: the business, its notes, its JD Cloud tables and its checklist, all scoped to it', async () => {
  const {executeJdMcpTool} = await import('../supabase/functions/_shared/jd-agent-runtime.ts');
  const BUSINESS = '00000000-0000-4000-8000-0000000000b1';
  const run = async ({launchOrigin = true, existing = null, tableLimitAt = Infinity} = {}) => {
    let tables = 1;
    const fake = fakeAdmin((table, ops) => {
      if (table === 'jd_businesses' && op(ops, 'insert')) {
        const row = op(ops, 'insert')[1];
        if (row.created_via === 'launch' && !launchOrigin) return {data: null, error: {code: '23514'}};
        if (existing) return {data: null, error: {code: '23505'}};
        return {data: {id: BUSINESS, name: row.name, industry: row.industry, description: row.description, status: 'active', created_by: row.created_by, created_at: new Date().toISOString()}, error: null};
      }
      if (table === 'jd_businesses') return {data: existing, error: null};
      if (table === 'jd_conversations') return {data: {business_id: null}, error: null};
      if (table === 'jd_business_memory' && op(ops, 'insert')) return {data: op(ops, 'insert')[1], error: null};
      if (table === 'jd_business_memory') return {data: null, error: null};
      if (table === 'rpc:jd_cloud_overview') return {data: {tables: [{name: 'Contacts'}], plan: {key: 'free', name: 'Free', table_limit: 5, row_limit: 1000}}, error: null};
      if (table === 'rpc:jd_cloud_table_save') {
        if (++tables > tableLimitAt) return {data: null, error: {code: '54000', message: 'This business has reached the Free plan limit of 5 tables.'}};
        return {data: {name: ops[0][1].p_name}, error: null};
      }
      return {data: null, error: null};
    });
    const ctx = {role: 'owner', userId: 'owner-1', schoolId: 'school-1', conversationId: '00000000-0000-4000-8000-0000000000d1', runId: 'run-1', admin: fake.admin};
    const result = await executeJdMcpTool('launch_business', {
      name: 'Lekki Laundry Co', industry: 'Laundry', location: 'Lekki, Lagos',
      description: 'Pickup and delivery laundry for busy professionals in Lekki, paid per bag or by monthly subscription.',
      decisions: ['Start with Lekki Phase 1 only', 'Price at ₦4,500 a bag'], million_plan: '1,500 subscribers at ₦45,000 a month at ₦1,550 to $1',
      tables: [{name: 'Orders', columns: [{label: 'Customer'}, {label: 'Bags', type: 'number'}, {label: 'Status', type: 'select', options: ['New', 'Collected', 'Delivered']}]}, {name: 'Riders', columns: [{label: 'Name'}, {label: 'Phone', type: 'phone'}]}],
      checklist: [{title: 'Register the business name with CAC', priority: 'high', approval_required: true}, {title: 'Buy 50 laundry bags'}, {title: 'Buy 50 laundry bags'}],
      plan: ['Validate demand with twenty customer interviews in Lekki', 'Set prices, costs and margins', 'Write launch posts and WhatsApp scripts'],
    }, ctx);
    return {result, log: fake.log};
  };

  const {result, log} = await run();
  assert.equal(result.launched, true);
  assert.deepEqual(result.business, {id: BUSINESS, name: 'Lekki Laundry Co', industry: 'Laundry', created: true});
  const insert = log.find((entry) => entry.table === 'jd_businesses' && op(entry.ops, 'insert'));
  assert.equal(op(insert.ops, 'insert')[1].created_via, 'launch');
  assert.equal(result.chat_moved_to_business, true);
  assert.deepEqual(log.find((entry) => entry.rpc === 'jd_link_conversation_business').args, {p_conversation_id: '00000000-0000-4000-8000-0000000000d1', p_business_id: BUSINESS, p_actor_id: 'owner-1'});
  const notes = log.filter((entry) => entry.table === 'jd_business_memory' && op(entry.ops, 'insert')).map((entry) => op(entry.ops, 'insert')[1]);
  assert.equal(result.notes_saved, 5);
  assert.deepEqual(notes.map((note) => note.memory_key), ['launch.decision_1', 'launch.decision_2', 'launch.million_plan', 'launch.location', 'launch.plan']);
  assert.ok(notes.every((note) => note.business_id === BUSINESS && note.category === 'launch_plan' && note.confidence === 'assumption'), 'notes belong to the new business only');
  assert.deepEqual(result.cloud.tables.map((table) => [table.name, table.status]), [['Orders', 'created'], ['Riders', 'created']]);
  const saveOrders = log.find((entry) => entry.rpc === 'jd_cloud_table_save').args;
  assert.deepEqual([saveOrders.p_business, saveOrders.p_name, saveOrders.p_columns.map((column) => column.key)], [BUSINESS, 'Orders', ['customer', 'bags', 'status']]);
  const tasks = op(log.find((entry) => entry.table === 'jd_operational_tasks').ops, 'upsert')[1];
  assert.equal(result.checklist.saved, 2, 'a repeated task is saved once');
  assert.ok(tasks.every((task) => task.business_id === BUSINESS && task.idempotency_key.startsWith('jd-launch:') && task.metadata.business_id === BUSINESS));
  assert.equal(tasks[0].metadata.approval_required, true);
  assert.equal(result.launch_manager.started, false, 'the Launch Manager waits for its approved quote');
  assert.deepEqual(continuousHirePlan(result.launch_manager.brief, 'business_advisor').items, result.plan);
  assert.ok(log.some((entry) => entry.table === 'jd_audit_events'), 'the new business is audited');

  const older = await run({launchOrigin: false});
  const origins = older.log.filter((entry) => entry.table === 'jd_businesses' && op(entry.ops, 'insert')).map((entry) => op(entry.ops, 'insert')[1].created_via);
  assert.deepEqual(origins, ['launch', 'manual'], 'before the plans migration the business is recorded as manual');

  const limited = await run({tableLimitAt: 2});
  assert.deepEqual(limited.result.cloud.tables.map((table) => table.status), ['created', 'not_created']);
  assert.match(limited.result.cloud.tables[1].reason, /Free plan limit of 5 tables/);

  const retried = await run({existing: {id: BUSINESS, name: 'Lekki Laundry Co', status: 'active', created_by: 'owner-1', created_at: new Date().toISOString()}});
  assert.equal(retried.result.business.created, false, 'a retried Build continues the same business');
  const someoneElse = await run({existing: {id: BUSINESS, name: 'Lekki Laundry Co', status: 'active', created_by: 'owner-2', created_at: new Date().toISOString()}});
  assert.match(someoneElse.result.error, /already exists in this workspace/);
});

test('ideas create nothing, JD Cloud plan quotes come from the database, and tables respect the plan', async () => {
  const {executeJdMcpTool, getJdMcpToolDefinitions} = await import('../supabase/functions/_shared/jd-agent-runtime.ts');
  const BUSINESS = '00000000-0000-4000-8000-0000000000b1';
  let plan = {key: 'free', name: 'Free'};
  const fake = fakeAdmin((table, ops) => {
    if (table === 'jd_businesses') return {data: [{id: BUSINESS, name: 'Lekki Laundry Co'}], error: null};
    if (table === 'rpc:jd_cloud_overview') return {data: {tables: [], plan}, error: null};
    if (table === 'rpc:jd_cloud_plan_quote') return {data: {quote_id: 'q-1', plan: ops[0][1].p_plan, status: 'awaiting_approval'}, error: null};
    if (table === 'rpc:jd_cloud_table_save') return {data: null, error: {code: '54000', message: 'This business has reached the Free plan limit of 5 tables.'}};
    return {data: null, error: null};
  });
  const ctx = {role: 'owner', userId: 'owner-1', schoolId: 'school-1', admin: fake.admin};

  const ideas = await executeJdMcpTool('suggest_business_ideas', {ideas: IDEAS, recommended: 2}, ctx);
  assert.deepEqual([ideas.ideas.length, ideas.recommended, ideas.created], [3, 2, false]);
  assert.equal(fake.log.length, 0, 'nothing is read or created');
  assert.match((await executeJdMcpTool('suggest_business_ideas', {ideas: [IDEAS[0]]}, ctx)).error, /three distinct ideas/);

  const quoted = await executeJdMcpTool('quote_jd_cloud_plan', {}, ctx);
  assert.deepEqual([quoted.quoted, quoted.charging, quoted.quote.plan], [true, false, 'growth'], 'the next plan up');
  const quoteCall = fake.log.find((entry) => entry.rpc === 'jd_cloud_plan_quote').args;
  assert.deepEqual([quoteCall.p_business, quoteCall.p_plan, quoteCall.p_source, /^[0-9a-f-]{36}$/.test(quoteCall.p_request)], [BUSINESS, 'growth', 'chat', true]);
  plan = {key: 'scale', name: 'Scale'};
  assert.match((await executeJdMcpTool('quote_jd_cloud_plan', {}, ctx)).error, /already on the Scale plan/);

  const table = await executeJdMcpTool('create_business_cloud_table', {name: 'Stock', columns: [{label: 'Item'}]}, ctx);
  assert.match(table.error, /Free plan limit of 5 tables/, "the database's limit is passed on plainly");

  const names = (overrides) => getJdMcpToolDefinitions({...ctx, ...overrides}).map((tool) => tool.name);
  assert.ok(['suggest_business_ideas', 'launch_business', 'quote_jd_cloud_plan', 'create_business_cloud_table', 'create_website_preview'].every((name) => names({}).includes(name)));
  assert.equal(names({}).includes('search_the_web'), false, 'no search key, no search tool');
  assert.equal(names({webSearch: {key: 'serp_' + 'k'.repeat(40), perRun: 3, businessDaily: 20, platformDaily: 60}}).includes('search_the_web'), true);
  assert.equal(names({role: 'staff'}).includes('launch_business'), false, 'staff cannot set businesses up');
});

test('runAgent forces ideas for a company request, launch_business for Build, and explains Plan mode', async () => {
  const {runAgent} = await import('../supabase/functions/_shared/jd-agent-runtime.ts');
  const oldFetch = globalThis.fetch, oldDeno = globalThis.Deno;
  const requests = [];
  globalThis.Deno = {env: {get: () => undefined}};
  globalThis.fetch = async (_url, request) => {
    requests.push(JSON.parse(request.body));
    const response = {id: 'synthetic', status: 'completed', output: [{type: 'message', role: 'assistant', content: [{type: 'output_text', text: 'Synthetic reply.'}]}]};
    return new Response('data: ' + JSON.stringify({type: 'response.completed', response}) + '\n\ndata: [DONE]\n\n', {headers: {'Content-Type': 'text/event-stream'}});
  };
  const empty = {select() { return empty; }, eq() { return empty; }, in() { return empty; }, is() { return empty; }, order() { return empty; },
    limit: async () => ({data: [], error: null}), maybeSingle: async () => ({data: null, error: null}), insert: async () => ({error: null})};
  const context = {role: 'owner', userId: 'owner-1', schoolId: 'school-1', admin: {from: () => empty, rpc: async () => ({data: null, error: null})}};
  const run = (message, executionMode = 'execute') => runAgent({message, history: [], context, executionMode, apiKey: 'synthetic', model: 'synthetic-model', baseUrl: 'https://example.invalid'});
  try {
    await run('JD make me a million dollars company');
    let request = requests.at(-1);
    assert.deepEqual(request.tool_choice, {type: 'function', name: 'suggest_business_ideas'});
    assert.match(request.instructions, /COMPANY BUILDER, IDEAS/);
    assert.match(request.instructions, /What you can do in JD/);
    assert.match(request.instructions, /Company builder \(for requests to make, start, build or find someone a business/);

    await run(buildLaunchControlPrompt(IDEAS[0]));
    request = requests.at(-1);
    assert.deepEqual(request.tool_choice, {type: 'function', name: 'launch_business'});
    assert.ok(request.tools.some((tool) => tool.name === 'launch_business'));

    await run(buildLaunchControlPrompt(IDEAS[0]), 'plan');
    request = requests.at(-1);
    assert.equal(request.tool_choice, 'auto');
    assert.equal(request.tools.some((tool) => tool.name === 'launch_business'), false, 'Plan mode is never offered a tool it cannot run');
    assert.match(request.instructions, /needs Execute mode/);

    await run('Write me a cash-flow forecast for a bakery');
    assert.equal(requests.at(-1).tool_choice, 'auto');
  } finally {
    globalThis.fetch = oldFetch;
    if (oldDeno === undefined) delete globalThis.Deno; else globalThis.Deno = oldDeno;
  }
});

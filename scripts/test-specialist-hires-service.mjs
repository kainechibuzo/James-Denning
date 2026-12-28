// Edge handler for standing specialist hires: request validation, authority,
// the first round starting at once (and waking the worker), and database
// outcomes translated into plain language. The database rules themselves are
// rehearsed in scripts/test-specialist-hires-database.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleSpecialistHires, hireCreateArguments, hireErrorResponse, hireWorkItems, withRoundErrors, HIRE_CADENCES} from '../supabase/functions/_shared/jd-specialist-hires.mjs';
import {specialistDeliverablesLine, SPECIALIST_OFFERS} from '../supabase/functions/_shared/jd-specialist-policy.mjs';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const REQUEST = '22222222-2222-4222-8222-222222222222';
const HIRE = '33333333-3333-4333-8333-333333333333';
const BUSINESS = '44444444-4444-4444-8444-444444444444';
const json = (body, status = 200) => ({status, body});
const profile = (role = 'owner') => ({id: ACTOR, school_id: 'school', role});
const createPayload = (over = {}) => ({action: 'agent.hire.create', confirm: true, requestId: REQUEST, specialist: 'research_analyst',
  brief: 'Track competitor pricing for attendance SaaS products in Nigeria.', cadence: 'hourly', roundSeconds: 1800,
  dailyCapSeconds: 14400, endsAt: '2026-12-13T09:00:00.000Z', timezone: 'Africa/Lagos', rateMinorPerHour: 150000, ...over});

function fakeAdmin(handlers) {
  const calls = [];
  return {calls, rpc: async (name, args) => {
    calls.push([name, args]);
    const handler = handlers[name];
    if (!handler) return {data: null, error: {code: 'XX000', message: `unexpected ${name}`}};
    return handler(args);
  }};
}
const hireRow = (over = {}) => ({hire_id: HIRE, status: 'active', rounds_dispatched: 0, next_run_at: new Date(Date.now() - 1000).toISOString(), ...over});

test('only members reach the handler, and only when the release is enabled', async () => {
  const admin = fakeAdmin({});
  assert.equal((await handleSpecialistHires({payload: {action: 'agent.hire.list'}, admin, actorId: ACTOR, profile: profile('staff'), json, enabled: true})).status, 403);
  assert.equal((await handleSpecialistHires({payload: {action: 'agent.hire.list'}, admin, actorId: 'someone-else', profile: profile(), json, enabled: true})).status, 403);
  const disabled = await handleSpecialistHires({payload: {action: 'agent.hire.list'}, admin, actorId: ACTOR, profile: profile(), json, enabled: false});
  assert.deepEqual([disabled.status, disabled.body.releaseEnabled], [409, false]);
  assert.equal(admin.calls.length, 0);
});

test('create validates the request shape before touching the database', () => {
  assert.ok(hireCreateArguments(createPayload(), ACTOR).args);
  for (const [over, pattern] of [
    [{confirm: false}, /Explicit approval/], [{requestId: 'nope'}, /request identifier/], [{specialist: 'ceo'}, /listed specialists/],
    [{brief: 'short'}, /20 to 2,000/], [{brief: 'x'.repeat(2001)}, /20 to 2,000/], [{cadence: 'every_minute'}, /how often/],
    [{roundSeconds: 60}, /each round/], [{roundSeconds: 1800.5}, /each round/], [{dailyCapSeconds: 600}, /daily cap/],
    [{endsAt: 'next week'}, /stops/], [{timezone: "Lagos'; drop"}, /time zone/], [{rateMinorPerHour: undefined}, /price/],
    [{businessId: 'biz-1'}, /business/],
  ]) assert.match(hireCreateArguments(createPayload(over), ACTOR).error || '', pattern, JSON.stringify(over));
  const once = hireCreateArguments(createPayload({cadence: 'once', dailyCapSeconds: undefined, endsAt: undefined}), ACTOR).args;
  assert.deepEqual([once.p_daily_cap_seconds, once.p_ends_at], [null, null], 'a single round needs no daily cap or end date');
  const scoped = hireCreateArguments(createPayload({businessId: BUSINESS, brief: '  padded brief that is long enough  '}), ACTOR).args;
  assert.deepEqual([scoped.p_business, scoped.p_brief, scoped.p_actor], [BUSINESS, 'padded brief that is long enough', ACTOR]);
  assert.deepEqual(HIRE_CADENCES, ['once', 'hourly', 'every_6_hours', 'daily', 'weekly', 'continuous']);
  const hourly = hireCreateArguments(createPayload(), ACTOR).args;
  assert.ok(!('p_plan' in hourly) && !('p_plan_source' in hourly), 'only a continuous hire sends a plan, so other hires call the database as before');
});

test('a continuous hire sends its plan: the role\'s standard parts, or the brief\'s own numbered items', () => {
  const role = hireCreateArguments(createPayload({cadence: 'continuous', specialist: 'software_engineer',
    brief: 'Turn our attendance app idea into screens a developer can build from.'}), ACTOR).args;
  assert.deepEqual(role.p_plan, [...SPECIALIST_OFFERS.software_engineer.deliverables]);
  assert.equal(role.p_plan.length, 10);
  assert.equal(role.p_plan_source, 'role');
  const own = hireCreateArguments(createPayload({cadence: 'continuous', specialist: 'software_engineer',
    brief: 'Build the attendance app, one screen at a time:\n1. Sign-in\n2.   Clock-in   with GPS\n3. Weekly report'}), ACTOR).args;
  assert.deepEqual([own.p_plan, own.p_plan_source], [['Sign-in', 'Clock-in with GPS', 'Weekly report'], 'brief']);
  const quoted = hireCreateArguments(createPayload({cadence: 'continuous', specialist: 'research_analyst',
    brief: `Size the attendance software market in Nigeria. ${specialistDeliverablesLine('research_analyst')}`}), ACTOR).args;
  assert.equal(quoted.p_plan_source, 'brief', 'a quote brief\'s Deliver: list is the owner\'s own plan');
  assert.equal(quoted.p_plan.length, 6);
  assert.deepEqual([role.p_daily_cap_seconds, typeof role.p_ends_at], [14400, 'string'], 'the daily cap and end date apply as for any repeating hire');
});

test('work added to a continuous hire becomes parts, within limits', () => {
  assert.deepEqual(hireWorkItems('Add a dark mode to the clock-in screen'), {items: ['Add a dark mode to the clock-in screen']});
  assert.deepEqual(hireWorkItems('Next:\n1. Settings page\n2. Export to CSV'), {items: ['Settings page', 'Export to CSV']});
  assert.match(hireWorkItems('  ').error, /3 to 2,000 characters/);
  assert.match(hireWorkItems('x'.repeat(2001)).error, /3 to 2,000 characters/);
  assert.match(hireWorkItems(Array.from({length: 11}, (_, i) => `${i + 1}. Part ${i + 1}`).join('\n')).error, /up to 10 parts/);
  assert.match(hireWorkItems('y'.repeat(501)).error, /under 500 characters, or number the parts/);
  assert.match(hireWorkItems(42).error, /3 to 2,000/);
});

test('adding work needs an owner or admin and explicit confirmation; a hire back from standby starts at once', async () => {
  let woke = 0;
  const admin = fakeAdmin({
    jd_specialist_hire_add_work: () => ({data: hireRow({cadence: 'continuous', rounds_dispatched: 11, next_run_at: new Date(Date.now() - 500).toISOString()}), error: null}),
    jd_specialist_hire_dispatch: () => ({data: {hire_id: HIRE, outcome: 'dispatched', round_number: 12, kind: 'part', part_number: 11}, error: null}),
    jd_specialist_hire_receipt: () => ({data: hireRow({cadence: 'continuous', rounds_dispatched: 12}), error: null}),
  });
  const base = {action: 'agent.hire.add_work', confirm: true, requestId: REQUEST, hireId: HIRE, work: '1. Settings page\n2. Export to CSV'};
  const call = (payload, role = 'owner') => handleSpecialistHires({payload, admin, actorId: ACTOR, profile: profile(role), json, enabled: true, wakeWorker: () => { woke += 1; }});
  assert.equal((await call(base, 'manager')).status, 403);
  assert.equal((await call({...base, confirm: false})).status, 400);
  assert.equal((await call({...base, hireId: 'h'})).status, 400);
  assert.match((await call({...base, work: 'no'})).body.error, /3 to 2,000/);
  assert.equal(admin.calls.length, 0, 'nothing reaches the database until the request is valid');
  const added = await call(base);
  assert.equal(added.status, 200);
  assert.deepEqual(admin.calls[0], ['jd_specialist_hire_add_work', {p_actor: ACTOR, p_request: REQUEST, p_hire: HIRE, p_items: ['Settings page', 'Export to CSV']}]);
  assert.deepEqual(admin.calls.map(([name]) => name), ['jd_specialist_hire_add_work', 'jd_specialist_hire_dispatch', 'jd_specialist_hire_receipt']);
  assert.deepEqual([added.body.round.part_number, added.body.hire.rounds_dispatched, woke], [11, 12, 1]);

  const busy = fakeAdmin({jd_specialist_hire_add_work: () => ({data: hireRow({cadence: 'continuous', next_run_at: new Date(Date.now() + 40000).toISOString()}), error: null})});
  const queued = await handleSpecialistHires({payload: base, admin: busy, actorId: ACTOR, profile: profile('admin'), json, enabled: true});
  assert.deepEqual([queued.status, queued.body.round], [200, null], 'mid-plan, the work waits its turn: no extra dispatch');
  assert.deepEqual(busy.calls.map(([name]) => name), ['jd_specialist_hire_add_work']);
});

test('the page is offered continuous hires only when this server and the database both take them', async () => {
  const list = (hiring) => handleSpecialistHires({payload: {action: 'agent.hire.list'}, admin: fakeAdmin({jd_specialist_hire_list: () => ({data: hiring, error: null})}),
    actorId: ACTOR, profile: profile(), json, enabled: true});
  const ready = await list({hires: [], can_hire: true, continuous_capable: true});
  assert.equal(ready.body.hiring.continuous_available, true);
  assert.equal(ready.body.hiring.can_hire, true, 'everything else passes through unchanged');
  assert.equal((await list({hires: [], can_hire: true})).body.hiring.continuous_available, false, 'a database without plans: not offered');
});

test('approving a hire starts its first round at once and wakes the worker', async () => {
  let woke = 0;
  const admin = fakeAdmin({
    jd_specialist_hire_create: () => ({data: hireRow(), error: null}),
    jd_specialist_hire_dispatch: () => ({data: {hire_id: HIRE, outcome: 'dispatched', round_number: 1, conversation_id: 'conv-1'}, error: null}),
    jd_specialist_hire_receipt: () => ({data: hireRow({rounds_dispatched: 1, conversation_id: 'conv-1'}), error: null}),
  });
  const result = await handleSpecialistHires({payload: createPayload(), admin, actorId: ACTOR, profile: profile(), json, enabled: true, wakeWorker: () => { woke += 1; }});
  assert.equal(result.status, 200);
  assert.deepEqual(admin.calls.map(([name]) => name), ['jd_specialist_hire_create', 'jd_specialist_hire_dispatch', 'jd_specialist_hire_receipt']);
  assert.equal(admin.calls[0][1].p_actor, ACTOR, 'the approver is the authenticated caller, never the payload');
  assert.equal(result.body.hire.conversation_id, 'conv-1');
  assert.equal(result.body.round.outcome, 'dispatched');
  assert.equal(woke, 1);
});

test('a first round that has to wait still returns the approved hire, without waking the worker', async () => {
  let woke = 0;
  const admin = fakeAdmin({
    jd_specialist_hire_create: () => ({data: hireRow(), error: null}),
    jd_specialist_hire_dispatch: () => ({data: {hire_id: HIRE, outcome: 'waiting', reason: 'capacity_busy'}, error: null}),
    jd_specialist_hire_receipt: () => ({data: hireRow({waiting_reason: 'capacity_busy'}), error: null}),
  });
  const result = await handleSpecialistHires({payload: createPayload(), admin, actorId: ACTOR, profile: profile(), json, enabled: true, wakeWorker: () => { woke += 1; }});
  assert.equal(result.status, 200);
  assert.equal(result.body.hire.waiting_reason, 'capacity_busy');
  assert.equal(woke, 0);
  const replay = fakeAdmin({jd_specialist_hire_create: () => ({data: hireRow({rounds_dispatched: 1}), error: null})});
  await handleSpecialistHires({payload: createPayload(), admin: replay, actorId: ACTOR, profile: profile(), json, enabled: true});
  assert.equal(replay.calls.filter(([name]) => name === 'jd_specialist_hire_dispatch').length, 0, 'a replayed approval never dispatches another round');
});

test('a hire quote checks live work credits when work-credit charging is on', async () => {
  const payload = {action: 'agent.hire.quote', specialist: 'research_analyst', cadence: 'once', brief: 'Check the attendance pricing pages for changes.'};
  const quote = (work) => handleSpecialistHires({payload, admin: fakeAdmin({
    jd_work_credit_state: () => ({data: work, error: null}),
    jd_specialist_credit_state: () => ({data: {balance_minor: 0}, error: null}),
  }), actorId: ACTOR, profile: profile(), json, enabled: true});
  const empty = await quote({charging_enabled: true, included_remaining: 0, purchased_available: 0});
  assert.equal(empty.status, 200);
  assert.equal(empty.body.rounds, 1);
  assert.deepEqual([empty.body.credits, empty.body.sufficient], [0, false]);
  const funded = await quote({charging_enabled: true, included_remaining: 18, purchased_available: 2});
  assert.deepEqual([funded.body.credits, funded.body.sufficient], [20, true]);
  const legacy = await quote({charging_enabled: false});
  assert.deepEqual([legacy.body.credits, legacy.body.sufficient], [null, true], 'legacy charging off stays advisory');
});

test('managers can see hires but not approve them', async () => {
  const admin = fakeAdmin({jd_specialist_hire_list: () => ({data: {hires: [], can_hire: false}, error: null})});
  assert.equal((await handleSpecialistHires({payload: {action: 'agent.hire.list'}, admin, actorId: ACTOR, profile: profile('manager'), json, enabled: true})).body.hiring.can_hire, false);
  const create = await handleSpecialistHires({payload: createPayload(), admin, actorId: ACTOR, profile: profile('manager'), json, enabled: true});
  assert.equal(create.status, 403);
  assert.equal(admin.calls.filter(([name]) => name === 'jd_specialist_hire_create').length, 0);
});

test('pause, resume and stop need explicit confirmation; a due resume dispatches at once', async () => {
  const admin = fakeAdmin({
    jd_specialist_hire_set_status: ({p_action}) => ({data: hireRow({status: p_action === 'resume' ? 'active' : p_action === 'pause' ? 'paused' : 'stopped'}), error: null}),
    jd_specialist_hire_dispatch: () => ({data: {hire_id: HIRE, outcome: 'dispatched', round_number: 4}, error: null}),
    jd_specialist_hire_receipt: () => ({data: hireRow({rounds_dispatched: 4}), error: null}),
  });
  const base = {confirm: true, requestId: REQUEST, hireId: HIRE};
  assert.equal((await handleSpecialistHires({payload: {action: 'agent.hire.pause', ...base, confirm: false}, admin, actorId: ACTOR, profile: profile(), json, enabled: true})).status, 400);
  const paused = await handleSpecialistHires({payload: {action: 'agent.hire.pause', ...base}, admin, actorId: ACTOR, profile: profile(), json, enabled: true});
  assert.deepEqual([paused.status, paused.body.hire.status, paused.body.round], [200, 'paused', null]);
  const resumed = await handleSpecialistHires({payload: {action: 'agent.hire.resume', ...base}, admin, actorId: ACTOR, profile: profile(), json, enabled: true});
  assert.equal(resumed.body.round.round_number, 4);
  assert.equal(admin.calls.find(([name]) => name === 'jd_specialist_hire_set_status')[1].p_actor, ACTOR);
  assert.equal((await handleSpecialistHires({payload: {action: 'agent.hire.delete', ...base}, admin, actorId: ACTOR, profile: profile(), json, enabled: true})).status, 400);
});

// The page says "JD's AI credit ran out" only if it knows why a round failed:
// the run's error code, read here for failed latest rounds only.
test('hires go out with why their latest round failed, read from the run within the workspace', async () => {
  const RUN = '55555555-5555-4555-8555-555555555555';
  const OTHER = '66666666-6666-4666-8666-666666666666';
  const queries = [];
  const runs = (rows) => (table) => {
    const query = {table, filters: []};
    queries.push(query);
    const builder = {
      select: (columns) => { query.columns = columns; return builder; },
      eq: (column, value) => { query.filters.push(['eq', column, value]); return builder; },
      in: async (column, values) => { query.filters.push(['in', column, values]); return {data: rows, error: null}; },
    };
    return builder;
  };
  const failed = {hire_id: HIRE, status: 'paused', status_reason: 'rounds_failing', last_round: {round_number: 3, run_id: RUN, run_status: 'failed'}};
  const fine = {hire_id: 'h2', status: 'active', last_round: {round_number: 1, run_id: OTHER, run_status: 'completed'}};
  const from = runs([{id: RUN, error_code: 'provider_out_of_credit'}]);
  const listAdmin = {...fakeAdmin({jd_specialist_hire_list: () => ({data: {hires: [failed, fine], can_hire: true, continuous_capable: true}, error: null})}), from};
  const listed = await handleSpecialistHires({payload: {action: 'agent.hire.list'}, admin: listAdmin, actorId: ACTOR, profile: profile(), json, enabled: true});
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.hiring.hires[0].last_round, {...failed.last_round, error_code: 'provider_out_of_credit'});
  assert.equal(listed.body.hiring.hires[1], fine, 'a hire whose round did not fail goes out untouched');
  assert.equal(listed.body.hiring.continuous_available, true, 'everything else passes through');
  assert.deepEqual(queries, [{table: 'jd_automation_runs', columns: 'id,error_code:result_json->>error_code,detail:result_json->>message', filters: [['eq', 'school_id', 'school'], ['in', 'id', [RUN]]]}],
    'one read, of failed rounds only, scoped to the workspace');

  // Resuming answers with the same detail, so the card doesn't flicker back.
  const resumeAdmin = {...fakeAdmin({jd_specialist_hire_set_status: () => ({data: {...failed, status: 'active', next_run_at: new Date(Date.now() + 3600000).toISOString()}, error: null})}), from};
  const resumed = await handleSpecialistHires({payload: {action: 'agent.hire.resume', confirm: true, requestId: REQUEST, hireId: HIRE}, admin: resumeAdmin, actorId: ACTOR, profile: profile(), json, enabled: true});
  assert.deepEqual([resumed.status, resumed.body.hire.status, resumed.body.hire.last_round.error_code], [200, 'active', 'provider_out_of_credit']);

  // Rounds that failed before the code existed (10 December 2026) were saved as
  // provider_request_rejected, with the provider's HTTP 402 in their message.
  const before = (detail) => withRoundErrors({from: runs([{id: RUN, error_code: 'provider_request_rejected', detail}])}, 'school', [failed]);
  assert.equal((await before('Model provider returned HTTP 402 after 1 attempt(s): {"error":{"message":"This request\'s maximum cost exceeds your available credits."}}'))[0].last_round.error_code,
    'provider_out_of_credit');
  assert.equal((await before('Model provider returned HTTP 400 after 1 attempt(s): malformed request'))[0].last_round.error_code, 'provider_request_rejected', 'other refusals keep their code');
  assert.equal((await before(null))[0].last_round.error_code, 'provider_request_rejected');

  // Best effort: a failed or odd lookup leaves the hires as the database sent them.
  assert.deepEqual(await withRoundErrors({from: () => ({select: () => ({eq: () => ({in: async () => ({data: null, error: {message: 'boom'}})})})})}, 'school', [failed]), [failed]);
  assert.deepEqual(await withRoundErrors({from: () => { throw new Error('offline'); }}, 'school', [failed]), [failed]);
  assert.deepEqual(await withRoundErrors({from: runs([{id: RUN, error_code: "'; drop table x; --"}])}, 'school', [failed]), [failed], 'only plain codes are passed on');
  queries.length = 0;
  assert.deepEqual(await withRoundErrors({from: runs([])}, 'school', [fine, {hire_id: 'h3', last_round: null}, {hire_id: 'h4', last_round: {run_id: 'not-a-uuid', run_status: 'failed'}}]),
    [fine, {hire_id: 'h3', last_round: null}, {hire_id: 'h4', last_round: {run_id: 'not-a-uuid', run_status: 'failed'}}]);
  assert.equal(queries.length, 0, 'nothing is read when no latest round failed');
  assert.deepEqual(await withRoundErrors({}, 'school', [failed]), [failed], 'an admin client without table reads changes nothing');
});

test('database outcomes read as plain language, never as SQL', () => {
  const cases = [
    [{code: '42501', message: 'Subscription is not eligible for specialist work'}, 402, /active subscription/],
    [{code: '42501', message: 'Workspace administrator required to approve specialist time'}, 403, /owner or admin/],
    [{code: '22023', message: 'Invalid specialist hire'}, 400, /20 to 2,000 characters/],
    [{code: '22023', message: 'This hire has reached its end date'}, 400, /end date/],
    [{code: '22023', message: 'The work plan is full'}, 400, /plan is full \(24 parts\)/],
    [{code: '22023', message: 'Invalid work plan'}, 400, /up to 10 parts at a time/],
    [{code: '40001', message: 'Only a continuous hire can take more work'}, 409, /^Only a continuous hire can take more work\.$/],
    [{code: '40001', message: 'This hire has already ended'}, 409, /^This hire has already ended\.$/],
    [{code: '40001', message: 'Specialist rate changed; review the new quote'}, 409, /rate changed/],
    [{code: '40001', message: 'Only a paused hire can be resumed'}, 409, /^Only a paused hire can be resumed\.$/],
    [{code: '40001', message: 'Request conflict'}, 409, /changed since you last looked/],
    [{code: 'JD402', message: 'Not enough work credits'}, 402, /1 credit/],
    [{code: 'JD429', message: 'Work credit rate limit: hour'}, 429, /2 an hour and 4 a day/],
    [{code: 'JD402', message: 'Not enough specialist credit for this hire'}, 402, /work credit/],
    [{code: '54000', message: 'Round time exceeds the workspace agent-time ceiling'}, 402, /agent-time limit/],
    [{code: 'P0002', message: 'Hire not found'}, 404, /isn't available/],
    [{code: '42883', message: 'function public.jd_specialist_hire_list(uuid) does not exist'}, 503, /database update/],
    [{code: 'receipt'}, 502, /couldn't confirm/],
    [{code: 'XX000', message: 'boom'}, 503, /unavailable right now/],
  ];
  for (const [error, status, pattern] of cases) {
    const response = hireErrorResponse(error);
    assert.equal(response.status, status, JSON.stringify(error));
    assert.match(response.error, pattern);
    assert.doesNotMatch(response.error, /SQLSTATE|errcode|function public|discovery/i);
  }
});

test('jd-automation routes agent.hire.* to the handler with the skills release flag and a worker wake-up', () => {
  const automation = readFileSync('supabase/functions/jd-automation/index.ts', 'utf8');
  assert.match(automation, /import \{ handleSpecialistHires \} from "\.\.\/_shared\/jd-specialist-hires\.mjs";/);
  assert.match(automation, /payload\.action\.startsWith\("agent\.hire\."\)/);
  assert.match(automation, /handleSpecialistHires\(\{payload,admin,actorId:authData\.user\.id,profile,json,enabled:Deno\.env\.get\("JD_SKILLS_ENABLED"\)==="true",wakeWorker\}\)/);
  assert.match(automation, /x-jd-worker-secret":workerSecret/);
});

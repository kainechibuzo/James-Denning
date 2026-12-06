// Edge handler for standing specialist hires: request validation, authority,
// the first round starting at once (and waking the worker), and database
// outcomes translated into plain language. The database rules themselves are
// rehearsed in scripts/test-specialist-hires-database.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleSpecialistHires, hireCreateArguments, hireErrorResponse, HIRE_CADENCES} from '../supabase/functions/_shared/jd-specialist-hires.mjs';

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
  assert.deepEqual(HIRE_CADENCES, ['once', 'hourly', 'every_6_hours', 'daily', 'weekly']);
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

test('database outcomes read as plain language, never as SQL', () => {
  const cases = [
    [{code: '42501', message: 'Subscription is not eligible for specialist work'}, 402, /active subscription/],
    [{code: '42501', message: 'Workspace administrator required to approve specialist time'}, 403, /owner or admin/],
    [{code: '22023', message: 'Invalid specialist hire'}, 400, /20 to 2,000 characters/],
    [{code: '22023', message: 'This hire has reached its end date'}, 400, /end date/],
    [{code: '40001', message: 'Specialist rate changed; review the new quote'}, 409, /rate changed/],
    [{code: '40001', message: 'Only a paused hire can be resumed'}, 409, /^Only a paused hire can be resumed\.$/],
    [{code: '40001', message: 'Request conflict'}, 409, /changed since you last looked/],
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

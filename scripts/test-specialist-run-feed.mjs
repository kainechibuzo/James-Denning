// Every specialist and team run on the Specialists page: how the server's
// list is checked, named and described. Dates are built in local time, so the
// suite reads the same in any time zone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RUN_FILTERS, RUNS_COLLAPSED, filterRuns, formatElapsed, formatPast, hasReport, isActiveRun, isTeamRun, normaliseRuns, runCounts,
  runMembers, runMeta, runSource, runStatus, runTitle, runsSummary,
} from '../src/specialists/run-feed.mjs';

const now = new Date(2026, 11, 7, 23, 30, 0);
const at = (...parts) => new Date(...parts).toISOString();
const raw = (over = {}) => ({
  id: 'p:1', kind: 'specialist', status: 'finished', specialist_role: 'software_engineer', task: 'Turn our attendance app idea into screens',
  created_at: at(2026, 11, 7, 23, 19), started_at: at(2026, 11, 7, 23, 19), completed_at: at(2026, 11, 7, 23, 20), allocated_seconds: 900,
  used_seconds: 3, billable: true, conversation_id: 'conv-1', business_id: 'biz-1', business_name: 'Nexus Technologies Nigeria', ...over,
});
const one = (over) => normaliseRuns([raw(over)])[0];

test('the list is checked: no list means the database update is pending, and malformed runs are dropped', () => {
  assert.equal(normaliseRuns(undefined), null, 'before the database update the server sends no list');
  assert.equal(normaliseRuns({}), null);
  assert.deepEqual(normaliseRuns([]), []);
  const runs = normaliseRuns([
    raw(), raw(), // a duplicate is listed once
    raw({ id: 'p:2', kind: 'mystery' }),
    raw({ id: 'p:3', created_at: 'yesterday' }),
    raw({ id: '' }), null, 'run', [raw({ id: 'p:4' })],
    raw({ id: 'p:5', status: 'exploded', used_seconds: -4, round_number: 1.5, members: 'no' }),
  ]);
  assert.deepEqual(runs.map((run) => run.id), ['p:1', 'p:5']);
  const odd = runs[1];
  assert.equal(odd.status, 'unknown', 'an unfamiliar status is never read as success');
  assert.deepEqual(runStatus(odd), { tone: 'ended', label: 'Status unavailable', detail: '' });
  assert.deepEqual([odd.usedSeconds, odd.roundNumber, odd.members], [null, null, []]);
  assert.equal(normaliseRuns(Array.from({ length: 150 }, (_, i) => raw({ id: `p:${i}` }))).length, 100);
  const first = runs[0];
  assert.deepEqual([first.kind, first.specialistRole, first.usedSeconds, first.billable, first.conversationId, first.businessName],
    ['specialist', 'software_engineer', 3, true, 'conv-1', 'Nexus Technologies Nigeria']);
});

test('each kind of run is named for what it is', () => {
  const chat = one();
  assert.deepEqual([runTitle(chat), runSource(chat)], ['Frontend Developer Agent', 'Approved in a chat']);
  const legacy = one({ id: 's:1', billable: false, specialist_role: null });
  assert.deepEqual([runTitle(legacy), runSource(legacy)], ['Specialist', 'From a chat'], 'an older run with no recorded role still reads plainly');
  const round = one({ kind: 'hire_round', hire_id: 'hire-1', round_number: 3, specialist_role: 'research_analyst' });
  assert.deepEqual([runTitle(round), runSource(round), isTeamRun(round)], ['Market Research Analyst', 'Hired · round 3', false]);
  const plan = one({ id: 't:1', kind: 'team_plan', specialist_role: null, team_name: 'Market Research & Strategy Team', team_size: 2, billable: false });
  assert.deepEqual([runTitle(plan), runSource(plan), isTeamRun(plan)], ['Market Research & Strategy Team', 'Team plan by JD · 2 specialists', true]);
  const lead = one({ kind: 'team', team_name: 'Full Product Launch Team' });
  assert.deepEqual([runTitle(lead), runSource(lead)], ['Full Product Launch Team', 'Team run · led by Frontend Developer Agent']);
  const squad = one({ id: 'w:1', kind: 'team', specialist_role: null, team_name: null, team_size: 2, billable: false,
    members: [{ name: 'Market Research Analyst', status: 'report_returned' }, { name: 'Finance & Forecast Analyst', status: 'failed' }, { status: 'x' }] });
  assert.deepEqual([runTitle(squad), runSource(squad)], ['Specialist team', 'Team run · 2 specialists']);
  assert.equal(runMembers(squad), 'Market Research Analyst: report back · Finance & Forecast Analyst: no report');
  assert.equal(runMembers(chat), '');
});

test('every status reads plainly, and a run that did not finish says why', () => {
  const read = (over) => runStatus(one(over));
  assert.deepEqual(read({ status: 'queued' }), { tone: 'waiting', label: 'Starting', detail: '' });
  assert.deepEqual(read({ status: 'running' }), { tone: 'working', label: 'Working now', detail: '' });
  assert.deepEqual(read({ status: 'finishing' }), { tone: 'working', label: 'Finishing up', detail: '' });
  assert.deepEqual(read({ status: 'finished' }), { tone: 'done', label: 'Finished', detail: '' });
  assert.deepEqual(read({ status: 'failed', outcome: 'run_ended_before_start', used_seconds: 0 }),
    { tone: 'attention', label: "Didn't finish", detail: 'It stopped before the specialist started, so no time was used.' });
  assert.equal(read({ status: 'failed', outcome: 'unknown_worker_terminated', used_seconds: 0 }).detail, 'It was interrupted before its result was saved. No time was used.');
  assert.equal(read({ status: 'failed', outcome: 'not_approved' }).detail, "It didn't start because it had no approval.");
  assert.equal(read({ status: 'failed', outcome: 'provider_out_of_credit' }).detail, "JD's AI credit had run out, so nothing was done.");
  assert.equal(read({ status: 'failed', outcome: 'step_failed' }).detail, 'Open its chat for details.', 'an unexplained failure points to its chat');
  assert.deepEqual(read({ status: 'time_limit', outcome: 'timed_out' }), { tone: 'partial', label: 'Stopped at its time limit', detail: 'It used all its time. Anything it finished is in its chat.' });
  assert.deepEqual(read({ status: 'partial', outcome: 'some_members_failed' }), { tone: 'partial', label: 'Partly finished', detail: "Some specialists didn't return a report." });
  assert.equal(read({ status: 'cancelled' }).label, 'Cancelled');
  assert.ok(['queued', 'running', 'finishing'].every((status) => isActiveRun(one({ status }))));
  assert.ok(['finished', 'failed', 'time_limit', 'partial', 'cancelled'].every((status) => !isActiveRun(one({ status }))));
});

test('when it ran and how long it took', () => {
  assert.equal(formatPast(at(2026, 11, 7, 23, 19), now), 'today at 23:19');
  assert.equal(formatPast(at(2026, 11, 6, 8, 5), now), 'yesterday at 08:05');
  assert.equal(formatPast(at(2026, 11, 2, 6, 15), now), 'Wed 2 Dec at 06:15');
  assert.equal(formatPast(at(2025, 11, 4, 9, 0), now), '4 Dec 2025');
  assert.equal(formatPast('not a date', now), '');
  assert.deepEqual([3, 59, 60, 94, 599, 600, 720, 3600, 3900, 7200].map(formatElapsed),
    ['3 s', '59 s', '1 min', '1 min 34 s', '9 min 59 s', '10 min', '12 min', '1 h', '1 h 5 min', '2 h']);
  assert.equal(formatElapsed(-5), '0 s');
});

test('the line under each run: when, time used, and the business', () => {
  assert.equal(runMeta(one(), now), 'Today at 23:19 · 3 s of specialist time · Nexus Technologies Nigeria');
  assert.equal(runMeta(one({ status: 'failed', used_seconds: 0, business_name: null }), now), 'Today at 23:19 · no specialist time used');
  assert.equal(runMeta(one({ kind: 'team_plan', billable: false, used_seconds: 94, business_name: null, created_at: at(2026, 11, 6, 6, 33) }), now),
    'Yesterday at 06:33 · took 1 min 34 s', 'a team plan is JD time, not specialist time');
  assert.equal(runMeta(one({ status: 'running', used_seconds: null, started_at: at(2026, 11, 7, 23, 25) }), now),
    'Started today at 23:25 · Nexus Technologies Nigeria', 'time used is shown once the run is settled');
  assert.equal(runMeta(one({ billable: false, used_seconds: 0, business_name: null }), now), 'Today at 23:19');
});

test('filters, counts and the summary', () => {
  const runs = normaliseRuns([
    raw({ id: 'a', status: 'running' }), raw({ id: 'b', kind: 'hire_round', round_number: 1 }),
    raw({ id: 'c', kind: 'team_plan', team_name: 'Launch' }), raw({ id: 'd', kind: 'team', team_name: 'Launch' }),
  ]);
  assert.deepEqual(runCounts(runs), { all: 4, specialists: 2, teams: 2, active: 1 });
  assert.deepEqual(filterRuns(runs, 'teams').map((run) => run.id), ['c', 'd']);
  assert.deepEqual(filterRuns(runs, 'specialists').map((run) => run.id), ['a', 'b']);
  assert.equal(filterRuns(runs, 'all').length, 4);
  assert.deepEqual(RUN_FILTERS.map((filter) => filter.label), ['All', 'Specialists', 'Teams']);
  assert.equal(runsSummary(runs), '4 runs · 1 working now');
  assert.equal(runsSummary(runs, 1240), '1,240 runs · 1 working now', 'the summary counts every run, not just those loaded');
  assert.equal(runsSummary(normaliseRuns([raw()])), '1 run');
  assert.equal(RUNS_COLLAPSED, 5);
});

test('a run offers its report only when the server names a real job for it', () => {
  const job = '0B449203-46AE-4229-AEBA-101658DE960E';
  const run = one({ report_job_id: job });
  assert.equal(run.reportJobId, job.toLowerCase());
  assert.equal(hasReport(run), true);
  assert.equal(hasReport(one()), false, 'no job named, nothing to download (an older database, or no report)');
  for (const bad of ['', 'job-1', `${job}x`, 42, null, { id: job }, '../../etc/passwd']) {
    assert.equal(one({ report_job_id: bad }).reportJobId, null, `${JSON.stringify(bad)} is not a job`);
  }
  assert.equal(hasReport(null), false);
});

// Hire planner for the Specialists page: options, the most a schedule can
// use (the same arithmetic as jd_specialist_hire_create), the request payload
// and how each hire state reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIRE_ROSTER, CADENCE_OPTIONS, DEFAULTS, hireMaximum, roundOptions, dailyCapOptions, hireRequest, validateBrief,
  formatWhen, formatDuration, formatElapsed, formatNaira, scheduleSummary, limitsSummary, hireStatus, hireActions, isWorking, rosterEntry,
  hiringUnavailableNotice, ROUND_CAP_NOTE,
} from '../src/specialists/hire-plan.mjs';
import {describeControlPrompt} from '../src/chat/agent-recommendations.mjs';

test('the roster lists all eight specialists with what they add and an example brief', () => {
  assert.equal(HIRE_ROSTER.length, 8);
  for (const entry of HIRE_ROSTER) {
    assert.ok(entry.label && entry.shortCode && entry.summary, entry.id);
    assert.ok(entry.example.length >= 20 && entry.example.length <= 2000, `${entry.id} example is a valid brief`);
  }
  assert.equal(rosterEntry('software_engineer').label, 'Frontend Developer Agent');
  assert.equal(rosterEntry('research_analyst').summary, 'Market size, competitors, customer segments and pricing benchmarks');
  assert.deepEqual(CADENCE_OPTIONS.map((o) => o.id), ['once', 'hourly', 'every_6_hours', 'daily', 'weekly']);
  assert.deepEqual(DEFAULTS, {cadence: 'daily', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7});
});

test('the most a schedule can use matches the database arithmetic', () => {
  const now = new Date('2026-12-06T18:00:00Z'); // 19:00 in Lagos
  const hourly = hireMaximum({cadence: 'hourly', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, rateMinorPerHour: 150000, timezone: 'Africa/Lagos', now});
  assert.equal(hourly.dailyAmountMinor, 600000, '4 hours a day at ₦1,500/hour');
  assert.equal(hourly.rounds, 169);
  assert.equal(hourly.totalSeconds, 8 * 14400, 'eight local days (6 to 13 December) of daily caps');
  assert.equal(hourly.totalAmountMinor, 4800000);
  assert.equal(hourly.endsAt.toISOString(), '2026-12-13T18:00:00.000Z');
  const weekly = hireMaximum({cadence: 'weekly', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 3, rateMinorPerHour: 150000, timezone: 'Africa/Lagos', now});
  assert.deepEqual([weekly.rounds, weekly.totalSeconds, weekly.totalAmountMinor], [1, 1800, 75000], 'rounds bound the total when they are rarer than the cap');
  const once = hireMaximum({cadence: 'once', roundSeconds: 900, rateMinorPerHour: 150000, now});
  assert.deepEqual([once.totalSeconds, once.totalAmountMinor, once.endsAt], [900, 37500, null]);
  assert.equal(formatNaira(600000), '₦6,000');
});

test('round and cap choices respect the workspace limit and each other', () => {
  assert.deepEqual(roundOptions(3600), [900, 1800, 3600]);
  assert.deepEqual(roundOptions(86400), [900, 1800, 3600, 7200]);
  assert.deepEqual(roundOptions(600), [600], 'a tight workspace limit still offers one valid round');
  assert.deepEqual(dailyCapOptions(3600), [3600, 7200, 14400, 28800, 86400]);
  assert.deepEqual(dailyCapOptions(7200), [7200, 14400, 28800, 86400]);
});

test('the approval request carries the exact caps the customer saw', () => {
  const now = new Date('2026-12-06T18:00:00Z');
  const repeating = hireRequest({requestId: 'r', specialist: 'finance_analyst', brief: '  Update the forecast every week.  ', businessId: 'b',
    cadence: 'weekly', roundSeconds: 1800, dailyCapSeconds: 3600, durationDays: 30, rateMinorPerHour: 150000, timezone: 'Africa/Lagos', now});
  assert.deepEqual(repeating, {action: 'agent.hire.create', confirm: true, requestId: 'r', specialist: 'finance_analyst',
    brief: 'Update the forecast every week.', businessId: 'b', cadence: 'weekly', roundSeconds: 1800, dailyCapSeconds: 3600,
    endsAt: '2027-01-05T18:00:00.000Z', timezone: 'Africa/Lagos', rateMinorPerHour: 150000});
  const once = hireRequest({requestId: 'r', specialist: 'finance_analyst', brief: 'Update the forecast once please.', cadence: 'once',
    roundSeconds: 900, dailyCapSeconds: 3600, durationDays: 7, rateMinorPerHour: 150000, timezone: 'Africa/Lagos', now});
  assert.deepEqual([once.dailyCapSeconds, once.endsAt, 'businessId' in once], [null, null, false]);
  assert.match(validateBrief('too short'), /at least 20/);
  assert.match(validateBrief('x'.repeat(2001)), /under 2,000/);
  assert.equal(validateBrief('A brief that is long enough to act on.'), '');
});

test('times and durations read naturally', () => {
  const now = new Date(2026, 11, 6, 12, 0, 0);
  assert.equal(formatWhen(new Date(2026, 11, 6, 12, 12).toISOString(), now), 'in 12 min');
  assert.equal(formatWhen(new Date(2026, 11, 6, 15, 0).toISOString(), now), 'at 15:00');
  assert.equal(formatWhen(new Date(2026, 11, 7, 0, 0).toISOString(), now), 'tomorrow at 00:00');
  assert.equal(formatWhen(new Date(2026, 11, 13, 9, 0).toISOString(), now), 'on Sun 13 Dec');
  assert.equal(formatWhen(new Date(2026, 11, 6, 11, 0).toISOString(), now), 'in a moment');
  assert.deepEqual([formatDuration(45), formatDuration(180), formatDuration(3600), formatDuration(14400), formatDuration(5400)],
    ['under 1 min', '3 min', '1 hour', '4 hours', '1.5 hours']);
});

const hire = (over = {}) => ({hire_id: 'h', status: 'active', cadence: 'daily', round_seconds: 1800, daily_cap_seconds: 14400,
  ends_at: new Date(2026, 11, 13, 19, 0).toISOString(), next_run_at: new Date(2026, 11, 7, 19, 0).toISOString(), used_today_seconds: 180,
  last_round: {round_number: 2, run_status: 'completed'}, ...over});

test('each hire state reads plainly, with what happens next', () => {
  const now = new Date(2026, 11, 6, 20, 0, 0);
  assert.deepEqual(hireStatus(hire({last_round: {round_number: 3, run_status: 'running'}}), now), {tone: 'working', label: 'Working now', detail: 'Round 3'});
  assert.equal(hireStatus(hire({status: 'paused', status_reason: 'paused_by_user', last_round: {round_number: 3, run_status: 'running'}}), now).label, 'Pausing after this round', 'a pause never pretends the running round stopped');
  assert.equal(hireStatus(hire({status: 'stopped', last_round: {round_number: 3, run_status: 'queued'}}), now).label, 'Stopping after this round');
  assert.equal(hireStatus(hire(), now).label, 'Next round tomorrow at 19:00');
  assert.deepEqual(hireStatus(hire({waiting_reason: 'daily_cap_reached', next_run_at: new Date(2026, 11, 7, 0, 0).toISOString()}), now),
    {tone: 'waiting', label: 'Daily cap reached', detail: 'Resumes tomorrow at 00:00'});
  assert.equal(hireStatus(hire({waiting_reason: 'capacity_busy'}), now).label, 'Waiting for agent time');
  assert.equal(hireStatus(hire({last_round: null}), now).label, 'Starting');
  assert.equal(hireStatus(hire({last_round: {round_number: 2, run_status: 'failed'}}), now).tone, 'attention');
  assert.deepEqual(hireStatus(hire({status: 'paused', status_reason: 'paused_by_user'}), now), {tone: 'paused', label: 'Paused', detail: ''});
  assert.equal(hireStatus(hire({status: 'paused', status_reason: 'rounds_failing'}), now).label, 'Paused: the last 3 rounds failed');
  assert.equal(hireStatus(hire({status: 'paused', status_reason: 'approver_unavailable'}), now).label, 'Paused: needs an owner or admin to resume it');
  assert.equal(hireStatus(hire({status: 'finished', status_reason: 'single_round', cadence: 'once'}), now).label, 'Done');
  assert.equal(hireStatus(hire({status: 'finished', status_reason: 'ended'}), now).label, 'Finished: reached its end date');
  assert.equal(hireStatus(hire({status: 'stopped'}), now).label, 'Stopped');
  assert.equal(scheduleSummary(hire()), 'Every day · until Sun 13 Dec');
  assert.equal(scheduleSummary(hire({cadence: 'once', round_seconds: 900})), 'One round');
  assert.deepEqual([hireActions(hire()), hireActions(hire({status: 'paused'})), hireActions(hire({status: 'stopped'}))], [['pause', 'stop'], ['resume', 'stop'], []]);
  assert.equal(isWorking(hire({last_round: {run_status: 'queued'}})), true);
});

// 8 December 2026: the card read "up to 15 min a round" beside a round that
// worked for 3 seconds. A round's work stops after about 75 seconds whatever
// its cap, so the card shows the caps as caps and each round's actual time.
test('a hire card shows its caps as caps and the time rounds actually used', () => {
  const now = new Date(2026, 11, 8, 1, 6, 0);
  const live = hire({cadence: 'every_6_hours', round_seconds: 900, used_today_seconds: 0, next_run_at: new Date(2026, 11, 8, 5, 19).toISOString(),
    last_round: {round_number: 1, run_status: 'completed', proposal_status: 'completed', actual_seconds: 3, allocated_seconds: 900}});
  assert.deepEqual(hireStatus(live, now), {tone: 'scheduled', label: 'Next round at 05:19', detail: 'Round 1 · 3 s of specialist time'});
  assert.equal(scheduleSummary(live), 'Every 6 hours · until Sun 13 Dec');
  assert.equal(limitsSummary(live), 'Used today: none yet · caps: 15 min a round, 4 hours a day');
  assert.equal(limitsSummary(hire({used_today_seconds: 52})), 'Used today: 52 s · caps: 30 min a round, 4 hours a day');
  assert.equal(limitsSummary(hire({used_today_seconds: 94})), 'Used today: 1 min 34 s · caps: 30 min a round, 4 hours a day');
  assert.equal(limitsSummary(hire({used_today_seconds: 5400})), 'Used today: 1.5 hours · caps: 30 min a round, 4 hours a day');
  assert.equal(limitsSummary(hire({cadence: 'once', round_seconds: 900})), 'Cap: 15 min');
  // A round in flight holds its whole cap, which is not time used: today's use waits for it to settle.
  const working = hire({used_today_seconds: 1852, last_round: {round_number: 3, run_status: 'running', proposal_status: 'running', actual_seconds: 0}});
  assert.equal(limitsSummary(working), 'Caps: 30 min a round, 4 hours a day');
  assert.equal(hireStatus(working, now).detail, 'Round 3');
  // A round that ended without starting the specialist shows no time.
  assert.equal(hireStatus(hire({last_round: {round_number: 2, run_status: 'failed', proposal_status: 'linked', actual_seconds: 0}}), now).detail, 'The last round failed. Open its chat for details.');
  assert.equal(hireStatus(hire({status: 'stopped', last_round: {round_number: 4, run_status: 'completed', proposal_status: 'timed_out', actual_seconds: 75}}), now).detail, 'Round 4 · 1 min 15 s of specialist time');
  for (const text of [scheduleSummary(live), limitsSummary(live), hireStatus(live, now).detail]) assert.doesNotMatch(text, /up to/, text);
  assert.equal(ROUND_CAP_NOTE, "The most one round may use, not how long it works: a round's work stops after about 75 seconds, and only the time it uses counts.");
  assert.deepEqual([formatElapsed(3), formatElapsed(94), formatElapsed(900), formatElapsed(3900)], ['3 s', '1 min 34 s', '15 min', '1 h 5 min']);
});

test('a scheduled round shows its round number in the chat chip', () => {
  const chip = describeControlPrompt('[JD APPROVED SPECIALIST RUN] Execute the exact approved task below. Do not reinterpret it, add another approval request, or ask the user to repeat it.\n\nSpecialist: research_analyst\nApproved allocation: 30 minutes\nStanding assignment: round 3\n\nApproved task:\nStanding assignment, round 3. Brief: Track competitor pricing.');
  assert.equal(chip.label, 'Approved: Market Research Analyst · round 3 · 30 min cap');
  assert.equal(chip.round, 3);
  const manual = describeControlPrompt('[JD APPROVED SPECIALIST RUN] Execute.\n\nSpecialist: software_engineer\nApproved allocation: 30 minutes\n\nApproved task:\nPlan the build.');
  assert.equal(manual.label, 'Approved: Frontend Developer Agent · 30 min cap', 'one-off chat hires read the same way');
});

test('the unavailable notice names the half of the release that is missing', () => {
  // The server's own sentences (supabase/functions/_shared/jd-specialist-hires.mjs).
  const database = hiringUnavailableNotice("Specialist hiring needs a database update that hasn't been applied yet. Nothing was changed.");
  assert.match(database, /waiting for its database update/);
  assert.doesNotMatch(database, /server update/);
  assert.match(hiringUnavailableNotice("Specialist hiring isn't switched on for this workspace yet."), /isn't switched on for this workspace yet/);
  assert.match(hiringUnavailableNotice('Unsupported action'), /needs the latest server update/);
  assert.equal(hiringUnavailableNotice('Hiring is paused for maintenance'), 'Hiring is paused for maintenance. You can still ask for a specialist in any chat.');
  assert.equal(hiringUnavailableNotice(''), "Hiring specialists directly isn't available right now. You can still ask for a specialist in any chat.");
  for (const notice of [database, hiringUnavailableNotice('Unsupported action')]) assert.match(notice, /You can still ask for a specialist in any chat\.$/);
});

// Hire planner for the Specialists page: options, the most a schedule can
// use (the same arithmetic as jd_specialist_hire_create), the request payload
// and how each hire state reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIRE_ROSTER, CADENCE_OPTIONS, DEFAULTS, hireMaximum, roundOptions, dailyCapOptions, hireRequest, validateBrief,
  formatWhen, formatDuration, formatElapsed, formatNaira, scheduleSummary, limitsSummary, hireStatus, hireActions, hireRecoveryAction, isWorking, rosterEntry,
  hiringUnavailableNotice, ROUND_CAP_NOTE, cadenceOptions, defaultCadence, planParts, planPreview, planState, planSummary,
  addWorkRequest, validateWork, CONTINUOUS_NOTE, continuousPlanFor, planReports, reportCount, reportsPerDay,
  DEFAULT_REPORTS_PER_DAY, dailyCapFor, reportsPerDayOptions, roundsPerDayFor, choosesReportsPerDay,
} from '../src/specialists/hire-plan.mjs';
import {describeControlPrompt} from '../src/chat/agent-recommendations.mjs';

test('the roster lists all nine specialists with what they add and an example brief', () => {
  assert.equal(HIRE_ROSTER.length, 9);
  for (const entry of HIRE_ROSTER) {
    assert.ok(entry.label && entry.shortCode && entry.summary, entry.id);
    assert.ok(entry.example.length >= 20 && entry.example.length <= 2000, `${entry.id} example is a valid brief`);
  }
  assert.equal(rosterEntry('software_engineer').label, 'Frontend Developer Agent');
  assert.equal(rosterEntry('research_analyst').summary, 'Market size, competitors, customer segments and pricing benchmarks');
  assert.equal(rosterEntry('outreach_specialist').label, 'Outreach & Distribution Agent');
  assert.equal(rosterEntry('outreach_specialist').summary, 'A prospect list from live search, an email sequence and ready-to-post messages');
  assert.deepEqual(CADENCE_OPTIONS.map((o) => o.id), ['once', 'continuous', 'hourly', 'every_6_hours', 'daily', 'weekly']);
  assert.deepEqual(DEFAULTS, {cadence: 'daily', roundSeconds: 300, dailyCapSeconds: 2400, durationDays: 7});
});

// 12 December 2026: specialist work is priced per report (₦500 a report,
// round or plan part), paid from prepaid credit, replacing ₦1,500 an hour.
test('the most a schedule can cost matches the database arithmetic, per report', () => {
  const now = new Date('2026-12-06T18:00:00Z'); // 19:00 in Lagos
  const hourly = hireMaximum({cadence: 'hourly', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, timezone: 'Africa/Lagos', now});
  assert.equal(hourly.reportsPerDay, 8, 'a 4-hour daily cap of 30-minute rounds is up to 8 reports a day');
  assert.equal(hourly.dailyAmountMinor, 400000, '8 reports a day at ₦500');
  assert.equal(hourly.rounds, 169);
  assert.equal(hourly.totalReports, 64, 'eight local days (6 to 13 December) of 8 reports');
  assert.equal(hourly.totalAmountMinor, 3200000);
  assert.equal(hourly.endsAt.toISOString(), '2026-12-13T18:00:00.000Z');
  const weekly = hireMaximum({cadence: 'weekly', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 3, timezone: 'Africa/Lagos', now});
  assert.deepEqual([weekly.rounds, weekly.totalReports, weekly.totalAmountMinor], [1, 1, 50000], 'rounds bound the total when they are rarer than the cap');
  const once = hireMaximum({cadence: 'once', roundSeconds: 900, now});
  assert.deepEqual([once.totalReports, once.totalAmountMinor, once.endsAt], [1, 50000, null]);
  // A continuous hire costs its plan: a report per part plus the final review.
  const launch = hireMaximum({cadence: 'continuous', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, planPartCount: 4, timezone: 'Africa/Lagos', now});
  assert.deepEqual([launch.totalReports, launch.totalAmountMinor, launch.reportsPerDay], [5, 250000, 8], 'four parts and a review: ₦2,500');
  assert.equal(hireMaximum({cadence: 'continuous', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, planPartCount: 1, now}).totalReports, 1, 'one part needs no review');
  assert.deepEqual([planReports(0), planReports(1), planReports(2), planReports(10)], [0, 1, 3, 11]);
  assert.equal(hireMaximum({cadence: 'hourly', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, priceMinor: 100000, now}).dailyAmountMinor, 800000, "the server's price wins");
  // A day holds no more reports than the schedule has rounds; the total is the database's.
  const daily = hireMaximum({cadence: 'daily', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, timezone: 'Africa/Lagos', now});
  assert.deepEqual([daily.reportsPerDay, daily.dailyAmountMinor, daily.totalReports, daily.totalAmountMinor], [1, 50000, 8, 400000]);
  const sixHourly = hireMaximum({cadence: 'every_6_hours', roundSeconds: 1800, dailyCapSeconds: 14400, durationDays: 7, timezone: 'Africa/Lagos', now});
  assert.deepEqual([sixHourly.reportsPerDay, sixHourly.totalReports], [4, 29]);
  assert.deepEqual([roundsPerDayFor('hourly'), roundsPerDayFor('daily'), choosesReportsPerDay('weekly'), choosesReportsPerDay('continuous')], [24, 1, false, true]);
  assert.equal(formatNaira(400000), '₦4,000');
});

test('round and cap choices respect the workspace limit and each other', () => {
  assert.deepEqual(roundOptions(3600), [300]);
  assert.deepEqual(roundOptions(86400), [300]);
  assert.deepEqual(roundOptions(200), [300], 'a tight workspace limit still has one stored round length');
  // Daily caps are up to 1, 2, 4, 8 or 16 reports a day: that many rounds' time, at most a day.
  assert.deepEqual(dailyCapOptions(3600), [3600, 7200, 14400, 28800, 57600]);
  assert.deepEqual(dailyCapOptions(7200), [7200, 14400, 28800, 57600]);
  assert.deepEqual(dailyCapOptions(1800), [1800, 3600, 7200, 14400, 28800]);
  assert.deepEqual(dailyCapOptions(300), [300, 600, 1200, 2400, 4800]);
  // The choice is kept as reports a day, so a shorter round never allows more reports.
  assert.equal(reportsPerDay(DEFAULTS.roundSeconds, DEFAULTS.dailyCapSeconds), DEFAULT_REPORTS_PER_DAY);
  assert.deepEqual([600, 900, 1800, 3600, 7200].map((round) => dailyCapFor(round, 8)), [4800, 7200, 14400, 28800, 57600], 'up to 8 reports a day at any round');
  assert.deepEqual([dailyCapFor(7200, 16), dailyCapFor(1800, 3), dailyCapFor(1800, 0)], [57600, 3600, 1800], 'the nearest count on offer at or under the choice');
  assert.deepEqual([reportsPerDayOptions(7200), reportsPerDayOptions(0)], [[1, 2, 4, 8], []]);
  assert.deepEqual([reportsPerDay(1800, 14400), reportsPerDay(900, 14400), reportsPerDay(1800, 1000), reportsPerDay(7200, 14400)], [8, 16, 1, 2]);
  assert.deepEqual([reportCount(1), reportCount(8)], ['1 report', '8 reports']);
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
  assert.equal(hireStatus(hire({waiting_reason: 'credit_approval_required'}), now).label, 'New approval needed');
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
  // Caps read as reports a day; a receipt from before per-report pricing still shows time used.
  // A schedule makes no more reports a day than it has rounds: every 6 hours is up to 4.
  assert.equal(limitsSummary(live), 'Used today: none yet · caps: up to 4 reports a day, one report a round');
  assert.equal(limitsSummary(hire({used_today_seconds: 52})), 'Used today: 52 s · caps: 1 report a day, one report a round');
  assert.equal(limitsSummary(hire({used_today_seconds: 94})), 'Used today: 1 min 34 s · caps: 1 report a day, one report a round');
  assert.equal(limitsSummary(hire({used_today_seconds: 5400})), 'Used today: 1.5 hours · caps: 1 report a day, one report a round');
  assert.equal(limitsSummary(hire({cadence: 'weekly'})), 'Used today: 3 min · caps: 1 report a week, one report a round');
  assert.equal(limitsSummary(hire({cadence: 'hourly', reports_today: 2, max_reports_per_day: 8})), 'Today: 2 reports · caps: up to 8 reports a day, one report a round');
  assert.equal(limitsSummary(hire({cadence: 'hourly', reports_today: 0, max_reports_per_day: 4})), 'Today: no reports yet · caps: up to 4 reports a day, one report a round');
  assert.equal(limitsSummary(hire({cadence: 'once', round_seconds: 900})), 'One report · about 75 seconds of work');
  // A round in flight holds its whole cap, which is not time used: today's use waits for it to settle.
  const working = hire({used_today_seconds: 1852, last_round: {round_number: 3, run_status: 'running', proposal_status: 'running', actual_seconds: 0}});
  assert.equal(limitsSummary(working), 'Caps: 1 report a day, one report a round');
  assert.equal(hireStatus(working, now).detail, 'Round 3');
  // A round that ended without starting the specialist shows no time.
  assert.equal(hireStatus(hire({last_round: {round_number: 2, run_status: 'failed', proposal_status: 'linked', actual_seconds: 0}}), now).detail, 'The last round failed. Open its chat for details.');
  assert.equal(hireStatus(hire({status: 'stopped', last_round: {round_number: 4, run_status: 'completed', proposal_status: 'timed_out', actual_seconds: 75}}), now).detail, 'Round 4 · 1 min 15 s of specialist time');
  // A cap on time never reads as working time ("up to 15 min"); reports a day are a count.
  for (const text of [scheduleSummary(live), limitsSummary(live), hireStatus(live, now).detail]) assert.doesNotMatch(text, /up to \d+ (s|min|hour)/, text);
  assert.equal(ROUND_CAP_NOTE, 'Each round is one report, about 75 seconds of work. Deeper work takes more rounds.');
  assert.deepEqual([formatElapsed(3), formatElapsed(94), formatElapsed(900), formatElapsed(3900)], ['3 s', '1 min 34 s', '15 min', '1 h 5 min']);
});

test('a scheduled round shows its round number in the chat chip', () => {
  const chip = describeControlPrompt('[JD APPROVED SPECIALIST RUN] Execute the exact approved task below. Do not reinterpret it, add another approval request, or ask the user to repeat it.\n\nSpecialist: research_analyst\nApproved allocation: 30 minutes\nStanding assignment: round 3\n\nApproved task:\nStanding assignment, round 3. Brief: Track competitor pricing.');
  assert.equal(chip.label, 'Approved: Market Research Analyst · round 3');
  assert.equal(chip.round, 3);
  const manual = describeControlPrompt('[JD APPROVED SPECIALIST RUN] Execute.\n\nSpecialist: software_engineer\nApproved allocation: 30 minutes\n\nApproved task:\nPlan the build.');
  assert.equal(manual.label, 'Approved: Frontend Developer Agent', 'one-off chat hires read the same way');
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

// 8 December 2026: "Why use rounds, can't we do 24/7 active work?" A hire can
// work continuously: one part of a plan per round, back to back, then standby.
test('continuous hires are offered, and chosen by default, only when the server and database take them', () => {
  assert.deepEqual(cadenceOptions(null).map((o) => o.id), ['once', 'hourly', 'every_6_hours', 'daily', 'weekly']);
  assert.deepEqual(cadenceOptions({continuous_capable: true}).map((o) => o.id), ['once', 'hourly', 'every_6_hours', 'daily', 'weekly'], 'the database alone is not enough');
  assert.deepEqual(cadenceOptions({continuous_available: true}).map((o) => o.id), ['once', 'continuous', 'hourly', 'every_6_hours', 'daily', 'weekly']);
  assert.deepEqual([defaultCadence({}), defaultCadence({continuous_available: true})], ['daily', 'continuous']);
  assert.equal(CADENCE_OPTIONS.find((o) => o.id === 'continuous').label, 'Continuously');
  assert.match(CONTINUOUS_NOTE, /one part per round, back to back/);
  assert.match(CONTINUOUS_NOTE, /waits on standby until you add more work/);
  // Its most is its plan, a report per part plus the review, as in the database.
  const now = new Date('2026-12-08T08:00:00Z');
  const most = hireMaximum({cadence: 'continuous', roundSeconds: 900, dailyCapSeconds: 14400, durationDays: 7, planPartCount: continuousPlanFor('Turn our attendance app idea into screens.', 'software_engineer').length, timezone: 'Africa/Lagos', now});
  assert.deepEqual([most.reportsPerDay, most.totalReports, most.totalAmountMinor], [16, 11, 550000], "the role's 10 standard parts and a review");
  const request = hireRequest({requestId: 'r', specialist: 'software_engineer', brief: 'Turn our attendance app idea into screens.', cadence: 'continuous',
    roundSeconds: 900, dailyCapSeconds: 14400, durationDays: 7, rateMinorPerHour: 150000, timezone: 'Africa/Lagos', now});
  assert.deepEqual([request.cadence, request.dailyCapSeconds, request.endsAt], ['continuous', 14400, '2026-12-15T08:00:00.000Z'], 'its caps and end date are approved like any schedule');
});

test('the hire form previews the plan: the role\'s standard parts unless the brief numbers its own', () => {
  assert.equal(planParts('software_engineer').length, 10);
  assert.deepEqual(planParts('nobody'), []);
  assert.equal(planPreview('software_engineer'), 'The plan: its 10 standard parts (Screens and routes, Key user flows, Component inventory, …), or number your own in the brief (1. …, 2. …).');
  assert.match(planPreview('research_analyst'), /^The plan: its 6 standard parts \(Market size, Customer segments, Competitors, …\)/);
  assert.equal(planPreview('nobody'), '');
});

const plan = ['Screens and routes', 'Key user flows', 'Component inventory'];
const continuous = (over = {}) => hire({cadence: 'continuous', round_seconds: 900, plan, progress: {parts_total: 3, parts_done: 0, reviewed_through: 0}, last_round: null, ...over});

test('a continuous hire reads as the part it is on, the review, or standby', () => {
  const now = new Date(2026, 11, 8, 9, 0, 0);
  assert.deepEqual(hireStatus(continuous(), now), {tone: 'scheduled', label: 'Starting', detail: 'Part 1 of 3 is about to start.'});
  const working = continuous({progress: {parts_total: 3, parts_done: 2, reviewed_through: 0},
    last_round: {round_number: 2, run_status: 'running', proposal_status: 'running', kind: 'part', part_number: 2, part_title: 'Key user flows'}});
  assert.deepEqual(hireStatus(working, now), {tone: 'working', label: 'Working on part 2 of 3', detail: 'Key user flows'});
  assert.equal(planSummary(working), 'Plan: 1 of 3 parts done', 'a part in progress is not done yet');
  assert.deepEqual(planState(working).items.map((item) => item.state), ['done', 'working', 'todo']);
  const between = continuous({progress: {parts_total: 3, parts_done: 2, reviewed_through: 0},
    last_round: {round_number: 2, run_status: 'completed', proposal_status: 'completed', actual_seconds: 41, kind: 'part', part_number: 2}});
  assert.deepEqual(hireStatus(between, now), {tone: 'scheduled', label: 'Next: part 3 of 3', detail: 'Part 2 of 3 · 41 s of specialist time'});
  assert.deepEqual(planState(between).items.map((item) => item.state), ['done', 'done', 'next']);
  const failed = continuous({progress: {parts_total: 3, parts_done: 1, reviewed_through: 0},
    last_round: {round_number: 3, run_status: 'failed', proposal_status: 'failed', kind: 'part', part_number: 2}});
  assert.deepEqual(hireStatus(failed, now), {tone: 'attention', label: 'Next: part 2 of 3', detail: 'The last part failed and will run again. Open its chat for details.'});
  const reviewing = continuous({progress: {parts_total: 3, parts_done: 3, reviewed_through: 3},
    last_round: {round_number: 4, run_status: 'queued', proposal_status: 'linked', kind: 'review', part_number: 3}});
  assert.deepEqual(hireStatus(reviewing, now), {tone: 'working', label: 'Pulling the parts together', detail: 'A review of all 3 parts'});
  const toReview = continuous({progress: {parts_total: 3, parts_done: 3, reviewed_through: 0},
    last_round: {round_number: 3, run_status: 'completed', proposal_status: 'completed', actual_seconds: 50, kind: 'part', part_number: 3}});
  assert.equal(hireStatus(toReview, now).label, 'Next: a review of the parts');
  assert.equal(planSummary(toReview), 'Plan: all 3 parts done');
  const standby = continuous({waiting_reason: 'standby', next_run_at: new Date(2026, 11, 15, 9, 0).toISOString(), progress: {parts_total: 3, parts_done: 3, reviewed_through: 3},
    last_round: {round_number: 4, run_status: 'completed', proposal_status: 'completed', actual_seconds: 55, kind: 'review', part_number: 3}});
  assert.deepEqual(hireStatus(standby, now), {tone: 'scheduled', label: 'Plan done · on standby', detail: 'All 3 parts are in its chat. Add work to start it again.'});
  assert.equal(planSummary(standby), 'Plan: all 3 parts done and pulled together');
  assert.equal(scheduleSummary(standby), 'Continuously · until Sun 13 Dec');
  assert.equal(limitsSummary(standby), 'Used today: 3 min · caps: up to 16 reports a day, one report a round');
  assert.equal(hireStatus(continuous({status: 'paused', status_reason: 'paused_by_user'}), now).label, 'Paused');
  assert.equal(planState(hire()), null, 'other hires have no plan');
  assert.equal(planSummary(hire()), '');
});

// 10 December 2026: two hires paused as "the last 3 rounds failed" when every
// round had hit OpenRouter's HTTP 402 (JD's AI credit had run out). The server
// now adds the failed run's error code, and the card says what happened.
test('a hire whose rounds hit JD running out of AI credit says so', () => {
  const now = new Date(2026, 11, 10, 9, 0, 0);
  const noCredit = {round_number: 3, run_status: 'failed', proposal_status: 'approved', kind: 'part', part_number: 1, error_code: 'provider_out_of_credit'};
  assert.deepEqual(hireStatus(continuous({status: 'paused', status_reason: 'rounds_failing', last_round: noCredit}), now),
    {tone: 'attention', label: "Paused: JD's AI credit ran out", detail: "Its rounds couldn't run because JD's AI credit had run out. Resume it to try again."});
  assert.deepEqual(hireStatus(continuous({last_round: noCredit}), now),
    {tone: 'attention', label: 'Next: part 1 of 3', detail: "The last part couldn't run because JD's AI credit had run out. It will run again."});
  assert.equal(hireStatus(hire({last_round: {round_number: 2, run_status: 'failed', error_code: 'provider_out_of_credit'}}), now).detail,
    "The last round couldn't run because JD's AI credit had run out.");
  // Any other failure keeps the general wording; a pause the owner chose stays
  // theirs; a code on a round that did not fail is ignored.
  assert.equal(hireStatus(hire({status: 'paused', status_reason: 'rounds_failing', last_round: {round_number: 3, run_status: 'failed', error_code: 'provider_request_rejected'}}), now).label,
    'Paused: the last 3 rounds failed');
  assert.equal(hireStatus(hire({status: 'paused', status_reason: 'paused_by_user', last_round: noCredit}), now).label, 'Paused');
  assert.equal(hireStatus(hire({last_round: {round_number: 2, run_status: 'completed', error_code: 'provider_out_of_credit'}}), now).detail, 'Round 2');
});

test('a continuous hire takes more work while running or paused, through an explicit request', () => {
  assert.deepEqual(hireActions(continuous()), ['add_work', 'pause', 'stop']);
  assert.deepEqual(hireActions(continuous({status: 'paused'})), ['add_work', 'resume', 'stop']);
  assert.deepEqual(hireActions(continuous({status: 'finished'})), []);
  assert.deepEqual(hireActions(hire()), ['pause', 'stop'], 'other hires do not');
  assert.deepEqual(addWorkRequest({requestId: 'r', hireId: 'h', work: '  Settings page  '}), {action: 'agent.hire.add_work', confirm: true, requestId: 'r', hireId: 'h', work: 'Settings page'});
  assert.match(validateWork(' '), /what the specialist should do next/);
  assert.match(validateWork('x'.repeat(2001)), /under 2,000 characters/);
  assert.equal(validateWork('Settings page'), '');
});

test('a continuous hire\'s chat chip says which part of the plan it works on', () => {
  const control = (lines) => `[JD APPROVED SPECIALIST RUN] Execute the exact approved task below.\n\nSpecialist: software_engineer\nApproved allocation: 15 minutes\n${lines}\n\nApproved task:\nContinuous work.`;
  const part = describeControlPrompt(control('Standing assignment: round 4\nWork plan: part 3 of 10'));
  assert.deepEqual([part.label, part.round], ['Approved: Frontend Developer Agent · part 3 of 10', 4]);
  assert.equal(describeControlPrompt(control('Standing assignment: round 11\nWork plan: final review of 10 parts')).label, 'Approved: Frontend Developer Agent · final review');
});

// Work-credit charging is on: a hire round that doesn't fit waits (never a
// debt) and says the top-up that unblocks it. Rounds that hit JD's AI credit
// running out pause until the owner resumes.
test('a hire waiting for work credits says so and how to carry on', () => {
  const now = new Date(2026, 11, 12, 21, 0, 0);
  const waiting = hire({waiting_reason: 'credit_low', next_run_at: new Date(2026, 11, 12, 21, 10).toISOString()});
  assert.deepEqual(hireStatus(waiting, now), {tone: 'attention', label: 'Waiting for credit',
    detail: 'Its next round needs 1 work credit. Top up in Billing and it carries on by itself.'});
  assert.equal(hireRecoveryAction(waiting), 'topup');
  assert.equal(hireRecoveryAction(hire({status: 'paused', status_reason: 'paused_by_user'})), null);
  const noCredit = {round_number: 3, run_status: 'failed', error_code: 'provider_out_of_credit'};
  assert.equal(hireRecoveryAction(hire({status: 'paused', status_reason: 'rounds_failing', last_round: noCredit})), 'resume');
  assert.equal(hireRecoveryAction(hire({status: 'paused', status_reason: 'rounds_failing', last_round: {round_number: 3, run_status: 'failed'}})), null);
  const paced = hire({waiting_reason: 'rate_limited', next_run_at: new Date(2026, 11, 12, 22, 0).toISOString()});
  assert.deepEqual(hireStatus(paced, now), {tone: 'waiting', label: 'Pacing specialist work',
    detail: "Rounds are paced so a month's work can't run in one go. Tries again at 22:00."});
});

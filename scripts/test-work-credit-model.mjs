import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORK_BUILDER_PLANS, WORK_CREDIT_PACKS, MONTHLY_INCLUDED_WORK_CREDITS, MAX_WORK_CREDITS_PER_HOUR, MAX_WORK_CREDITS_PER_DAY, findWorkBuilderPlan, findWorkCreditPack, quoteWorkCredits, workCreditFitsRateLimit } from '../supabase/functions/_shared/jd-work-credit-model.mjs';

test('Builder prices and monthly allowance', () => {
  assert.deepEqual(WORK_BUILDER_PLANS.map(({ months, amountMinor }) => [months, amountMinor]), [[1, 990000], [2, 1890000], [3, 2790000], [12, 9990000]]);
  assert.equal(MONTHLY_INCLUDED_WORK_CREDITS, 20);
  assert.equal(findWorkBuilderPlan('builder_3m').amountMinor, 2790000);
  assert.equal(findWorkBuilderPlan('unknown'), null);
});

test('packs are prepaid and quantities do not depend on a report price', () => {
  assert.deepEqual(WORK_CREDIT_PACKS.map(({ credits, amountMinor }) => [credits, amountMinor]), [[10, 250000], [40, 900000]]);
  assert.equal(findWorkCreditPack('work_40').credits, 40);
  assert.equal(findWorkCreditPack('credit_1000'), null);
});

test('quote only accepts whole bounded rounds', () => {
  assert.equal(quoteWorkCredits(5), 5);
  assert.equal(quoteWorkCredits(0), 0);
  for (const value of [-1, 1.5, NaN, Infinity, '5', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => quoteWorkCredits(value), RangeError);
  }
});

test('monthly allowance windows are anchored to the original purchase and expire exclusively', async () => {
  const { workAllowanceWindow } = await import('../supabase/functions/_shared/jd-work-credit-model.mjs');
  const periodStart = '2027-01-31T12:00:00.000Z';
  assert.equal(workAllowanceWindow({periodStart, months: 3, at: '2027-01-31T11:59:59Z'}), null);
  assert.deepEqual(workAllowanceWindow({periodStart, months: 3, at: '2027-02-28T12:00:00Z'}), {
    index: 1, startsAt: '2027-02-28T12:00:00.000Z', expiresAt: '2027-03-31T12:00:00.000Z', allowance: 20,
  });
  assert.equal(workAllowanceWindow({periodStart, months: 3, at: '2027-04-30T12:00:00Z'}), null);
  assert.throws(() => workAllowanceWindow({periodStart, months: 13, at: periodStart}), RangeError);
  assert.throws(() => workAllowanceWindow({periodStart: 'invalid', months: 1, at: periodStart}), RangeError);
});

test('work credits are paced so a month cannot run in one burst', () => {
  assert.equal(MAX_WORK_CREDITS_PER_HOUR, 2);
  assert.equal(MAX_WORK_CREDITS_PER_DAY, 4);
  assert.deepEqual(workCreditFitsRateLimit({ usedHour: 0, usedDay: 0, credits: 1 }), { ok: true, scope: null });
  assert.deepEqual(workCreditFitsRateLimit({ usedHour: 2, usedDay: 2, credits: 1 }), { ok: false, scope: 'hour' });
  assert.deepEqual(workCreditFitsRateLimit({ usedHour: 0, usedDay: 4, credits: 1 }), { ok: false, scope: 'day' });
  assert.throws(() => workCreditFitsRateLimit({ usedHour: -1, usedDay: 0 }), RangeError);
});

test('work reservation allocation spends allowance first and cannot overdraw', async () => {
  const { allocateWorkCredits } = await import('../supabase/functions/_shared/jd-work-credit-model.mjs');
  assert.deepEqual(allocateWorkCredits({includedAvailable: 3, purchasedAvailable: 10, credits: 5}), {included: 3, purchased: 2, total: 5});
  assert.deepEqual(allocateWorkCredits({includedAvailable: 20, purchasedAvailable: 10, credits: 0}), {included: 0, purchased: 0, total: 0});
  assert.equal(allocateWorkCredits({includedAvailable: 3, purchasedAvailable: 1, credits: 5}), null);
  for (const invalid of [-1, 1.5, Infinity, '5']) {
    assert.throws(() => allocateWorkCredits({includedAvailable: invalid, purchasedAvailable: 10, credits: 1}), RangeError);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORK_BUILDER_PLANS, WORK_CREDIT_PACKS, MONTHLY_INCLUDED_WORK_CREDITS, findWorkBuilderPlan, findWorkCreditPack, quoteWorkCredits } from '../supabase/functions/_shared/jd-work-credit-model.mjs';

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

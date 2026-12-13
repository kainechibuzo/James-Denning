// Proposed Builder work-credit catalogue. This module is intentionally not
// connected to checkout or authorization until the transactional ledger and
// migration are implemented. All amounts are in kobo.
export const WORK_CREDIT_MODEL = 'builder-work-credit-v1';
export const MONTHLY_INCLUDED_WORK_CREDITS = 20;

export const WORK_BUILDER_PLANS = Object.freeze([
  Object.freeze({ planKey: 'builder_1m', months: 1, amountMinor: 990_000 }),
  Object.freeze({ planKey: 'builder_2m', months: 2, amountMinor: 1_890_000 }),
  Object.freeze({ planKey: 'builder_3m', months: 3, amountMinor: 2_790_000 }),
  Object.freeze({ planKey: 'builder_12m', months: 12, amountMinor: 9_990_000 }),
]);

export const WORK_CREDIT_PACKS = Object.freeze([
  Object.freeze({ packKey: 'work_10', credits: 10, amountMinor: 250_000 }),
  Object.freeze({ packKey: 'work_40', credits: 40, amountMinor: 900_000 }),
]);

export function findWorkBuilderPlan(key) {
  return WORK_BUILDER_PLANS.find((plan) => plan.planKey === key) ?? null;
}

export function findWorkCreditPack(key) {
  return WORK_CREDIT_PACKS.find((pack) => pack.packKey === key) ?? null;
}

// A completed specialist round uses one credit; a multi-part project quotes
// each bounded part separately. Other activity is not implicitly chargeable.
export function quoteWorkCredits(rounds) {
  if (!Number.isSafeInteger(rounds) || rounds < 0) {
    throw new RangeError('rounds must be a non-negative safe integer');
  }
  return rounds;
}

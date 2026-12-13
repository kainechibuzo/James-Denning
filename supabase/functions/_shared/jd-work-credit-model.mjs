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

// The following helpers are deterministic model rules only, not a ledger.
// They must not authorize or charge work; the database must serialize holds,
// captures and refreshes before these rules are wired to production.
import { addMonths } from './jd-builder-checkout.mjs';

/** Find the allowance window within a purchased, fixed-duration plan.
 * Windows are anchored to the original start in UTC, not to the previous
 * clamped date (Jan 31 -> Feb 28 -> Mar 31). The end is exclusive.
 */
export function workAllowanceWindow({ periodStart, months, at }) {
  const start = new Date(periodStart);
  const now = new Date(at);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(now.getTime()) ||
      !Number.isSafeInteger(months) || months < 1 || months > 12) {
    throw new RangeError('invalid allowance period');
  }
  const end = addMonths(start, months);
  if (now < start || now >= end) return null;
  for (let index = 0; index < months; index++) {
    const from = addMonths(start, index);
    const until = addMonths(start, index + 1);
    if (now >= from && now < until) {
      return Object.freeze({ index, startsAt: from.toISOString(), expiresAt: until.toISOString(), allowance: MONTHLY_INCLUDED_WORK_CREDITS });
    }
  }
  throw new RangeError('allowance window not found');
}

/** Allocate a single reservation from included credits before purchased ones.
 * The caller supplies available balances after subtracting all outstanding
 * holds. The database is responsible for enforcing this under a lock.
 */
export function allocateWorkCredits({ includedAvailable, purchasedAvailable, credits }) {
  for (const value of [includedAvailable, purchasedAvailable, credits]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('credits must be non-negative safe integers');
  }
  const included = Math.min(includedAvailable, credits);
  const purchased = credits - included;
  if (purchased > purchasedAvailable) return null;
  return Object.freeze({ included, purchased, total: credits });
}

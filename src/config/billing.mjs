// Commercial billing defaults.
//
// Builder plans are prepaid, fixed-duration NGN purchases. The catalogue below
// is a *display mirror* of the authoritative server catalogue in
// `supabase/functions/_shared/jd-builder-plans.mjs`. The browser never decides
// an amount, currency or duration: checkout sends only the selected planKey and
// the server re-derives everything from its own catalogue.
export {
  BUILDER_CURRENCY,
  BUILDER_PLANS,
  BUILDER_DEFAULT_PLAN_KEY,
  BUILDER_MONTHLY_BASELINE_MINOR,
  findBuilderPlan,
  formatNairaMinor,
  monthlyEquivalentMinor,
  savingsMinor,
  savingsPercent,
} from "../../supabase/functions/_shared/jd-builder-plans.mjs";

import { BUILDER_CURRENCY, findBuilderPlan } from "../../supabase/functions/_shared/jd-builder-plans.mjs";

export const BILLING_CURRENCY = BUILDER_CURRENCY;

// Nigeria-first employee-usage pricing. Amounts are stored in kobo per active hour.
export const EMPLOYEE_USAGE_PRICE = Object.freeze({
  policy: "employee-active-v1",
  currency: "NGN",
  hourlyMicros: 1_500_000_000,
  amountMinorPerHour: 150_000,
  billablePhases: Object.freeze(["active"]),
  excludedPhases: Object.freeze(["queued", "idle", "approval_wait", "external_wait", "paused"]),
});

// Superseded for specialists by per-report pricing (above); kept because the
// workspace autonomy settings still carry an hourly rate for older servers.
// Agentic-time pricing for workforce runs (phase 7). Display/quote defaults
// only: the server computes amounts from jd_agent_time_ledger actual seconds
// at the workspace's recorded rate, and charging stays behind the release
// flag until the owner enables it. Only actual agent work time is billable —
// queued, waiting and paused time is excluded by construction because the
// ledger records measured wall-clock work, not elapsed time.
export const AGENTIC_TIME_PRICE = Object.freeze({
  policy: "agentic-seconds-v1",
  currency: "NGN",
  defaultRateMinorPerHour: 150_000,
  billableBasis: "actual_agent_work_seconds",
  excludedBasis: Object.freeze(["queued", "approval_wait", "external_wait", "paused"]),
});

// Specialist work is priced per report and paid from prepaid credit (a
// display mirror of supabase/functions/_shared/jd-specialist-credit.mjs; the
// database holds the authoritative price, packs and on/off switch). A report
// is a one-off specialist run, a hire round or a launch-plan part. JD's own
// chat work is part of the Builder plan and never charged.
export {
  CREDIT_CURRENCY,
  CREDIT_DEFAULT_PACK_KEY,
  CREDIT_PACKS,
  CREDIT_PRICING_POLICY,
  SPECIALIST_REPORT_PRICE_MINOR,
  findCreditPack,
  reportsFor,
} from "../../supabase/functions/_shared/jd-specialist-credit.mjs";

export {
  MAX_WORK_CREDITS_PER_DAY,
  MAX_WORK_CREDITS_PER_HOUR,
  MONTHLY_INCLUDED_WORK_CREDITS,
  WORK_CREDIT_DEFAULT_PACK_KEY,
  WORK_CREDIT_PACKS,
  WORK_CREDITS_PER_ROUND,
  findWorkCreditPack,
} from "../../supabase/functions/_shared/jd-work-credit-model.mjs";

/** Back-compat alias for the default Builder plan selected in the picker. */
export const PLATFORM_PLAN = Object.freeze({
  key: "builder_3m",
  name: "James-Denning Builder",
  interval: "one_time",
  billingMode: "prepaid",
  recurring: false,
  currency: BUILDER_CURRENCY,
  amountMinor: findBuilderPlan("builder_3m").amountMinor,
  periodMonths: 3,
  trialDays: 3,
});

export const BILLING_RELEASE = Object.freeze({
  checkoutEnabled: false,
  invoiceIssuanceEnabled: false,
  paymentCollectionEnabled: false,
  employeeUsageChargingEnabled: false,
  agenticTimeChargingEnabled: false,
});

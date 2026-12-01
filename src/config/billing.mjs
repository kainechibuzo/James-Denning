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

// Legacy USD employee-usage pricing. Kept separate from Builder plan pricing:
// Nigerian payment currency and employee-usage metering are different features.
export const EMPLOYEE_USAGE_PRICE = Object.freeze({
  policy: "employee-active-v1",
  currency: "USD",
  hourlyMicrodollars: 1_000_000,
  amountMinorPerHour: 100,
  billablePhases: Object.freeze(["active"]),
  excludedPhases: Object.freeze(["queued", "idle", "approval_wait", "external_wait", "paused"]),
});

// Agentic-time pricing for workforce runs (phase 7). Display/quote defaults
// only: the server computes amounts from jd_agent_time_ledger actual seconds
// at the workspace's recorded rate, and charging stays behind the release
// flag until the owner enables it. Only actual agent work time is billable —
// queued, waiting and paused time is excluded by construction because the
// ledger records measured wall-clock work, not elapsed time.
export const AGENTIC_TIME_PRICE = Object.freeze({
  policy: "agentic-seconds-v1",
  currency: "USD",
  defaultRateMinorPerHour: 10_000,
  billableBasis: "actual_agent_work_seconds",
  excludedBasis: Object.freeze(["queued", "approval_wait", "external_wait", "paused"]),
});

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

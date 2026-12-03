import test from "node:test";
import assert from "node:assert/strict";
import { BILLING_CURRENCY, PLATFORM_PLAN, EMPLOYEE_USAGE_PRICE, BILLING_RELEASE, BUILDER_PLANS } from "../src/config/billing.mjs";

test("platform subscription defaults are prepaid NGN Builder plans", () => {
  assert.equal(BILLING_CURRENCY, "NGN");
  assert.equal(PLATFORM_PLAN.key, "builder_3m");
  assert.equal(PLATFORM_PLAN.amountMinor, 7_990_000);
  assert.equal(PLATFORM_PLAN.interval, "one_time");
  assert.equal(PLATFORM_PLAN.recurring, false);
  assert.equal(PLATFORM_PLAN.trialDays, 3);
  assert.deepEqual(BUILDER_PLANS.map((plan) => [plan.planKey, plan.amountMinor, plan.periodMonths]), [
    ["builder_1m", 2_990_000, 1],
    ["builder_2m", 5_490_000, 2],
    ["builder_3m", 7_990_000, 3],
    ["builder_12m", 28_990_000, 12],
  ]);
});

test("employee usage is additive at NGN 1,500 per active hour only", () => {
  assert.equal(EMPLOYEE_USAGE_PRICE.currency, "NGN");
  assert.equal(EMPLOYEE_USAGE_PRICE.hourlyMicros, 1_500_000_000);
  assert.equal(EMPLOYEE_USAGE_PRICE.amountMinorPerHour, 150_000);
  assert.deepEqual(EMPLOYEE_USAGE_PRICE.billablePhases, ["active"]);
  assert.ok(EMPLOYEE_USAGE_PRICE.excludedPhases.includes("approval_wait"));
  assert.ok(EMPLOYEE_USAGE_PRICE.excludedPhases.includes("external_wait"));
});

test("all live billing operations remain disabled until provider and end-to-end gates pass", () => {
  assert.deepEqual(BILLING_RELEASE, {
    checkoutEnabled: false,
    invoiceIssuanceEnabled: false,
    paymentCollectionEnabled: false,
    employeeUsageChargingEnabled: false,
    agenticTimeChargingEnabled: false,
  });
});

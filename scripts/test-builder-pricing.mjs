// Builder NGN pricing catalogue: exact plan ids, kobo amounts, durations.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  BUILDER_CURRENCY,
  BUILDER_DEFAULT_PLAN_KEY,
  BUILDER_MONTHLY_BASELINE_MINOR,
  BUILDER_PLANS,
  BuilderPlanError,
  builderPlanCatalogue,
  findBuilderPlan,
  formatNairaMinor,
  rejectClientPricingOverrides,
  requireBuilderPlan,
} from "../supabase/functions/_shared/jd-builder-plans.mjs";
import {
  BILLING_CURRENCY,
  BUILDER_PLANS as UI_PLANS,
  PLATFORM_PLAN,
  BILLING_RELEASE,
  EMPLOYEE_USAGE_PRICE,
} from "../src/config/billing.mjs";

const EXPECTED = [
  { planKey: "builder_1m", periodMonths: 1, amountMinor: 990_000, display: "₦9,900" },
  { planKey: "builder_2m", periodMonths: 2, amountMinor: 1_890_000, display: "₦18,900" },
  { planKey: "builder_3m", periodMonths: 3, amountMinor: 2_790_000, display: "₦27,900" },
  { planKey: "builder_12m", periodMonths: 12, amountMinor: 9_990_000, display: "₦99,900" },
];

test("exactly four Builder plans exist with the approved ids", () => {
  assert.deepEqual(BUILDER_PLANS.map((plan) => plan.planKey), EXPECTED.map((plan) => plan.planKey));
});

for (const expected of EXPECTED) {
  test(`${expected.planKey} is ${expected.periodMonths} month(s) at ${expected.amountMinor} kobo in NGN`, () => {
    const plan = findBuilderPlan(expected.planKey);
    assert.ok(plan, `${expected.planKey} must resolve`);
    assert.equal(plan.periodMonths, expected.periodMonths);
    assert.equal(plan.amountMinor, expected.amountMinor);
    assert.equal(plan.currency, BUILDER_CURRENCY);
    assert.equal(plan.billingMode, "one_time");
    assert.equal(plan.recurring, false);
    // Prices are whole Naira, stored in kobo.
    assert.equal(plan.amountMinor % 100, 0);
    // Display price in Naira (no kobo shown for whole Naira amounts).
    assert.equal(formatNairaMinor(plan.amountMinor).replace(/\u00a0/g, " "), expected.display);
  });
}

test("the catalogue is NGN only", () => {
  assert.equal(BUILDER_CURRENCY, "NGN");
  for (const plan of BUILDER_PLANS) assert.equal(plan.currency, "NGN");
});

test("monthly equivalent and savings are derived, never charged", () => {
  const one = findBuilderPlan("builder_1m");
  assert.equal(one.monthlyEquivalentMinor, 990_000);
  assert.equal(one.savingsMinor, 0);
  assert.equal(one.savingsPercent, 0);

  const three = findBuilderPlan("builder_3m");
  assert.equal(three.monthlyEquivalentMinor, Math.round(2_790_000 / 3));
  assert.equal(three.savingsMinor, 3 * BUILDER_MONTHLY_BASELINE_MINOR - 2_790_000);
  assert.ok(three.savingsPercent > 0);

  const twelve = findBuilderPlan("builder_12m");
  assert.equal(twelve.savingsMinor, 12 * BUILDER_MONTHLY_BASELINE_MINOR - 9_990_000);
  assert.ok(twelve.savingsPercent > three.savingsPercent, "longer plans save more");
});

test("unknown plan identifiers are rejected", () => {
  for (const key of ["builder_6m", "platform_monthly_v1", "builder_", "", "BUILDER_1M", null, undefined, 42, {}]) {
    assert.equal(findBuilderPlan(key), null);
    assert.throws(() => requireBuilderPlan(key), (error) => error instanceof BuilderPlanError);
  }
  assert.equal(findBuilderPlan("builder_1m").planKey, "builder_1m", "lookup stays exact-match");
});

test("a missing plan identifier is rejected with a distinct code", () => {
  for (const value of [undefined, null, "", "   "]) {
    assert.throws(() => requireBuilderPlan(value), (error) => error.code === "missing_plan_key");
  }
  assert.throws(() => requireBuilderPlan("builder_9m"), (error) => error.code === "unknown_plan_key");
});

test("client-supplied price, currency and duration overrides are rejected", () => {
  const overrides = [
    { amount: 1 }, { amountMinor: 1 }, { amount_minor: 1 }, { amountKobo: 1 }, { amount_kobo: 1 },
    { price: 1 }, { priceMinor: 1 }, { currency: "USD" }, { periodMonths: 12 },
    { period_months: 12 }, { duration: 12 }, { durationMonths: 12 }, { months: 12 },
    { planMonths: 12 }, { recurring: true }, { interval: "monthly" },
  ];
  for (const override of overrides) {
    assert.throws(() => rejectClientPricingOverrides({ planKey: "builder_1m", ...override }),
      (error) => error.code === "client_pricing_override", JSON.stringify(override));
  }
  // The catalogue key alone is accepted.
  assert.doesNotThrow(() => rejectClientPricingOverrides({ planKey: "builder_3m", requestId: "x" }));
});

test("the browser catalogue mirror matches the server catalogue exactly", () => {
  assert.deepEqual(UI_PLANS.map(({ planKey, periodMonths, amountMinor, currency }) => ({ planKey, periodMonths, amountMinor, currency })),
    EXPECTED.map(({ planKey, periodMonths, amountMinor }) => ({ planKey, periodMonths, amountMinor, currency: "NGN" })));
  assert.equal(BILLING_CURRENCY, "NGN");
  assert.equal(PLATFORM_PLAN.amountMinor, 2_790_000);
  assert.equal(PLATFORM_PLAN.interval, "one_time");
  assert.equal(PLATFORM_PLAN.recurring, false);
  assert.equal(BUILDER_DEFAULT_PLAN_KEY, "builder_3m");
});

test("the exposed plan catalogue carries no rounding or free-text charge inputs", () => {
  const catalogue = builderPlanCatalogue();
  assert.equal(catalogue.length, 4);
  for (const plan of catalogue) {
    assert.deepEqual(Object.keys(plan).sort(), [
      "amountMinor", "billingMode", "currency", "label", "monthlyEquivalentMinor",
      "periodMonths", "planKey", "recurring", "savingsMinor", "savingsPercent",
    ]);
    assert.equal(Number.isInteger(plan.amountMinor), true);
  }
});

test("employee usage metering is a separate NGN product", () => {
  assert.equal(EMPLOYEE_USAGE_PRICE.currency, "NGN");
  assert.equal(EMPLOYEE_USAGE_PRICE.amountMinorPerHour, 150000);
  assert.deepEqual(EMPLOYEE_USAGE_PRICE.billablePhases, ["active"]);
});

test("live billing operations remain disabled until the release gates pass", () => {
  assert.deepEqual(BILLING_RELEASE, {
    checkoutEnabled: false,
    invoiceIssuanceEnabled: false,
    paymentCollectionEnabled: false,
    employeeUsageChargingEnabled: false,
    agenticTimeChargingEnabled: false,
  });
});

test("the SQL catalogue in the work-credit migration matches the JavaScript catalogue", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261213120000_jd_work_credit_ledger.sql", import.meta.url), "utf8");
  for (const plan of EXPECTED) {
    assert.match(migration, new RegExp(`when '${plan.planKey}'\\s+then ${plan.amountMinor}::bigint`));
  }
  assert.match(migration, /jd_builder_plan_amount_is_approved/);
  assert.match(migration, /when 'builder_12m' then 28990000::bigint/, "historical amounts remain approved");
  const original = await readFile(new URL("../supabase/migrations/20261201120000_jd_builder_ngn_plans.sql", import.meta.url), "utf8");
  assert.match(original, /when 'builder_12m' then 28990000::bigint/);
});

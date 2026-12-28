// Edge Function source contracts for Nigeria-first Builder billing.
//
// These assertions are deliberately structural: they prove the endpoint and
// webhook can only charge the catalogue amount in NGN, only finalise from the
// persisted plan record, and never attach the legacy recurring Paystack plan to
// a Builder checkout. Behavioural coverage lives in
// test-builder-checkout.mjs and test-builder-billing-database.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";

// The checkout-eligibility codes live in the shared checkout module.
const readFileSyncCheck = () => readFileSync(new URL("../supabase/functions/_shared/jd-builder-checkout.mjs", import.meta.url), "utf8");
const [endpoint, webhook, config, page, supabaseConfig, catalogue] = await Promise.all([
  readFile(new URL("../supabase/functions/jd-billing/index.ts", import.meta.url), "utf8"),
  readFile(new URL("../supabase/functions/jd-paystack-webhook/index.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/config/billing.mjs", import.meta.url), "utf8"),
  readFile(new URL("../src/pages/billing.jsx", import.meta.url), "utf8"),
  readFile(new URL("../supabase/config.toml", import.meta.url), "utf8"),
  readFile(new URL("../supabase/functions/_shared/jd-builder-plans.mjs", import.meta.url), "utf8"),
]);

test("the endpoint builds Paystack one-time transactions from the server catalogue", () => {
  assert.match(endpoint, /requireBuilderPlan\(body\.planKey\)/);
  assert.match(endpoint, /rejectClientPricingOverrides\(body\)/);
  assert.match(endpoint, /buildCheckoutRequest\(/);
  assert.match(endpoint, /api\.paystack\.co\/transaction\/initialize/);
  assert.match(endpoint, /amount_minor: plan\.amountMinor/);
  assert.match(endpoint, /currency: plan\.currency/);
  assert.match(endpoint, /plan_key: plan\.planKey/);
  assert.match(endpoint, /period_months: plan\.periodMonths/);
  // No recurring Paystack plan on the Builder checkout path.
  assert.doesNotMatch(endpoint, /PAYSTACK_PLATFORM_PLAN_CODE/);
  assert.doesNotMatch(endpoint, /api\.paystack\.co\/plan\//);
  assert.doesNotMatch(endpoint, /plan: planCode/);
});

test("checkout rejects unknown plans, missing plans and client overrides", () => {
  assert.match(endpoint, /return pricingError\(error\)/);
  assert.match(endpoint, /client_pricing_override/);
  assert.match(endpoint, /billing_\$\{error\.code\}/);
  assert.match(catalogue, /missing_plan_key/);
  assert.match(catalogue, /unknown_plan_key/);
  assert.match(endpoint, /if \(!isUuid\(body\.requestId\)\)/);
  assert.match(endpoint, /checkoutEligibility\(\{ subscription \}\)/);
  assert.doesNotMatch(readFileSyncCheck(), /billing_trial_active/);
  assert.match(readFileSyncCheck(), /trial_ends_at/);
});

test("checkout never trusts browser pricing fields", () => {
  assert.doesNotMatch(endpoint, /body\.amount/);
  assert.doesNotMatch(endpoint, /body\.currency/);
  assert.doesNotMatch(endpoint, /body\.periodMonths|body\.period_months/);
  assert.doesNotMatch(endpoint, /body\.duration/);
  for (const field of ["amount", "amountMinor", "amount_minor", "price", "currency", "periodMonths", "period_months", "duration", "months", "recurring"]) {
    assert.match(catalogue, new RegExp(`"${field}"`), `override guard must cover ${field}`);
  }
});

test("verification is server-to-server and checks reference, amount, currency and status", () => {
  assert.match(endpoint, /api\.paystack\.co\/transaction\/verify/);
  assert.match(endpoint, /verifyTransaction\(\{ transaction: verifyResult\.data/);
  assert.match(endpoint, /rpc\("jd_billing_finalize_payment"/);
  assert.match(endpoint, /\.eq\("school_id", profile\.school_id\)/);
  // Amount and currency submitted for finalisation come from the live Paystack
  // verify response, never from the browser or from the stored intent alone.
  assert.match(endpoint, /p_amount_minor: transaction\.amount/);
  assert.match(endpoint, /p_currency: transaction\.currency/);
  assert.match(endpoint, /transaction: verifyResult\.data/);
  // The browser's redirect reference alone can never grant access.
  assert.doesNotMatch(endpoint, /body\.verified|body\.paid_at|body\.status/);
});

test("the webhook keeps HMAC verification, receipts and idempotent finalisation", () => {
  assert.match(webhook, /verifyPaystackWebhookSignature/);
  assert.match(webhook, /jd_billing_webhook_receipts/);
  assert.match(webhook, /prior\.status !== "failed"/);
  assert.match(webhook, /payment\.status === "succeeded"/);
  assert.match(webhook, /verifyTransaction\(\{ transaction, payment, plan, reference: providerReference \}\)/);
  assert.match(webhook, /rpc\("jd_billing_finalize_payment"/);
  assert.match(webhook, /p_source_webhook_receipt_id: receiptId/);
  assert.doesNotMatch(webhook, /changes\.status = "active"/);
});

test("the legacy recurring webhook path cannot accept an NGN Builder charge", () => {
  assert.match(webhook, /transaction\.currency === BUILDER_CURRENCY/);
  assert.match(webhook, /recurring_payment_amount_currency_mismatch/);
});

test("cancellation never pretends a prepaid Builder plan will be charged again", () => {
  assert.match(endpoint, /prepaid: true/);
  assert.match(endpoint, /does not renew automatically/);
  assert.match(page, /no auto-renewal/);
});

test("the snapshot reports NGN plans and the persisted Builder plan", () => {
  assert.match(endpoint, /builder_plans: builderPlanCatalogue\(\)/);
  assert.match(endpoint, /currency: BUILDER_CURRENCY/);
  assert.match(endpoint, /auto_renews: false/);
  assert.match(endpoint, /plan_key: subscription\.plan_key_v2 \|\| subscription\.plan_key/);
});

test("the browser only sends planKey to checkout and displays NGN prices", () => {
  assert.match(page, /action: "billing\.checkout\.create",\s*\n\s*requestId: crypto\.randomUUID\(\),\s*\n\s*planKey: selectedPlan\.planKey/);
  assert.doesNotMatch(page, /amount:\s*(selectedPlan|plan)\./);
  assert.match(page, /formatNairaMinor/);
  assert.match(page, /₦|\"NGN\"/);
  assert.match(page, /One-time payment/);
  assert.match(page, /does not renew automatically/i);
  assert.doesNotMatch(page, /renews monthly/i);
  assert.doesNotMatch(page, /Automatic renewal is off/i);
});

test("no USD 19 monthly messaging remains in the Builder purchase flow", () => {
  assert.doesNotMatch(catalogue, /19\.00|1900/);
  assert.doesNotMatch(page, /\\\$19\b|USD 19|1900/);
  assert.doesNotMatch(page, /per month<\/span>.*19/);
  assert.match(config, /currency: "NGN",\n  hourlyMicros: 1_500_000_000/, "employee usage is priced separately in NGN");
});

test("billing endpoint keeps JWT verification and the webhook stays public", () => {
  assert.match(supabaseConfig, /\[functions\.jd-billing\][\s\S]*?verify_jwt = true/);
  assert.match(supabaseConfig, /\[functions\.jd-paystack-webhook\][\s\S]*?verify_jwt = false/);
});

test("no payment secret is exposed to the browser bundle", () => {
  assert.doesNotMatch(page, /PAYSTACK_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(config, /PAYSTACK_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(catalogue, /PAYSTACK_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [app, page, navigation, endpoint, webhook, supabaseConfig, planCatalogue] = await Promise.all([
  readFile(new URL("../src/AppDemo.jsx", import.meta.url), "utf8"),
  readFile(new URL("../src/pages/billing.jsx", import.meta.url), "utf8"),
  readFile(new URL("../src/config/workspace-navigation.mjs", import.meta.url), "utf8"),
  readFile(new URL("../supabase/functions/jd-billing/index.ts", import.meta.url), "utf8"),
  readFile(new URL("../supabase/functions/jd-paystack-webhook/index.ts", import.meta.url), "utf8"),
  readFile(new URL("../supabase/config.toml", import.meta.url), "utf8"),
  readFile(new URL("../supabase/functions/_shared/jd-builder-plans.mjs", import.meta.url), "utf8"),
]);

test("billing page is lazy-loaded and mounted only through the authorised billing route", () => {
  assert.match(app, /lazyPage\(\(\) => import\("\.\/pages\/billing\.jsx"\), "BillingPage"\)/);
  assert.match(app, /page==="billing" && \(canAccess\("billing"\) \? <BillingPage/);
  assert.match(navigation, /id:"billing",\s+label:"Billing",\s+icon:"wallet",\s+roles:\["owner","admin"\]/);
});

test("billing UI starts checkout only after explicit owner action", () => {
  assert.match(page, /billing\.checkout\.create/);
  assert.match(page, /billing\.checkout\.verify/);
  assert.match(page, /Continue to Paystack/);
  assert.match(page, /checkoutEnabled/);
  assert.match(page, /onClick=\{checkout\}/);
  assert.match(page, /window\.location\.assign\(result\.checkout_url\)/);
  assert.match(page, /startsWith\("https:\/\/checkout\.paystack\.com\/"\)/);
  assert.doesNotMatch(page, /PAYSTACK_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/);
});

test("the pricing selector shows all four NGN plans with duration, total, monthly equivalent and savings", () => {
  for (const key of ["builder_1m", "builder_2m", "builder_3m", "builder_12m"]) {
    assert.match(planCatalogue, new RegExp(key), `${key} must be in the catalogue`);
  }
  assert.match(page, /BUILDER_PLANS/);
  assert.match(page, /role="radiogroup"/);
  assert.match(page, /aria-checked=\{selected\}/);
  assert.match(page, /jd-billing-plan-option\$\{selected \? " selected" : ""\}/);
  assert.match(page, /naira\(plan\.amountMinor\)/);
  assert.match(page, /monthlyEquivalentMinor\(plan\)/);
  assert.match(page, /savingsPercent\(plan\)/);
  assert.match(page, /One-time payment · no auto-renewal/);
});

test("the billing page shows included work credits and top-up packs without client-supplied prices", () => {
  assert.match(page, /MONTHLY_INCLUDED_WORK_CREDITS/);
  assert.match(page, /WORK_CREDIT_PACKS/);
  assert.match(page, /billing\.work_credit\.checkout/);
  assert.match(page, /Work credits with your plan/);
  assert.doesNotMatch(page, /PAYSTACK_SECRET_KEY/);
});

test("checkout sends only the selected planKey and never an amount, currency or duration", () => {
  assert.match(page, /action: "billing\.checkout\.create",\s*\n\s*requestId: crypto\.randomUUID\(\),\s*\n\s*planKey: selectedPlan\.planKey,/);
  const checkoutCall = page.slice(page.indexOf('action: "billing.checkout.create"'), page.indexOf('action: "billing.checkout.create"') + 200);
  assert.doesNotMatch(checkoutCall, /amount|currency|period|duration|months/i);
});

test("NGN is used end-to-end in the billing interface", () => {
  assert.match(page, /Intl\.NumberFormat\("en-NG"/);
  assert.match(page, /en-NG/);
  assert.match(page, /currency: "NGN"/);
  assert.match(page, /formatNairaMinor/);
  // The only USD render left is the separate agentic-usage meter.
  const usdRenders = page.match(/moneyInNaira\([^)]*"USD"[^)]*\)/g) || [];
  assert.equal(usdRenders.length > 0, true, "the agentic usage meter still accepts its recorded currency");
  assert.equal(usdRenders.every((call) => call.includes("agentic.")), true, "Builder prices are never rendered in USD");
  assert.match(page, /Historical USD amounts are shown as Naira equivalents/);
});

test("prepaid, non-recurring messaging replaces the old USD 19 recurring copy", () => {
  assert.match(page, /prepaid/i);
  assert.match(page, /does not renew automatically/i);
  assert.match(page, /no auto-renewal/i);
  assert.match(page, /Access ends/);
  assert.match(page, /Expiry|Access until|Access ends|ends/);
  assert.doesNotMatch(page, /renews monthly/i);
  assert.doesNotMatch(page, /Next billing date/i);
  assert.doesNotMatch(page, /\$19\b/);
  assert.doesNotMatch(page, /Cancel recurring subscription/);
});

test("the plan picker is mobile responsive", () => {
  return readFile(new URL("../src/pages/billing.css", import.meta.url), "utf8").then((css) => {
    assert.match(css, /\.jd-billing-plan-grid\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
    assert.match(css, /@media\(max-width:1000px\)\{\.jd-billing-plan-grid\{grid-template-columns:repeat\(2/);
    assert.match(css, /@media\(max-width:430px\)\{\.jd-billing-plan-grid\{grid-template-columns:1fr\}/);
    assert.match(css, /\.jd-billing-plan-option\.selected/);
  });
});

test("checkout requires a finished trial and server-side Paystack configuration", () => {
  assert.match(endpoint, /JD_BILLING_CHECKOUT_ENABLED/);
  assert.match(endpoint, /PAYSTACK_SECRET_KEY/);
  assert.match(endpoint, /JD_APP_URL/);
  assert.match(endpoint, /checkoutEligibility\(\{ subscription \}\)/);
  assert.match(endpoint, /verifyTransaction\(\{ transaction: verifyResult\.data/);
  // The recurring plan code and provider-side plan inspection are gone.
  assert.doesNotMatch(endpoint, /PAYSTACK_PLATFORM_PLAN_CODE/);
  assert.doesNotMatch(endpoint, /api\.paystack\.co\/plan\//);
});

test("webhook validates signatures and persists replay-safe receipts before processing", () => {
  assert.match(webhook, /verifyPaystackWebhookSignature/);
  assert.match(webhook, /jd_billing_webhook_receipts/);
  assert.match(webhook, /prior\.status !== "failed"/);
  assert.match(webhook, /source_webhook_receipt_id: receiptId/);
  assert.match(webhook, /transaction\/verify/);
});

test("webhook finalisation uses shared crypto and the atomic payment RPC", () => {
  assert.match(webhook, /rpc\("jd_billing_finalize_payment"/);
  assert.doesNotMatch(webhook, /changes\.status = "active"/);
  assert.match(webhook, /\.\.\/_shared\/jd-paystack-webhook-crypto\.ts/);
});

test("billing API requires user JWT while the Paystack callback relies on HMAC verification", () => {
  assert.match(supabaseConfig, /\[functions\.jd-billing\][\s\S]*?verify_jwt = true/);
  assert.match(supabaseConfig, /\[functions\.jd-paystack-webhook\][\s\S]*?verify_jwt = false/);
});

test("cancellation verifies Paystack subscription ownership and never exposes the email token", () => {
  assert.match(endpoint, /api\.paystack\.co\/subscription\//);
  assert.match(endpoint, /providerSubscription\?\.email_token/);
  assert.match(endpoint, /api\.paystack\.co\/subscription\/disable/);
  assert.match(endpoint, /rpc\("jd_billing_mark_subscription_cancelled"/);
  assert.match(endpoint, /provider_customer_code/);
  assert.doesNotMatch(page, /email_token|PAYSTACK_SECRET_KEY/);
});

test("Paystack disable webhook preserves access through the paid period", () => {
  assert.match(webhook, /periodStillPaid/);
  assert.match(webhook, /changes\.cancel_at_period_end = periodStillPaid/);
});

test("payment-method management links are created server-side and constrained to Paystack", () => {
  assert.match(endpoint, /subscription\/.*\/manage\/link/);
  assert.match(endpoint, /parsed\.hostname === "paystack\.com"/);
  assert.match(endpoint, /parsed\.pathname\.startsWith\("\/manage\/subscriptions\/"\)/);
  assert.doesNotMatch(page, /email_token|PAYSTACK_SECRET_KEY/);
});

test("an unloaded or failed snapshot never renders a paid workspace as an empty one", () => {
  // The first render happens with no snapshot. It must not assert entitlement.
  assert.match(page, /const snapshotState = !snapshotSettled \? "loading" : snapshot \? "ready" : "unavailable"/);
  assert.match(page, /const snapshotReady = snapshotState === "ready"/);
  // "Not started" is only reachable from a loaded snapshot with no subscription.
  assert.match(page, /subscription\?\.status \|\| \(snapshotReady \? "not_started" : null\)/);
  // A failed refresh keeps the last known good snapshot instead of clearing it.
  assert.match(page, /setSnapshot\(previous => previous\)/);
  // Checkout enablement requires a settled, successful snapshot.
  assert.match(page, /const checkoutEnabled = Boolean\(snapshotReady && snapshot\?\.checkout_enabled\)/);
  // The provider-not-configured state requires an explicit server answer.
  assert.match(page, /const checkoutGateKnown = snapshotReady && snapshot\?\.checkout_enabled === false/);
  // Invoice and payment history are only read from a ready snapshot.
  assert.match(page, /const invoices = snapshotReady \? \(snapshot\?\.invoices \|\| \[\]\) : \[\]/);
  assert.match(page, /const payments = snapshotReady \? \(snapshot\?\.payments \|\| \[\]\) : \[\]/);
});

test("an extension purchase states that payment happens now and access starts later", () => {
  // Extending an active plan defers the new period to current_period_end. The
  // summary must say the charge is taken today and no access is lost, rather
  // than implying the customer receives extra time immediately.
  assert.match(page, /"Paid today"/);
  assert.match(page, /"Extension begins"/);
  assert.match(page, /You are charged today, but no access is lost/);
  assert.doesNotMatch(page, /"Extended access from"/);
});

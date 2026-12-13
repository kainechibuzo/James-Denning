import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  WORK_CREDIT_PACKS,
  buildWorkCreditCheckoutRequest,
  isWorkCreditPayment,
  requireWorkCreditPack,
  resolvePendingWorkCreditCheckout,
  workCreditPackCatalogue,
  workCreditPackForPayment,
} from "../supabase/functions/_shared/jd-work-credit-model.mjs";
import { isApprovedBuilderPlanAmount, findApprovedBuilderPlanVersion, findBuilderPlan } from "../supabase/functions/_shared/jd-builder-plans.mjs";
import { planForPayment } from "../supabase/functions/_shared/jd-builder-checkout.mjs";

const billing = readFileSync("supabase/functions/jd-billing/index.ts", "utf8");
const webhook = readFileSync("supabase/functions/jd-paystack-webhook/index.ts", "utf8");

test("work-credit packs are prepaid round counts, not a report price", () => {
  assert.deepEqual(workCreditPackCatalogue().map((pack) => [pack.pack_key, pack.credits, pack.amount_minor]), [
    ["work_10", 10, 250000],
    ["work_40", 40, 900000],
  ]);
  assert.equal(requireWorkCreditPack("work_40").credits, 40);
  assert.throws(() => requireWorkCreditPack("credit_1000"));
  const pack = WORK_CREDIT_PACKS[0];
  assert.equal(workCreditPackForPayment({ purpose: "work_credit", credit_pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: "NGN" }), pack);
  assert.equal(isWorkCreditPayment({ purpose: "plan" }), false);
});

test("work-credit checkout uses the catalogue amount and rejects overrides", () => {
  const pack = WORK_CREDIT_PACKS[0];
  const input = { pack, email: "owner@example.com", reference: "JDBWORK123456", requestId: "request-1", callbackUrl: "https://example.com/", workspaceId: "workspace" };
  assert.equal(buildWorkCreditCheckoutRequest(input).amount, 250000);
  assert.equal(buildWorkCreditCheckoutRequest(input).metadata.work_credits, 10);
  assert.throws(() => buildWorkCreditCheckoutRequest({ ...input, pack: { ...pack, amountMinor: 1 } }));
});

test("a live checkout for a different product cannot be silently replaced", () => {
  const pack = WORK_CREDIT_PACKS[0];
  const now = new Date("2026-12-13T12:00:00Z");
  const pending = { purpose: "work_credit", credit_pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: "NGN", checkout_url: "https://checkout.paystack.com/example", checkout_expires_at: "2026-12-13T12:30:00Z", provider_reference: "ref" };
  assert.equal(resolvePendingWorkCreditCheckout({ pending, pack, now }).action, "reuse");
  assert.equal(resolvePendingWorkCreditCheckout({ pending: { ...pending, purpose: "plan" }, pack, now }).action, "conflict");
});

test("jd-billing snapshot, checkout and verify route work-credit separately from specialist Naira credit", () => {
  assert.match(billing, /rpc\("jd_work_credit_state"/);
  assert.match(billing, /workCreditPackCatalogue\(\)/);
  const section = billing.split('if (body.action === "billing.work_credit.checkout")')[1].split('if (body.action === "billing.credit.checkout")')[0];
  assert.match(section, /rejectClientPricingOverrides\(body\)/);
  assert.match(section, /requireWorkCreditPack\(body\.packKey\)/);
  assert.match(section, /purpose: "work_credit"/);
  assert.doesNotMatch(section, /body\.(amount|currency|status|verified)/);
  assert.match(billing, /purpose === "work_credit"[\s\S]*?rpc\("jd_work_credit_finalize_topup"/);
  assert.match(webhook, /jd_work_credit_finalize_topup/);
  assert.match(webhook, /isWorkCreditPayment\(payment\)/);
});

test("current Builder prices include 20 rounds and keep the previous catalogue payable", () => {
  assert.equal(findBuilderPlan("builder_3m").amountMinor, 2_790_000);
  assert.equal(isApprovedBuilderPlanAmount("builder_3m", 7_990_000), true);
  assert.equal(findApprovedBuilderPlanVersion("builder_3m", 7_990_000).version, "builder-ngn-v1");
  const resolved = planForPayment({ plan_key: "builder_3m", amount_minor: 7_990_000, currency: "NGN" });
  assert.equal(resolved.priceVersion, "builder-ngn-v1");
  assert.equal(resolved.amountMinor, 7_990_000);
});

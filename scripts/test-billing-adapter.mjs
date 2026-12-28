import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { availableWorkCredits, normalizeBilling } from "../src/data/billing-normalization.ts";
import { hireReason } from "../src/data/hire-normalization.ts";

test("work-credit state sums included and purchased balances without substituting specialist currency credit", () => {
  assert.equal(availableWorkCredits({ included_remaining: 18, purchased_available: 7 }), 25);
  assert.equal(availableWorkCredits(null), null);
});

test("Builder checkout availability is independent of work-credit availability", () => {
  const billing = normalizeBilling({
    checkout_enabled: true,
    credit_checkout_available: false,
    work_credit_checkout_available: false,
  });

  assert.equal(billing.checkoutAvailable, true);
  assert.equal(billing.workCreditCheckoutAvailable, false);
});

test("billing snapshot exposes trial state, effective status and payment history fields", () => {
  const billing = normalizeBilling({
    subscription: {
      status: "active",
      effective_status: "checkout_required",
      trial_started_at: null,
    },
    work_credit: { included_remaining: 18, purchased_available: 2 },
    credit: { available_minor: 99_000 },
    payments: [{
      id: "payment-1",
      provider_reference: "JDB123",
      plan_key: "builder_1m",
      amount_minor: 990_000,
      status: "succeeded",
      created_at: "2026-12-27T12:00:00Z",
    }],
  });

  assert.equal(billing.trialStarted, false);
  assert.equal(billing.trial.endsAt, null);
  assert.equal(billing.status, "checkout_required");
  assert.equal(billing.credits, 20);
  assert.deepEqual(billing.payments[0], {
    id: "payment-1",
    ref: "JDB123",
    item: "builder_1m",
    amount: 9900,
    status: "succeeded",
    createdAt: "2026-12-27T12:00:00Z",
  });
});

test("expired trials do not continue blocking checkout", () => {
  const billing = normalizeBilling({
    checkout_enabled: true,
    subscription: {
      status: "trialing",
      effective_status: "checkout_required",
      trial_started_at: "2026-12-20T12:00:00Z",
      trial_ends_at: "2026-12-23T12:00:00Z",
    },
  });

  assert.equal(billing.trialActive, false);
  assert.equal(billing.trialStarted, true);
  assert.equal(billing.checkoutAvailable, true);
});

test("hire cards explain why a plan is waiting instead of showing only 0 delivered", () => {
  assert.match(hireReason({status: "active", waiting_reason: "credit_low"}), /work credits.*Top up in Billing/i);
  assert.match(hireReason({status: "active", waiting_reason: "rate_limited"}), /pace limit/i);
  assert.match(hireReason({status: "paused", status_reason: "subscription_inactive"}), /active subscription/i);
  assert.equal(hireReason({status: "active", waiting_reason: null, reason: "custom reason"}), "custom reason");
  assert.equal(hireReason({status: "finished", status_reason: "single_round"}), "");
});

test("billing controls use their corresponding server state", async () => {
  const page = await readFile(new URL("../src/features/Billing.tsx", import.meta.url), "utf8");
  const client = await readFile(new URL("../src/data/client.ts", import.meta.url), "utf8");
  assert.match(page, /!d\.trialStarted/);
  assert.doesNotMatch(page, /disabled=\{d\.trialActive/);
  assert.match(page, /d\.workCreditCheckoutAvailable === false/);
  assert.match(page, /d\.checkoutAvailable === false/);
  assert.match(page, /variant="danger".*>Cancel trial</);
  assert.match(page, /title="Cancel the free trial\?"/);
  assert.match(client, /credits: availableWorkCredits\(hiring\.work_credit\) \?\? hiring\.credits \?\? "—"/);
  assert.match(client, /reason: hireReason\(h\)/);
  assert.match(client, /role: h\.role \?\? h\.specialist \?\? h\.specialist_role \?\? ""/);
  assert.match(client, /delivered: h\.delivered \?\? h\.reports_done \?\? h\.rounds_dispatched/);
});

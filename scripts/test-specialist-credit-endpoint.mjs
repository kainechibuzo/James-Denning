import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const billing = readFileSync('supabase/functions/jd-billing/index.ts','utf8');
const webhook = readFileSync('supabase/functions/jd-paystack-webhook/index.ts','utf8');

test('top-up checkout uses server catalogue and rejects browser pricing', () => {
  const section = billing.split('if (body.action === "billing.credit.checkout")')[1].split('if (body.action === "billing.checkout.verify")')[0];
  assert.match(section, /rejectClientPricingOverrides\(body\)/);
  assert.match(section, /requireCreditPack\(body\.packKey\)/);
  assert.match(section, /amount_minor: pack\.amountMinor/);
  assert.match(section, /purpose: "specialist_credit"/);
  assert.match(section, /resolvePendingCreditCheckout/);
  assert.doesNotMatch(section, /body\.(amount|currency|status|verified)/);
});
test('verify, reconciliation, and webhook validate payment purpose and route top-ups to the credit finaliser', () => {
  assert.match(billing, /purpose === "specialist_credit"[\s\S]*?rpc\("jd_specialist_credit_finalize_topup"/);
  const verify = billing.split('if (body.action === "billing.checkout.verify")')[1].split('async function reconcilePendingCheckout')[0];
  assert.match(verify, /isCreditPayment\(payment\)/);
  assert.match(verify, /creditPackForPayment\(payment\)/);
  assert.match(verify, /verifyTransaction\(\{ transaction: verifyResult.data/);
  const reconcile = billing.split('async function reconcilePendingCheckout')[1];
  assert.match(reconcile, /creditPackForPayment\(stalePayment\)/);
  assert.match(reconcile, /purpose: staleWorkTopUp \? "work_credit" : staleTopUp \? "specialist_credit" : "plan"/);
  assert.match(webhook, /verifyPaystackWebhookSignature/);
  assert.match(webhook, /creditPackForPayment\(payment\)/);
  assert.match(webhook, /verifyTransaction\(\{ transaction, payment, plan, reference: providerReference \}\)/);
  assert.match(webhook, /topUp\s*\? await db\.rpc\("jd_specialist_credit_finalize_topup"/);
});

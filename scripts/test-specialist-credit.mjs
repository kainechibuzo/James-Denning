import test from 'node:test';
import assert from 'node:assert/strict';
import { CREDIT_PACKS, creditPackCatalogue, requireCreditPack, creditPackForPayment, buildCreditCheckoutRequest, resolvePendingCreditCheckout } from '../supabase/functions/_shared/jd-specialist-credit.mjs';

test('credit packs and payments are server-priced', () => {
  assert.deepEqual(creditPackCatalogue().map(p => p.reports), [2, 5, 10, 20]);
  assert.throws(() => requireCreditPack('credit_1'));
  const pack = CREDIT_PACKS[1];
  assert.equal(creditPackForPayment({purpose:'specialist_credit',credit_pack_key:pack.packKey,amount_minor:pack.amountMinor,currency:'NGN'}), pack);
  assert.throws(() => creditPackForPayment({purpose:'specialist_credit',credit_pack_key:pack.packKey,amount_minor:1,currency:'NGN'}));
  assert.equal(creditPackForPayment({purpose:'builder_plan'}), null);
});
test('checkout ignores invalid or altered pack amounts', () => {
  const pack = CREDIT_PACKS[1];
  const input = {pack,email:'owner@example.com',reference:'credit-123456',requestId:'request-1',callbackUrl:'https://example.com/',workspaceId:'workspace'};
  assert.equal(buildCreditCheckoutRequest(input).amount,250000);
  assert.throws(() => buildCreditCheckoutRequest({...input,pack:{...pack,amountMinor:1}}));
  assert.throws(() => buildCreditCheckoutRequest({...input,callbackUrl:'http://example.com/'}));
});
test('pending checkout cannot silently replace a different purchase', () => {
  const pack = CREDIT_PACKS[1];
  const now = new Date('2026-12-12T12:00:00Z');
  const pending = {purpose:'specialist_credit',credit_pack_key:pack.packKey,amount_minor:pack.amountMinor,currency:'NGN',checkout_url:'https://checkout.paystack.com/example',checkout_expires_at:'2026-12-12T12:30:00Z',provider_reference:'ref'};
  assert.equal(resolvePendingCreditCheckout({pending,pack,now}).action,'reuse');
  assert.equal(resolvePendingCreditCheckout({pending:{...pending,purpose:'builder_plan'},pack,now}).action,'conflict');
});

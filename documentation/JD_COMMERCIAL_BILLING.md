# James-Denning commercial billing

## Product policy

### Builder plans — prepaid, fixed-duration, NGN only

Builder is sold as four one-time purchases in Nigerian Naira. There is **no
recurring Builder subscription**: nothing renews automatically, no card is kept
for future charges, and a workspace simply buys another plan whenever it wants
more time.

| Plan ID | Duration | Price (NGN) | Amount in kobo | Included specialist rounds |
|---|---|---|---|---|
| `builder_1m` | 1 month | ₦9,900 | `990000` | 20 |
| `builder_2m` | 2 months | ₦18,900 | `1890000` | 40 |
| `builder_3m` | 3 months | ₦27,900 | `2790000` | 60 |
| `builder_12m` | 12 months | ₦99,900 | `9990000` | 240 |

Each calendar month of a paid plan includes 20 specialist rounds (one credit per delivered round). Extra rounds are sold as prepaid packs `work_10` (₦2,500) and `work_40` (₦9,000). Work-credit charging is on (`jd_work_credit_policy.charging_enabled`): approving holds one credit per round, and only a delivered report is taken. Rounds are paced (2 an hour, 4 a day) so a month's work cannot run in one go. Prepaid Naira specialist credit stays off so a round is never taken twice. Pending checkouts at the previous catalogue (₦29,900 / ₦54,900 / ₦79,900 / ₦289,900) remain verifiable as approved historical amounts; they grant time only, not work credits.

- Currency: `NGN`. Amounts are stored and sent to Paystack in **kobo**
  (`amount_minor`), i.e. 100 kobo = ₦1.
- The effective monthly equivalent and the "savings vs paying monthly" figures
  shown in the UI are display-only derivations of these fixed prices. They are
  never chargeable amounts.
- Trial: **3 days**, started once by a workspace owner/admin. Starting the trial
  does not take a payment. Plans can still be bought during a trial and start
  when the trial ends, so no gifted trial time is lost. Work-credit top-ups are
  available during the trial too. A running trial can be cancelled early by an
  owner/admin, which returns the workspace to checkout_required so a paid plan
  starts at the verified payment time instead of after the trial; already-granted
  trial credits remain usable for the rest of the trial window.
  The trial includes the same 20 specialist rounds as one Builder month for the
  trial window (`jd_work_credit_grant_trial`); no paid allowance is created
  until a plan is paid for.
- Employee/agent usage metering (USD per active agent-hour) is a **separate**
  product. Nigerian payment currency and AI-employee usage pricing are distinct
  features; enabling one must not change the other.

## Where the pricing lives

There is exactly one authoritative catalogue, imported by every surface:

- `supabase/functions/_shared/jd-builder-plans.mjs` — plan IDs, durations, kobo
  amounts, currency, monthly-equivalent and savings helpers, NGN formatting, and
  the guard that rejects client-supplied pricing fields.
- `src/config/billing.mjs` — re-exports the same catalogue for the billing page,
  so the UI and server cannot drift.
- `public.jd_builder_plan_amount(text)` / `public.jd_builder_plan_months(text)`
  — SQL mirrors used by the finalisation RPC. A migration check constraint also
  pins `amount_minor` to the catalogue for any row that carries a `plan_key`.

**The frontend never determines an amount, currency or duration.** Checkout
sends only:

```json
{ "action": "billing.checkout.create", "requestId": "<uuid>", "planKey": "builder_3m" }
```

The server rejects unknown or missing plan identifiers, unsupported currencies,
and any request carrying `amount`, `amountMinor`, `amount_minor`, `price`,
`currency`, `periodMonths`, `period_months`, `duration`, `months`, `recurring`
or `interval` (`billing_client_pricing_override`).

## One-time Paystack transaction flow

1. `jd-billing` authenticates the caller's JWT, derives the workspace from
   `profiles`, and requires `owner`/`admin`.
2. It resolves the selected plan from the server catalogue. A trial workspace
   may still check out: finalisation defers the paid period to the trial end.
3. Idempotency: an existing `requestId` returns the same reference/checkout URL.
   A different plan cannot reuse an open checkout. Only one *pending* payment
   row may exist per workspace (partial unique index).
4. A `jd_billing_payments` row is written **before** the provider call with the
   server-selected `amount_minor`, `currency = 'NGN'`, `plan_key` and
   `period_months`.
5. `POST https://api.paystack.co/transaction/initialize` is called with the exact
   catalogue amount, `currency: "NGN"`, a unique `JDB…` reference, an HTTPS
   callback (`?billing=paystack&plan=<planKey>`) and metadata (`product`,
   `product_key`, `plan_key`, `period_months`, `request_id`, `workspace_id`).
   **No `plan` parameter is sent** — Builder checkout must not create or attach a
   recurring Paystack plan. `PAYSTACK_PLATFORM_PLAN_CODE` is no longer required
   for Builder checkout and is not referenced by the endpoint.
6. The hosted `authorization_url` is persisted and returned to the browser.

### Verification

- The browser redirect is only a hint. `billing.checkout.verify` looks the
  reference up **scoped to the caller's workspace**, then calls
  `GET /transaction/verify/:reference` server-to-server.
- `verifyTransaction()` (`supabase/functions/_shared/jd-builder-checkout.mjs`)
  requires: exact reference match, exact `amount` match against the persisted
  row, exact `currency` match (`NGN`), `status === "success"`, a non-declined
  gateway response, and agreement between the persisted plan/duration and the
  catalogue. Any mismatch is a hard rejection — no access is granted.
- `failed` / `abandoned` / `reversed` transactions mark the payment row `failed`;
  `pending`/`ongoing` leaves it untouched and returns "not verified".
- The Paystack webhook (`jd-paystack-webhook`) keeps timestamped HMAC signature
  verification over the raw request bytes, persists a replay-safe receipt before
  processing, re-verifies the transaction server-to-server, and ignores an
  already-`succeeded` payment. The legacy recurring-USD branch explicitly cannot
  consume an NGN charge.
- Abandoned checkouts are reconciled: an outstanding link is reused within the
  30-minute window, and a stale one is verified with Paystack (finalising a
  success, marking a failure, or refusing to create a duplicate) before a
  replacement is allowed.

## Subscription periods

Finalisation happens in `public.jd_billing_finalize_payment` (service-role only,
`security invoker`, tenant-scoped, row-locked with `FOR UPDATE`):

- The plan and duration are read from the **persisted payment row**, then
  re-validated against the SQL catalogue. The caller cannot pass a plan, price
  or duration.
- `period_start = trial_ends_at` when the subscription is still `trialing` and
  its trial ends after the verified payment time, so a plan bought during the
  trial starts after the gifted days. Otherwise
  `period_start = greatest(current_period_end, paid_at)` when the subscription
  is `active`/`past_due` and its paid-through date is still in the future;
  otherwise `period_start = paid_at`.
- `period_end = period_start + make_interval(months => <plan months>)`.
- The subscription records the purchased plan (`plan_key_v2`, `period_months`),
  currency and amount, sets `next_payment_at = null` and
  `cancel_at_period_end = false` — prepaid plans never auto-renew.
- One paid invoice plus one `platform_subscription` line is written per payment,
  with the plan, duration and period in the line metadata.
- Audit events: `payment.verified` / `payment.webhook_verified`, `invoice.paid`
  and `subscription.period_granted` (append-only `jd_billing_events`).
- Re-running finalisation for an already-`succeeded` payment returns the prior
  result (`reused: true`) without creating a second invoice or extending the
  period twice. A `failed` payment cannot be resurrected.
- `public.jd_billing_expire_prepaid_subscription(uuid)` marks a lapsed paid
  period `expired` with no charge and an audit event.

## Cancellation and renewal

- Prepaid purchases have nothing to cancel at Paystack. The billing endpoint
  returns `prepaid: true` and the paid-through date rather than pretending a
  future charge exists, and never calls Paystack for these workspaces.
- The UI shows the expiry date and states that no automatic charge will occur.
- Customers extend by purchasing another plan; the new period starts at the
  existing expiry so remaining paid time is preserved.
- The original provider-confirmed cancellation flow is preserved for any
  historical recurring-USD subscription that still has a
  `provider_subscription_code`.

## Environment variables

Server-side Supabase Edge Function secrets only (never `VITE_*`):

| Variable | Required for | Notes |
|---|---|---|
| `PAYSTACK_SECRET_KEY` | checkout, verify, webhook re-verification | Test key in staging |
| `PAYSTACK_WEBHOOK_SECRET` | timestamped webhook signature | Preferred signing secret |
| `JD_APP_URL` | checkout callback | Must be `https://` |
| `JD_BILLING_CHECKOUT_ENABLED` | checkout | Must be exactly `"true"` |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | all functions | Provided by the Supabase runtime |

`PAYSTACK_PLATFORM_PLAN_CODE` is **not** needed for Builder NGN checkout. Do not
add payment secrets to `.env`, Vite variables, source files or commits.

## Testing safely (no live charges)

Everything below runs offline — no Paystack account, no network, no charge:

```bash
npm run test:billing              # catalogue, checkout, verification, periods, work-credit, UI + endpoint contracts
npm run test:billing-database     # real migration SQL + finalisation RPC + work-credit ledger in isolated PGlite
npm run test:billing-migration    # rehearsal against the deployed schema shape + live rows
npm run test:paystack-acceptance  # Paystack API double driving the real verification/finalisation code
npm run test:dependency-security  # picomatch + ws backport provenance, before the npm audit gate
npm run build                     # production bundle
```

`test:paystack-acceptance` includes a **live Paystack test-mode** case that is
skipped unless both of these are set:

- `PAYSTACK_TEST_SECRET_KEY` — a `sk_test_…` key (the suite refuses `sk_live_…`)
- `PAYSTACK_ACCEPTANCE_LIVE=1`

Run it only against a test-mode account. Nothing in CI enables it, and no live
charge is ever initiated by any suite.

## Migration rehearsal

`npm run test:billing-migration` reconstructs the **deployed** production shape
(`thklwiybjuhrjqrrxyid`, checked 2026-12-01) rather than trusting the repository
snapshot: it includes the live subscription row (trialing, legacy USD 19) and the
inline-created CHECK constraints, then applies the migration in a single
transaction the way the Supabase runner does. It proves:

- all three currency CHECKs are widened to `NGN`/`USD` and no unrelated CHECK is
  dropped (payments gains exactly the two new Builder guards);
- the existing subscription row is unchanged — `plan_key`, `status`, `currency`,
  `amount_minor`, version and both trial timestamps are byte-identical, and
  `plan_key_v2`/`period_months` stay `NULL`;
- legacy USD payments with `NULL` plan still insert and still finalise;
- Builder rows with a wrong amount, `USD` currency or unknown plan id are
  rejected by the CHECKs;
- the rollback **fails closed** while NGN rows exist (no data loss), and
  succeeds once an operator reviews/exports them, after which the migration is
  re-appliable.

Production currently holds 1 subscription, 0 payments, 0 invoices and 1 audit
event; the rehearsal asserts that shape is preserved.

## Dependency security

`GHSA-37g9-w4hg-h9qr` (ws memory exhaustion via unbounded automatic pong
responses, ws 8.0.0–8.22.2) is resolved with a `package.json` override to
`ws@^8.23.1`. `scripts/test-ws-security.mjs` asserts that every resolved copy is
outside the vulnerable range, that no transitive consumer carries a nested
unpatched copy, that the patched pong ceiling exists in the installed receiver,
and that the version predicate rejects 8.22.2 — so a silent downgrade fails CI
before the `npm audit --audit-level=high` gate.

For local or CI work use `PAYSTACK_SECRET_KEY` set to a **test-mode** key with
`JD_BILLING_CHECKOUT_ENABLED=false`. In test mode, Paystack test cards produce
success/failure/abandonment without moving money. Never put live keys in a local
environment or CI.

Production is different: checkout is enabled there and the deployed key is the
live merchant key, so the local defaults above do not describe production. See
[Production status](#production-status-verified-2026-12-02).

## Migrations

| File | Purpose |
|---|---|
| `supabase/migrations/20261124135133_jd_commercial_billing.sql` | Billing tables, RLS, service-role grants, trial RPC |
| `supabase/migrations/20261126082931_jd_billing_payment_finalization.sql` | Pre-existing finalisation/cancellation RPCs |
| `supabase/migrations/20261201120000_jd_builder_ngn_plans.sql` | NGN currency support, `plan_key`/`period_months`, plan catalogue functions, idempotent finalisation with period extension, prepaid expiry RPC. Currency CHECKs are located by definition, so it cannot no-op on a differently-named baseline |
| `supabase/rollback/20261201120000_jd_builder_ngn_plans.rollback.sql` | Manual rollback (restores the previous finalisation routine; does not delete billing rows) |

Historical USD rows are untouched: `plan_key`/`period_months` stay `NULL` and
the NGN constraints only apply to rows that carry a plan. Legacy USD
finalisation still works for any historical recurring payment.

## Production status (verified 2026-12-02)

Builder NGN billing is **live** on `thklwiybjuhrjqrrxyid`.

| Item | State |
|---|---|
| Migration `20261201120000_jd_builder_ngn_plans.sql` | **Applied.** Currency CHECKs are `('NGN','USD')` on all three tables; `plan_key`/`period_months`/`plan_key_v2` exist; `jd_builder_plan_amount`/`jd_builder_plan_months`/`jd_billing_expire_prepaid_subscription` exist and are service-role only |
| `jd-billing` | Deployed with `_shared/jd-builder-*.mjs` in the bundle |
| `jd-paystack-webhook` | Deployed |
| `JD_BILLING_CHECKOUT_ENABLED` | `true` |
| `JD_APP_URL` | Set (must be `https://`; confirm it is the production host, not a preview URL) |
| `PAYSTACK_WEBHOOK_SECRET` | Set |
| First purchase | Succeeded — `builder_1m`, NGN 2,990,000 kobo, one invoice, one period grant |

Because checkout is enabled, **anyone clicking Upgrade is charged**. Treat the
Paystack account key as live from now on.

### Open items

- **Paystack webhooks are not arriving.** `jd_billing_webhook_receipts` is empty
  after a successful purchase, so finalisation came from the browser's verify
  call (`payment.verified`), not the webhook (`payment.webhook_verified`). A
  customer who closes the tab after paying is charged with no access until
  reconciliation runs. Confirm in Paystack that the webhook URL is
  `https://thklwiybjuhrjqrrxyid.supabase.co/functions/v1/jd-paystack-webhook`
  and that its signing secret equals `PAYSTACK_WEBHOOK_SECRET`.
- **The migration is not in Supabase's migration history.** It was applied
  through the connector, which returned no version stamp, so
  `supabase_migrations.schema_migrations` has no row for it. The SQL is
  idempotent-guarded (definition-based constraint drops, `if not exists`
  columns), so a re-run should be a no-op — but a future `supabase db push` may
  attempt it, and this has not been proven on this database.
- **Live Paystack test-mode acceptance is still outstanding.** The offline suite
  exercises the real verification and finalisation paths against a faithful API
  double, but only a test-mode merchant run can confirm provider configuration.
- Reconcile failed-renewal/recovery policy for any legacy recurring product.
- Employee/agent usage charging remains disabled (separate product).
- **Extension purchases take payment now but grant time later.** The UI states
  this explicitly. Whether to restrict extensions to a remaining-time threshold
  is an open product decision.

### How to finish the outstanding items

1. *Webhooks*: point Paystack's webhook URL at the function above and match the
   signing secret, then buy one `builder_1m` and confirm a
   `jd_billing_webhook_receipts` row appears and the event is
   `payment.webhook_verified`.
2. *Live acceptance*: with a test-mode merchant, run
   `PAYSTACK_TEST_SECRET_KEY=sk_test_… PAYSTACK_ACCEPTANCE_LIVE=1 npm run test:paystack-acceptance`
   and complete one manual checkout per plan with Paystack's test cards.

## Provider references

- [Paystack transaction initialize](https://paystack.com/docs/api/transaction/#initialize)
- [Paystack transaction verify](https://paystack.com/docs/api/transaction/#verify)
- [Paystack webhooks and signature verification](https://paystack.com/docs/payments/webhooks/)
- [Paystack supported currencies](https://paystack.com/docs/v2/api/supported-currencies)

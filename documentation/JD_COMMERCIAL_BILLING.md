# James-Denning commercial billing

## Product policy

### Builder plans — prepaid, fixed-duration, NGN only

Builder is sold as four one-time purchases in Nigerian Naira. There is **no
recurring Builder subscription**: nothing renews automatically, no card is kept
for future charges, and a workspace simply buys another plan whenever it wants
more time.

| Plan ID | Duration | Price (NGN) | Amount in kobo |
|---|---|---|---|
| `builder_1m` | 1 month | ₦29,900 | `2990000` |
| `builder_2m` | 2 months | ₦54,900 | `5490000` |
| `builder_3m` | 3 months | ₦79,900 | `7990000` |
| `builder_12m` | 12 months | ₦289,900 | `28990000` |

- Currency: `NGN`. Amounts are stored and sent to Paystack in **kobo**
  (`amount_minor`), i.e. 100 kobo = ₦1.
- The effective monthly equivalent and the "savings vs paying monthly" figures
  shown in the UI are display-only derivations of these fixed prices. They are
  never chargeable amounts.
- Trial: **3 days**, started once by a workspace owner/admin. Starting the trial
  does not take a payment, and checkout is blocked while a trial is running.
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
2. It resolves the selected plan from the server catalogue and refuses to
   continue while a free trial is active.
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
- `period_start = greatest(current_period_end, paid_at)` when the subscription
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
npm run test:billing            # catalogue, checkout, verification, periods, UI + endpoint contracts
npm run test:billing-database   # real migration SQL + finalisation RPC in isolated PGlite
npm run build                   # production bundle
```

Use `PAYSTACK_SECRET_KEY` set to a **test-mode** key only, with
`JD_BILLING_CHECKOUT_ENABLED=false` (the default) until a reviewed release. In
test mode, Paystack test cards produce success/failure/abandonment without
moving money. Never enable live keys, and never run a real charge, from CI or a
local environment.

## Migrations

| File | Purpose |
|---|---|
| `supabase/migrations/20261124135133_jd_commercial_billing.sql` | Billing tables, RLS, service-role grants, trial RPC |
| `supabase/migrations/20261126082931_jd_billing_payment_finalization.sql` | Pre-existing finalisation/cancellation RPCs |
| `supabase/migrations/20261201120000_jd_builder_ngn_plans.sql` | NGN currency support, `plan_key`/`period_months`, plan catalogue functions, idempotent finalisation with period extension, prepaid expiry RPC |
| `supabase/rollback/20261201120000_jd_builder_ngn_plans.rollback.sql` | Manual rollback (restores the previous finalisation routine; does not delete billing rows) |

Historical USD rows are untouched: `plan_key`/`period_months` stay `NULL` and
the NGN constraints only apply to rows that carry a plan. Legacy USD
finalisation still works for any historical recurring payment.

## Not production-ready yet

- Run authenticated Paystack **test-mode** end-to-end checks for all four plans:
  success, failure, abandonment, duplicate webhook, delayed webhook and
  duplicate verification.
- Rehearse the new migration in an isolated database and get an explicit release
  approval; it is not applied to production by merging this branch.
- Reconcile failed-renewal/recovery policy for any legacy recurring product.
- Employee/agent usage charging remains disabled (separate product).

## Provider references

- [Paystack transaction initialize](https://paystack.com/docs/api/transaction/#initialize)
- [Paystack transaction verify](https://paystack.com/docs/api/transaction/#verify)
- [Paystack webhooks and signature verification](https://paystack.com/docs/payments/webhooks/)
- [Paystack supported currencies](https://paystack.com/docs/v2/api/supported-currencies)

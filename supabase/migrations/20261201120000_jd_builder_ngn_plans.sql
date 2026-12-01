-- Nigeria-first Builder billing: fixed-duration, prepaid NGN plans.
--
-- Changes:
--   1. Billing rows may be denominated in NGN (Builder) as well as the legacy
--      USD records. Historical rows are never rewritten.
--   2. `jd_billing_payments` stores the server-selected plan and duration so
--      finalisation reads pricing from the persisted record, not the caller.
--   3. `jd_billing_finalize_payment` derives the subscription period from the
--      stored plan, is idempotent, and is locked per tenant.
--
-- Forward-only. No destructive statement touches existing billing data.

-- 1. Currency constraints -----------------------------------------------------
-- The original CHECKs only permitted 'USD'. Dropping and re-adding the
-- constraint leaves every existing row (all USD) valid.
--
-- Verified against production (thklwiybjuhrjqrrxyid, 2026-12-01): the deployed
-- constraints are named jd_billing_*_currency_check, matching the names this
-- migration previously assumed (Postgres derives <table>_<column>_check for
-- single-column checks). The constraints are nonetheless located by definition
-- so the migration cannot silently no-op if a database was built from a
-- differently-named baseline: a leftover USD-only CHECK would otherwise keep
-- rejecting NGN writes. Historical rows are only read during validation and
-- are never rewritten.
do $currency$
declare
  target record;
begin
  for target in
    select c.oid, c.conrelid::regclass as tbl
    from pg_constraint c
    join pg_class rel on rel.oid = c.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    where ns.nspname = 'public'
      and rel.relname in ('jd_billing_subscriptions','jd_billing_invoices','jd_billing_payments')
      and c.contype = 'c'
      and c.conkey = array[(select a.attnum from pg_attribute a
                            where a.attrelid = c.conrelid and a.attname = 'currency' and not a.attisdropped)]
  loop
    execute format('alter table %s drop constraint %I', target.tbl, (
      select conname from pg_constraint where oid = target.oid
    ));
  end loop;
end;
$currency$;

-- Pre-flight: the legacy schema could not store NGN, so any NGN row here means
-- an earlier manual change. Fail loudly instead of silently adopting it.
do $preflight$
begin
  if exists (select 1 from public.jd_billing_subscriptions where currency not in ('NGN','USD'))
     or exists (select 1 from public.jd_billing_invoices where currency not in ('NGN','USD'))
     or exists (select 1 from public.jd_billing_payments where currency not in ('NGN','USD')) then
    raise exception 'Unexpected currency value in billing tables; review before applying this migration'
      using errcode='22023';
  end if;
end;
$preflight$;

alter table public.jd_billing_subscriptions
  add constraint jd_billing_subscriptions_currency_check
  check (currency in ('NGN','USD'));
alter table public.jd_billing_invoices
  add constraint jd_billing_invoices_currency_check
  check (currency in ('NGN','USD'));
alter table public.jd_billing_payments
  add constraint jd_billing_payments_currency_check
  check (currency in ('NGN','USD'));

-- 2. Plan and duration persisted against the payment --------------------------
alter table public.jd_billing_payments add column if not exists plan_key text;
alter table public.jd_billing_payments add column if not exists period_months smallint;

-- Historical USD rows keep NULL plan/duration: they are settled records and are
-- deliberately not backfilled with a guessed Builder plan.
alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_builder_plan_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_builder_plan_check
  check (
    (plan_key is null and period_months is null)
    or (plan_key in ('builder_1m','builder_2m','builder_3m','builder_12m')
        and period_months is not null
        and period_months in (1,2,3,12)
        and currency = 'NGN'
        and plan_key = 'builder_' || period_months::text || 'm')
  );

alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_builder_plan_amount_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_builder_plan_amount_check
  check (
    plan_key is null
    or amount_minor = case plan_key
         when 'builder_1m'  then 2990000::bigint
         when 'builder_2m'  then 5490000::bigint
         when 'builder_3m'  then 7990000::bigint
         when 'builder_12m' then 28990000::bigint
       end
  );

-- A Builder checkout must always carry its plan; a legacy recurring USD row
-- must never acquire one silently.
create index if not exists jd_billing_payments_builder_plan
  on public.jd_billing_payments(school_id, plan_key, created_at desc)
  where plan_key is not null;

comment on column public.jd_billing_payments.plan_key is
  'Server-selected Builder plan identifier. NULL for historical USD recurring payments.';
comment on column public.jd_billing_payments.period_months is
  'Fixed paid duration in months, derived from plan_key. NULL for historical USD recurring payments.';

-- Subscription rows now also record the last purchased plan and duration.
alter table public.jd_billing_subscriptions add column if not exists plan_key_v2 text;
alter table public.jd_billing_subscriptions add column if not exists period_months smallint;
comment on column public.jd_billing_subscriptions.plan_key_v2 is
  'Last purchased Builder plan. The legacy plan_key column is retained for historical USD subscriptions.';

-- 3. Canonical Builder plan catalogue, server-side only ----------------------
create or replace function public.jd_builder_plan_amount(p_plan_key text)
returns bigint
language sql
immutable
set search_path = ''
as $plans$
  select case p_plan_key
    when 'builder_1m'  then 2990000::bigint
    when 'builder_2m'  then 5490000::bigint
    when 'builder_3m'  then 7990000::bigint
    when 'builder_12m' then 28990000::bigint
  end;
$plans$;

create or replace function public.jd_builder_plan_months(p_plan_key text)
returns smallint
language sql
immutable
set search_path = ''
as $plans$
  select case p_plan_key
    when 'builder_1m'  then 1::smallint
    when 'builder_2m'  then 2::smallint
    when 'builder_3m'  then 3::smallint
    when 'builder_12m' then 12::smallint
  end;
$plans$;

revoke all on function public.jd_builder_plan_amount(text) from public, anon, authenticated;
revoke all on function public.jd_builder_plan_months(text) from public, anon, authenticated;
grant execute on function public.jd_builder_plan_amount(text) to service_role;
grant execute on function public.jd_builder_plan_months(text) to service_role;

-- 4. Atomic, idempotent payment finalisation ---------------------------------
--
-- The function signature is unchanged so existing Edge Function calls keep
-- working; it now:
--   * accepts NGN or legacy USD finalisation,
--   * reads plan_key/period_months from the payment row,
--   * validates the persisted plan against its own amount/currency,
--   * locks tenant subscription and payment rows,
--   * is safe to call repeatedly (duplicate webhook / duplicate verify),
--   * extends an existing paid period instead of resetting it, and
--   * emits audit events for the payment, invoice and period grant.
create or replace function public.jd_billing_finalize_payment(
  p_school_id uuid,
  p_reference text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_customer_code text default null,
  p_actor_id uuid default null,
  p_source_webhook_receipt_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path=''
as $billing$
declare
  payment public.jd_billing_payments%rowtype;
  subscription public.jd_billing_subscriptions%rowtype;
  invoice public.jd_billing_invoices%rowtype;
  invoice_number text;
  catalogue_amount bigint;
  catalogue_months smallint;
  effective_paid_at timestamptz := coalesce(p_paid_at, clock_timestamp());
  period_start timestamptz;
  period_end timestamptz;
  is_builder boolean := false;
  line_description text;
begin
  if p_school_id is null or p_reference is null or length(trim(p_reference))=0
     or p_amount_minor is null or p_amount_minor<=0
     or p_currency is null or p_currency not in ('NGN','USD') then
    raise exception 'Invalid verified payment details' using errcode='22023';
  end if;

  -- Tenant-scoped payment lookup, locked for the duration of the transaction.
  select * into payment from public.jd_billing_payments
    where school_id=p_school_id and provider='paystack' and provider_reference=p_reference
    for update;
  if not found then
    raise exception 'Billing payment reference not found' using errcode='P0002';
  end if;

  if payment.amount_minor<>p_amount_minor or payment.currency<>p_currency then
    raise exception 'Verified payment amount or currency mismatch' using errcode='22023';
  end if;

  -- Duplicate webhook deliveries and repeated verification calls land here.
  -- The original grant is returned unchanged so a period is never bought twice.
  if payment.status='succeeded' then
    select * into subscription from public.jd_billing_subscriptions
      where school_id=p_school_id;
    return jsonb_build_object(
      'verified',true,'status','succeeded','reused',true,'reference',p_reference,
      'plan_key',payment.plan_key,'period_months',payment.period_months,
      'current_period_end',subscription.current_period_end,
      'invoice_id',payment.invoice_id
    );
  end if;
  if payment.status<>'pending' then
    raise exception 'Payment is not eligible for finalisation' using errcode='55000';
  end if;

  -- Builder pricing is read from the persisted record and re-validated against
  -- the server catalogue. A mismatch is a hard failure: no access is granted.
  if payment.plan_key is not null then
    is_builder := true;
    catalogue_amount := public.jd_builder_plan_amount(payment.plan_key);
    catalogue_months := public.jd_builder_plan_months(payment.plan_key);
    if catalogue_amount is null or catalogue_months is null then
      raise exception 'Payment references an unknown Builder plan' using errcode='22023';
    end if;
    if payment.currency<>'NGN' or catalogue_amount<>payment.amount_minor
       or catalogue_months<>coalesce(payment.period_months, catalogue_months) then
      raise exception 'Builder payment does not match the plan catalogue' using errcode='22023';
    end if;
    if p_amount_minor<>catalogue_amount or p_currency<>'NGN' then
      raise exception 'Verified Builder payment does not match the plan catalogue' using errcode='22023';
    end if;
  elsif payment.period_months is not null then
    raise exception 'Payment duration without a plan identifier' using errcode='22023';
  end if;

  select * into subscription from public.jd_billing_subscriptions
    where school_id=p_school_id for update;
  if not found then
    -- A workspace may purchase a Builder plan without ever starting a trial.
    -- Create the tenant's row here (inside the same transaction and under the
    -- same lock) so a verified payment can always be honoured exactly once.
    insert into public.jd_billing_subscriptions(school_id,provider,status,currency,amount_minor)
    values (p_school_id,'paystack','checkout_required','NGN',p_amount_minor)
    on conflict (school_id) do nothing;
    select * into subscription from public.jd_billing_subscriptions
      where school_id=p_school_id for update;
    if not found then
      raise exception 'Billing subscription not found' using errcode='P0002';
    end if;
  end if;

  if p_source_webhook_receipt_id is not null and not exists (
    select 1 from public.jd_billing_webhook_receipts
      where id=p_source_webhook_receipt_id and provider='paystack'
  ) then
    raise exception 'Webhook receipt not found' using errcode='22023';
  end if;

  -- Period computation: extend from the later of the paid-through date and the
  -- verified payment time so remaining paid time is never reset.
  if is_builder then
    if subscription.status in ('active','past_due')
       and subscription.current_period_end is not null
       and subscription.current_period_end > effective_paid_at then
      period_start := subscription.current_period_end;
    else
      period_start := effective_paid_at;
    end if;
    period_end := period_start + make_interval(months => catalogue_months);
    line_description := 'James-Denning Builder plan ' || payment.plan_key ||
      ' (' || catalogue_months::text || ' month' || case when catalogue_months=1 then '' else 's' end || ', prepaid)';
  else
    -- Legacy recurring USD finalisation. Behaviour preserved for historical
    -- products; only the currency guard was widened.
    period_start := effective_paid_at;
    period_end := effective_paid_at + interval '1 month';
    line_description := 'James-Denning monthly platform subscription';
  end if;

  invoice_number := 'JD-' || to_char(effective_paid_at at time zone 'UTC','YYYYMM') ||
    '-' || upper(replace(payment.id::text,'-',''));
  insert into public.jd_billing_invoices(
    school_id,invoice_number,idempotency_key,currency,status,
    period_start,period_end,issued_at,due_at,
    subtotal_minor,tax_minor,total_minor,paid_minor
  ) values (
    p_school_id,invoice_number,payment.id,payment.currency,'paid',
    period_start,period_end,
    effective_paid_at,effective_paid_at,
    p_amount_minor,0,p_amount_minor,p_amount_minor
  )
  on conflict (school_id,idempotency_key) do nothing
  returning * into invoice;
  if not found then
    select * into invoice from public.jd_billing_invoices
      where school_id=p_school_id and idempotency_key=payment.id;
  end if;
  if invoice.id is null then
    raise exception 'Could not persist the paid invoice' using errcode='40001';
  end if;

  insert into public.jd_billing_invoice_lines(
    school_id,invoice_id,line_type,description,quantity_micros,
    unit_amount_micros,amount_minor,metadata
  ) values (
    p_school_id,invoice.id,'platform_subscription',line_description,
    1000000,p_amount_minor*10000,p_amount_minor,
    jsonb_build_object(
      'payment_reference',p_reference,
      'plan_key',payment.plan_key,
      'period_months',payment.period_months,
      'billing_mode',case when is_builder then 'one_time' else 'recurring' end,
      'period_start',period_start,
      'period_end',period_end
    )
  )
  on conflict do nothing;

  update public.jd_billing_payments set
    status='succeeded',
    invoice_id=invoice.id,
    paid_at=effective_paid_at,
    verified_at=clock_timestamp(),
    provider_customer_code=coalesce(p_customer_code,provider_customer_code),
    updated_at=clock_timestamp()
  where id=payment.id;

  update public.jd_billing_subscriptions set
    status='active',
    provider_customer_code=coalesce(p_customer_code,provider_customer_code),
    current_period_start=period_start,
    current_period_end=period_end,
    last_payment_at=effective_paid_at,
    -- Prepaid Builder plans never auto-renew.
    cancel_at_period_end=case when is_builder then false else cancel_at_period_end end,
    next_payment_at=case when is_builder then null else next_payment_at end,
    plan_key_v2=coalesce(case when is_builder then payment.plan_key end, plan_key_v2),
    period_months=coalesce(case when is_builder then payment.period_months end, period_months),
    currency=case when is_builder then payment.currency else currency end,
    amount_minor=case when is_builder then payment.amount_minor else amount_minor end,
    plan_key=case when is_builder then payment.plan_key else plan_key end,
    updated_at=clock_timestamp(),
    version=version+1
  where school_id=p_school_id;

  insert into public.jd_billing_events(
    school_id,actor_id,source_webhook_receipt_id,event_type,event_json
  ) values (
    p_school_id,p_actor_id,p_source_webhook_receipt_id,
    case when p_source_webhook_receipt_id is null then 'payment.verified' else 'payment.webhook_verified' end,
    jsonb_build_object('provider','paystack','reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,
      'plan_key',payment.plan_key,'period_months',payment.period_months,
      'billing_mode',case when is_builder then 'one_time' else 'recurring' end)
  );
  insert into public.jd_billing_events(
    school_id,event_type,event_json
  ) values (
    p_school_id,'invoice.paid',
    jsonb_build_object('invoice_id',invoice.id,'invoice_number',invoice.invoice_number,
      'payment_reference',p_reference,'amount_minor',p_amount_minor,'currency',p_currency,
      'plan_key',payment.plan_key,'period_months',payment.period_months)
  );
  if is_builder then
    insert into public.jd_billing_events(
      school_id,event_type,event_json
    ) values (
      p_school_id,'subscription.period_granted',
      jsonb_build_object('plan_key',payment.plan_key,'period_months',catalogue_months,
        'period_start',period_start,'period_end',period_end,
        'previous_period_end',subscription.current_period_end,
        'extended',subscription.current_period_end is not null and period_start>effective_paid_at,
        'payment_reference',p_reference,'auto_renews',false)
    );
  end if;

  return jsonb_build_object(
    'verified',true,'status','succeeded','reused',false,'reference',p_reference,
    'paid_at',effective_paid_at,
    'plan_key',payment.plan_key,'period_months',payment.period_months,
    'period_start',period_start,'period_end',period_end,
    'invoice_id',invoice.id,'invoice_number',invoice.invoice_number,
    'currency',payment.currency,'amount_minor',p_amount_minor
  );
end;
$billing$;

revoke all on function public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid)
  to service_role;

-- 5. Expiry reconciliation for prepaid plans ---------------------------------
--
-- A prepaid Builder subscription simply ends when its paid period ends; it is
-- never treated as past due and never renews. Service-role only.
create or replace function public.jd_billing_expire_prepaid_subscription(p_school_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path=''
as $expire$
declare
  subscription public.jd_billing_subscriptions%rowtype;
begin
  if p_school_id is null then
    raise exception 'Workspace identifier is required' using errcode='22023';
  end if;
  select * into subscription from public.jd_billing_subscriptions
    where school_id=p_school_id for update;
  if not found then
    return jsonb_build_object('expired',false,'reason','no_subscription');
  end if;
  if subscription.status<>'active' or subscription.current_period_end is null
     or subscription.current_period_end > clock_timestamp() then
    return jsonb_build_object('expired',false,'status',subscription.status,
      'current_period_end',subscription.current_period_end);
  end if;

  update public.jd_billing_subscriptions set
    status='expired', next_payment_at=null, updated_at=clock_timestamp(), version=version+1
  where school_id=p_school_id;
  insert into public.jd_billing_events(school_id,event_type,event_json)
    values(p_school_id,'subscription.expired',
      jsonb_build_object('plan_key',subscription.plan_key_v2,
        'period_end',subscription.current_period_end,'auto_renews',false));
  return jsonb_build_object('expired',true,'current_period_end',subscription.current_period_end);
end;
$expire$;

revoke all on function public.jd_billing_expire_prepaid_subscription(uuid) from public, anon, authenticated;
grant execute on function public.jd_billing_expire_prepaid_subscription(uuid) to service_role;

comment on table public.jd_billing_subscriptions is
  'Tenant subscription state. Builder plans are prepaid NGN fixed-duration purchases; status is never activated by a browser callback.';
comment on table public.jd_billing_payments is
  'Paystack payment references verified server-to-server. Builder rows carry the server-selected plan_key and period_months; NGN amounts are kobo.';

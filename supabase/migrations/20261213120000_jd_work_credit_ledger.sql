-- Work-credit ledger, connected to Builder payments and specialist usage.
--
-- A Builder plan at the work-credit prices includes 20 specialist rounds each
-- calendar month of the paid period. Extra rounds are sold as prepaid packs
-- (work_10, work_40). One delivered specialist round uses one credit.
-- Included credits are spent first. Charging is OFF: holds and captures are
-- no-ops until the platform owner sets jd_work_credit_policy.charging_enabled.
--
-- Pending Builder checkouts at the previous NGN catalogue remain payable:
-- jd_builder_plan_amount is the current price; jd_builder_plan_amount_is_approved
-- accepts both the current and the builder-ngn-v1 amounts.

-- 1. Policy: charging off ------------------------------------------------
create table if not exists public.jd_work_credit_policy (
  id boolean primary key default true check (id),
  charging_enabled boolean not null default false,
  included_credits_per_month integer not null default 20
    check (included_credits_per_month between 1 and 1000),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid null
);
insert into public.jd_work_credit_policy(id) values (true) on conflict (id) do nothing;

create table if not exists public.jd_work_credit_accounts (
  school_id uuid primary key references public.schools(id) on delete cascade,
  purchased_balance bigint not null default 0 check (purchased_balance >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.jd_work_credit_allowances (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  granted integer not null check (granted > 0),
  used integer not null default 0 check (used >= 0 and used <= granted),
  payment_id uuid null references public.jd_billing_payments(id) on delete restrict,
  unique (school_id, period_start)
);
create unique index if not exists jd_work_credit_allowance_payment_period
  on public.jd_work_credit_allowances(payment_id, period_start) where payment_id is not null;

create table if not exists public.jd_work_credit_reservations (
  id uuid primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  allowance_id uuid references public.jd_work_credit_allowances(id),
  allowance_credits integer not null check (allowance_credits >= 0),
  purchased_credits integer not null check (purchased_credits >= 0),
  status text not null default 'held' check (status in ('held','captured','released')),
  created_at timestamptz not null default clock_timestamp(),
  check (allowance_credits + purchased_credits > 0),
  check (allowance_credits = 0 or allowance_id is not null)
);
create index if not exists jd_work_credit_reservations_school_held
  on public.jd_work_credit_reservations(school_id) where status = 'held';

create table if not exists public.jd_work_credit_topups (
  payment_id uuid primary key references public.jd_billing_payments(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete cascade,
  credits integer not null check (credits > 0),
  created_at timestamptz not null default clock_timestamp()
);

alter table public.jd_work_credit_policy enable row level security;
alter table public.jd_work_credit_accounts enable row level security;
alter table public.jd_work_credit_allowances enable row level security;
alter table public.jd_work_credit_reservations enable row level security;
alter table public.jd_work_credit_topups enable row level security;
revoke all on public.jd_work_credit_policy, public.jd_work_credit_accounts,
  public.jd_work_credit_allowances, public.jd_work_credit_reservations,
  public.jd_work_credit_topups from public, anon, authenticated;
grant select, update on public.jd_work_credit_policy to service_role;
grant select, insert, update on public.jd_work_credit_accounts to service_role;
grant select, insert, update on public.jd_work_credit_allowances to service_role;
grant select, insert, update on public.jd_work_credit_reservations to service_role;
grant select, insert on public.jd_work_credit_topups to service_role;

-- 2. Current catalogue and approved historical amounts -------------------
alter table public.jd_billing_payments
  add column if not exists purpose text not null default 'plan';
alter table public.jd_billing_payments
  add column if not exists credit_pack_key text null;

create or replace function public.jd_builder_plan_amount(p_plan_key text)
returns bigint language sql immutable set search_path = '' as $plans$
  select case p_plan_key
    when 'builder_1m'  then 990000::bigint
    when 'builder_2m'  then 1890000::bigint
    when 'builder_3m'  then 2790000::bigint
    when 'builder_12m' then 9990000::bigint
  end;
$plans$;

create or replace function public.jd_builder_plan_amount_is_approved(p_plan_key text, p_amount bigint)
returns boolean language sql immutable set search_path = '' as $ok$
  select p_amount is not null and p_amount = any (array[
    case p_plan_key
      when 'builder_1m'  then 990000::bigint
      when 'builder_2m'  then 1890000::bigint
      when 'builder_3m'  then 2790000::bigint
      when 'builder_12m' then 9990000::bigint
    end,
    case p_plan_key
      when 'builder_1m'  then 2990000::bigint
      when 'builder_2m'  then 5490000::bigint
      when 'builder_3m'  then 7990000::bigint
      when 'builder_12m' then 28990000::bigint
    end
  ]);
$ok$;

create or replace function public.jd_work_credit_pack_credits(p_key text)
returns integer language sql immutable set search_path = '' as $$
  select case p_key when 'work_10' then 10 when 'work_40' then 40 else null end
$$;

create or replace function public.jd_work_credit_pack_amount(p_key text)
returns bigint language sql immutable set search_path = '' as $$
  select case p_key when 'work_10' then 250000::bigint when 'work_40' then 900000::bigint else null end
$$;

create or replace function public.jd_work_credit_charging_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select charging_enabled from public.jd_work_credit_policy where id), false)
$$;

create or replace function public.jd_work_credit_included_per_month()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select included_credits_per_month from public.jd_work_credit_policy where id), 20)
$$;

alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_builder_plan_amount_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_builder_plan_amount_check
  check (
    plan_key is null
    or public.jd_builder_plan_amount_is_approved(plan_key, amount_minor)
  );

alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_purpose_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_purpose_check check (
    (purpose = 'plan' and credit_pack_key is null)
    or (purpose = 'specialist_credit' and plan_key is null and period_months is null and currency = 'NGN'
        and credit_pack_key ~ '^credit_[0-9]{3,7}$')
    or (purpose = 'work_credit' and plan_key is null and period_months is null and currency = 'NGN'
        and credit_pack_key in ('work_10','work_40'))
  );

alter table public.jd_billing_invoice_lines
  drop constraint if exists jd_billing_invoice_lines_line_type_check;
alter table public.jd_billing_invoice_lines
  add constraint jd_billing_invoice_lines_line_type_check check (
    line_type in ('platform_subscription','employee_usage','adjustment','specialist_credit','work_credit')
  );

-- 3. Reserve / settle ----------------------------------------------------
create or replace function public.jd_work_credit_reserve(p_school uuid, p_id uuid, p_credits integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.jd_work_credit_allowances%rowtype;
  r public.jd_work_credit_reservations%rowtype;
  bought bigint; allowance_held bigint; purchased_held bigint;
  available bigint; included integer; purchased integer;
begin
  if p_school is null or p_id is null or p_credits is null or p_credits <= 0 then
    raise exception 'Invalid reservation' using errcode = '22023';
  end if;
  insert into public.jd_work_credit_accounts(school_id) values (p_school) on conflict do nothing;
  select purchased_balance into bought from public.jd_work_credit_accounts where school_id = p_school for update;
  select * into r from public.jd_work_credit_reservations where id = p_id;
  if found then
    if r.school_id <> p_school or r.allowance_credits + r.purchased_credits <> p_credits then
      raise exception 'Reservation id conflict' using errcode = '23505';
    end if;
    return jsonb_build_object('status', r.status, 'included', r.allowance_credits, 'purchased', r.purchased_credits, 'reused', true);
  end if;
  if (select count(*) from public.jd_work_credit_allowances
      where school_id = p_school and period_start <= clock_timestamp() and period_end > clock_timestamp()) > 1 then
    raise exception 'Overlapping allowance periods' using errcode = '23514';
  end if;
  select * into a from public.jd_work_credit_allowances
    where school_id = p_school and period_start <= clock_timestamp() and period_end > clock_timestamp();
  select coalesce(sum(allowance_credits), 0) into allowance_held
    from public.jd_work_credit_reservations where school_id = p_school and allowance_id = a.id and status = 'held';
  select coalesce(sum(purchased_credits), 0) into purchased_held
    from public.jd_work_credit_reservations where school_id = p_school and status = 'held';
  available := greatest(coalesce(a.granted - a.used, 0) - allowance_held, 0);
  included := least(available, p_credits)::integer;
  purchased := p_credits - included;
  if purchased > bought - purchased_held then
    raise exception 'Not enough work credits' using errcode = 'JD402';
  end if;
  insert into public.jd_work_credit_reservations(id, school_id, allowance_id, allowance_credits, purchased_credits)
    values (p_id, p_school, a.id, included, purchased);
  return jsonb_build_object('status', 'held', 'included', included, 'purchased', purchased, 'reused', false);
end $$;

create or replace function public.jd_work_credit_settle(p_school uuid, p_id uuid, p_delivered boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.jd_work_credit_reservations%rowtype; target text;
begin
  if p_school is null or p_id is null or p_delivered is null then
    raise exception 'Invalid settlement' using errcode = '22023';
  end if;
  perform 1 from public.jd_work_credit_accounts where school_id = p_school for update;
  select * into r from public.jd_work_credit_reservations where id = p_id and school_id = p_school for update;
  if not found then
    return jsonb_build_object('status', 'none', 'reused', false);
  end if;
  target := case when p_delivered then 'captured' else 'released' end;
  if r.status <> 'held' then
    if r.status <> target then raise exception 'Conflicting settlement' using errcode = '55000'; end if;
    return jsonb_build_object('status', r.status, 'reused', true);
  end if;
  if p_delivered then
    if r.allowance_credits > 0 then
      update public.jd_work_credit_allowances set used = used + r.allowance_credits
        where id = r.allowance_id and school_id = p_school and used + r.allowance_credits <= granted;
      if not found then raise exception 'Allowance unavailable' using errcode = '23514'; end if;
    end if;
    update public.jd_work_credit_accounts set purchased_balance = purchased_balance - r.purchased_credits,
        updated_at = clock_timestamp()
      where school_id = p_school and purchased_balance >= r.purchased_credits;
    if not found then raise exception 'Purchased credit unavailable' using errcode = '23514'; end if;
  end if;
  update public.jd_work_credit_reservations set status = target where id = p_id;
  return jsonb_build_object('status', target, 'reused', false);
end $$;

-- 4. Grants from verified payments ---------------------------------------
create or replace function public.jd_work_credit_grant_plan(p_school uuid, p_payment uuid)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare p record; i record; n integer; amount bigint; k integer; s timestamptz; e timestamptz; included integer;
begin
  if p_school is null or p_payment is null then raise exception 'Invalid payment' using errcode = '22023'; end if;
  insert into public.jd_work_credit_accounts(school_id) values (p_school) on conflict do nothing;
  perform 1 from public.jd_work_credit_accounts where school_id = p_school for update;
  select * into p from public.jd_billing_payments where id = p_payment and school_id = p_school for update;
  if not found or p.status <> 'succeeded' or p.verified_at is null or coalesce(p.purpose, 'plan') <> 'plan' or p.currency <> 'NGN' then
    raise exception 'Verified plan payment required' using errcode = '22023';
  end if;
  n := public.jd_builder_plan_months(p.plan_key);
  amount := public.jd_builder_plan_amount(p.plan_key);
  if n is null then raise exception 'Payment is not a Builder purchase' using errcode = '22023'; end if;
  if p.period_months is distinct from n then
    raise exception 'Payment is not a work-credit Builder purchase' using errcode = '22023';
  end if;
  -- Historical builder-ngn-v1 amounts bought time only; do not invent credits.
  if p.amount_minor is distinct from amount then
    return jsonb_build_object('granted_periods', 0, 'reused', false, 'reason', 'legacy_price');
  end if;
  select * into i from public.jd_billing_invoices where id = p.invoice_id and school_id = p_school;
  if not found or i.status <> 'paid' or i.idempotency_key <> p.id or i.currency <> 'NGN'
     or i.paid_minor <> p.amount_minor or i.total_minor <> p.amount_minor or i.period_start is null
     or i.period_end is distinct from i.period_start + make_interval(months => n) then
    raise exception 'Paid plan invoice required' using errcode = '22023';
  end if;
  included := public.jd_work_credit_included_per_month();
  if exists (select 1 from public.jd_work_credit_allowances where payment_id = p.id) then
    if (select count(*) from public.jd_work_credit_allowances where payment_id = p.id and school_id = p_school) <> n then
      raise exception 'Incomplete allowance grant' using errcode = '23514';
    end if;
    return jsonb_build_object('granted_periods', n, 'reused', true, 'included_per_month', included);
  end if;
  for k in 0..n-1 loop
    s := i.period_start + make_interval(months => k); e := i.period_start + make_interval(months => k+1);
    if exists (select 1 from public.jd_work_credit_allowances where school_id = p_school and period_start < e and period_end > s) then
      raise exception 'Overlapping allowance periods' using errcode = '23514';
    end if;
    insert into public.jd_work_credit_allowances(school_id, period_start, period_end, granted, payment_id)
      values (p_school, s, e, included, p.id);
  end loop;
  return jsonb_build_object('granted_periods', n, 'reused', false, 'included_per_month', included);
end $$;

create or replace function public.jd_work_credit_grant_topup(p_school uuid, p_payment uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; i record; quantity integer; price bigint;
begin
  if p_school is null or p_payment is null then raise exception 'Invalid payment' using errcode = '22023'; end if;
  insert into public.jd_work_credit_accounts(school_id) values (p_school) on conflict do nothing;
  perform 1 from public.jd_work_credit_accounts where school_id = p_school for update;
  select * into p from public.jd_billing_payments where id = p_payment and school_id = p_school for update;
  if not found or p.status <> 'succeeded' or p.verified_at is null or p.purpose <> 'work_credit' or p.currency <> 'NGN' then
    raise exception 'Verified work-credit payment required' using errcode = '22023';
  end if;
  quantity := public.jd_work_credit_pack_credits(p.credit_pack_key);
  price := public.jd_work_credit_pack_amount(p.credit_pack_key);
  if quantity is null or p.amount_minor is distinct from price then
    raise exception 'Invalid work-credit pack' using errcode = '22023';
  end if;
  select * into i from public.jd_billing_invoices where id = p.invoice_id and school_id = p_school;
  if not found or i.status <> 'paid' or i.idempotency_key <> p.id or i.currency <> 'NGN'
     or i.paid_minor <> p.amount_minor or i.total_minor <> p.amount_minor then
    raise exception 'Paid top-up invoice required' using errcode = '22023';
  end if;
  if exists (select 1 from public.jd_work_credit_topups where payment_id = p.id) then
    return jsonb_build_object('credits', quantity, 'reused', true);
  end if;
  insert into public.jd_work_credit_topups(payment_id, school_id, credits) values (p.id, p_school, quantity);
  update public.jd_work_credit_accounts set purchased_balance = purchased_balance + quantity, updated_at = clock_timestamp()
    where school_id = p_school;
  return jsonb_build_object('credits', quantity, 'reused', false);
end $$;

create or replace function public.jd_work_credit_state(p_school uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  bought bigint := 0; held_purchased bigint := 0; held_included bigint := 0;
  a public.jd_work_credit_allowances%rowtype;
  charging boolean := public.jd_work_credit_charging_enabled();
  included integer := public.jd_work_credit_included_per_month();
begin
  select purchased_balance into bought from public.jd_work_credit_accounts where school_id = p_school;
  select * into a from public.jd_work_credit_allowances
    where school_id = p_school and period_start <= clock_timestamp() and period_end > clock_timestamp();
  select coalesce(sum(purchased_credits), 0), coalesce(sum(allowance_credits) filter (where allowance_id = a.id), 0)
    into held_purchased, held_included
    from public.jd_work_credit_reservations where school_id = p_school and status = 'held';
  return jsonb_build_object(
    'charging_enabled', charging,
    'credits_per_round', 1,
    'included_per_month', included,
    'included_granted', coalesce(a.granted, 0),
    'included_used', coalesce(a.used, 0),
    'included_held', held_included,
    'included_remaining', greatest(coalesce(a.granted - a.used, 0) - held_included, 0),
    'purchased_balance', coalesce(bought, 0),
    'purchased_held', held_purchased,
    'purchased_available', greatest(coalesce(bought, 0) - held_purchased, 0),
    'held', held_included + held_purchased,
    'allowance', case when a.id is null then null else jsonb_build_object(
      'id', a.id, 'period_start', a.period_start, 'period_end', a.period_end,
      'granted', a.granted, 'used', a.used) end
  );
end $$;

-- 5. Top-up finaliser ----------------------------------------------------
create or replace function public.jd_work_credit_finalize_topup(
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
set search_path = ''
as $credit$
declare
  payment public.jd_billing_payments%rowtype;
  invoice public.jd_billing_invoices%rowtype;
  invoice_number text;
  pack_amount bigint;
  pack_credits integer;
  grant_result jsonb;
  state jsonb;
  effective_paid_at timestamptz := coalesce(p_paid_at, clock_timestamp());
begin
  if p_school_id is null or p_reference is null or length(trim(p_reference)) = 0
     or p_amount_minor is null or p_amount_minor <= 0 or p_currency is distinct from 'NGN' then
    raise exception 'Invalid verified top-up details' using errcode = '22023';
  end if;
  select * into payment from public.jd_billing_payments
    where school_id = p_school_id and provider = 'paystack' and provider_reference = p_reference
    for update;
  if not found then
    raise exception 'Billing payment reference not found' using errcode = 'P0002';
  end if;
  if payment.purpose is distinct from 'work_credit' then
    raise exception 'Payment is not a work-credit top-up' using errcode = '22023';
  end if;
  pack_amount := public.jd_work_credit_pack_amount(payment.credit_pack_key);
  pack_credits := public.jd_work_credit_pack_credits(payment.credit_pack_key);
  if pack_amount is null or payment.amount_minor <> pack_amount or payment.currency <> 'NGN'
     or p_amount_minor <> payment.amount_minor then
    raise exception 'Verified top-up does not match the work-credit catalogue' using errcode = '22023';
  end if;
  if payment.status = 'succeeded' then
    state := public.jd_work_credit_state(p_school_id);
    return jsonb_build_object('verified', true, 'status', 'succeeded', 'reused', true, 'reference', p_reference,
      'purpose', 'work_credit', 'credit_pack_key', payment.credit_pack_key, 'work_credits', pack_credits,
      'amount_minor', payment.amount_minor, 'currency', 'NGN', 'invoice_id', payment.invoice_id,
      'purchased_available', state->'purchased_available');
  end if;
  if payment.status <> 'pending' then
    raise exception 'Payment is not eligible for finalisation' using errcode = '55000';
  end if;
  if p_source_webhook_receipt_id is not null and not exists (
    select 1 from public.jd_billing_webhook_receipts where id = p_source_webhook_receipt_id and provider = 'paystack'
  ) then
    raise exception 'Webhook receipt not found' using errcode = '22023';
  end if;

  invoice_number := 'JDW-' || to_char(effective_paid_at at time zone 'UTC', 'YYYYMM') ||
    '-' || upper(replace(payment.id::text, '-', ''));
  insert into public.jd_billing_invoices(
    school_id, invoice_number, idempotency_key, currency, status,
    period_start, period_end, issued_at, due_at,
    subtotal_minor, tax_minor, total_minor, paid_minor
  ) values (
    p_school_id, invoice_number, payment.id, 'NGN', 'paid',
    effective_paid_at, null, effective_paid_at, effective_paid_at,
    p_amount_minor, 0, p_amount_minor, p_amount_minor
  )
  on conflict (school_id, idempotency_key) do nothing
  returning * into invoice;
  if not found then
    select * into invoice from public.jd_billing_invoices
      where school_id = p_school_id and idempotency_key = payment.id;
  end if;
  if invoice.id is null then
    raise exception 'Could not persist the paid invoice' using errcode = '40001';
  end if;
  insert into public.jd_billing_invoice_lines(
    school_id, invoice_id, line_type, description, quantity_micros, unit_amount_micros, amount_minor, metadata
  ) values (
    p_school_id, invoice.id, 'work_credit', 'James-Denning specialist rounds (prepaid top-up)',
    pack_credits * 1000000, (p_amount_minor * 10000) / pack_credits, p_amount_minor,
    jsonb_build_object('payment_reference', p_reference, 'credit_pack_key', payment.credit_pack_key, 'work_credits', pack_credits)
  );

  update public.jd_billing_payments set
    status = 'succeeded', invoice_id = invoice.id, paid_at = effective_paid_at, verified_at = clock_timestamp(),
    provider_customer_code = coalesce(p_customer_code, provider_customer_code), updated_at = clock_timestamp()
  where id = payment.id;

  grant_result := public.jd_work_credit_grant_topup(p_school_id, payment.id);
  state := public.jd_work_credit_state(p_school_id);

  insert into public.jd_billing_events(school_id, actor_id, source_webhook_receipt_id, event_type, event_json)
  values (p_school_id, p_actor_id, p_source_webhook_receipt_id,
    case when p_source_webhook_receipt_id is null then 'work_credit.topup_verified' else 'work_credit.topup_webhook_verified' end,
    jsonb_build_object('provider', 'paystack', 'reference', p_reference, 'amount_minor', p_amount_minor,
      'currency', 'NGN', 'credit_pack_key', payment.credit_pack_key, 'work_credits', pack_credits,
      'invoice_id', invoice.id, 'grant', grant_result));

  return jsonb_build_object('verified', true, 'status', 'succeeded', 'reused', false, 'reference', p_reference,
    'purpose', 'work_credit', 'credit_pack_key', payment.credit_pack_key, 'work_credits', pack_credits,
    'paid_at', effective_paid_at, 'amount_minor', p_amount_minor, 'currency', 'NGN', 'invoice_id', invoice.id,
    'invoice_number', invoice.invoice_number, 'purchased_available', state->'purchased_available');
end;
$credit$;

-- 6. Plan finaliser: approved amounts + work-credit grant ----------------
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
  catalogue_months smallint;
  work_credits jsonb;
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

  select * into payment from public.jd_billing_payments
    where school_id=p_school_id and provider='paystack' and provider_reference=p_reference
    for update;
  if not found then
    raise exception 'Billing payment reference not found' using errcode='P0002';
  end if;
  if payment.purpose = 'specialist_credit' then
    raise exception 'Specialist credit top-ups are finalised separately' using errcode='22023';
  end if;
  if payment.purpose = 'work_credit' then
    raise exception 'Work-credit top-ups are finalised separately' using errcode='22023';
  end if;

  if payment.amount_minor<>p_amount_minor or payment.currency<>p_currency then
    raise exception 'Verified payment amount or currency mismatch' using errcode='22023';
  end if;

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

  if payment.plan_key is not null then
    is_builder := true;
    catalogue_months := public.jd_builder_plan_months(payment.plan_key);
    if catalogue_months is null then
      raise exception 'Payment references an unknown Builder plan' using errcode='22023';
    end if;
    if payment.currency<>'NGN' or not public.jd_builder_plan_amount_is_approved(payment.plan_key, payment.amount_minor)
       or catalogue_months<>coalesce(payment.period_months, catalogue_months) then
      raise exception 'Builder payment does not match an approved plan price' using errcode='22023';
    end if;
    if p_amount_minor<>payment.amount_minor or p_currency<>'NGN' then
      raise exception 'Verified Builder payment does not match the payment record' using errcode='22023';
    end if;
  elsif payment.period_months is not null then
    raise exception 'Payment duration without a plan identifier' using errcode='22023';
  end if;

  select * into subscription from public.jd_billing_subscriptions
    where school_id=p_school_id for update;
  if not found then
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
      'period_end',period_end,
      'included_work_credits_per_month', case when is_builder then public.jd_work_credit_included_per_month() else null end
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
    work_credits := public.jd_work_credit_grant_plan(p_school_id, payment.id);
  end if;

  return jsonb_build_object(
    'verified',true,'status','succeeded','reused',false,'reference',p_reference,
    'paid_at',effective_paid_at,
    'plan_key',payment.plan_key,'period_months',payment.period_months,
    'period_start',period_start,'period_end',period_end,
    'invoice_id',invoice.id,'invoice_number',invoice.invoice_number,
    'currency',payment.currency,'amount_minor',p_amount_minor,
    'work_credits',work_credits
  );
end;
$billing$;

revoke all on function public.jd_builder_plan_amount_is_approved(text, bigint) from public, anon, authenticated;
revoke all on function public.jd_work_credit_pack_credits(text) from public, anon, authenticated;
revoke all on function public.jd_work_credit_pack_amount(text) from public, anon, authenticated;
revoke all on function public.jd_work_credit_charging_enabled() from public, anon, authenticated;
revoke all on function public.jd_work_credit_included_per_month() from public, anon, authenticated;
revoke all on function public.jd_work_credit_reserve(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.jd_work_credit_settle(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.jd_work_credit_grant_plan(uuid, uuid) from public, anon, authenticated;
revoke all on function public.jd_work_credit_grant_topup(uuid, uuid) from public, anon, authenticated;
revoke all on function public.jd_work_credit_state(uuid) from public, anon, authenticated;
revoke all on function public.jd_work_credit_finalize_topup(uuid, text, bigint, text, timestamptz, text, uuid, uuid) from public, anon, authenticated;

grant execute on function public.jd_builder_plan_amount_is_approved(text, bigint) to service_role;
grant execute on function public.jd_work_credit_pack_credits(text) to service_role;
grant execute on function public.jd_work_credit_pack_amount(text) to service_role;
grant execute on function public.jd_work_credit_charging_enabled() to service_role;
grant execute on function public.jd_work_credit_included_per_month() to service_role;
grant execute on function public.jd_work_credit_reserve(uuid, uuid, integer) to service_role;
grant execute on function public.jd_work_credit_settle(uuid, uuid, boolean) to service_role;
grant execute on function public.jd_work_credit_grant_plan(uuid, uuid) to service_role;
grant execute on function public.jd_work_credit_grant_topup(uuid, uuid) to service_role;
grant execute on function public.jd_work_credit_state(uuid) to service_role;
grant execute on function public.jd_work_credit_finalize_topup(uuid, text, bigint, text, timestamptz, text, uuid, uuid) to service_role;


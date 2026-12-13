-- DEVELOPMENT DRAFT ONLY. Superseded by
-- supabase/migrations/20261213120000_jd_work_credit_ledger.sql
-- (and 20261213121000 for specialist approve/settle hooks). Kept so the
-- isolated draft tests continue to lock the original reservation rules.
create table public.jd_work_credit_accounts_v2 (
  school_id uuid primary key references public.schools(id) on delete cascade,
  purchased_balance bigint not null default 0 check (purchased_balance >= 0)
);
create table public.jd_work_credit_allowances_v2 (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  granted integer not null check (granted > 0),
  used integer not null default 0 check (used >= 0 and used <= granted),
  unique (school_id, period_start)
);
create table public.jd_work_credit_reservations_v2 (
  id uuid primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  allowance_id uuid references public.jd_work_credit_allowances_v2(id),
  allowance_credits integer not null check (allowance_credits >= 0),
  purchased_credits integer not null check (purchased_credits >= 0),
  status text not null default 'held' check (status in ('held','captured','released')),
  check (allowance_credits + purchased_credits > 0),
  check (allowance_credits = 0 or allowance_id is not null)
);
alter table public.jd_work_credit_accounts_v2 enable row level security;
alter table public.jd_work_credit_allowances_v2 enable row level security;
alter table public.jd_work_credit_reservations_v2 enable row level security;
revoke all on public.jd_work_credit_accounts_v2, public.jd_work_credit_allowances_v2,
  public.jd_work_credit_reservations_v2 from public, anon, authenticated, service_role;

-- Reserve from the active included allowance first. The account row serializes
-- all work-credit operations in a tenant, including first-time creation.
create function public.jd_work_credit_reserve_v2(p_school uuid, p_id uuid, p_credits integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.jd_work_credit_allowances_v2%rowtype;
  r public.jd_work_credit_reservations_v2%rowtype;
  bought bigint; allowance_held bigint; purchased_held bigint;
  available bigint; included integer; purchased integer;
begin
  if p_school is null or p_id is null or p_credits is null or p_credits <= 0 then
    raise exception 'Invalid reservation' using errcode = '22023';
  end if;
  insert into public.jd_work_credit_accounts_v2(school_id) values(p_school) on conflict do nothing;
  select purchased_balance into bought from public.jd_work_credit_accounts_v2 where school_id=p_school for update;
  select * into r from public.jd_work_credit_reservations_v2 where id=p_id;
  if found then
    if r.school_id <> p_school or r.allowance_credits + r.purchased_credits <> p_credits then
      raise exception 'Reservation id conflict' using errcode = '23505';
    end if;
    return jsonb_build_object('status',r.status,'included',r.allowance_credits,'purchased',r.purchased_credits,'reused',true);
  end if;
  -- Overlapping grants must not be created by the future grant writer. Refuse
  -- ambiguity rather than choosing a grant and inadvertently overspending.
  if (select count(*) from public.jd_work_credit_allowances_v2
      where school_id=p_school and period_start <= now() and period_end > now()) > 1 then
    raise exception 'Overlapping allowance periods' using errcode='23514';
  end if;
  select * into a from public.jd_work_credit_allowances_v2
    where school_id=p_school and period_start <= now() and period_end > now();
  select coalesce(sum(allowance_credits),0) into allowance_held
    from public.jd_work_credit_reservations_v2 where school_id=p_school and allowance_id=a.id and status='held';
  select coalesce(sum(purchased_credits),0) into purchased_held
    from public.jd_work_credit_reservations_v2 where school_id=p_school and status='held';
  available := greatest(coalesce(a.granted - a.used,0) - allowance_held,0);
  included := least(available,p_credits)::integer;
  purchased := p_credits - included;
  if purchased > bought - purchased_held then
    raise exception 'Not enough work credits' using errcode='JD402';
  end if;
  insert into public.jd_work_credit_reservations_v2(id,school_id,allowance_id,allowance_credits,purchased_credits)
    values(p_id,p_school,a.id,included,purchased);
  return jsonb_build_object('status','held','included',included,'purchased',purchased,'reused',false);
end $$;

-- A hold can be captured or released once. A terminal replay must agree with
-- the original outcome, preventing failed work becoming a charge later.
create function public.jd_work_credit_settle_v2(p_school uuid, p_id uuid, p_delivered boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.jd_work_credit_reservations_v2%rowtype; target text;
begin
  if p_school is null or p_id is null or p_delivered is null then
    raise exception 'Invalid settlement' using errcode='22023';
  end if;
  perform 1 from public.jd_work_credit_accounts_v2 where school_id=p_school for update;
  if not found then raise exception 'Reservation not found' using errcode='P0002'; end if;
  select * into r from public.jd_work_credit_reservations_v2 where id=p_id and school_id=p_school for update;
  if not found then raise exception 'Reservation not found' using errcode='P0002'; end if;
  target := case when p_delivered then 'captured' else 'released' end;
  if r.status <> 'held' then
    if r.status <> target then raise exception 'Conflicting settlement' using errcode='55000'; end if;
    return jsonb_build_object('status',r.status,'reused',true);
  end if;
  if p_delivered then
    if r.allowance_credits > 0 then
      update public.jd_work_credit_allowances_v2 set used=used+r.allowance_credits
        where id=r.allowance_id and school_id=p_school and used+r.allowance_credits <= granted;
      if not found then raise exception 'Allowance unavailable' using errcode='23514'; end if;
    end if;
    update public.jd_work_credit_accounts_v2 set purchased_balance=purchased_balance-r.purchased_credits
      where school_id=p_school and purchased_balance >= r.purchased_credits;
    if not found then raise exception 'Purchased credit unavailable' using errcode='23514'; end if;
  end if;
  update public.jd_work_credit_reservations_v2 set status=target where id=p_id;
  return jsonb_build_object('status',target,'reused',false);
end $$;
revoke all on function public.jd_work_credit_reserve_v2(uuid,uuid,integer) from public, anon, authenticated, service_role;
revoke all on function public.jd_work_credit_settle_v2(uuid,uuid,boolean) from public, anon, authenticated, service_role;

-- Paid allowances are generated from the persisted verified payment and its
-- paid invoice, never from client-supplied dates, amounts or entitlements.
-- This remains an owner-only draft until finalisation is integrated atomically.
alter table public.jd_work_credit_allowances_v2 add column payment_id uuid;
create unique index jd_work_credit_allowance_payment_period_v2
  on public.jd_work_credit_allowances_v2(payment_id, period_start) where payment_id is not null;
create table public.jd_work_credit_topups_v2 (
  payment_id uuid primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  credits integer not null check (credits > 0),
  created_at timestamptz not null default now()
);
alter table public.jd_work_credit_topups_v2 enable row level security;
revoke all on public.jd_work_credit_topups_v2 from public, anon, authenticated, service_role;

create function public.jd_work_credit_grant_plan_v2(p_school uuid, p_payment uuid)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare p record; i record; n integer; amount bigint; k integer; s timestamptz; e timestamptz;
begin
  if p_school is null or p_payment is null then raise exception 'Invalid payment' using errcode='22023'; end if;
  insert into public.jd_work_credit_accounts_v2(school_id) values(p_school) on conflict do nothing;
  perform 1 from public.jd_work_credit_accounts_v2 where school_id=p_school for update;
  select * into p from public.jd_billing_payments where id=p_payment and school_id=p_school for update;
  if not found or p.status <> 'succeeded' or p.verified_at is null or p.purpose <> 'plan' or p.currency <> 'NGN' then
    raise exception 'Verified plan payment required' using errcode='22023';
  end if;
  n := case p.plan_key when 'builder_1m' then 1 when 'builder_2m' then 2 when 'builder_3m' then 3 when 'builder_12m' then 12 else null end;
  amount := case p.plan_key when 'builder_1m' then 990000 when 'builder_2m' then 1890000 when 'builder_3m' then 2790000 when 'builder_12m' then 9990000 else null end;
  if n is null or p.period_months is distinct from n or p.amount_minor is distinct from amount then
    raise exception 'Payment is not a work-credit Builder purchase' using errcode='22023';
  end if;
  select * into i from public.jd_billing_invoices where id=p.invoice_id and school_id=p_school;
  if not found or i.status <> 'paid' or i.idempotency_key <> p.id or i.currency <> 'NGN'
     or i.paid_minor <> p.amount_minor or i.total_minor <> p.amount_minor or i.period_start is null
     or i.period_end is distinct from i.period_start + make_interval(months => n) then
    raise exception 'Paid plan invoice required' using errcode='22023';
  end if;
  if exists(select 1 from public.jd_work_credit_allowances_v2 where payment_id=p.id) then
    if (select count(*) from public.jd_work_credit_allowances_v2 where payment_id=p.id and school_id=p_school) <> n then
      raise exception 'Incomplete allowance grant' using errcode='23514';
    end if;
    return jsonb_build_object('granted_periods',n,'reused',true);
  end if;
  for k in 0..n-1 loop
    s := i.period_start + make_interval(months => k); e := i.period_start + make_interval(months => k+1);
    if exists(select 1 from public.jd_work_credit_allowances_v2 where school_id=p_school and period_start < e and period_end > s) then
      raise exception 'Overlapping allowance periods' using errcode='23514';
    end if;
    insert into public.jd_work_credit_allowances_v2(school_id,period_start,period_end,granted,payment_id)
      values(p_school,s,e,20,p.id);
  end loop;
  return jsonb_build_object('granted_periods',n,'reused',false);
end $$;
revoke all on function public.jd_work_credit_grant_plan_v2(uuid,uuid) from public, anon, authenticated, service_role;

create function public.jd_work_credit_grant_topup_v2(p_school uuid, p_payment uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; i record; quantity integer; price bigint;
begin
  if p_school is null or p_payment is null then raise exception 'Invalid payment' using errcode='22023'; end if;
  insert into public.jd_work_credit_accounts_v2(school_id) values(p_school) on conflict do nothing;
  perform 1 from public.jd_work_credit_accounts_v2 where school_id=p_school for update;
  select * into p from public.jd_billing_payments where id=p_payment and school_id=p_school for update;
  if not found or p.status <> 'succeeded' or p.verified_at is null or p.purpose <> 'work_credit' or p.currency <> 'NGN' then
    raise exception 'Verified work-credit payment required' using errcode='22023';
  end if;
  quantity := case p.credit_pack_key when 'work_10' then 10 when 'work_40' then 40 else null end;
  price := case p.credit_pack_key when 'work_10' then 250000 when 'work_40' then 900000 else null end;
  if quantity is null or p.amount_minor is distinct from price then raise exception 'Invalid work-credit pack' using errcode='22023'; end if;
  select * into i from public.jd_billing_invoices where id=p.invoice_id and school_id=p_school;
  if not found or i.status <> 'paid' or i.idempotency_key <> p.id or i.currency <> 'NGN'
     or i.paid_minor <> p.amount_minor or i.total_minor <> p.amount_minor then
    raise exception 'Paid top-up invoice required' using errcode='22023';
  end if;
  if exists(select 1 from public.jd_work_credit_topups_v2 where payment_id=p.id) then
    return jsonb_build_object('credits',quantity,'reused',true);
  end if;
  insert into public.jd_work_credit_topups_v2(payment_id,school_id,credits) values(p.id,p_school,quantity);
  update public.jd_work_credit_accounts_v2 set purchased_balance=purchased_balance+quantity where school_id=p_school;
  return jsonb_build_object('credits',quantity,'reused',false);
end $$;
revoke all on function public.jd_work_credit_grant_topup_v2(uuid,uuid) from public, anon, authenticated, service_role;

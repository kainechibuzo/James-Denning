-- Pace work credits so a month's rounds cannot run in one burst.
-- Holds and captures count; released (failed) rounds do not.

alter table public.jd_work_credit_policy
  add column if not exists max_credits_per_hour integer;
alter table public.jd_work_credit_policy
  add column if not exists max_credits_per_day integer;

update public.jd_work_credit_policy
set max_credits_per_hour = coalesce(max_credits_per_hour, 2),
    max_credits_per_day = coalesce(max_credits_per_day, 4)
where id = true;

alter table public.jd_work_credit_policy
  alter column max_credits_per_hour set default 2;
alter table public.jd_work_credit_policy
  alter column max_credits_per_day set default 4;
alter table public.jd_work_credit_policy
  alter column max_credits_per_hour set not null;
alter table public.jd_work_credit_policy
  alter column max_credits_per_day set not null;

alter table public.jd_work_credit_policy
  drop constraint if exists jd_work_credit_policy_max_credits_per_hour_check;
alter table public.jd_work_credit_policy
  add constraint jd_work_credit_policy_max_credits_per_hour_check
  check (max_credits_per_hour between 1 and 20);
alter table public.jd_work_credit_policy
  drop constraint if exists jd_work_credit_policy_max_credits_per_day_check;
alter table public.jd_work_credit_policy
  add constraint jd_work_credit_policy_max_credits_per_day_check
  check (max_credits_per_day between 1 and 20);
alter table public.jd_work_credit_policy
  drop constraint if exists jd_work_credit_policy_rate_order_check;
alter table public.jd_work_credit_policy
  add constraint jd_work_credit_policy_rate_order_check
  check (max_credits_per_hour <= max_credits_per_day);

create or replace function public.jd_work_credit_max_per_hour()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select max_credits_per_hour from public.jd_work_credit_policy where id), 2)
$$;

create or replace function public.jd_work_credit_max_per_day()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select max_credits_per_day from public.jd_work_credit_policy where id), 4)
$$;

create or replace function public.jd_work_credit_spent_since(p_school uuid, p_since timestamptz)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(allowance_credits + purchased_credits), 0)::integer
  from public.jd_work_credit_reservations
  where school_id = p_school
    and status in ('held','captured')
    and created_at >= p_since
$$;

create or replace function public.jd_work_credit_reserve(p_school uuid, p_id uuid, p_credits integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.jd_work_credit_allowances%rowtype;
  r public.jd_work_credit_reservations%rowtype;
  bought bigint; allowance_held bigint; purchased_held bigint;
  available bigint; included integer; purchased integer;
  used_hour integer; used_day integer; hour_limit integer; day_limit integer;
  hour_start timestamptz; day_start timestamptz;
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
  hour_limit := public.jd_work_credit_max_per_hour();
  day_limit := public.jd_work_credit_max_per_day();
  hour_start := clock_timestamp() - interval '1 hour';
  day_start := date_trunc('day', clock_timestamp() at time zone 'UTC') at time zone 'UTC';
  used_hour := public.jd_work_credit_spent_since(p_school, hour_start);
  used_day := public.jd_work_credit_spent_since(p_school, day_start);
  if used_hour + p_credits > hour_limit then
    raise exception 'Work credit rate limit: hour' using errcode = 'JD429';
  end if;
  if used_day + p_credits > day_limit then
    raise exception 'Work credit rate limit: day' using errcode = 'JD429';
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

create or replace function public.jd_work_credit_state(p_school uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  bought bigint := 0; held_purchased bigint := 0; held_included bigint := 0;
  a public.jd_work_credit_allowances%rowtype;
  charging boolean := public.jd_work_credit_charging_enabled();
  included integer := public.jd_work_credit_included_per_month();
  hour_limit integer := public.jd_work_credit_max_per_hour();
  day_limit integer := public.jd_work_credit_max_per_day();
  used_hour integer := 0; used_day integer := 0;
begin
  select purchased_balance into bought from public.jd_work_credit_accounts where school_id = p_school;
  select * into a from public.jd_work_credit_allowances
    where school_id = p_school and period_start <= clock_timestamp() and period_end > clock_timestamp();
  select coalesce(sum(purchased_credits), 0), coalesce(sum(allowance_credits) filter (where allowance_id = a.id), 0)
    into held_purchased, held_included
    from public.jd_work_credit_reservations where school_id = p_school and status = 'held';
  used_hour := public.jd_work_credit_spent_since(p_school, clock_timestamp() - interval '1 hour');
  used_day := public.jd_work_credit_spent_since(p_school, date_trunc('day', clock_timestamp() at time zone 'UTC') at time zone 'UTC');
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
    'max_credits_per_hour', hour_limit,
    'max_credits_per_day', day_limit,
    'used_this_hour', used_hour,
    'used_today', used_day,
    'hour_remaining', greatest(hour_limit - used_hour, 0),
    'day_remaining', greatest(day_limit - used_day, 0),
    'allowance', case when a.id is null then null else jsonb_build_object(
      'id', a.id, 'period_start', a.period_start, 'period_end', a.period_end,
      'granted', a.granted, 'used', a.used) end
  );
end $$;

revoke all on function public.jd_work_credit_max_per_hour() from public, anon, authenticated;
revoke all on function public.jd_work_credit_max_per_day() from public, anon, authenticated;
revoke all on function public.jd_work_credit_spent_since(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.jd_work_credit_max_per_hour() to service_role;
grant execute on function public.jd_work_credit_max_per_day() to service_role;
grant execute on function public.jd_work_credit_spent_since(uuid, timestamptz) to service_role;
grant execute on function public.jd_work_credit_reserve(uuid, uuid, integer) to service_role;
grant execute on function public.jd_work_credit_state(uuid) to service_role;

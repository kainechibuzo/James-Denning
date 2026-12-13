-- Rollback for 20261213140000_jd_work_credit_rate_limit.sql.
-- Restores reserve/state without pacing. Policy rate-limit columns stay;
-- they are unused once the functions no longer read them.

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

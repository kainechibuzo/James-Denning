-- A 3-day free trial includes the Builder plan's monthly allowance of 20
-- specialist rounds for the trial window. Checkout is blocked while the trial
-- runs, so without this a trial workspace could approve a hire but every round
-- would wait forever on JD402 (waiting_reason = 'credit_low'). Paid credits
-- still come only from verified payments.

create or replace function public.jd_work_credit_grant_trial(p_school uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.jd_billing_subscriptions%rowtype;
  included integer;
  a public.jd_work_credit_allowances%rowtype;
begin
  if p_school is null then
    raise exception 'Invalid workspace' using errcode = '22023';
  end if;
  select * into s from public.jd_billing_subscriptions where school_id = p_school;
  if not found or s.status <> 'trialing' or s.trial_started_at is null or s.trial_ends_at is null
     or s.trial_ends_at <= s.trial_started_at then
    return jsonb_build_object('granted', 0, 'reused', false, 'reason', 'not_trialing');
  end if;
  select * into a from public.jd_work_credit_allowances
    where school_id = p_school and period_start = s.trial_started_at;
  if found then
    return jsonb_build_object('granted', a.granted, 'reused', true,
      'period_start', a.period_start, 'period_end', a.period_end);
  end if;
  if exists (
    select 1 from public.jd_work_credit_allowances
    where school_id = p_school and period_start < s.trial_ends_at and period_end > s.trial_started_at
  ) then
    return jsonb_build_object('granted', 0, 'reused', false, 'reason', 'overlapping_allowance');
  end if;
  included := public.jd_work_credit_included_per_month();
  insert into public.jd_work_credit_accounts(school_id) values (p_school) on conflict do nothing;
  insert into public.jd_work_credit_allowances(school_id, period_start, period_end, granted)
    values (p_school, s.trial_started_at, s.trial_ends_at, included)
    on conflict (school_id, period_start) do nothing
    returning * into a;
  if not found then
    select * into a from public.jd_work_credit_allowances
      where school_id = p_school and period_start = s.trial_started_at;
    return jsonb_build_object('granted', a.granted, 'reused', true,
      'period_start', a.period_start, 'period_end', a.period_end);
  end if;
  return jsonb_build_object('granted', a.granted, 'reused', false,
    'period_start', a.period_start, 'period_end', a.period_end);
end $$;

create or replace function public.jd_billing_grant_trial_work_credits()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'trialing' then
    perform public.jd_work_credit_grant_trial(new.school_id);
  end if;
  return new;
end $$;

drop trigger if exists jd_billing_subscription_trial_credits on public.jd_billing_subscriptions;
create trigger jd_billing_subscription_trial_credits
  after insert or update of status, trial_started_at, trial_ends_at
  on public.jd_billing_subscriptions
  for each row execute function public.jd_billing_grant_trial_work_credits();

-- Existing trials that started before this migration get the same allowance.
do $$
declare s record;
begin
  for s in
    select school_id from public.jd_billing_subscriptions
    where status = 'trialing' and trial_started_at is not null
      and trial_ends_at > trial_started_at and trial_ends_at > clock_timestamp()
  loop
    perform public.jd_work_credit_grant_trial(s.school_id);
  end loop;
end $$;

revoke all on function public.jd_work_credit_grant_trial(uuid) from public, anon, authenticated;
grant execute on function public.jd_work_credit_grant_trial(uuid) to service_role;
revoke all on function public.jd_billing_grant_trial_work_credits() from public, anon, authenticated, service_role;

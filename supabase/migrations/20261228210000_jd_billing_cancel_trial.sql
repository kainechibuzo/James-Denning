-- End a running free trial early so a paid Builder plan can start immediately.
-- Cancelling ends the trial window: the subscription returns to
-- checkout_required, the active trial allowance closes at the cancel time (so
-- it cannot overlap a paid allowance bought afterwards), and already-granted
-- trial credits remain usable up to that point.
create or replace function public.jd_billing_cancel_trial(p_school_id uuid, p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  s public.jd_billing_subscriptions%rowtype;
  now timestamptz := clock_timestamp();
begin
  if p_school_id is null then
    raise exception 'Invalid workspace' using errcode = '22023';
  end if;
  select * into s from public.jd_billing_subscriptions where school_id = p_school_id;
  if not found then
    raise exception 'Billing subscription not found' using errcode = 'P0002';
  end if;
  if s.status <> 'trialing' or s.trial_ends_at is null or s.trial_ends_at <= now then
    return jsonb_build_object('cancelled', false, 'reason', 'no_active_trial');
  end if;

  update public.jd_billing_subscriptions set
    status='checkout_required',
    trial_ends_at = null,
    updated_at = now,
    version = version + 1
  where school_id = p_school_id;

  update public.jd_work_credit_allowances
  set period_end = now
  where school_id = p_school_id
    and period_start = s.trial_started_at
    and period_end > now;

  insert into public.jd_billing_events(
    school_id, actor_id, event_type, event_json
  ) values (
    p_school_id, p_actor_id, 'subscription.trial_cancelled',
    jsonb_build_object('plan_key', s.plan_key, 'trial_started_at', s.trial_started_at)
  );

  return jsonb_build_object('cancelled', true, 'reason', 'trial_ended_early');
end $$;

revoke all on function public.jd_billing_cancel_trial(uuid, uuid) from public, anon, authenticated;
grant execute on function public.jd_billing_cancel_trial(uuid, uuid) to service_role;

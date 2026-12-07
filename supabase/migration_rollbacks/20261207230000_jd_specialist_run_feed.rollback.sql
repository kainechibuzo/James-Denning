-- Rollback of 20261207230000_jd_specialist_run_feed.sql (manual reference;
-- never run automatically). Restores jd_specialist_hire_list exactly as
-- 20261206200000_jd_specialist_hires.sql defined it (hires only, no runs),
-- then removes the run feed and its two indexes. No data is changed.
create or replace function public.jd_specialist_hire_list(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; actor_role text; a public.jd_workspace_autonomy%rowtype; s public.jd_billing_subscriptions%rowtype; hires jsonb;
begin
  tenant := public.jd_skills_tenant(p_actor);
  select role into actor_role from public.profiles where id = p_actor and school_id = tenant;
  if actor_role is null or actor_role not in ('owner','admin','manager') then
    raise exception 'Workspace membership required' using errcode = '42501';
  end if;
  select * into a from public.jd_workspace_autonomy where school_id = tenant;
  select * into s from public.jd_billing_subscriptions where school_id = tenant;
  select coalesce(jsonb_agg(public.jd_specialist_hire_receipt(h.id) order by
      case h.status when 'active' then 0 when 'paused' then 1 else 2 end, h.created_at desc), '[]'::jsonb)
    into hires
  from (select id, status, created_at from public.jd_specialist_hires where school_id = tenant order by created_at desc limit 50) h;
  return jsonb_build_object('hires', hires, 'can_hire', actor_role in ('owner','admin'),
    'rate_minor_per_hour', coalesce(a.agentic_rate_minor_per_hour, 150000), 'currency', coalesce(a.currency, 'NGN'),
    'spend_ceiling_seconds', coalesce(a.spend_ceiling_seconds, 3600), 'subscription_status', coalesce(s.status, 'not_started'),
    'charging_enabled', false);
end $$;
revoke all on function public.jd_specialist_hire_list(uuid) from public, anon, authenticated;
grant execute on function public.jd_specialist_hire_list(uuid) to service_role;
drop function if exists public.jd_specialist_run_feed(uuid, integer);
drop index if exists public.jd_automation_runs_team_plan_recent_idx;
drop index if exists public.jd_automation_steps_specialist_recent_idx;

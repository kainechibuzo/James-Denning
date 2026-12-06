-- Rollback of 20261206200000_jd_specialist_hires.sql (manual reference; never
-- run automatically). Stops the hire tick, removes the hire functions and
-- tables, and restores jd_specialist_run_reconcile_terminal exactly as
-- 20261202133000_jd_specialist_safe_settlement_recovery.sql defined it.
-- Specialist proposals created by hire rounds stay: they are billing records.
do $do$
begin
  if exists(select 1 from pg_catalog.pg_namespace where nspname = 'cron') then
    if exists(select 1 from cron.job where jobname = 'jd-specialist-hires-tick') then
      perform cron.unschedule('jd-specialist-hires-tick');
    end if;
  end if;
end
$do$;
drop function if exists public.jd_specialist_hires_dispatch_due(integer);
drop function if exists public.jd_specialist_hire_dispatch(uuid);
drop function if exists public.jd_specialist_hire_set_status(uuid, uuid, uuid, text);
drop function if exists public.jd_specialist_hire_list(uuid);
drop function if exists public.jd_specialist_hire_create(uuid, uuid, text, text, uuid, text, integer, integer, timestamptz, text, bigint);
drop function if exists public.jd_specialist_hire_receipt(uuid);
drop function if exists public.jd_specialist_hire_day_usage(uuid, timestamptz);
drop function if exists public.jd_specialist_hire_valid_timezone(text);
drop function if exists public.jd_specialist_hire_interval(text);
drop table if exists public.jd_specialist_hire_rounds;
drop table if exists public.jd_specialist_hires;

create or replace function public.jd_specialist_run_reconcile_terminal(p_limit integer default 100)
returns integer language plpgsql security definer set search_path='' as $$
declare item record; reconciled integer:=0;
begin
 for item in
  select p.id,p.school_id,p.run_id,p.requested_by,p.specialist_role,p.started_at
  from public.jd_specialist_run_proposals p
  join public.jd_automation_runs r on r.id=p.run_id and r.school_id=p.school_id
  where p.status='running'
   and r.status in ('completed','partially_completed','failed','cancelled')
   and p.started_at < clock_timestamp()-interval '90 seconds'
  order by p.started_at
  for update of p skip locked
  limit greatest(1,least(coalesce(p_limit,100),1000))
 loop
  update public.jd_specialist_run_proposals
  set status='failed',completed_at=clock_timestamp(),actual_seconds=0,
   actual_amount_minor=0,outcome='unknown_worker_terminated'
  where id=item.id and school_id=item.school_id and status='running';
  if found then
   insert into public.jd_audit_events(school_id,actor_id,run_id,event_type,event_json)
   values(item.school_id,item.requested_by,item.run_id,'agent.specialist.outcome_unknown_reconciled',
    jsonb_build_object('proposal_id',item.id,'role',item.specialist_role,
     'started_at',item.started_at,'actual_seconds',0,'actual_amount_minor',0,
     'reason','Parent execution is terminal but specialist settlement was not durably recorded',
     'automatic_retry',false,'charging_enabled',false));
   reconciled:=reconciled+1;
  end if;
 end loop;
 return reconciled;
end; $$;

revoke all on function public.jd_specialist_run_reconcile_terminal(integer) from public,anon,authenticated;
grant execute on function public.jd_specialist_run_reconcile_terminal(integer) to service_role;


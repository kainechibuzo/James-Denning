-- Specialist settlement safety and orphan recovery.
-- A proposal is billable only after a readable report was produced and verified.
-- Failed, timed-out, and unknown outcomes settle to zero usage.
create or replace function public.jd_specialist_run_settle(p_actor uuid,p_run uuid,p_outcome text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 tenant uuid;
 p public.jd_specialist_run_proposals%rowtype;
 seconds integer:=0;
 amount bigint:=0;
 status_value text;
 outcome_value text;
begin
 if p_outcome not in ('completed','timed_out','failed','unknown') then
  raise exception 'Unsupported specialist outcome' using errcode='22023';
 end if;
 tenant:=public.jd_skills_tenant(p_actor);
 select * into p from public.jd_specialist_run_proposals
  where run_id=p_run and school_id=tenant for update;
 if not found then raise exception 'Specialist proposal unavailable for settlement' using errcode='40001';end if;
 if p.status in ('completed','timed_out','failed') then
  return jsonb_build_object('proposal_id',p.id,'status',p.status,'actual_seconds',p.actual_seconds,
   'actual_amount_minor',p.actual_amount_minor,'currency',p.currency,'charging_enabled',false,
   'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
 end if;
 if p.status<>'running' or p.started_at is null then
  raise exception 'Running specialist proposal required for settlement' using errcode='40001';
 end if;
 status_value:=case
  when p_outcome='completed' and clock_timestamp()-p.started_at < make_interval(secs=>p.allocated_seconds) then 'completed'
  when p_outcome='timed_out' or clock_timestamp()-p.started_at >= make_interval(secs=>p.allocated_seconds) then 'timed_out'
  else 'failed'
 end;
 outcome_value:=case when p_outcome='unknown' then 'unknown_no_charge' else p_outcome end;
 if status_value='completed' then
  seconds:=greatest(0,least(p.allocated_seconds,extract(epoch from (clock_timestamp()-p.started_at))::integer));
  amount:=round(seconds*p.rate_minor_per_hour/3600.0)::bigint;
 end if;
 update public.jd_specialist_run_proposals
 set status=status_value,completed_at=clock_timestamp(),actual_seconds=seconds,
  actual_amount_minor=amount,outcome=outcome_value
 where id=p.id returning * into p;
 insert into public.jd_audit_events(school_id,actor_id,run_id,event_type,event_json)
 values(tenant,p_actor,p_run,'agent.specialist.settled',
  jsonb_build_object('proposal_id',p.id,'role',p.specialist_role,'status',p.status,
   'actual_seconds',p.actual_seconds,'actual_amount_minor',p.actual_amount_minor,
   'currency',p.currency,'outcome',outcome_value,'charging_enabled',false,
   'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false));
 return jsonb_build_object('proposal_id',p.id,'status',p.status,'actual_seconds',p.actual_seconds,
  'actual_amount_minor',p.actual_amount_minor,'currency',p.currency,'charging_enabled',false,
  'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
end; $$;

-- Reconcile proposals left running after their parent execution reached a
-- terminal state (for example, the Edge worker lease expired during a model call).
-- Unknown outcomes are closed with zero billable usage; never auto-retry them.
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

-- Repair any already-orphaned specialist proposals whose parent run is terminal.
do $$ begin
 perform public.jd_specialist_run_reconcile_terminal(1000);
end $$;

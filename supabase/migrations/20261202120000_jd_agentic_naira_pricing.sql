-- Convert agentic-time pricing to NGN and remove the accidental USD 100/hour default.
-- Charging remains disabled; this only changes quote and shadow-metering units.
alter table public.jd_workspace_autonomy
  alter column agentic_rate_minor_per_hour set default 150000,
  alter column currency set default 'NGN';
alter table public.jd_workspace_autonomy
  drop constraint if exists jd_workspace_autonomy_currency_check;
alter table public.jd_workspace_autonomy
  add constraint jd_workspace_autonomy_currency_check check(currency='NGN');
update public.jd_workspace_autonomy
 set agentic_rate_minor_per_hour=case
      when agentic_rate_minor_per_hour=10000 then 150000
      else round(agentic_rate_minor_per_hour*1357.12)::bigint
    end,
    currency='NGN',updated_at=clock_timestamp()
 where currency='USD';

alter table public.jd_specialist_run_proposals
  alter column currency set default 'NGN';
alter table public.jd_specialist_run_proposals
  drop constraint if exists jd_specialist_run_proposals_currency_check;
alter table public.jd_specialist_run_proposals
  add constraint jd_specialist_run_proposals_currency_check check(currency in ('NGN','USD'));

create or replace function public.jd_read_workspace_autonomy(p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tenant uuid;row public.jd_workspace_autonomy%rowtype;
begin
 tenant:=public.jd_skills_tenant(p_actor);
 select * into row from public.jd_workspace_autonomy where school_id=tenant;
 return jsonb_build_object('mode',coalesce(row.mode,'assisted'),
  'spend_ceiling_seconds',coalesce(row.spend_ceiling_seconds,3600),
  'agentic_rate_minor_per_hour',coalesce(row.agentic_rate_minor_per_hour,150000),
  'currency',coalesce(row.currency,'NGN'),
  'defaults_applied',row.school_id is null,
  'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
end; $$;


create or replace function public.jd_set_workspace_autonomy(p_actor uuid,p_request uuid,p_mode text,p_ceiling_seconds integer,p_rate_minor_per_hour bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tenant uuid;old public.jd_skill_requests%rowtype;req jsonb;result jsonb;
begin
 tenant:=public.jd_skills_tenant(p_actor);
 perform public.jd_skills_assert_admin(p_actor,tenant);
 if p_mode not in ('assisted','autonomous') or p_ceiling_seconds is null or p_ceiling_seconds not between 60 and 86400
    or p_rate_minor_per_hour is null or p_rate_minor_per_hour not between 100 and 100000000 then
  raise exception 'Autonomy mode, bounded spend ceiling and rate are required' using errcode='22023';
 end if;
 req:=jsonb_build_array('autonomy.set',p_actor,p_mode,p_ceiling_seconds,p_rate_minor_per_hour);
 select * into old from public.jd_skill_requests where school_id=tenant and request_id=p_request;
 if found then if old.request<>req then raise exception 'Request conflict' using errcode='40001';end if;return old.receipt;end if;
 insert into public.jd_workspace_autonomy(school_id,mode,spend_ceiling_seconds,agentic_rate_minor_per_hour,currency,updated_by,updated_at)
  values(tenant,p_mode,p_ceiling_seconds,p_rate_minor_per_hour,'NGN',p_actor,clock_timestamp())
  on conflict(school_id) do update set mode=excluded.mode,spend_ceiling_seconds=excluded.spend_ceiling_seconds,
   agentic_rate_minor_per_hour=excluded.agentic_rate_minor_per_hour,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 result:=jsonb_build_object('mode',p_mode,'spend_ceiling_seconds',p_ceiling_seconds,
  'agentic_rate_minor_per_hour',p_rate_minor_per_hour,'currency','NGN','hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
 insert into public.jd_skill_requests values(tenant,p_request,req,result);
 insert into public.jd_audit_events(school_id,actor_id,event_type,event_json) values(tenant,p_actor,'autonomy.mode_set',result);
 return result;
end; $$;


create or replace function public.jd_specialist_proposal_create(p_actor uuid,p_request uuid,p_role text,p_task text,p_seconds integer,p_spend_cap_seconds integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 tenant uuid;
 a public.jd_workspace_autonomy%rowtype;
 s public.jd_billing_subscriptions%rowtype;
 old public.jd_specialist_run_proposals%rowtype;
 rate bigint;
 amount bigint;
 result jsonb;
 committed integer;
 subscription_state text;
 block_reason text;
 eligible boolean := false;
begin
 tenant:=public.jd_skills_tenant(p_actor);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tenant::text,0));
 if not exists(select 1 from public.profiles where id=p_actor and school_id=tenant and role in ('owner','admin','manager')) then
  raise exception 'Workspace member required' using errcode='42501';
 end if;
 if p_role not in ('business_advisor','research_analyst','finance_analyst','operations_planner','product_designer','software_engineer','security_reviewer','quality_assurance')
 or p_task is null or length(trim(p_task)) not between 20 and 5000 or p_seconds not between 60 and 86400
 or p_spend_cap_seconds not between 60 and 86400 or p_seconds>p_spend_cap_seconds then
  raise exception 'Invalid specialist quote inputs' using errcode='22023';
 end if;
 select * into old from public.jd_specialist_run_proposals where school_id=tenant and request_id=p_request;
 if found then
  if old.specialist_role<>p_role or old.task<>p_task or old.allocated_seconds<>p_seconds or old.spend_cap_seconds<>p_spend_cap_seconds then
   raise exception 'Request conflict' using errcode='40001';
  end if;
  return jsonb_build_object('proposal_id',old.id,'status',old.status,'role',old.specialist_role,
   'allocated_seconds',old.allocated_seconds,'spend_cap_seconds',old.spend_cap_seconds,
   'rate_minor_per_hour',old.rate_minor_per_hour,'estimated_amount_minor',old.estimated_amount_minor,
   'currency',old.currency,'subscription_status',old.subscription_status,
   'authorization_eligible',old.status='awaiting_approval','authorization_block_reason',old.authorization_block_reason,
   'expires_at',old.expires_at,'charging_enabled',false,'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
 end if;
 select * into s from public.jd_billing_subscriptions where school_id=tenant;
 if s.id is null then
  subscription_state:='missing'; block_reason:='subscription_required';
 elsif s.status='trialing' and (s.trial_ends_at is null or s.trial_ends_at<=clock_timestamp()) then
  subscription_state:='expired'; block_reason:='subscription_expired';
 elsif s.status='expired' or (s.status='active' and s.current_period_end is not null and s.current_period_end<=clock_timestamp()) then
  subscription_state:='expired'; block_reason:='subscription_expired';
 elsif s.status not in ('trialing','active') then
  subscription_state:=s.status; block_reason:='subscription_not_eligible';
 else
  subscription_state:=s.status; eligible:=true;
 end if;
 select * into a from public.jd_workspace_autonomy where school_id=tenant;
 rate:=coalesce(a.agentic_rate_minor_per_hour,150000);
 if eligible then
  if p_spend_cap_seconds>coalesce(a.spend_ceiling_seconds,3600) then
   eligible:=false; block_reason:='workspace_time_ceiling_exceeded';
  else
   select coalesce(sum(allocated_seconds),0)::integer into committed
   from public.jd_specialist_run_proposals
   where school_id=tenant and status in ('approved','linked','running') and expires_at>clock_timestamp();
   if committed+p_seconds>coalesce(a.spend_ceiling_seconds,3600) then
    eligible:=false; block_reason:='workspace_time_capacity_unavailable';
   end if;
  end if;
 end if;
 amount:=round(p_seconds*rate/3600.0)::bigint;
 insert into public.jd_specialist_run_proposals(
  school_id,request_id,requested_by,specialist_role,task,allocated_seconds,spend_cap_seconds,
  rate_minor_per_hour,estimated_amount_minor,subscription_status,status,authorization_block_reason
 ) values(
  tenant,p_request,p_actor,p_role,trim(p_task),p_seconds,p_spend_cap_seconds,rate,amount,
  subscription_state,case when eligible then 'awaiting_approval' else 'quote_only' end,block_reason
 ) returning * into old;
 result:=jsonb_build_object('proposal_id',old.id,'status',old.status,'role',old.specialist_role,
  'allocated_seconds',old.allocated_seconds,'spend_cap_seconds',old.spend_cap_seconds,
  'rate_minor_per_hour',old.rate_minor_per_hour,'estimated_amount_minor',old.estimated_amount_minor,
  'currency',old.currency,'subscription_status',old.subscription_status,
  'authorization_eligible',eligible,'authorization_block_reason',block_reason,
  'expires_at',old.expires_at,'charging_enabled',false,'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
 insert into public.jd_audit_events(school_id,actor_id,event_type,event_json)
 values(tenant,p_actor,'agent.specialist.quoted',result);
 return result;
end; $$;
create or replace function public.jd_read_billing_summary(p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tenant uuid;a public.jd_workspace_autonomy%rowtype;s public.jd_billing_subscriptions%rowtype;skill_tally record;specialist_tally record;
begin
 tenant:=public.jd_skills_tenant(p_actor);
 select * into a from public.jd_workspace_autonomy where school_id=tenant;
 select * into s from public.jd_billing_subscriptions where school_id=tenant;
 select coalesce(sum(actual_seconds) filter(where status='completed'),0)::integer as actual_seconds,
  coalesce(sum(estimated_seconds) filter(where status='confirmed'),0)::integer as confirmed_seconds,
  coalesce(sum(actual_seconds*coalesce(a.agentic_rate_minor_per_hour,150000)/3600.0) filter(where status='completed'),0)::bigint as amount_minor
 into skill_tally from public.jd_agent_time_ledger where school_id=tenant;
 select coalesce(sum(actual_seconds),0)::integer as actual_seconds,
  coalesce(sum(allocated_seconds) filter(where status in ('approved','linked','running')),0)::integer as confirmed_seconds,
  coalesce(sum(case when currency='USD' then actual_amount_minor*1357.12 else actual_amount_minor end),0)::bigint as amount_minor,
  count(*) filter(where status in ('linked','running','completed','timed_out','failed'))::integer as specialist_runs
 into specialist_tally from public.jd_specialist_run_proposals where school_id=tenant;
 return jsonb_build_object('mode',coalesce(a.mode,'assisted'),'spend_ceiling_seconds',coalesce(a.spend_ceiling_seconds,3600),
  'agentic_rate_minor_per_hour',coalesce(a.agentic_rate_minor_per_hour,150000),'currency',coalesce(a.currency,'NGN'),
  'actual_seconds',skill_tally.actual_seconds+specialist_tally.actual_seconds,
  'confirmed_estimate_seconds',skill_tally.confirmed_seconds+specialist_tally.confirmed_seconds,
  'ledger_rows',(select count(*)::integer from public.jd_agent_time_ledger where school_id=tenant)+specialist_tally.specialist_runs,
  'specialist_runs',specialist_tally.specialist_runs,
  'amount_minor_actual',skill_tally.amount_minor+specialist_tally.amount_minor,
  'subscription_status',coalesce(s.status,'not_started'),
  'charging_enabled',false,'pricing_policy','agentic-seconds-v1',
  'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
end; $$;



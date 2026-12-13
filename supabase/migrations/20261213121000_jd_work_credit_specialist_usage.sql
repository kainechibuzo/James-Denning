-- Work-credit holds on specialist quote/approve/settle and hire-list copy.
-- Requires 20261212210000 (proposals) and 20261213120000 (ledger).

create or replace function public.jd_work_credit_hold_proposal(p_proposal uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare school uuid;
begin
  select school_id into school from public.jd_specialist_run_proposals where id = p_proposal for update;
  if school is null then raise exception 'Specialist proposal unavailable' using errcode = '40001'; end if;
  if not public.jd_work_credit_charging_enabled() then
    return jsonb_build_object('held', false, 'reason', 'charging_off');
  end if;
  return public.jd_work_credit_reserve(school, p_proposal, 1);
end $$;

create or replace function public.jd_work_credit_settle_proposal(p_proposal uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare school uuid; status_value text;
begin
  select school_id, status into school, status_value from public.jd_specialist_run_proposals where id = p_proposal for update;
  if school is null then return jsonb_build_object('status', 'none'); end if;
  return public.jd_work_credit_settle(school, p_proposal, status_value = 'completed');
end $$;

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
 charging boolean;
 credit jsonb;
begin
 tenant:=public.jd_skills_tenant(p_actor);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tenant::text,0));
 if not exists(select 1 from public.profiles where id=p_actor and school_id=tenant and role in ('owner','admin','manager')) then
  raise exception 'Workspace member required' using errcode='42501';
 end if;
 if p_role not in ('business_advisor','research_analyst','finance_analyst','operations_planner','product_designer','software_engineer','security_reviewer','quality_assurance','outreach_specialist')
 or p_task is null or length(trim(p_task)) not between 20 and 5000 or p_seconds not between 60 and 86400
 or p_spend_cap_seconds not between 60 and 86400 or p_seconds>p_spend_cap_seconds then
  raise exception 'Invalid specialist quote inputs' using errcode='22023';
 end if;
 charging:=public.jd_specialist_charging_enabled();
 credit:=public.jd_specialist_credit_state(tenant);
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
   'expires_at',old.expires_at,'charging_enabled',charging,
   'pricing_policy','specialist-report-v1','price_per_report_minor',public.jd_specialist_report_price(),
   'credit_available_minor',(credit->>'available_minor')::bigint,
   'credit_sufficient',(not charging) or (credit->>'available_minor')::bigint>=old.estimated_amount_minor,
   'work_credit', public.jd_work_credit_state(tenant), 'work_credits_per_round', 1,
   'work_credit_charging_enabled', public.jd_work_credit_charging_enabled(),
   'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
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
 -- One report at the flat per-report price, whatever the time cap.
 amount:=public.jd_specialist_report_price();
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
  'expires_at',old.expires_at,'charging_enabled',charging,
   'pricing_policy','specialist-report-v1','price_per_report_minor',public.jd_specialist_report_price(),
   'credit_available_minor',(credit->>'available_minor')::bigint,
   'credit_sufficient',(not charging) or (credit->>'available_minor')::bigint>=old.estimated_amount_minor,
   'work_credit', public.jd_work_credit_state(tenant), 'work_credits_per_round', 1,
   'work_credit_charging_enabled', public.jd_work_credit_charging_enabled(),
   'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
 insert into public.jd_audit_events(school_id,actor_id,event_type,event_json)
 values(tenant,p_actor,'agent.specialist.quoted',result);
 return result;
end; $$;

create or replace function public.jd_specialist_proposal_approve(p_actor uuid,p_request uuid,p_proposal uuid,p_decision text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tenant uuid;p public.jd_specialist_run_proposals%rowtype;s public.jd_billing_subscriptions%rowtype;old public.jd_skill_requests%rowtype;req jsonb;result jsonb;ceiling_value integer;committed integer;
begin
 tenant:=public.jd_skills_tenant(p_actor);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tenant::text,0));
 if not exists(select 1 from public.profiles where id=p_actor and school_id=tenant and role in ('owner','admin')) then raise exception 'Workspace administrator required to approve agent spend' using errcode='42501';end if;
 if p_decision not in ('approve','decline') then raise exception 'Explicit decision required' using errcode='22023';end if;
 req:=jsonb_build_array('agent.specialist.decision',p_actor,p_proposal,p_decision);
 select * into old from public.jd_skill_requests where school_id=tenant and request_id=p_request;
 if found then if old.request<>req then raise exception 'Request conflict' using errcode='40001';end if;return old.receipt;end if;
 select * into p from public.jd_specialist_run_proposals where id=p_proposal and school_id=tenant for update;
 if not found or p.status<>'awaiting_approval' or p.expires_at<=clock_timestamp() then raise exception 'Pending, unexpired proposal required' using errcode='40001';end if;
 if p.requested_by<>p_actor then raise exception 'Only the requesting owner/admin can confirm this specialist run' using errcode='42501';end if;
 if p_decision='approve' then
  select * into s from public.jd_billing_subscriptions where school_id=tenant;
  if s.id is null or s.status not in ('trialing','active') or (s.status='trialing' and (s.trial_ends_at is null or s.trial_ends_at<=clock_timestamp())) or (s.status='active' and s.current_period_end is not null and s.current_period_end<=clock_timestamp()) then raise exception 'Subscription is no longer eligible for specialist execution' using errcode='42501';end if;
  select coalesce(spend_ceiling_seconds,3600) into ceiling_value from public.jd_workspace_autonomy where school_id=tenant;
  if ceiling_value is null then ceiling_value:=3600;end if;
  select coalesce(sum(allocated_seconds),0)::integer into committed from public.jd_specialist_run_proposals where school_id=tenant and id<>p.id and status in ('approved','linked','running') and expires_at>clock_timestamp();
  if committed+p.allocated_seconds>ceiling_value then raise exception 'Workspace agent-time ceiling reached before approval' using errcode='54000';end if;
  perform public.jd_specialist_credit_hold(p.id);
  perform public.jd_work_credit_hold_proposal(p.id);
 end if;
 update public.jd_specialist_run_proposals set status=case when p_decision='approve' then 'approved' else 'declined' end,approved_by=case when p_decision='approve' then p_actor else null end,approved_at=case when p_decision='approve' then clock_timestamp() else null end where id=p.id returning * into p;
 result:=jsonb_build_object('proposal_id',p.id,'status',p.status,'role',p.specialist_role,'allocated_seconds',p.allocated_seconds,'spend_cap_seconds',p.spend_cap_seconds,'estimated_amount_minor',p.estimated_amount_minor,'currency',p.currency,'charging_enabled',public.jd_specialist_charging_enabled(),'work_credit_charging_enabled',public.jd_work_credit_charging_enabled(),'credit_source',p.credit_source,'credit_hold_minor',p.credit_hold_minor,'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
 insert into public.jd_skill_requests values(tenant,p_request,req,result);
 insert into public.jd_audit_events(school_id,actor_id,event_type,event_json) values(tenant,p_actor,'agent.specialist.'||p_decision,result);
 return result;
end; $$;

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
   'actual_amount_minor',p.actual_amount_minor,'currency',p.currency,'charging_enabled',p.credit_source is not null,'charged_minor',p.credit_captured_minor,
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
  amount:=case when p.credit_source is not null then p.credit_hold_minor else public.jd_specialist_report_price() end;
 end if;
 update public.jd_specialist_run_proposals
 set status=status_value,completed_at=clock_timestamp(),actual_seconds=seconds,
  actual_amount_minor=amount,outcome=outcome_value
 where id=p.id returning * into p;
 perform public.jd_specialist_credit_settle(p.id);
 perform public.jd_work_credit_settle_proposal(p.id);
 select * into p from public.jd_specialist_run_proposals where id=p.id;
 insert into public.jd_audit_events(school_id,actor_id,run_id,event_type,event_json)
 values(tenant,p_actor,p_run,'agent.specialist.settled',
  jsonb_build_object('proposal_id',p.id,'role',p.specialist_role,'status',p.status,
   'actual_seconds',p.actual_seconds,'actual_amount_minor',p.actual_amount_minor,
   'currency',p.currency,'outcome',outcome_value,'charging_enabled',p.credit_source is not null,'charged_minor',p.credit_captured_minor,
   'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false));
 return jsonb_build_object('proposal_id',p.id,'status',p.status,'actual_seconds',p.actual_seconds,
  'actual_amount_minor',p.actual_amount_minor,'currency',p.currency,'charging_enabled',p.credit_source is not null,'charged_minor',p.credit_captured_minor,
  'pricing_policy','specialist-report-v1',
  'hiring_enabled',false,'execution_enabled',false,'billing_enabled',false);
end; $$;

create or replace function public.jd_specialist_hire_list(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; actor_role text; a public.jd_workspace_autonomy%rowtype; s public.jd_billing_subscriptions%rowtype; hires jsonb; feed jsonb;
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
  feed := public.jd_specialist_run_feed(p_actor, 50);
  return jsonb_build_object('hires', hires, 'can_hire', actor_role in ('owner','admin'),
    'rate_minor_per_hour', coalesce(a.agentic_rate_minor_per_hour, 150000), 'currency', coalesce(a.currency, 'NGN'),
    'spend_ceiling_seconds', coalesce(a.spend_ceiling_seconds, 3600), 'subscription_status', coalesce(s.status, 'not_started'),
    'charging_enabled', public.jd_specialist_charging_enabled(), 'pricing_policy', 'specialist-report-v1',
    'price_per_report_minor', public.jd_specialist_report_price(), 'credit', public.jd_specialist_credit_state(tenant),
    'work_credit', public.jd_work_credit_state(tenant), 'work_credits_per_round', 1,
    'work_credit_charging_enabled', public.jd_work_credit_charging_enabled(),
    'runs', feed->'items', 'runs_total', feed->'total',
    'continuous_capable', true);
end $$;

create or replace function public.jd_read_billing_summary(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tenant uuid; a public.jd_workspace_autonomy%rowtype; s public.jd_billing_subscriptions%rowtype;
  t record; price bigint; charging boolean;
begin
  tenant := public.jd_skills_tenant(p_actor);
  select * into a from public.jd_workspace_autonomy where school_id = tenant;
  select * into s from public.jd_billing_subscriptions where school_id = tenant;
  price := public.jd_specialist_report_price();
  charging := public.jd_specialist_charging_enabled();
  select coalesce(sum(actual_seconds), 0)::integer as actual_seconds,
    coalesce(sum(allocated_seconds) filter (where status = 'running'
      or (status in ('approved','linked') and expires_at > clock_timestamp())), 0)::integer as confirmed_seconds,
    count(*) filter (where status in ('linked','running','completed','timed_out','failed'))::integer as runs,
    count(*) filter (where status = 'completed')::integer as reports,
    count(*) filter (where status = 'completed' and credit_captured_minor = 0)::integer as uncharged_reports,
    count(*) filter (where status in ('timed_out','failed'))::integer as undelivered,
    count(*) filter (where status = 'running'
      or (status in ('approved','linked') and expires_at > clock_timestamp()))::integer as under_way,
    coalesce(sum(credit_captured_minor), 0)::bigint as charged
  into t from public.jd_specialist_run_proposals where school_id = tenant;
  return jsonb_build_object(
    'mode', coalesce(a.mode, 'assisted'), 'spend_ceiling_seconds', coalesce(a.spend_ceiling_seconds, 3600),
    'agentic_rate_minor_per_hour', coalesce(a.agentic_rate_minor_per_hour, 150000), 'currency', 'NGN',
    'actual_seconds', t.actual_seconds, 'confirmed_estimate_seconds', t.confirmed_seconds,
    'ledger_rows', t.runs, 'specialist_runs', t.runs,
    'reports_completed', t.reports, 'reports_undelivered', t.undelivered, 'reports_under_way', t.under_way,
    'amount_minor_actual', t.charged + t.uncharged_reports::bigint * price,
    'charged_minor', t.charged, 'would_cost_minor', t.uncharged_reports::bigint * price,
    'price_per_report_minor', price, 'credit', public.jd_specialist_credit_state(tenant),
    'work_credit', public.jd_work_credit_state(tenant),
    'chat_time_included', true, 'subscription_status', coalesce(s.status, 'not_started'),
    'charging_enabled', charging, 'work_credit_charging_enabled', public.jd_work_credit_charging_enabled(),
    'pricing_policy', 'specialist-report-v1',
    'hiring_enabled', false, 'execution_enabled', false, 'billing_enabled', false);
end $$;

revoke all on function public.jd_work_credit_hold_proposal(uuid) from public, anon, authenticated;
revoke all on function public.jd_work_credit_settle_proposal(uuid) from public, anon, authenticated;
grant execute on function public.jd_work_credit_hold_proposal(uuid) to service_role;
grant execute on function public.jd_work_credit_settle_proposal(uuid) to service_role;

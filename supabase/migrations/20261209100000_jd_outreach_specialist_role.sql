-- The Outreach & Distribution Agent: a ninth specialist (December 2026).
--
-- outreach_specialist finds prospects from live web search, writes the email
-- sequence and ready-to-post messages, and returns an outreach kit the app can
-- send through the business's own email connector (after the owner approves
-- each batch) or share to WhatsApp, LinkedIn, X, Facebook and Telegram.
--
-- The role joins the two specialist role checks (quotes and hires) and the
-- role lists in jd_specialist_proposal_create and jd_specialist_hire_create.
-- Nothing else in either function changes. The hire dispatch names a hire's
-- chat with its fallback label ("Outreach Specialist"); the run feed already
-- lists every quoted run whatever its role.
--
-- Rollback: supabase/migration_rollbacks/20261209100000_jd_outreach_specialist_role.rollback.sql

alter table public.jd_specialist_run_proposals drop constraint if exists jd_specialist_run_proposals_specialist_role_check;
alter table public.jd_specialist_run_proposals add constraint jd_specialist_run_proposals_specialist_role_check
  check (specialist_role in ('business_advisor','research_analyst','finance_analyst','operations_planner','product_designer','software_engineer','security_reviewer','quality_assurance','outreach_specialist'));
alter table public.jd_specialist_hires drop constraint if exists jd_specialist_hires_specialist_role_check;
alter table public.jd_specialist_hires add constraint jd_specialist_hires_specialist_role_check
  check (specialist_role in ('business_advisor','research_analyst','finance_analyst','operations_planner','product_designer','software_engineer','security_reviewer','quality_assurance','outreach_specialist'));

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
 if p_role not in ('business_advisor','research_analyst','finance_analyst','operations_planner','product_designer','software_engineer','security_reviewer','quality_assurance','outreach_specialist')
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

create or replace function public.jd_specialist_hire_create(
  p_actor uuid, p_request uuid, p_role text, p_brief text, p_business uuid, p_cadence text,
  p_round_seconds integer, p_daily_cap_seconds integer, p_ends_at timestamptz, p_timezone text,
  p_rate_minor_per_hour bigint, p_plan jsonb default null, p_plan_source text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tenant uuid; h public.jd_specialist_hires%rowtype; s public.jd_billing_subscriptions%rowtype;
  a public.jd_workspace_autonomy%rowtype; brief text; rate bigint; ceiling_value integer;
  daily integer; ends timestamptz; step interval; now_ts timestamptz := clock_timestamp();
  span_seconds numeric; rounds_possible numeric; local_days integer; total_seconds numeric; result jsonb;
  plan jsonb := '[]'::jsonb; plan_source text;
begin
  tenant := public.jd_skills_tenant(p_actor);
  if not exists(select 1 from public.profiles where id = p_actor and school_id = tenant and role in ('owner','admin')) then
    raise exception 'Workspace administrator required to approve specialist time' using errcode = '42501';
  end if;
  brief := btrim(coalesce(p_brief, ''));
  if p_request is null
    or p_role is null or p_role not in ('business_advisor','research_analyst','finance_analyst','operations_planner','product_designer','software_engineer','security_reviewer','quality_assurance','outreach_specialist')
    or length(brief) not between 20 and 2000
    or p_cadence is null or p_cadence not in ('once','hourly','every_6_hours','daily','weekly','continuous')
    or p_round_seconds is null or p_round_seconds not between 300 and 14400
    or not public.jd_specialist_hire_valid_timezone(p_timezone)
    or p_rate_minor_per_hour is null then
    raise exception 'Invalid specialist hire' using errcode = '22023';
  end if;
  if p_cadence = 'once' then
    daily := p_round_seconds; ends := now_ts + interval '1 day';
  else
    if p_daily_cap_seconds is null or p_daily_cap_seconds not between greatest(300, p_round_seconds) and 86400
      or p_ends_at is null or p_ends_at < now_ts + interval '1 hour' or p_ends_at > now_ts + interval '90 days' then
      raise exception 'Invalid specialist hire' using errcode = '22023';
    end if;
    daily := p_daily_cap_seconds; ends := p_ends_at;
  end if;
  -- A continuous hire works through its plan, one part per round: the
  -- owner's own numbered items or the role's standard sections (the server
  -- writes it from the brief). Other cadences keep none.
  if p_cadence = 'continuous' then
    if p_plan_source is null or p_plan_source not in ('role','brief') then
      raise exception 'Invalid work plan' using errcode = '22023';
    end if;
    plan := public.jd_specialist_hire_plan_items(p_plan, 24);
    plan_source := p_plan_source;
  end if;

  select * into h from public.jd_specialist_hires where school_id = tenant and request_id = p_request;
  if found then
    if h.requested_by <> p_actor or h.specialist_role <> p_role or h.brief <> brief or h.cadence <> p_cadence
      or h.round_seconds <> p_round_seconds or h.daily_cap_seconds <> daily or h.business_id is distinct from p_business
      or (p_cadence <> 'once' and h.ends_at <> ends) or h.plan <> plan then
      raise exception 'Request conflict' using errcode = '40001';
    end if;
    return public.jd_specialist_hire_receipt(h.id);
  end if;

  if p_business is not null and not exists(select 1 from public.jd_businesses where id = p_business and school_id = tenant and status = 'active') then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;
  select * into s from public.jd_billing_subscriptions where school_id = tenant;
  if s.id is null or s.status not in ('trialing','active')
    or (s.status = 'trialing' and (s.trial_ends_at is null or s.trial_ends_at <= now_ts))
    or (s.status = 'active' and s.current_period_end is not null and s.current_period_end <= now_ts) then
    raise exception 'Subscription is not eligible for specialist work' using errcode = '42501';
  end if;
  select * into a from public.jd_workspace_autonomy where school_id = tenant;
  rate := coalesce(a.agentic_rate_minor_per_hour, 150000);
  ceiling_value := coalesce(a.spend_ceiling_seconds, 3600);
  if p_rate_minor_per_hour <> rate then
    raise exception 'Specialist rate changed; review the new quote' using errcode = '40001';
  end if;
  if p_round_seconds > ceiling_value then
    raise exception 'Round time exceeds the workspace agent-time ceiling' using errcode = '54000';
  end if;

  -- Most it can use: the daily cap on each local day it can run, never more
  -- than its rounds can take (the first round runs now).
  step := public.jd_specialist_hire_interval(p_cadence);
  if step is null then
    total_seconds := p_round_seconds;
  else
    span_seconds := extract(epoch from (ends - now_ts));
    rounds_possible := 1 + floor(span_seconds / extract(epoch from step));
    local_days := ((ends at time zone p_timezone)::date - (now_ts at time zone p_timezone)::date) + 1;
    total_seconds := least(rounds_possible * p_round_seconds, local_days::numeric * daily);
  end if;

  insert into public.jd_specialist_hires(
    school_id, request_id, requested_by, specialist_role, brief, business_id, cadence, round_seconds,
    daily_cap_seconds, timezone, ends_at, rate_minor_per_hour, currency, max_daily_amount_minor,
    max_total_amount_minor, status, next_run_at, approved_at, created_at, updated_at, plan, plan_source
  ) values (
    tenant, p_request, p_actor, p_role, brief, p_business, p_cadence, p_round_seconds,
    daily, p_timezone, ends, rate, 'NGN', round(daily * rate / 3600.0)::bigint,
    round(total_seconds * rate / 3600.0)::bigint, 'active', now_ts, now_ts, now_ts, now_ts, plan, plan_source
  ) returning * into h;
  result := public.jd_specialist_hire_receipt(h.id);
  insert into public.jd_audit_events(school_id, actor_id, event_type, event_json)
  values (tenant, p_actor, 'agent.specialist.hire_approved', (result - 'brief' - 'plan') || jsonb_build_object('brief_chars', length(brief), 'plan_parts', jsonb_array_length(plan)));
  return result;
end $$;

revoke all on function public.jd_specialist_proposal_create(uuid,uuid,text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.jd_specialist_proposal_create(uuid,uuid,text,text,integer,integer) to service_role;
revoke all on function public.jd_specialist_hire_create(uuid,uuid,text,text,uuid,text,integer,integer,timestamptz,text,bigint,jsonb,text) from public, anon, authenticated;
grant execute on function public.jd_specialist_hire_create(uuid,uuid,text,text,uuid,text,integer,integer,timestamptz,text,bigint,jsonb,text) to service_role;

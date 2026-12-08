-- Downloadable reports for every specialist and team run (December 2026).
--
-- The Specialists page lists every run (20261207230000) and now offers each
-- run's report as a PDF. A report lives with its run, on the run's durable
-- job: the specialist's completed step (its result.report) or, for a team
-- plan, the plan JD wrote. The page reads it through execution.job.status,
-- the action the chat already uses to restore a report, so a downloaded
-- report is exactly the report the chat shows.
--
-- jd_specialist_run_feed gains `report_job_id` for each run on the page, set
-- only when the run returned a report and this person can open its job (the
-- rule execution.job.status applies: owners and admins, or whoever started
-- the run). Reports still never leave the database through the feed; only
-- the job's id does. A multi-agent deployment keeps a report per member and
-- has no single report, so it carries none. Only the runs on the page are
-- looked up (at most 100), each through an index.
--
-- The hire list carries the field unchanged, so this ships with the database
-- alone: no functions deploy.
--
-- Rollback: supabase/migration_rollbacks/20261208200000_jd_specialist_run_report_downloads.rollback.sql

-- Statuses: queued, running, finishing (the run ended; the specialist's time
-- is being settled), finished, time_limit, partial, failed, cancelled.
create or replace function public.jd_specialist_run_feed(p_actor uuid, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tenant uuid;
  actor_role text;
  everyone boolean;
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  feed jsonb;
begin
  tenant := public.jd_skills_tenant(p_actor);
  select role into actor_role from public.profiles where id = p_actor and school_id = tenant;
  if actor_role is null or actor_role not in ('owner','admin','manager') then
    raise exception 'Workspace membership required' using errcode = '42501';
  end if;
  everyone := actor_role in ('owner','admin');

  with team_members as (
    select a.run_id, a.agent_name, a.status, a.objective, a.team_id, a.created_at,
      row_number() over (partition by a.run_id order by a.created_at, a.agent_name) as member_number
    from public.jd_workforce_assignments a
    where a.school_id = tenant and a.run_id is not null
  ), deployments as (
    select m.run_id,
      count(*)::integer as team_size,
      bool_and(m.status = 'report_returned') as all_returned,
      bool_or(m.status = 'report_returned') as any_returned,
      min(m.objective) as objective,
      (array_agg(m.team_id order by m.member_number) filter (where m.team_id is not null))[1] as team_id,
      jsonb_agg(jsonb_build_object('name', left(m.agent_name, 80), 'status', m.status) order by m.member_number)
        filter (where m.member_number <= 8) as members,
      min(m.created_at) as created_at,
      max(m.created_at) as completed_at
    from team_members m
    group by m.run_id
  ), runs as (
    -- Approved specialist runs: approved once in a chat, a round of a hire,
    -- or the lead specialist a team card started ("[Team — lead specialist
    -- Role] task").
    (select 'p:' || p.id::text as id,
       case when hr.id is not null then 'hire_round'
            when p.task ~ '^\[[^]]+ — lead specialist [^]]+\]' then 'team'
            else 'specialist' end as kind,
       case when p.status = 'completed' then 'finished'
            when p.status = 'timed_out' then 'time_limit'
            when p.status = 'failed' then 'failed'
            when p.status in ('approved','linked') and r.status in ('completed','partially_completed','failed','cancelled') then 'failed'
            when r.status in ('completed','partially_completed','failed','cancelled') then 'finishing'
            when p.status = 'running' or r.status in ('planning','running') then 'running'
            else 'queued' end as status,
       p.specialist_role,
       case when hr.id is null then substring(p.task from '^\[(.+?) — lead specialist [^]]+\]') end as team_name,
       null::integer as team_size,
       null::jsonb as members,
       hr.hire_id,
       hr.round_number,
       case when hr.id is not null then h.brief
            when p.task ~ '^\[[^]]+ — lead specialist [^]]+\]' then regexp_replace(left(p.task, 600), '^\[[^]]+\]\s*', '')
            else left(p.task, 600) end as task,
       r.created_at,
       p.started_at,
       coalesce(p.completed_at, case when p.status in ('completed','timed_out','failed') then r.completed_at end) as completed_at,
       p.allocated_seconds,
       case when p.status in ('completed','timed_out','failed') then coalesce(p.actual_seconds, 0) end as used_seconds,
       true as billable,
       case when p.status in ('timed_out','failed') then coalesce(nullif(p.outcome, ''), p.status)
            when p.status in ('approved','linked') and r.status in ('completed','partially_completed','failed','cancelled') then 'run_ended_before_start' end as outcome,
       c.id as conversation_id,
       coalesce(c.business_id, h.business_id) as business_id,
       r.id as run_id,
       r.requested_by,
       null::uuid as step_id,
       'step'::text as report_source
     from public.jd_specialist_run_proposals p
     join public.jd_automation_runs r on r.id = p.run_id and r.school_id = p.school_id
     left join public.jd_conversations c on c.id = r.conversation_id and c.school_id = p.school_id
     left join public.jd_specialist_hire_rounds hr on hr.proposal_id = p.id and hr.school_id = p.school_id
     left join public.jd_specialist_hires h on h.id = hr.hire_id and h.school_id = p.school_id
     where p.school_id = tenant
       and p.status in ('approved','linked','running','completed','timed_out','failed')
       and (everyone or coalesce(c.created_by, r.requested_by) = p_actor)
     order by p.created_at desc
     limit 500)
    union all
    -- Specialist runs from before per-run approval: no proposal, no price.
    (select 's:' || s.id::text,
       'specialist'::text,
       case when s.status = 'completed' then 'finished'
            when s.status in ('failed','skipped') then 'failed'
            when r.status in ('completed','partially_completed','failed','cancelled') then 'failed'
            when s.status = 'running' then 'running'
            else 'queued' end,
       case when role_match.role in ('business_advisor','research_analyst','finance_analyst','operations_planner',
                                     'product_designer','software_engineer','security_reviewer','quality_assurance')
            then role_match.role end,
       null::text, null::integer, null::jsonb, null::uuid, null::integer,
       left(r.request_text, 600),
       s.created_at,
       s.started_at,
       s.completed_at,
       null::integer,
       case when s.started_at is not null and s.completed_at is not null
            then greatest(0, extract(epoch from (s.completed_at - s.started_at)))::integer end,
       false,
       case when s.status = 'completed' then null
            when s.error_message ilike '%authori%' then 'not_approved'
            when s.status in ('failed','skipped') or r.status in ('completed','partially_completed','failed','cancelled') then 'step_failed' end,
       c.id,
       c.business_id,
       r.id,
       r.requested_by,
       s.id,
       'step'::text
     from public.jd_automation_steps s
     join public.jd_automation_runs r on r.id = s.run_id and r.school_id = s.school_id
     left join public.jd_conversations c on c.id = r.conversation_id and c.school_id = s.school_id
     cross join lateral (select substring(s.output_json->>'tool_output' from '"agent_role":"([a-z_]{1,40})"') as role) role_match
     where s.school_id = tenant
       and s.tool_key = 'delegate_to_specialist_agent'
       and not exists (select 1 from public.jd_specialist_run_proposals p where p.run_id = s.run_id)
       and (everyone or coalesce(c.created_by, r.requested_by) = p_actor)
     order by s.created_at desc
     limit 500)
    union all
    -- Team plans: JD writes the plan for a team from a team card. The task is
    -- the request the plan was for (the person's message before it).
    (select 't:' || r.id::text,
       'team_plan'::text,
       case r.status when 'completed' then 'finished' when 'partially_completed' then 'partial'
                     when 'failed' then 'failed' when 'cancelled' then 'cancelled'
                     when 'running' then 'running' when 'planning' then 'running' else 'queued' end,
       null::text,
       substring(r.request_text from 'for the (.+?) \(\d{1,2} proposed specialists'),
       substring(r.request_text from '\((\d{1,2}) proposed specialists')::integer,
       null::jsonb, null::uuid, null::integer,
       coalesce(left(asked.content, 600), substring(r.request_text from 'proposed specialists: ([^)]{1,400})\)')),
       r.created_at,
       r.started_at,
       r.completed_at,
       null::integer,
       case when r.completed_at is not null
            then greatest(0, extract(epoch from (r.completed_at - coalesce(r.started_at, r.created_at))))::integer end,
       false,
       case when r.status in ('failed','cancelled','partially_completed') then coalesce(nullif(r.result_json->>'error_code', ''), 'run_' || r.status) end,
       c.id,
       c.business_id,
       r.id,
       r.requested_by,
       null::uuid,
       'reply'::text
     from public.jd_automation_runs r
     left join public.jd_conversations c on c.id = r.conversation_id and c.school_id = r.school_id
     left join lateral (
       select m.content from public.jd_messages m
       where m.conversation_id = r.conversation_id and m.school_id = r.school_id and m.role = 'user'
         and m.created_at < r.created_at and m.content not like '[JD %'
       order by m.created_at desc limit 1) asked on true
     where r.school_id = tenant
       and r.request_text like '[JD TEAM PLANNING PREVIEW]%'
       and (everyone or coalesce(c.created_by, r.requested_by) = p_actor)
     order by r.created_at desc
     limit 500)
    union all
    -- Multi-agent deployments: one run, several specialists, each with its
    -- own report. (Switched off today; listed if they are ever switched on.)
    (select 'w:' || d.run_id::text,
       'team'::text,
       case when d.all_returned then 'finished' when d.any_returned then 'partial' else 'failed' end,
       null::text,
       t.name,
       d.team_size,
       d.members,
       null::uuid, null::integer,
       left(d.objective, 600),
       coalesce(r.created_at, d.created_at),
       r.started_at,
       coalesce(r.completed_at, d.completed_at),
       null::integer,
       case when r.completed_at is not null
            then greatest(0, extract(epoch from (r.completed_at - coalesce(r.started_at, r.created_at))))::integer end,
       false,
       case when d.all_returned then null when d.any_returned then 'some_members_failed' else 'members_failed' end,
       c.id,
       c.business_id,
       r.id,
       r.requested_by,
       null::uuid,
       null::text
     from deployments d
     join public.jd_automation_runs r on r.id = d.run_id and r.school_id = tenant
     left join public.jd_conversations c on c.id = r.conversation_id and c.school_id = tenant
     left join public.jd_workforce_teams t on t.id = d.team_id and t.school_id = tenant
     where everyone or coalesce(c.created_by, r.requested_by) = p_actor
     order by d.created_at desc
     limit 500)
  ), ordered as (
    select x.*,
      left(regexp_replace(btrim(coalesce(x.task, '')), '\s+', ' ', 'g'), 600) as preview,
      row_number() over (order by case when x.status in ('queued','running','finishing') then 0 else 1 end, x.created_at desc, x.id) as position
    from runs x
  ), shown as (
    -- The runs on the page, each with the job that holds its report: only
    -- when the run returned one (a specialist's completed step, or the plan
    -- JD wrote) and this person can open that job the way the chat does
    -- (execution.job.status: owners and admins, or whoever started the run).
    select o.*,
      (select j.id from public.jd_execution_jobs j
        where j.run_id = o.run_id and j.school_id = tenant
          and o.report_source is not null
          and (everyone or o.requested_by = p_actor)
          and case o.report_source
            when 'step' then exists (
              select 1 from public.jd_automation_steps s
              where s.run_id = o.run_id and s.school_id = tenant and s.tool_key = 'delegate_to_specialist_agent'
                and s.status = 'completed' and (o.step_id is null or s.id = o.step_id))
            when 'reply' then o.status = 'finished' and exists (
              select 1 from public.jd_messages m
              where m.school_id = tenant and m.conversation_id = o.conversation_id and m.role = 'assistant'
                and m.content_json->>'job_id' = j.id::text and length(btrim(m.content)) > 0)
            else false end
        limit 1) as report_job_id
    from ordered o
    where o.position <= lim
  )
  select jsonb_build_object(
      'items', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'id', o.id, 'kind', o.kind, 'status', o.status, 'specialist_role', o.specialist_role,
            'team_name', left(o.team_name, 120), 'team_size', o.team_size, 'members', o.members,
            'hire_id', o.hire_id, 'round_number', o.round_number,
            'task', case when length(o.preview) > 240 then left(o.preview, 239) || '…' else nullif(o.preview, '') end,
            'created_at', o.created_at, 'started_at', o.started_at, 'completed_at', o.completed_at,
            'allocated_seconds', o.allocated_seconds, 'used_seconds', o.used_seconds, 'billable', o.billable,
            'outcome', left(o.outcome, 60), 'conversation_id', o.conversation_id,
            'business_id', o.business_id, 'business_name', b.name, 'report_job_id', o.report_job_id))
          order by o.position)
        from shown o
        left join public.jd_businesses b on b.id = o.business_id and b.school_id = tenant), '[]'::jsonb),
      'total', (select count(*)::integer from ordered),
      'limit', lim)
    into feed;
  return feed;
end $$;

revoke all on function public.jd_specialist_run_feed(uuid, integer) from public, anon, authenticated;
grant execute on function public.jd_specialist_run_feed(uuid, integer) to service_role;

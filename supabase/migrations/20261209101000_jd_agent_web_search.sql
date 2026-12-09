-- Live web search for specialists (December 2026).
--
-- Search-enabled specialists (market research, business strategy, outreach)
-- now get live Google results with their brief, through JD's own SerpAPI key
-- (the SERPAPI_API_KEY Edge Function secret). Every search is recorded here:
-- which workspace, business and run asked, the query, and how it went.
--
-- jd_agent_web_search_reserve takes a run's planned queries and reserves as
-- many as the allowances leave: per business (or per workspace for chats
-- outside a business) and across JD, both over the last 24 hours. The worker
-- passes the limits from its environment (JD_WEB_SEARCH_BUSINESS_DAILY_LIMIT,
-- default 20; JD_WEB_SEARCH_PLATFORM_DAILY_LIMIT, default 60). Searches the
-- provider failed do not count, as SerpAPI does not count them either.
-- jd_agent_web_search_settle records each outcome. Both are for the worker
-- (service role) only; browsers cannot call them or read the table.
--
-- Rollback: supabase/migration_rollbacks/20261209101000_jd_agent_web_search.rollback.sql

create table if not exists public.jd_agent_web_searches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid references public.jd_businesses(id) on delete set null,
  run_id uuid references public.jd_automation_runs(id) on delete set null,
  query text not null check (length(query) between 3 and 200),
  provider text not null default 'serpapi' check (provider = 'serpapi'),
  status text not null default 'reserved' check (status in ('reserved','success','empty','failed')),
  result_count integer not null default 0 check (result_count between 0 and 100),
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index if not exists jd_agent_web_searches_business_window_idx
  on public.jd_agent_web_searches (school_id, business_id, created_at desc);
create index if not exists jd_agent_web_searches_window_idx
  on public.jd_agent_web_searches (created_at desc);
alter table public.jd_agent_web_searches enable row level security;
revoke all on public.jd_agent_web_searches from public, anon, authenticated;

create or replace function public.jd_agent_web_search_reserve(
  p_school uuid, p_business uuid, p_run uuid, p_queries text[], p_business_limit integer, p_platform_limit integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  window_start timestamptz := clock_timestamp() - interval '24 hours';
  used_business integer; used_platform integer; room integer; taken integer := 0;
  q text; new_id uuid; reserved jsonb := '[]'::jsonb;
begin
  if p_school is null or p_queries is null or coalesce(array_length(p_queries, 1), 0) not between 1 and 5
    or p_business_limit is null or p_business_limit not between 0 and 500
    or p_platform_limit is null or p_platform_limit not between 0 and 10000 then
    raise exception 'Invalid web search reservation' using errcode = '22023';
  end if;
  if p_business is not null and not exists (select 1 from public.jd_businesses where id = p_business and school_id = p_school) then
    raise exception 'Business not found in this workspace' using errcode = '42501';
  end if;
  if p_run is not null and not exists (select 1 from public.jd_automation_runs where id = p_run and school_id = p_school) then
    raise exception 'Run not found in this workspace' using errcode = '42501';
  end if;
  -- One reservation at a time across JD, so two runs cannot both take the
  -- last search of an allowance.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('jd_agent_web_search', 0));
  select count(*) into used_platform from public.jd_agent_web_searches
   where created_at > window_start and status <> 'failed';
  select count(*) into used_business from public.jd_agent_web_searches
   where school_id = p_school and business_id is not distinct from p_business
     and created_at > window_start and status <> 'failed';
  room := greatest(0, least(p_business_limit - used_business, p_platform_limit - used_platform));
  foreach q in array p_queries loop
    exit when taken >= room;
    q := btrim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g'));
    continue when length(q) not between 3 and 200;
    insert into public.jd_agent_web_searches (school_id, business_id, run_id, query)
    values (p_school, p_business, p_run, q) returning id into new_id;
    reserved := reserved || jsonb_build_array(jsonb_build_object('id', new_id, 'query', q));
    taken := taken + 1;
  end loop;
  return jsonb_build_object(
    'reserved', reserved,
    'used', used_business,
    'limit', p_business_limit,
    'platform_remaining', greatest(0, p_platform_limit - used_platform - taken));
end $$;

create or replace function public.jd_agent_web_search_settle(p_school uuid, p_outcomes jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare settled integer;
begin
  if p_school is null or p_outcomes is null or jsonb_typeof(p_outcomes) <> 'array' or jsonb_array_length(p_outcomes) > 10 then
    raise exception 'Invalid web search outcomes' using errcode = '22023';
  end if;
  update public.jd_agent_web_searches w
     set status = o.status,
         result_count = least(100, greatest(0, coalesce(o.results, 0))),
         completed_at = clock_timestamp()
    from jsonb_to_recordset(p_outcomes) as o(id uuid, status text, results integer)
   where w.id = o.id and w.school_id = p_school and w.status = 'reserved'
     and o.status in ('success','empty','failed');
  get diagnostics settled = row_count;
  return settled;
end $$;

revoke all on function public.jd_agent_web_search_reserve(uuid,uuid,uuid,text[],integer,integer) from public, anon, authenticated;
grant execute on function public.jd_agent_web_search_reserve(uuid,uuid,uuid,text[],integer,integer) to service_role;
revoke all on function public.jd_agent_web_search_settle(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.jd_agent_web_search_settle(uuid,jsonb) to service_role;

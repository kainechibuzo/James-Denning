-- A continuous hire advances through its plan only while parts are delivered
-- (or in flight). A round that timed out produced no report, so its part is
-- not done: the next dispatch runs that part again instead of moving past it.
-- Parts are counted as a contiguous run from the first, so a part missing
-- behind an already-completed one (from before this fix) is retried too.

create or replace function public.jd_specialist_hire_progress(p_hire uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with hire as (
    select coalesce(jsonb_array_length(plan), 0) as parts_total
    from public.jd_specialist_hires where id = p_hire
  ),
  reached as (
    select r.kind, r.part_number
    from public.jd_specialist_hire_rounds r
    where r.hire_id = p_hire
      and r.kind in ('part','review')
      and r.part_number is not null
      and not exists (
        select 1 from public.jd_automation_runs ar
        where ar.id = r.run_id and ar.status in ('failed','cancelled')
      )
      and not exists (
        select 1 from public.jd_specialist_run_proposals p
        where p.id = r.proposal_id and p.status in ('failed','timed_out')
      )
  ),
  part_prefix as (
    select coalesce(max(g.n), 0)::integer as parts_done
    from generate_series(1, (select parts_total from hire)) g(n)
    where not exists (
      select 1 from generate_series(1, g.n) m
      where not exists (
        select 1 from reached
        where reached.kind = 'part' and reached.part_number = m
      )
    )
  ),
  reviewed as (
    select coalesce(max(part_number), 0)::integer as reviewed_through
    from reached where kind = 'review'
  )
  select jsonb_build_object(
    'parts_total', hire.parts_total,
    'parts_done', part_prefix.parts_done,
    'reviewed_through', reviewed.reviewed_through)
  from hire, part_prefix, reviewed
$$;

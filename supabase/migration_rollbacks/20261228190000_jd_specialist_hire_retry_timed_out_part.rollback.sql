-- Restore the 20261208090000 definition: any part round that did not fail
-- counts as reached, including a round whose specialist settled as timed_out.
create or replace function public.jd_specialist_hire_progress(p_hire uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'parts_total', jsonb_array_length(h.plan),
    'parts_done', coalesce(max(r.part_number) filter (where r.kind = 'part'), 0),
    'reviewed_through', coalesce(max(r.part_number) filter (where r.kind = 'review'), 0))
  from public.jd_specialist_hires h
  left join public.jd_specialist_hire_rounds r on r.hire_id = h.id and r.kind in ('part','review')
    and not exists (select 1 from public.jd_automation_runs ar where ar.id = r.run_id and ar.status in ('failed','cancelled'))
    and not exists (select 1 from public.jd_specialist_run_proposals p where p.id = r.proposal_id and p.status = 'failed')
  where h.id = p_hire
  group by h.id
$$;

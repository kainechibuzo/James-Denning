alter table public.jd_sites
  add column if not exists build_status text,
  add column if not exists build_html text,
  add column if not exists build_logs text,
  add column if not exists build_updated_at timestamptz;

alter table public.jd_sites
  drop constraint if exists jd_sites_build_status_check;

alter table public.jd_sites
  add constraint jd_sites_build_status_check
  check (build_status is null or build_status in ('pending', 'completed', 'failed'));

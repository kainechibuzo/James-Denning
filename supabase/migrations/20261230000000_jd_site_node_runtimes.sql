alter table public.jd_sites
  add column if not exists runtime_url text,
  add column if not exists runtime_profile text;

alter table public.jd_sites
  drop constraint if exists jd_sites_runtime_profile_check;

alter table public.jd_sites
  add constraint jd_sites_runtime_profile_check
  check (runtime_profile is null or runtime_profile in ('next', 'nuxt', 'sveltekit', 'express'));

-- Remove customer accounts and row ownership for published JD apps.
alter table public.jd_cloud_rows drop constraint if exists jd_cloud_rows_source_check;
update public.jd_cloud_rows set source = 'manual' where source = 'app';
alter table public.jd_cloud_rows add constraint jd_cloud_rows_source_check
  check (source in ('manual','import','agent','outreach'));
drop index if exists public.jd_cloud_rows_owner_idx;
alter table public.jd_cloud_rows drop column if exists owner_id;
drop index if exists public.jd_site_sessions_expiry_idx;
drop index if exists public.jd_site_sessions_user_idx;
drop table if exists public.jd_site_sessions;
drop index if exists public.jd_site_users_school_idx;
drop index if exists public.jd_site_users_email_idx;
drop table if exists public.jd_site_users;

-- Published apps: pages map for multi-page projects, and the validated app.json manifest.
alter table public.jd_sites add column if not exists app_config jsonb;
alter table public.jd_sites add column if not exists compiled_pages jsonb not null default '{}'::jsonb;

-- Allow app data tables to use their own system keys (site_<slug>_<table>).
alter table public.jd_cloud_tables drop constraint if exists jd_cloud_tables_system_key_check;
alter table public.jd_cloud_tables add constraint jd_cloud_tables_system_key_check check (system_key is null or system_key ~ '^[a-z0-9_-]+$');

-- Customer accounts and row ownership for published JD apps (stores, booking
-- apps, member portals). Only the jd-site Edge Function uses the service role
-- to read and write these tables. Session tokens are stored hashed; passwords
-- use salted PBKDF2-SHA256 hashes produced by jd-site-auth.mjs.
--
-- Rollback: supabase/migration_rollbacks/20261229120000_jd_site_accounts.rollback.sql

create table if not exists public.jd_site_users (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  site_id uuid not null references public.jd_sites(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 6 and 254),
  name text not null default '' check (length(name) <= 120),
  password_hash text,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index if not exists jd_site_users_email_idx on public.jd_site_users (site_id, email);
create index if not exists jd_site_users_school_idx on public.jd_site_users (school_id, site_id);
alter table public.jd_site_users enable row level security;
revoke all on public.jd_site_users from public, anon, authenticated;

create table if not exists public.jd_site_sessions (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.jd_sites(id) on delete cascade,
  user_id uuid not null references public.jd_site_users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists jd_site_sessions_user_idx on public.jd_site_sessions (site_id, user_id);
create index if not exists jd_site_sessions_expiry_idx on public.jd_site_sessions (expires_at);
alter table public.jd_site_sessions enable row level security;
revoke all on public.jd_site_sessions from public, anon, authenticated;

-- Row ownership is stored outside the row's data so apps do not see or edit it.
alter table public.jd_cloud_rows
  add column if not exists owner_id uuid references public.jd_site_users(id) on delete set null;
create index if not exists jd_cloud_rows_owner_idx on public.jd_cloud_rows (table_id, owner_id);

-- Rows written by published apps are marked with source 'app'.
alter table public.jd_cloud_rows drop constraint if exists jd_cloud_rows_source_check;
alter table public.jd_cloud_rows add constraint jd_cloud_rows_source_check
  check (source in ('manual','import','agent','outreach','app'));

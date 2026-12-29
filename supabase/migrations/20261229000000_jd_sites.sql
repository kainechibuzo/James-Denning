-- JD website projects: multi-file sites built by JD or edited in the Code
-- editor, published at james-denning.com.ng/sites/<slug>, with form leads
-- saved to JD Cloud. Only the jd-site edge function (service role) reads and
-- writes these tables.
create table if not exists public.jd_sites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid references public.jd_businesses(id) on delete set null,
  conversation_id uuid,
  title text not null check (length(btrim(title)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  compiled_html text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index if not exists jd_sites_school_idx on public.jd_sites (school_id, updated_at desc);
alter table public.jd_sites enable row level security;

create table if not exists public.jd_site_leads (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  site_id uuid not null references public.jd_sites(id) on delete cascade,
  business_id uuid references public.jd_businesses(id) on delete set null,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists jd_site_leads_site_idx on public.jd_site_leads (site_id, created_at desc);
alter table public.jd_site_leads enable row level security;

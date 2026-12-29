-- Team room: invites with roles, chat messages, memos and per-workspace agent keys.
create table if not exists public.jd_team_messages (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  author_id uuid not null,
  author_name text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists jd_team_messages_school_idx on public.jd_team_messages (school_id, created_at desc);
create table if not exists public.jd_memos (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null,
  body text not null default '',
  created_by uuid,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jd_memos_school_idx on public.jd_memos (school_id, updated_at desc);
create table if not exists public.jd_team_invites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  email text not null,
  role text not null default 'staff',
  status text not null default 'sent',
  invited_by uuid,
  created_at timestamptz not null default now(),
  unique (school_id, email)
);
create table if not exists public.jd_agent_keys (
  school_id uuid primary key references public.schools(id) on delete cascade,
  provider text not null default 'openrouter',
  api_key text not null,
  model text not null default '',
  base_url text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.jd_team_messages enable row level security;
alter table public.jd_memos enable row level security;
alter table public.jd_team_invites enable row level security;
alter table public.jd_agent_keys enable row level security;
-- No policies: only the jd-team edge function (service role) reads or writes these tables.

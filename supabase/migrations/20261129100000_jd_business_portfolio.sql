-- JD Business portfolio: persistent venture registry, business-scoped memory,
-- and business_id links for conversations, projects and operational tasks.
--
-- Deliberately additive. The organisation-wide memory scope keeps working:
-- the old (school_id, memory_key) unique constraint becomes two partial
-- unique indexes (org scope / business scope) so different businesses can
-- hold the same fact keys without colliding with organisation memory.

create table if not exists public.jd_businesses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 140),
  industry text not null default '' check (length(industry) <= 120),
  description text not null default '' check (length(description) <= 2000),
  status text not null default 'active' check (status in ('active','archived')),
  pinned boolean not null default false,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_via text not null default 'manual' check (created_via in ('manual','blueprint','migration')),
  source_blueprint_id uuid references public.jd_organisation_blueprints(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, name)
);

create index if not exists jd_businesses_school_status_idx
  on public.jd_businesses (school_id, status, pinned desc, updated_at desc);

alter table public.jd_businesses enable row level security;

drop policy if exists jd_businesses_select on public.jd_businesses;
create policy jd_businesses_select on public.jd_businesses
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.school_id = jd_businesses.school_id
    )
  );

revoke insert, update, delete on public.jd_businesses from authenticated;
grant select on public.jd_businesses to authenticated;

-- Link columns (nullable: existing rows stay unscoped = organisation-wide).
alter table public.jd_conversations
  add column if not exists business_id uuid references public.jd_businesses(id) on delete set null;
create index if not exists jd_conversations_school_business_idx
  on public.jd_conversations (school_id, business_id, updated_at desc)
  where business_id is not null;

alter table public.jd_projects
  add column if not exists business_id uuid references public.jd_businesses(id) on delete set null;
create index if not exists jd_projects_school_business_idx
  on public.jd_projects (school_id, business_id, updated_at desc)
  where business_id is not null;

alter table public.jd_operational_tasks
  add column if not exists business_id uuid references public.jd_businesses(id) on delete set null;
create index if not exists jd_operational_tasks_school_business_idx
  on public.jd_operational_tasks (school_id, business_id, created_at desc)
  where business_id is not null;

-- Business-scoped memory.
alter table public.jd_business_memory
  add column if not exists business_id uuid references public.jd_businesses(id) on delete cascade;

alter table public.jd_business_memory
  drop constraint if exists jd_business_memory_school_id_memory_key_key;

create unique index if not exists jd_business_memory_org_key_idx
  on public.jd_business_memory (school_id, memory_key)
  where business_id is null;
create unique index if not exists jd_business_memory_business_key_idx
  on public.jd_business_memory (school_id, business_id, memory_key)
  where business_id is not null;
create index if not exists jd_business_memory_business_category_idx
  on public.jd_business_memory (school_id, business_id, category, updated_at desc)
  where business_id is not null;

-- Link a conversation to a business (mirrors jd_link_conversation_project).
create or replace function public.jd_link_conversation_business(
  p_conversation_id uuid,
  p_business_id uuid,
  p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_school_id uuid;
  v_role text;
  v_conv public.jd_conversations%rowtype;
  v_business public.jd_businesses%rowtype;
begin
  select school_id, role into v_school_id, v_role from public.profiles where id = p_actor_id;
  if v_school_id is null then
    raise exception 'Workspace profile required' using errcode = '42501';
  end if;
  select * into v_conv from public.jd_conversations
  where id = p_conversation_id and school_id = v_school_id for update;
  if not found or (v_conv.created_by <> p_actor_id and v_role not in ('owner','admin')) then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;
  select * into v_business from public.jd_businesses
  where id = p_business_id and school_id = v_school_id and status = 'active';
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;
  update public.jd_conversations
  set business_id = p_business_id, updated_at = clock_timestamp()
  where id = p_conversation_id and school_id = v_school_id;
  return jsonb_build_object('conversation_id', p_conversation_id, 'business_id', p_business_id);
end;
$$;

revoke all on function public.jd_link_conversation_business(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.jd_link_conversation_business(uuid,uuid,uuid) to service_role;

-- Multiple workspaces per account.
-- profiles.school_id / profiles.role remain the active workspace and role, while
-- workspace_memberships records every workspace an account can switch into.
begin;

create table if not exists public.workspace_memberships (
  user_id uuid not null references auth.users(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  role text not null default 'staff'
    check (role = any (array['owner','admin','manager','finance','hr','staff','contractor','viewer']::text[])),
  created_at timestamptz not null default now(),
  primary key (user_id, school_id)
);

create index if not exists idx_workspace_memberships_school_id
  on public.workspace_memberships (school_id);

-- Backfill: every profile's current workspace becomes a membership.
insert into public.workspace_memberships (user_id, school_id, role)
select p.id, p.school_id, p.role
from public.profiles p
where p.school_id is not null
on conflict (user_id, school_id) do update set role = excluded.role;

alter table public.workspace_memberships enable row level security;

drop policy if exists workspace_memberships_select_self on public.workspace_memberships;
create policy workspace_memberships_select_self on public.workspace_memberships
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.workspace_memberships from anon, authenticated;
grant select on table public.workspace_memberships to authenticated;

-- Keep membership rows in sync whenever a profile is linked to a workspace or
-- its role changes (workspace creation, switching, and future account tools).
create or replace function public.sync_profile_workspace_membership()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.school_id is not null then
    insert into public.workspace_memberships (user_id, school_id, role)
    values (new.id, new.school_id, new.role)
    on conflict (user_id, school_id) do update set role = excluded.role;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_profile_workspace_membership() from public, anon, authenticated;

drop trigger if exists profiles_sync_workspace_membership on public.profiles;
create trigger profiles_sync_workspace_membership
  after insert or update of school_id, role on public.profiles
  for each row execute function public.sync_profile_workspace_membership();

-- List every workspace the signed-in user belongs to.
drop function if exists public.list_my_workspaces();
create function public.list_my_workspaces()
returns table (id uuid, name text, industry text, role text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id,
         coalesce(s.name, 'Untitled workspace'),
         coalesce(s.industry_type, 'general'),
         m.role
  from public.workspace_memberships m
  join public.schools s on s.id = m.school_id
  where m.user_id = (select auth.uid())
  order by m.created_at asc, s.name asc;
$$;

revoke all on function public.list_my_workspaces() from public, anon;
grant execute on function public.list_my_workspaces() to authenticated, service_role;

commit;

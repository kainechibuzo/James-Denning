-- Keep profile and workspace creation behind the authenticated account service.
begin;

alter table public.schools add column if not exists industry_type text default 'general';

drop policy if exists "schools_insert_authenticated" on public.schools;
drop policy if exists "schools_insert_self" on public.schools;
drop policy if exists "profiles_insert_self" on public.profiles;
drop policy if exists "profiles_insert" on public.profiles;

revoke insert on table public.schools from anon, authenticated;
revoke insert, update, delete on table public.profiles from anon, authenticated;
revoke insert (id, email, full_name, created_at), update (email, full_name)
  on table public.profiles from anon, authenticated;

commit;

begin;

-- Preserve the existing hiring authorization model while avoiding two
-- permissive SELECT policies per table. Managers remain read-only; owners,
-- admins, and HR retain read/write access within their own school.
drop policy if exists hiring_apps_manage on public.hiring_applications;
drop policy if exists hiring_apps_manager_read on public.hiring_applications;
create policy hiring_apps_select on public.hiring_applications
  for select to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr','manager']::text[]));
create policy hiring_apps_insert on public.hiring_applications
  for insert to authenticated
  with check (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));
create policy hiring_apps_update on public.hiring_applications
  for update to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]))
  with check (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));
create policy hiring_apps_delete on public.hiring_applications
  for delete to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));

drop policy if exists hiring_msgs_manage on public.hiring_messages;
drop policy if exists hiring_msgs_manager_read on public.hiring_messages;
create policy hiring_msgs_select on public.hiring_messages
  for select to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr','manager']::text[]));
create policy hiring_msgs_insert on public.hiring_messages
  for insert to authenticated
  with check (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));
create policy hiring_msgs_update on public.hiring_messages
  for update to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]))
  with check (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));
create policy hiring_msgs_delete on public.hiring_messages
  for delete to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));

drop policy if exists hiring_roles_manage on public.hiring_roles;
drop policy if exists hiring_roles_manager_read on public.hiring_roles;
create policy hiring_roles_select on public.hiring_roles
  for select to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr','manager']::text[]));
create policy hiring_roles_insert on public.hiring_roles
  for insert to authenticated
  with check (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));
create policy hiring_roles_update on public.hiring_roles
  for update to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]))
  with check (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));
create policy hiring_roles_delete on public.hiring_roles
  for delete to authenticated
  using (school_id = public.auth_school_id()
    and public.auth_role() = any (array['owner','admin','hr']::text[]));

-- Hoist auth.uid() into an initplan rather than reevaluating it per row.
alter policy jd_foundation_documents_read on public.jd_foundation_documents
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.school_id = jd_foundation_documents.school_id
      and p.role = any (array['owner','admin']::text[])
  ));
alter policy jd_foundation_versions_read on public.jd_foundation_versions
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.school_id = jd_foundation_versions.school_id
      and p.role = any (array['owner','admin']::text[])
  ));

commit;

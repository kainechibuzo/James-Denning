-- Rollback for 20261209102000_jd_cloud_business_data.sql.
-- Removes JD Cloud's tables and functions. This deletes every business's
-- JD Cloud data (contacts, custom tables, the opt-out list and the outreach
-- batch history), so it refuses to run while any of it exists. Export each
-- business's data first (cloud.export) if it must be kept, then delete the
-- rows deliberately before running this.

do $guard$
begin
  if exists (select 1 from public.jd_cloud_rows) or exists (select 1 from public.jd_cloud_suppressions)
     or exists (select 1 from public.jd_outreach_batches) then
    raise exception 'JD Cloud holds business data; export and remove it before rolling back' using errcode = '55000';
  end if;
end
$guard$;

drop function if exists public.jd_outreach_batch_settle(uuid, uuid);
drop function if exists public.jd_outreach_batch_attach(uuid, uuid, uuid, uuid);
drop function if exists public.jd_outreach_batch_prepare(uuid, uuid, uuid, text, jsonb, boolean);
drop function if exists public.jd_cloud_suppress(uuid, uuid, text[], text, boolean);
drop function if exists public.jd_cloud_export(uuid, uuid);
drop function if exists public.jd_cloud_rows_delete(uuid, uuid, uuid, uuid[]);
drop function if exists public.jd_cloud_rows_save(uuid, uuid, uuid, jsonb, text, text);
drop function if exists public.jd_cloud_rows_list(uuid, uuid, uuid, text, integer, integer);
drop function if exists public.jd_cloud_table_delete(uuid, uuid, uuid);
drop function if exists public.jd_cloud_table_save(uuid, uuid, uuid, text, text, jsonb);
drop function if exists public.jd_cloud_overview(uuid, uuid);
drop function if exists public.jd_cloud_ensure_contacts(uuid, uuid, uuid);
drop function if exists public.jd_cloud_contact_key(jsonb);
drop function if exists public.jd_cloud_clean_row(jsonb, jsonb);
drop function if exists public.jd_cloud_valid_columns(jsonb);
drop function if exists public.jd_cloud_contact_columns();
drop function if exists public.jd_cloud_access(uuid, uuid);
drop table if exists public.jd_outreach_batches;
drop table if exists public.jd_cloud_suppressions;
drop table if exists public.jd_cloud_rows;
drop table if exists public.jd_cloud_tables;

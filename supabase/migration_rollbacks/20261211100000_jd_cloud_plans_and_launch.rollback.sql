-- Rollback for 20261211100000_jd_cloud_plans_and_launch.sql.
-- Puts JD Cloud back on the beta's fixed limits (20 tables, 10,000 rows per
-- business) by restoring the four functions exactly as
-- 20261209102000_jd_cloud_business_data.sql defined them, removes the plans
-- and their quotes, and marks businesses the company builder created as
-- created manually. No business data (tables, rows, contacts) is touched.

drop function if exists public.jd_cloud_plan_cancel(uuid, uuid);
drop function if exists public.jd_cloud_plan_decide(uuid, uuid, text);
drop function if exists public.jd_cloud_plan_quote(uuid, uuid, text, uuid, text);

create or replace function public.jd_cloud_overview(p_actor uuid, p_business uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; biz record; result jsonb;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  perform public.jd_cloud_ensure_contacts(tenant, p_business, p_actor);
  select b.id, b.name into biz from public.jd_businesses b where b.id = p_business;
  select jsonb_build_object(
    'business', jsonb_build_object('id', biz.id, 'name', biz.name),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object('id', ct.id, 'name', ct.name, 'description', ct.description, 'system_key', ct.system_key,
                                          'columns', ct.columns, 'row_count', ct.row_count, 'updated_at', ct.updated_at)
                       order by (ct.system_key is null), lower(ct.name))
        from public.jd_cloud_tables ct where ct.business_id = p_business), '[]'::jsonb),
    'usage', jsonb_build_object(
      'rows', coalesce((select sum(ct.row_count) from public.jd_cloud_tables ct where ct.business_id = p_business), 0),
      'row_limit', 10000,
      'tables', (select count(*) from public.jd_cloud_tables ct where ct.business_id = p_business),
      'table_limit', 20,
      'opted_out', (select count(*) from public.jd_cloud_suppressions su where su.business_id = p_business),
      'searches_24h', (select count(*) from public.jd_agent_web_searches ws
                        where ws.business_id = p_business and ws.status <> 'failed' and ws.created_at > clock_timestamp() - interval '24 hours'),
      'emails_sent_30d', coalesce((select sum(ob.recipient_count) from public.jd_outreach_batches ob
                        where ob.business_id = p_business and ob.status = 'sent' and ob.created_at > clock_timestamp() - interval '30 days'), 0))
  ) into result;
  return result;
end $$;

create or replace function public.jd_cloud_table_save(
  p_actor uuid, p_business uuid, p_table uuid, p_name text, p_description text, p_columns jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; existing public.jd_cloud_tables%rowtype; cols jsonb; nm text; descr text; saved public.jd_cloud_tables%rowtype;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text, 4242));
  nm := btrim(coalesce(p_name, ''));
  descr := btrim(coalesce(p_description, ''));
  if length(descr) > 300 then raise exception 'Descriptions are 300 characters at most' using errcode = '22023'; end if;
  if p_table is null then
    if length(nm) not between 1 and 60 then raise exception 'Table names are 1 to 60 characters' using errcode = '22023'; end if;
    if (select count(*) from public.jd_cloud_tables ct where ct.business_id = p_business) >= 20 then
      raise exception 'This business already has 20 tables, the most JD Cloud holds for now' using errcode = '54000';
    end if;
    if lower(nm) = 'contacts' or exists (select 1 from public.jd_cloud_tables ct where ct.business_id = p_business and lower(btrim(ct.name)) = lower(nm)) then
      raise exception 'A table with that name already exists' using errcode = '23505';
    end if;
    cols := public.jd_cloud_valid_columns(p_columns);
    insert into public.jd_cloud_tables (school_id, business_id, name, description, columns, created_by)
    values (tenant, p_business, nm, descr, cols, p_actor) returning * into saved;
  else
    select * into existing from public.jd_cloud_tables ct where ct.id = p_table and ct.business_id = p_business for update;
    if not found then raise exception 'Table not found' using errcode = '42501'; end if;
    if existing.system_key is not null then
      if p_columns is not null and p_columns <> existing.columns then
        raise exception 'The Contacts table keeps its columns' using errcode = '22023';
      end if;
      update public.jd_cloud_tables set description = descr, updated_at = clock_timestamp() where id = existing.id returning * into saved;
    else
      if length(nm) not between 1 and 60 then raise exception 'Table names are 1 to 60 characters' using errcode = '22023'; end if;
      if lower(nm) = 'contacts' or exists (select 1 from public.jd_cloud_tables ct where ct.business_id = p_business and ct.id <> existing.id and lower(btrim(ct.name)) = lower(nm)) then
        raise exception 'A table with that name already exists' using errcode = '23505';
      end if;
      cols := public.jd_cloud_valid_columns(coalesce(p_columns, existing.columns));
      update public.jd_cloud_tables set name = nm, description = descr, columns = cols, updated_at = clock_timestamp()
       where id = existing.id returning * into saved;
    end if;
  end if;
  return jsonb_build_object('id', saved.id, 'name', saved.name, 'description', saved.description, 'system_key', saved.system_key,
                            'columns', saved.columns, 'row_count', saved.row_count, 'updated_at', saved.updated_at);
end $$;

create or replace function public.jd_cloud_rows_save(
  p_actor uuid, p_business uuid, p_table uuid, p_rows jsonb, p_source text, p_source_ref text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tenant uuid; tbl public.jd_cloud_tables%rowtype; item jsonb; idx integer := 0; cleaned jsonb; ckey text;
  row_id uuid; prior record; business_rows integer; inserted integer := 0; updated integer := 0;
  skipped jsonb := '[]'::jsonb; src text; sref text; is_contacts boolean;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'Save between 1 and 500 rows at a time' using errcode = '22023';
  end if;
  src := coalesce(p_source, 'manual');
  if src not in ('manual','import','agent','outreach') then raise exception 'Invalid row source' using errcode = '22023'; end if;
  sref := nullif(left(btrim(coalesce(p_source_ref, '')), 500), '');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text, 4242));
  select * into tbl from public.jd_cloud_tables ct where ct.id = p_table and ct.business_id = p_business for update;
  if not found then raise exception 'Table not found' using errcode = '42501'; end if;
  is_contacts := tbl.system_key = 'contacts';
  select count(*) into business_rows from public.jd_cloud_rows r where r.business_id = p_business;

  for item in select value from jsonb_array_elements(p_rows) loop
    idx := idx + 1;
    begin
      if jsonb_typeof(item) <> 'object' then raise exception 'Invalid row' using errcode = '22023'; end if;
      cleaned := public.jd_cloud_clean_row(tbl.columns, coalesce(item->'data', item));
      ckey := null;
      if is_contacts then
        if not (cleaned ? 'name' or cleaned ? 'email' or cleaned ? 'phone') then
          raise exception 'A contact needs a name, an email or a phone number' using errcode = '22023';
        end if;
        ckey := public.jd_cloud_contact_key(cleaned);
        -- Opting out is sticky: an address on the opt-out list stays opted out.
        if cleaned ? 'email' and exists (select 1 from public.jd_cloud_suppressions su where su.business_id = p_business and su.address = cleaned->>'email') then
          cleaned := cleaned || '{"status":"opted_out"}'::jsonb;
        end if;
      end if;
      row_id := null;
      if item ? 'id' and coalesce(item->>'id', '') <> '' then
        begin
          row_id := (item->>'id')::uuid;
        exception when others then
          raise exception 'Invalid row id' using errcode = '22023';
        end;
        select r.id, r.data into prior from public.jd_cloud_rows r where r.id = row_id and r.table_id = tbl.id for update;
        if not found then raise exception 'That row no longer exists' using errcode = '22023'; end if;
        if is_contacts then
          if prior.data->>'status' = 'opted_out' and cleaned ? 'email' and lower(prior.data->>'email') = cleaned->>'email' then
            cleaned := cleaned || '{"status":"opted_out"}'::jsonb;
          end if;
        end if;
        update public.jd_cloud_rows set data = cleaned, dedupe_key = ckey, updated_at = clock_timestamp() where id = row_id;
        updated := updated + 1;
      elsif ckey is not null and exists (select 1 from public.jd_cloud_rows r where r.table_id = tbl.id and r.dedupe_key = ckey) then
        select r.id, r.data into prior from public.jd_cloud_rows r where r.table_id = tbl.id and r.dedupe_key = ckey for update;
        cleaned := prior.data || cleaned;
        if prior.data->>'status' = 'opted_out' then cleaned := cleaned || '{"status":"opted_out"}'::jsonb; end if;
        update public.jd_cloud_rows set data = cleaned, updated_at = clock_timestamp() where id = prior.id;
        updated := updated + 1;
      else
        if business_rows >= 10000 then
          raise exception 'This business has 10,000 rows, the most JD Cloud holds for now' using errcode = '54000';
        end if;
        if is_contacts and not cleaned ? 'status' then cleaned := cleaned || '{"status":"new"}'::jsonb; end if;
        insert into public.jd_cloud_rows (school_id, business_id, table_id, data, dedupe_key, source, source_ref, created_by)
        values (tenant, p_business, tbl.id, cleaned, ckey, src, sref, p_actor);
        inserted := inserted + 1;
        business_rows := business_rows + 1;
      end if;
      if is_contacts and cleaned->>'status' = 'opted_out' and cleaned ? 'email' then
        insert into public.jd_cloud_suppressions (school_id, business_id, address, reason, created_by)
        values (tenant, p_business, cleaned->>'email', 'owner', p_actor)
        on conflict (business_id, address) do nothing;
      end if;
    exception
      when sqlstate '22023' or sqlstate '54000' or unique_violation then
        skipped := skipped || jsonb_build_array(jsonb_build_object('index', idx, 'reason',
          case when sqlstate = '23505' then 'Another row already has that email or phone' else left(sqlerrm, 200) end));
    end;
  end loop;

  update public.jd_cloud_tables
     set row_count = (select count(*) from public.jd_cloud_rows r where r.table_id = tbl.id), updated_at = clock_timestamp()
   where id = tbl.id
  returning row_count into business_rows;
  return jsonb_build_object('inserted', inserted, 'updated', updated, 'skipped', skipped, 'row_count', business_rows);
end $$;

create or replace function public.jd_outreach_batch_settle(p_actor uuid, p_batch uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b public.jd_outreach_batches%rowtype; tenant uuid; decided text; outcome text; contacts uuid; item jsonb; addr text;
  touched integer := 0; added integer := 0; today text := to_char((clock_timestamp() at time zone 'UTC') + interval '1 hour', 'YYYY-MM-DD'); -- WAT, UTC+1 all year
  business_rows integer; contact jsonb;
begin
  select * into b from public.jd_outreach_batches ob where ob.id = p_batch for update;
  if not found then raise exception 'Batch not found' using errcode = '42501'; end if;
  tenant := public.jd_cloud_access(p_actor, b.business_id);
  if b.requested_by <> p_actor and not exists (select 1 from public.profiles pr where pr.id = p_actor and pr.school_id = tenant and pr.role in ('owner','admin')) then
    raise exception 'Only the sender or a workspace administrator can settle this batch' using errcode = '42501';
  end if;
  if b.status <> 'awaiting_approval' then
    return jsonb_build_object('batch_id', b.id, 'status', b.status, 'recipient_count', b.recipient_count, 'contacts_updated', 0, 'contacts_added', 0);
  end if;
  select ca.status into decided from public.jd_connector_approvals ca where ca.id = b.approval_id and ca.school_id = b.school_id;
  outcome := case decided
    when 'executed' then 'sent' when 'denied' then 'denied' when 'expired' then 'expired'
    when 'failed' then 'failed' when 'outcome_unknown' then 'outcome_unknown' else null end;
  if outcome is null then
    return jsonb_build_object('batch_id', b.id, 'status', 'awaiting_approval', 'recipient_count', b.recipient_count, 'contacts_updated', 0, 'contacts_added', 0);
  end if;
  if outcome = 'sent' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b.business_id::text, 4242));
    contacts := public.jd_cloud_ensure_contacts(tenant, b.business_id, p_actor);
    select count(*) into business_rows from public.jd_cloud_rows r where r.business_id = b.business_id;
    for item in select value from jsonb_array_elements(b.recipients) loop
      addr := item->>'email';
      update public.jd_cloud_rows
         set data = data || jsonb_build_object('last_contacted', today)
                         || case when coalesce(data->>'status', 'new') = 'new' then '{"status":"contacted"}'::jsonb else '{}'::jsonb end,
             updated_at = clock_timestamp()
       where table_id = contacts and dedupe_key = 'e:' || addr;
      if found then
        touched := touched + 1;
      elsif b.save_contacts and business_rows < 10000 then
        contact := jsonb_build_object('email', addr, 'status', 'contacted', 'basis', 'not_recorded', 'source', 'Outreach email', 'last_contacted', today);
        if coalesce(item->>'name', '') <> '' then contact := contact || jsonb_build_object('name', item->>'name'); end if;
        if coalesce(item->>'company', '') <> '' then contact := contact || jsonb_build_object('company', item->>'company'); end if;
        insert into public.jd_cloud_rows (school_id, business_id, table_id, data, dedupe_key, source, source_ref, created_by)
        values (tenant, b.business_id, contacts, contact, 'e:' || addr, 'outreach', 'batch:' || b.id::text, p_actor)
        on conflict (table_id, dedupe_key) where dedupe_key is not null do nothing;
        if found then added := added + 1; business_rows := business_rows + 1; end if;
      end if;
    end loop;
    update public.jd_cloud_tables set row_count = (select count(*) from public.jd_cloud_rows r where r.table_id = contacts), updated_at = clock_timestamp()
     where id = contacts;
  end if;
  update public.jd_outreach_batches set status = outcome, settled_at = clock_timestamp() where id = b.id;
  return jsonb_build_object('batch_id', b.id, 'status', outcome, 'recipient_count', b.recipient_count, 'contacts_updated', touched, 'contacts_added', added);
end $$;

drop function if exists public.jd_cloud_quote_receipt(uuid, uuid);
drop function if exists public.jd_cloud_plan_view(uuid);
drop function if exists public.jd_cloud_limits(uuid);
drop function if exists public.jd_cloud_plan_entry(text);
drop function if exists public.jd_cloud_plan_catalogue();
drop table if exists public.jd_cloud_business_plans;
drop table if exists public.jd_cloud_plan_quotes;

update public.jd_businesses set created_via = 'manual' where created_via = 'launch';
alter table public.jd_businesses drop constraint if exists jd_businesses_created_via_check;
alter table public.jd_businesses add constraint jd_businesses_created_via_check
  check (created_via in ('manual','blueprint','migration'));

do $grants$
declare fn text;
begin
  foreach fn in array array[
    'public.jd_cloud_overview(uuid,uuid)',
    'public.jd_cloud_table_save(uuid,uuid,uuid,text,text,jsonb)',
    'public.jd_cloud_rows_save(uuid,uuid,uuid,jsonb,text,text)',
    'public.jd_outreach_batch_settle(uuid,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end
$grants$;

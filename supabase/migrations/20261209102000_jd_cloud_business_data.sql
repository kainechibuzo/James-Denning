-- JD Cloud, first release: each business's own data in JD (December 2026).
--
-- A business gets a data space of its own: a built-in Contacts table (people
-- and organisations, with a status, the lawful basis for contacting them and
-- where they came from) plus up to 19 tables the owner designs (orders,
-- stock, suppliers ...), with typed columns, CSV import and a full export.
-- JD's agents read and write the same data: the Outreach agent's prospects
-- are saved to Contacts, and outreach emails go only to people who have not
-- opted out.
--
--   jd_cloud_tables        a business's tables and their columns
--   jd_cloud_rows          the rows (JSON objects checked against the columns)
--   jd_cloud_suppressions  addresses a business must never email again
--   jd_outreach_batches    email batches sent through the business's own email
--                          connector (JD Connect), each tied to its approval
--
-- Everything is reached through the functions below, called by the
-- jd-automation Edge Function (service role) with the signed-in person as
-- p_actor: owners, admins and managers of the business's workspace. Browsers
-- cannot call them or read the tables.
--
-- Beta limits per business: 20 tables, 40 columns a table, 10,000 rows, 8 KB a
-- row, 500 rows per save.
--
-- Rollback: supabase/migration_rollbacks/20261209102000_jd_cloud_business_data.rollback.sql

create table if not exists public.jd_cloud_tables (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid not null references public.jd_businesses(id) on delete cascade,
  system_key text check (system_key is null or system_key = 'contacts'),
  name text not null check (length(btrim(name)) between 1 and 60),
  description text not null default '' check (length(description) <= 300),
  columns jsonb not null check (jsonb_typeof(columns) = 'array'),
  row_count integer not null default 0 check (row_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index if not exists jd_cloud_tables_system_idx on public.jd_cloud_tables (business_id, system_key) where system_key is not null;
create unique index if not exists jd_cloud_tables_name_idx on public.jd_cloud_tables (business_id, lower(btrim(name)));
create index if not exists jd_cloud_tables_school_idx on public.jd_cloud_tables (school_id, business_id);

create table if not exists public.jd_cloud_rows (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid not null references public.jd_businesses(id) on delete cascade,
  table_id uuid not null references public.jd_cloud_tables(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  dedupe_key text check (dedupe_key is null or length(dedupe_key) <= 300),
  source text not null default 'manual' check (source in ('manual','import','agent','outreach')),
  source_ref text check (source_ref is null or length(source_ref) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index if not exists jd_cloud_rows_dedupe_idx on public.jd_cloud_rows (table_id, dedupe_key) where dedupe_key is not null;
create index if not exists jd_cloud_rows_recent_idx on public.jd_cloud_rows (table_id, updated_at desc, id);
create index if not exists jd_cloud_rows_business_idx on public.jd_cloud_rows (business_id);

create table if not exists public.jd_cloud_suppressions (
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid not null references public.jd_businesses(id) on delete cascade,
  address text not null check (address = lower(address) and length(address) between 6 and 254),
  reason text not null default 'unsubscribed' check (reason in ('unsubscribed','bounced','complaint','owner')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (business_id, address)
);

create table if not exists public.jd_outreach_batches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid not null references public.jd_businesses(id) on delete cascade,
  run_id uuid references public.jd_automation_runs(id) on delete set null,
  requested_by uuid not null references auth.users(id) on delete cascade,
  channel text not null default 'email' check (channel = 'email'),
  server_id uuid,
  approval_id uuid,
  subject text not null check (length(subject) between 1 and 200),
  recipients jsonb not null check (jsonb_typeof(recipients) = 'array'),
  recipient_count integer not null check (recipient_count between 1 and 50),
  save_contacts boolean not null default true,
  status text not null default 'preparing' check (status in ('preparing','awaiting_approval','sent','failed','outcome_unknown','denied','expired','cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz
);
create index if not exists jd_outreach_batches_business_idx on public.jd_outreach_batches (business_id, created_at desc);

alter table public.jd_cloud_tables enable row level security;
alter table public.jd_cloud_rows enable row level security;
alter table public.jd_cloud_suppressions enable row level security;
alter table public.jd_outreach_batches enable row level security;
revoke all on public.jd_cloud_tables, public.jd_cloud_rows, public.jd_cloud_suppressions, public.jd_outreach_batches from public, anon, authenticated;

-- The workspace of a business the actor may manage (owner, admin, manager).
create or replace function public.jd_cloud_access(p_actor uuid, p_business uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare tenant uuid;
begin
  select pr.school_id into tenant from public.profiles pr
   where pr.id = p_actor and pr.school_id is not null and pr.role in ('owner','admin','manager');
  if tenant is null then
    raise exception 'Workspace owner, admin or manager required' using errcode = '42501';
  end if;
  if p_business is null or not exists (select 1 from public.jd_businesses b where b.id = p_business and b.school_id = tenant) then
    raise exception 'Business not found in this workspace' using errcode = '42501';
  end if;
  return tenant;
end $$;

-- The built-in Contacts table's columns.
create or replace function public.jd_cloud_contact_columns()
returns jsonb language sql immutable set search_path = '' as $$
  select '[
    {"key":"name","label":"Name","type":"text"},
    {"key":"email","label":"Email","type":"email"},
    {"key":"phone","label":"Phone","type":"phone"},
    {"key":"company","label":"Organisation","type":"text"},
    {"key":"role","label":"Role","type":"text"},
    {"key":"website","label":"Website","type":"url"},
    {"key":"city","label":"City","type":"text"},
    {"key":"status","label":"Status","type":"select","options":["new","contacted","replied","customer","opted_out"]},
    {"key":"basis","label":"Lawful basis","type":"select","options":["consent","legitimate_interest","existing_customer","not_recorded"]},
    {"key":"source","label":"Source","type":"text"},
    {"key":"tags","label":"Tags","type":"text"},
    {"key":"notes","label":"Notes","type":"long_text"},
    {"key":"last_contacted","label":"Last contacted","type":"date"}
  ]'::jsonb
$$;

-- An owner-designed table's columns, checked and reduced to the known fields.
create or replace function public.jd_cloud_valid_columns(p_columns jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  col jsonb; k text; t text; label text; opts jsonb; opt text; clean_opts jsonb;
  seen text[] := '{}'; result jsonb := '[]'::jsonb;
begin
  if p_columns is null or jsonb_typeof(p_columns) <> 'array' or jsonb_array_length(p_columns) not between 1 and 40 then
    raise exception 'A table needs between 1 and 40 columns' using errcode = '22023';
  end if;
  for col in select value from jsonb_array_elements(p_columns) loop
    if jsonb_typeof(col) <> 'object' then raise exception 'Invalid column' using errcode = '22023'; end if;
    k := col->>'key'; t := col->>'type'; label := btrim(coalesce(col->>'label', ''));
    if k is null or k !~ '^[a-z][a-z0-9_]{0,39}$' or k = any(seen) then
      raise exception 'Column keys must be unique, start with a letter and use a-z, 0-9 and _' using errcode = '22023';
    end if;
    if length(label) not between 1 and 60 then raise exception 'Column names must be 1 to 60 characters' using errcode = '22023'; end if;
    if t is null or t not in ('text','long_text','number','date','email','phone','url','select','checkbox') then
      raise exception 'Unknown column type for %', label using errcode = '22023';
    end if;
    if t = 'select' then
      opts := col->'options';
      if opts is null or jsonb_typeof(opts) <> 'array' or jsonb_array_length(opts) not between 1 and 30 then
        raise exception '% needs between 1 and 30 choices', label using errcode = '22023';
      end if;
      clean_opts := '[]'::jsonb;
      for opt in select btrim(value) from jsonb_array_elements_text(opts) loop
        if length(opt) not between 1 and 40 or clean_opts ? opt then
          raise exception 'Choices for % must be distinct and 1 to 40 characters', label using errcode = '22023';
        end if;
        clean_opts := clean_opts || jsonb_build_array(opt);
      end loop;
      result := result || jsonb_build_array(jsonb_build_object('key', k, 'label', label, 'type', t, 'options', clean_opts));
    else
      result := result || jsonb_build_array(jsonb_build_object('key', k, 'label', label, 'type', t));
    end if;
    seen := seen || k;
  end loop;
  return result;
end $$;

-- One row checked against its table's columns: unknown keys are dropped, each
-- value is checked and normalised by type, and the reason names the column.
create or replace function public.jd_cloud_clean_row(p_columns jsonb, p_data jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  col jsonb; k text; t text; label text; v jsonb; s text; num numeric; d date;
  cleaned jsonb := '{}'::jsonb;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Each row must be a set of named values' using errcode = '22023';
  end if;
  for col in select value from jsonb_array_elements(p_columns) loop
    k := col->>'key'; t := col->>'type'; label := coalesce(col->>'label', k);
    v := p_data->k;
    continue when v is null or jsonb_typeof(v) = 'null';
    if jsonb_typeof(v) in ('object','array') then
      raise exception '% has a value JD cannot store', label using errcode = '22023';
    end if;
    if t = 'checkbox' then
      if jsonb_typeof(v) = 'boolean' then
        cleaned := cleaned || jsonb_build_object(k, v);
        continue;
      end if;
      s := lower(btrim(v #>> '{}'));
      continue when s = '';
      if s in ('true','yes','y','1') then cleaned := cleaned || jsonb_build_object(k, true);
      elsif s in ('false','no','n','0') then cleaned := cleaned || jsonb_build_object(k, false);
      else raise exception '% must be yes or no', label using errcode = '22023';
      end if;
      continue;
    end if;
    s := btrim(v #>> '{}');
    continue when s = '';
    if t = 'text' then
      if length(s) > 500 then raise exception '% is longer than 500 characters', label using errcode = '22023'; end if;
      cleaned := cleaned || jsonb_build_object(k, s);
    elsif t = 'long_text' then
      if length(s) > 4000 then raise exception '% is longer than 4,000 characters', label using errcode = '22023'; end if;
      cleaned := cleaned || jsonb_build_object(k, s);
    elsif t = 'number' then
      -- "N1,500", "NGN 1,500", "$20" and the naira sign (U+20A6) are accepted.
      s := replace(replace(regexp_replace(replace(s, chr(8358), ''), '^[A-Za-z$]{1,3}\s*', ''), ',', ''), ' ', '');
      if s !~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$' then
        raise exception '% must be a number', label using errcode = '22023';
      end if;
      num := s::numeric;
      if abs(num) >= 1e15 then raise exception '% is too large', label using errcode = '22023'; end if;
      cleaned := cleaned || jsonb_build_object(k, num);
    elsif t = 'date' then
      if s !~ '^\d{4}-\d{2}-\d{2}' then raise exception '% must be a date written YYYY-MM-DD', label using errcode = '22023'; end if;
      begin
        d := left(s, 10)::date;
      exception when others then
        raise exception '% must be a real date', label using errcode = '22023';
      end;
      cleaned := cleaned || jsonb_build_object(k, to_char(d, 'YYYY-MM-DD'));
    elsif t = 'email' then
      s := lower(s);
      if length(s) > 254 or s !~ '^[^[:space:]@<>()",;:]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then
        raise exception '% must be an email address', label using errcode = '22023';
      end if;
      cleaned := cleaned || jsonb_build_object(k, s);
    elsif t = 'phone' then
      if s !~ '^\+?[0-9 ()-]{7,20}$' or length(regexp_replace(s, '\D', '', 'g')) not between 7 and 15 then
        raise exception '% must be a phone number', label using errcode = '22023';
      end if;
      cleaned := cleaned || jsonb_build_object(k, s);
    elsif t = 'url' then
      if s !~* '^https?://' then s := 'https://' || s; end if;
      if length(s) > 500 or s !~* '^https?://[^[:space:]/?#]+\.[^[:space:]]+$' then
        raise exception '% must be a web address', label using errcode = '22023';
      end if;
      cleaned := cleaned || jsonb_build_object(k, s);
    elsif t = 'select' then
      if not coalesce((col->'options') ? s, false) then
        raise exception '% must be one of: %', label,
          (select string_agg(x, ', ') from jsonb_array_elements_text(col->'options') as x) using errcode = '22023';
      end if;
      cleaned := cleaned || jsonb_build_object(k, s);
    end if;
  end loop;
  if cleaned = '{}'::jsonb then raise exception 'The row has no values' using errcode = '22023'; end if;
  if octet_length(cleaned::text) > 8000 then raise exception 'The row is larger than 8 KB' using errcode = '22023'; end if;
  return cleaned;
end $$;

-- A contact's identity for de-duplication: its email, else its phone digits.
create or replace function public.jd_cloud_contact_key(p_data jsonb)
returns text language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_data->>'email', '') <> '' then 'e:' || lower(p_data->>'email')
    when coalesce(p_data->>'phone', '') <> '' then 'p:' || regexp_replace(p_data->>'phone', '\D', '', 'g')
  end
$$;

-- The business's Contacts table, created the first time it is needed.
create or replace function public.jd_cloud_ensure_contacts(p_school uuid, p_business uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare contacts uuid;
begin
  select ct.id into contacts from public.jd_cloud_tables ct where ct.business_id = p_business and ct.system_key = 'contacts';
  if contacts is null then
    insert into public.jd_cloud_tables (school_id, business_id, system_key, name, description, columns, created_by)
    values (p_school, p_business, 'contacts', 'Contacts', 'People and organisations this business works with or reaches out to.',
            public.jd_cloud_contact_columns(), p_actor)
    on conflict (business_id, system_key) where system_key is not null do nothing
    returning id into contacts;
    if contacts is null then
      select ct.id into contacts from public.jd_cloud_tables ct where ct.business_id = p_business and ct.system_key = 'contacts';
    end if;
  end if;
  return contacts;
end $$;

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

create or replace function public.jd_cloud_table_delete(p_actor uuid, p_business uuid, p_table uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; existing public.jd_cloud_tables%rowtype;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  select * into existing from public.jd_cloud_tables ct where ct.id = p_table and ct.business_id = p_business for update;
  if not found then raise exception 'Table not found' using errcode = '42501'; end if;
  if existing.system_key is not null then raise exception 'The Contacts table cannot be deleted' using errcode = '22023'; end if;
  delete from public.jd_cloud_tables where id = existing.id;
  return jsonb_build_object('deleted', true, 'rows', existing.row_count);
end $$;

create or replace function public.jd_cloud_rows_list(p_actor uuid, p_business uuid, p_table uuid, p_search text, p_limit integer, p_offset integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; tbl public.jd_cloud_tables%rowtype; term text; lim integer; off integer; total integer; items jsonb;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  select * into tbl from public.jd_cloud_tables ct where ct.id = p_table and ct.business_id = p_business;
  if not found then raise exception 'Table not found' using errcode = '42501'; end if;
  lim := least(greatest(coalesce(p_limit, 50), 1), 1000);
  off := least(greatest(coalesce(p_offset, 0), 0), 100000);
  term := nullif(btrim(coalesce(p_search, '')), '');
  if term is not null then
    term := '%' || replace(replace(replace(left(term, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  select count(*) into total from public.jd_cloud_rows r
   where r.table_id = tbl.id and (term is null or r.data::text ilike term);
  select coalesce(jsonb_agg(jsonb_build_object('id', page.id, 'data', page.data, 'source', page.source, 'source_ref', page.source_ref,
                                               'created_at', page.created_at, 'updated_at', page.updated_at)
                            order by page.updated_at desc, page.id), '[]'::jsonb)
    into items
    from (select r.id, r.data, r.source, r.source_ref, r.created_at, r.updated_at from public.jd_cloud_rows r
           where r.table_id = tbl.id and (term is null or r.data::text ilike term)
           order by r.updated_at desc, r.id limit lim offset off) as page;
  return jsonb_build_object(
    'table', jsonb_build_object('id', tbl.id, 'name', tbl.name, 'system_key', tbl.system_key, 'columns', tbl.columns, 'row_count', tbl.row_count),
    'rows', items, 'total', total, 'limit', lim, 'offset', off);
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

create or replace function public.jd_cloud_rows_delete(p_actor uuid, p_business uuid, p_table uuid, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; tbl uuid; removed integer; remaining integer;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) not between 1 and 500 then
    raise exception 'Delete between 1 and 500 rows at a time' using errcode = '22023';
  end if;
  select ct.id into tbl from public.jd_cloud_tables ct where ct.id = p_table and ct.business_id = p_business for update;
  if tbl is null then raise exception 'Table not found' using errcode = '42501'; end if;
  delete from public.jd_cloud_rows r where r.table_id = tbl and r.id = any(p_ids);
  get diagnostics removed = row_count;
  update public.jd_cloud_tables set row_count = (select count(*) from public.jd_cloud_rows r where r.table_id = tbl), updated_at = clock_timestamp()
   where id = tbl returning row_count into remaining;
  return jsonb_build_object('deleted', removed, 'row_count', remaining);
end $$;

-- Everything a business holds in JD Cloud, for its owner to keep.
create or replace function public.jd_cloud_export(p_actor uuid, p_business uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; result jsonb;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  select jsonb_build_object(
    'format', 'jd-cloud-export-v1',
    'exported_at', clock_timestamp(),
    'business', (select jsonb_build_object('id', b.id, 'name', b.name, 'industry', b.industry) from public.jd_businesses b where b.id = p_business),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', ct.name, 'description', ct.description, 'system_key', ct.system_key, 'columns', ct.columns,
        'rows', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'data', r.data, 'source', r.source, 'source_ref', r.source_ref,
                                                              'created_at', r.created_at, 'updated_at', r.updated_at) order by r.created_at, r.id)
                            from public.jd_cloud_rows r where r.table_id = ct.id), '[]'::jsonb))
        order by (ct.system_key is null), lower(ct.name))
      from public.jd_cloud_tables ct where ct.business_id = p_business), '[]'::jsonb),
    'opted_out', coalesce((select jsonb_agg(jsonb_build_object('address', su.address, 'reason', su.reason, 'created_at', su.created_at) order by su.created_at)
                             from public.jd_cloud_suppressions su where su.business_id = p_business), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- Add addresses to the opt-out list (and mark matching contacts opted out),
-- or, with p_remove, allow an address to be emailed again.
create or replace function public.jd_cloud_suppress(p_actor uuid, p_business uuid, p_addresses text[], p_reason text, p_remove boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; addr text; changed integer := 0; contacts uuid; why text;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  if p_addresses is null or coalesce(array_length(p_addresses, 1), 0) not between 1 and 500 then
    raise exception 'Give between 1 and 500 addresses' using errcode = '22023';
  end if;
  why := coalesce(p_reason, 'owner');
  if why not in ('unsubscribed','bounced','complaint','owner') then raise exception 'Invalid opt-out reason' using errcode = '22023'; end if;
  contacts := public.jd_cloud_ensure_contacts(tenant, p_business, p_actor);
  foreach addr in array p_addresses loop
    addr := lower(btrim(coalesce(addr, '')));
    continue when length(addr) not between 6 and 254 or addr !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
    if coalesce(p_remove, false) then
      delete from public.jd_cloud_suppressions su where su.business_id = p_business and su.address = addr;
      if found then
        changed := changed + 1;
        update public.jd_cloud_rows set data = data || '{"status":"new"}'::jsonb, updated_at = clock_timestamp()
         where table_id = contacts and dedupe_key = 'e:' || addr and data->>'status' = 'opted_out';
      end if;
    else
      insert into public.jd_cloud_suppressions (school_id, business_id, address, reason, created_by)
      values (tenant, p_business, addr, why, p_actor) on conflict (business_id, address) do nothing;
      if found then changed := changed + 1; end if;
      update public.jd_cloud_rows set data = data || '{"status":"opted_out"}'::jsonb, updated_at = clock_timestamp()
       where table_id = contacts and dedupe_key = 'e:' || addr and coalesce(data->>'status', '') <> 'opted_out';
    end if;
  end loop;
  return jsonb_build_object('changed', changed, 'opted_out', (select count(*) from public.jd_cloud_suppressions su where su.business_id = p_business));
end $$;

-- An email batch about to be sent through the business's email connector:
-- recipients are checked, anyone who opted out is held back, and the batch is
-- recorded before JD Connect asks for approval.
create or replace function public.jd_outreach_batch_prepare(
  p_actor uuid, p_business uuid, p_run uuid, p_subject text, p_recipients jsonb, p_save_contacts boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tenant uuid; subj text; item jsonb; addr text; contacts uuid; seen text[] := '{}';
  allowed jsonb := '[]'::jsonb; blocked jsonb := '[]'::jsonb; batch uuid; why text;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  subj := btrim(coalesce(p_subject, ''));
  if length(subj) not between 1 and 200 then raise exception 'The subject must be 1 to 200 characters' using errcode = '22023'; end if;
  if p_recipients is null or jsonb_typeof(p_recipients) <> 'array' or jsonb_array_length(p_recipients) not between 1 and 50 then
    raise exception 'Send to between 1 and 50 people at a time' using errcode = '22023';
  end if;
  if p_run is not null and not exists (select 1 from public.jd_automation_runs ar where ar.id = p_run and ar.school_id = tenant) then
    raise exception 'Run not found in this workspace' using errcode = '42501';
  end if;
  contacts := public.jd_cloud_ensure_contacts(tenant, p_business, p_actor);
  for item in select value from jsonb_array_elements(p_recipients) loop
    addr := lower(btrim(coalesce(item->>'email', '')));
    if length(addr) > 254 or addr !~ '^[^[:space:]@<>()",;:]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then
      blocked := blocked || jsonb_build_array(jsonb_build_object('email', left(addr, 254), 'reason', 'invalid'));
      continue;
    end if;
    continue when addr = any(seen);
    seen := seen || addr;
    select su.reason into why from public.jd_cloud_suppressions su where su.business_id = p_business and su.address = addr;
    if why is null and exists (select 1 from public.jd_cloud_rows r where r.table_id = contacts and r.dedupe_key = 'e:' || addr and r.data->>'status' = 'opted_out') then
      why := 'unsubscribed';
    end if;
    if why is not null then
      blocked := blocked || jsonb_build_array(jsonb_build_object('email', addr, 'reason', why));
      continue;
    end if;
    allowed := allowed || jsonb_build_array(jsonb_build_object(
      'email', addr,
      'name', left(btrim(coalesce(item->>'name', '')), 120),
      'company', left(btrim(coalesce(item->>'company', '')), 120)));
  end loop;
  if jsonb_array_length(allowed) = 0 then
    return jsonb_build_object('batch_id', null, 'allowed', allowed, 'blocked', blocked);
  end if;
  insert into public.jd_outreach_batches (school_id, business_id, run_id, requested_by, subject, recipients, recipient_count, save_contacts)
  values (tenant, p_business, p_run, p_actor, subj, allowed, jsonb_array_length(allowed), coalesce(p_save_contacts, true))
  returning id into batch;
  return jsonb_build_object('batch_id', batch, 'allowed', allowed, 'blocked', blocked);
end $$;

-- Tie a prepared batch to the JD Connect approval created for it, or cancel
-- it when no approval could be requested.
create or replace function public.jd_outreach_batch_attach(p_actor uuid, p_batch uuid, p_server uuid, p_approval uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.jd_outreach_batches%rowtype;
begin
  select * into b from public.jd_outreach_batches ob where ob.id = p_batch and ob.requested_by = p_actor for update;
  if not found then raise exception 'Batch not found' using errcode = '42501'; end if;
  perform public.jd_cloud_access(p_actor, b.business_id);
  if b.status <> 'preparing' then raise exception 'This batch has already moved on' using errcode = '55000'; end if;
  if p_approval is null then
    update public.jd_outreach_batches set status = 'cancelled', settled_at = clock_timestamp() where id = b.id;
    return jsonb_build_object('batch_id', b.id, 'status', 'cancelled');
  end if;
  if not exists (select 1 from public.jd_connector_approvals ca
                  where ca.id = p_approval and ca.school_id = b.school_id and ca.server_id = p_server and ca.requested_by = p_actor) then
    raise exception 'Approval not found for this batch' using errcode = '42501';
  end if;
  update public.jd_outreach_batches set status = 'awaiting_approval', server_id = p_server, approval_id = p_approval where id = b.id;
  return jsonb_build_object('batch_id', b.id, 'status', 'awaiting_approval', 'approval_id', p_approval);
end $$;

-- After the approval is decided: record the outcome and, once sent, mark the
-- recipients contacted in Contacts (adding them when the sender asked to).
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

do $grants$
declare fn text;
begin
  foreach fn in array array[
    'public.jd_cloud_access(uuid,uuid)',
    'public.jd_cloud_contact_columns()',
    'public.jd_cloud_valid_columns(jsonb)',
    'public.jd_cloud_clean_row(jsonb,jsonb)',
    'public.jd_cloud_contact_key(jsonb)',
    'public.jd_cloud_ensure_contacts(uuid,uuid,uuid)',
    'public.jd_cloud_overview(uuid,uuid)',
    'public.jd_cloud_table_save(uuid,uuid,uuid,text,text,jsonb)',
    'public.jd_cloud_table_delete(uuid,uuid,uuid)',
    'public.jd_cloud_rows_list(uuid,uuid,uuid,text,integer,integer)',
    'public.jd_cloud_rows_save(uuid,uuid,uuid,jsonb,text,text)',
    'public.jd_cloud_rows_delete(uuid,uuid,uuid,uuid[])',
    'public.jd_cloud_export(uuid,uuid)',
    'public.jd_cloud_suppress(uuid,uuid,text[],text,boolean)',
    'public.jd_outreach_batch_prepare(uuid,uuid,uuid,text,jsonb,boolean)',
    'public.jd_outreach_batch_attach(uuid,uuid,uuid,uuid)',
    'public.jd_outreach_batch_settle(uuid,uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end
$grants$;

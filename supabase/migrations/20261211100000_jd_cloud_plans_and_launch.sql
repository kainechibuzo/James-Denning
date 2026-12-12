-- JD Cloud plans, quoted and approved like specialist time, and the company
-- builder's businesses (December 2026).
--
-- 1. Plans per business. Each business's JD Cloud space now comes on a plan:
--
--      Free     no charge       5 tables (Contacts + 4)    1,000 rows
--      Growth   NGN 5,000/month 20 tables                 10,000 rows
--      Scale    NGN 15,000/month 50 tables               100,000 rows
--
--    jd_cloud_plan_catalogue() is the price list. The app and JD read the same
--    list from supabase/functions/_shared/jd-cloud-plans.mjs, and
--    scripts/test-cloud-plans-database.mjs checks that the two agree. Quotes
--    are made here from the catalogue, never from numbers a browser sends.
--
--      jd_cloud_plan_quotes     each quote: the plan, its monthly price and
--                               limits, valid for 7 days, then its decision
--      jd_cloud_business_plans  each business's approved plan (no row: Free)
--
--    Owners, admins and managers can ask for a quote; only owners and admins
--    approve or decline it, and a plan that would not hold the business's
--    current data cannot be approved. Charging is off: approving switches the
--    plan's limits on at once and records its price with billing_status
--    'not_charged'. jd_cloud_overview, jd_cloud_table_save, jd_cloud_rows_save
--    and jd_outreach_batch_settle read their limits from the plan
--    (jd_cloud_limits) instead of the beta's fixed 20 tables and 10,000 rows;
--    their other rules are unchanged. No business held JD Cloud data when
--    this was written. A business over its plan's limits keeps everything it
--    has; it just cannot add more until it upgrades or tidies up.
--
-- 2. Businesses created by JD's company builder ("make me a company") are
--    marked created_via = 'launch'.
--
-- Everything is called by the jd-automation Edge Function (service role) with
-- the signed-in person as p_actor. Browsers cannot call these functions or
-- read the tables.
--
-- Rollback: supabase/migration_rollbacks/20261211100000_jd_cloud_plans_and_launch.rollback.sql

alter table public.jd_businesses drop constraint if exists jd_businesses_created_via_check;
alter table public.jd_businesses add constraint jd_businesses_created_via_check
  check (created_via in ('manual','blueprint','migration','launch'));

-- The price list: amounts in kobo a month, limits per business (Contacts counts as a table).
create or replace function public.jd_cloud_plan_catalogue()
returns jsonb language sql immutable set search_path = '' as $$
  select '[
    {"key":"free","name":"Free","amount_minor":0,"currency":"NGN","period":"month","table_limit":5,"row_limit":1000},
    {"key":"growth","name":"Growth","amount_minor":500000,"currency":"NGN","period":"month","table_limit":20,"row_limit":10000},
    {"key":"scale","name":"Scale","amount_minor":1500000,"currency":"NGN","period":"month","table_limit":50,"row_limit":100000}
  ]'::jsonb
$$;

create table if not exists public.jd_cloud_plan_quotes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  business_id uuid not null references public.jd_businesses(id) on delete cascade,
  request_id uuid not null,
  requested_by uuid references auth.users(id) on delete set null,
  source text not null default 'cloud' check (source in ('cloud','chat','limit')),
  from_plan text not null check (from_plan in ('free','growth','scale')),
  plan_key text not null check (plan_key in ('growth','scale')),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  table_limit integer not null check (table_limit > 0),
  row_limit integer not null check (row_limit > 0),
  status text not null default 'awaiting_approval' check (status in ('awaiting_approval','approved','declined','superseded')),
  expires_at timestamptz not null,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (school_id, request_id)
);
create index if not exists jd_cloud_plan_quotes_business_idx on public.jd_cloud_plan_quotes (business_id, created_at desc);

create table if not exists public.jd_cloud_business_plans (
  business_id uuid primary key references public.jd_businesses(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  plan_key text not null check (plan_key in ('free','growth','scale')),
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  billing_status text not null default 'not_charged' check (billing_status = 'not_charged'),
  quote_id uuid references public.jd_cloud_plan_quotes(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index if not exists jd_cloud_business_plans_school_idx on public.jd_cloud_business_plans (school_id);

alter table public.jd_cloud_plan_quotes enable row level security;
alter table public.jd_cloud_business_plans enable row level security;
revoke all on public.jd_cloud_plan_quotes, public.jd_cloud_business_plans from public, anon, authenticated;

-- A catalogue entry by key, or null.
create or replace function public.jd_cloud_plan_entry(p_key text)
returns jsonb language sql immutable set search_path = '' as $$
  select e.value from jsonb_array_elements(public.jd_cloud_plan_catalogue()) as e(value) where e.value->>'key' = p_key
$$;

-- The business's plan with its limits (Free when it has none).
create or replace function public.jd_cloud_limits(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare k text;
begin
  select bp.plan_key into k from public.jd_cloud_business_plans bp where bp.business_id = p_business;
  return public.jd_cloud_plan_entry(coalesce(k, 'free'));
end $$;

-- The business's plan as the app shows it.
create or replace function public.jd_cloud_plan_view(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare bp public.jd_cloud_business_plans%rowtype; entry jsonb;
begin
  select * into bp from public.jd_cloud_business_plans x where x.business_id = p_business;
  entry := public.jd_cloud_plan_entry(coalesce(bp.plan_key, 'free'));
  return entry || jsonb_build_object(
    'amount_minor', coalesce(bp.amount_minor, (entry->>'amount_minor')::integer),
    'billing_status', 'not_charged',
    'started_at', bp.started_at);
end $$;

-- A quote as the app shows it: the plan, the price, what the business uses
-- now, whether the plan holds it, and whether this person can decide.
create or replace function public.jd_cloud_quote_receipt(p_quote uuid, p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.jd_cloud_plan_quotes%rowtype; biz_name text; used_tables integer; used_rows integer; shown_status text; current_plan jsonb;
begin
  select * into q from public.jd_cloud_plan_quotes x where x.id = p_quote;
  if not found then return null; end if;
  select b.name into biz_name from public.jd_businesses b where b.id = q.business_id;
  select count(*), coalesce(sum(ct.row_count), 0) into used_tables, used_rows from public.jd_cloud_tables ct where ct.business_id = q.business_id;
  current_plan := public.jd_cloud_limits(q.business_id);
  shown_status := case when q.status = 'awaiting_approval' and q.expires_at <= clock_timestamp() then 'expired' else q.status end;
  return jsonb_build_object(
    'quote_id', q.id, 'business_id', q.business_id, 'business_name', biz_name,
    'plan', q.plan_key, 'plan_name', public.jd_cloud_plan_entry(q.plan_key)->>'name',
    'from_plan', q.from_plan, 'from_plan_name', public.jd_cloud_plan_entry(q.from_plan)->>'name',
    'current_plan', current_plan->>'key',
    'amount_minor', q.amount_minor, 'currency', q.currency, 'period', 'month',
    'table_limit', q.table_limit, 'row_limit', q.row_limit,
    'usage', jsonb_build_object('tables', used_tables, 'rows', used_rows),
    'fits', used_tables <= q.table_limit and used_rows <= q.row_limit,
    'status', shown_status, 'expires_at', q.expires_at, 'decided_at', q.decided_at,
    'billing', 'not_charged',
    'can_decide', exists (select 1 from public.profiles pr where pr.id = p_actor and pr.school_id = q.school_id and pr.role in ('owner','admin')));
end $$;

-- A quote for the Growth or Scale plan. The same request id returns the same
-- quote; a new quote replaces the business's earlier open one.
create or replace function public.jd_cloud_plan_quote(p_actor uuid, p_business uuid, p_plan text, p_request uuid, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; target jsonb; current_plan jsonb; existing public.jd_cloud_plan_quotes%rowtype; saved public.jd_cloud_plan_quotes%rowtype; src text;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  if p_request is null then raise exception 'A request identifier is required' using errcode = '22023'; end if;
  src := coalesce(p_source, 'cloud');
  if src not in ('cloud','chat','limit') then raise exception 'Invalid quote source' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text, 4243));
  select * into existing from public.jd_cloud_plan_quotes x where x.school_id = tenant and x.request_id = p_request;
  if found then
    if existing.business_id <> p_business or existing.plan_key is distinct from p_plan then
      raise exception 'This request was already used for another quote' using errcode = '40001';
    end if;
    return public.jd_cloud_quote_receipt(existing.id, p_actor);
  end if;
  target := public.jd_cloud_plan_entry(p_plan);
  if target is null or (target->>'amount_minor')::integer <= 0 then
    raise exception 'Choose the Growth or Scale plan' using errcode = '22023';
  end if;
  current_plan := public.jd_cloud_limits(p_business);
  if current_plan->>'key' = p_plan then
    raise exception 'This business is already on the % plan', target->>'name' using errcode = '22023';
  end if;
  update public.jd_cloud_plan_quotes set status = 'superseded', decided_at = clock_timestamp()
   where business_id = p_business and status = 'awaiting_approval';
  insert into public.jd_cloud_plan_quotes (school_id, business_id, request_id, requested_by, source, from_plan, plan_key,
                                           amount_minor, currency, table_limit, row_limit, expires_at)
  values (tenant, p_business, p_request, p_actor, src, current_plan->>'key', p_plan,
          (target->>'amount_minor')::integer, target->>'currency', (target->>'table_limit')::integer, (target->>'row_limit')::integer,
          clock_timestamp() + interval '7 days')
  returning * into saved;
  return public.jd_cloud_quote_receipt(saved.id, p_actor);
end $$;

-- An owner's or admin's decision on a quote. Approving switches the plan on
-- now (nothing is charged while charging is off); deciding again the same
-- way returns the same receipt.
create or replace function public.jd_cloud_plan_decide(p_actor uuid, p_quote uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; q public.jd_cloud_plan_quotes%rowtype; target jsonb; used_tables integer; used_rows integer;
begin
  if p_decision is null or p_decision not in ('approve','decline') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into q from public.jd_cloud_plan_quotes x where x.id = p_quote;
  if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  tenant := public.jd_cloud_access(p_actor, q.business_id);
  if not exists (select 1 from public.profiles pr where pr.id = p_actor and pr.school_id = tenant and pr.role in ('owner','admin')) then
    raise exception 'Only a workspace owner or admin can approve or decline a JD Cloud plan' using errcode = '42501';
  end if;
  -- The same lock as table and row saves, so usage cannot grow mid-decision.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(q.business_id::text, 4242));
  select * into q from public.jd_cloud_plan_quotes x where x.id = p_quote for update;
  if (q.status = 'approved' and p_decision = 'approve') or (q.status = 'declined' and p_decision = 'decline') then
    return public.jd_cloud_quote_receipt(q.id, p_actor);
  end if;
  if q.status = 'superseded' then raise exception 'A newer quote replaced this one' using errcode = '40001'; end if;
  if q.status <> 'awaiting_approval' then raise exception 'This quote was already decided' using errcode = '40001'; end if;
  if p_decision = 'decline' then
    update public.jd_cloud_plan_quotes set status = 'declined', decided_by = p_actor, decided_at = clock_timestamp() where id = q.id;
    return public.jd_cloud_quote_receipt(q.id, p_actor);
  end if;
  if q.expires_at <= clock_timestamp() then raise exception 'This quote has expired. Ask for a new one' using errcode = '40001'; end if;
  target := public.jd_cloud_plan_entry(q.plan_key);
  if target is null or (target->>'amount_minor')::integer <> q.amount_minor
     or (target->>'table_limit')::integer <> q.table_limit or (target->>'row_limit')::integer <> q.row_limit then
    raise exception 'This plan changed since the quote. Ask for a new one' using errcode = '40001';
  end if;
  select count(*), coalesce(sum(ct.row_count), 0) into used_tables, used_rows from public.jd_cloud_tables ct where ct.business_id = q.business_id;
  if used_tables > q.table_limit or used_rows > q.row_limit then
    raise exception 'This business has % tables and % rows, more than the % plan holds. Remove some first or choose a bigger plan',
      used_tables, used_rows, target->>'name' using errcode = '54000';
  end if;
  insert into public.jd_cloud_business_plans (business_id, school_id, plan_key, amount_minor, currency, billing_status, quote_id, approved_by, started_at, updated_at)
  values (q.business_id, q.school_id, q.plan_key, q.amount_minor, q.currency, 'not_charged', q.id, p_actor, clock_timestamp(), clock_timestamp())
  on conflict (business_id) do update set plan_key = excluded.plan_key, amount_minor = excluded.amount_minor, currency = excluded.currency,
    billing_status = 'not_charged', quote_id = excluded.quote_id, approved_by = excluded.approved_by,
    started_at = excluded.started_at, updated_at = excluded.updated_at;
  update public.jd_cloud_plan_quotes set status = 'approved', decided_by = p_actor, decided_at = clock_timestamp() where id = q.id;
  return public.jd_cloud_quote_receipt(q.id, p_actor);
end $$;

-- Back to Free, when the business's data fits in it. Owners and admins only.
create or replace function public.jd_cloud_plan_cancel(p_actor uuid, p_business uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; free jsonb; used_tables integer; used_rows integer;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  if not exists (select 1 from public.profiles pr where pr.id = p_actor and pr.school_id = tenant and pr.role in ('owner','admin')) then
    raise exception 'Only a workspace owner or admin can change the JD Cloud plan' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text, 4242));
  free := public.jd_cloud_plan_entry('free');
  if not exists (select 1 from public.jd_cloud_business_plans bp where bp.business_id = p_business and bp.plan_key <> 'free') then
    return jsonb_build_object('plan', public.jd_cloud_plan_view(p_business), 'changed', false);
  end if;
  select count(*), coalesce(sum(ct.row_count), 0) into used_tables, used_rows from public.jd_cloud_tables ct where ct.business_id = p_business;
  if used_tables > (free->>'table_limit')::integer or used_rows > (free->>'row_limit')::integer then
    raise exception 'This business has % tables and % rows, more than the Free plan holds. Remove some first', used_tables, used_rows using errcode = '54000';
  end if;
  update public.jd_cloud_business_plans set plan_key = 'free', amount_minor = 0, quote_id = null, approved_by = p_actor,
    started_at = clock_timestamp(), updated_at = clock_timestamp()
   where business_id = p_business;
  update public.jd_cloud_plan_quotes set status = 'superseded', decided_at = clock_timestamp()
   where business_id = p_business and status = 'awaiting_approval';
  return jsonb_build_object('plan', public.jd_cloud_plan_view(p_business), 'changed', true);
end $$;

-- The four functions that enforced the beta limits, now reading the plan.

create or replace function public.jd_cloud_overview(p_actor uuid, p_business uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; biz record; result jsonb; lim jsonb;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  perform public.jd_cloud_ensure_contacts(tenant, p_business, p_actor);
  select b.id, b.name into biz from public.jd_businesses b where b.id = p_business;
  lim := public.jd_cloud_limits(p_business);
  select jsonb_build_object(
    'business', jsonb_build_object('id', biz.id, 'name', biz.name),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object('id', ct.id, 'name', ct.name, 'description', ct.description, 'system_key', ct.system_key,
                                          'columns', ct.columns, 'row_count', ct.row_count, 'updated_at', ct.updated_at)
                       order by (ct.system_key is null), lower(ct.name))
        from public.jd_cloud_tables ct where ct.business_id = p_business), '[]'::jsonb),
    'usage', jsonb_build_object(
      'rows', coalesce((select sum(ct.row_count) from public.jd_cloud_tables ct where ct.business_id = p_business), 0),
      'row_limit', (lim->>'row_limit')::integer,
      'tables', (select count(*) from public.jd_cloud_tables ct where ct.business_id = p_business),
      'table_limit', (lim->>'table_limit')::integer,
      'opted_out', (select count(*) from public.jd_cloud_suppressions su where su.business_id = p_business),
      'searches_24h', (select count(*) from public.jd_agent_web_searches ws
                        where ws.business_id = p_business and ws.status <> 'failed' and ws.created_at > clock_timestamp() - interval '24 hours'),
      'emails_sent_30d', coalesce((select sum(ob.recipient_count) from public.jd_outreach_batches ob
                        where ob.business_id = p_business and ob.status = 'sent' and ob.created_at > clock_timestamp() - interval '30 days'), 0)),
    'plan', public.jd_cloud_plan_view(p_business),
    'plans', public.jd_cloud_plan_catalogue(),
    'quote', (select public.jd_cloud_quote_receipt(q.id, p_actor) from public.jd_cloud_plan_quotes q
               where q.business_id = p_business and q.status = 'awaiting_approval' and q.expires_at > clock_timestamp()
               order by q.created_at desc limit 1)
  ) into result;
  return result;
end $$;

create or replace function public.jd_cloud_table_save(
  p_actor uuid, p_business uuid, p_table uuid, p_name text, p_description text, p_columns jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare tenant uuid; existing public.jd_cloud_tables%rowtype; cols jsonb; nm text; descr text; saved public.jd_cloud_tables%rowtype; lim jsonb; used integer;
begin
  tenant := public.jd_cloud_access(p_actor, p_business);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text, 4242));
  nm := btrim(coalesce(p_name, ''));
  descr := btrim(coalesce(p_description, ''));
  if length(descr) > 300 then raise exception 'Descriptions are 300 characters at most' using errcode = '22023'; end if;
  if p_table is null then
    if length(nm) not between 1 and 60 then raise exception 'Table names are 1 to 60 characters' using errcode = '22023'; end if;
    lim := public.jd_cloud_limits(p_business);
    select count(*) into used from public.jd_cloud_tables ct where ct.business_id = p_business;
    if used >= (lim->>'table_limit')::integer then
      raise exception 'This business has % tables, the most its % plan holds. A bigger JD Cloud plan has room for more.', used, lim->>'name' using errcode = '54000';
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
  skipped jsonb := '[]'::jsonb; src text; sref text; is_contacts boolean; lim jsonb; row_cap integer;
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
  lim := public.jd_cloud_limits(p_business);
  row_cap := (lim->>'row_limit')::integer;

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
        if business_rows >= row_cap then
          raise exception 'This business has % rows, the most its % plan holds. A bigger JD Cloud plan has room for more.', to_char(business_rows, 'FM999,999,990'), lim->>'name' using errcode = '54000';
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
  business_rows integer; contact jsonb; row_cap integer;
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
    row_cap := (public.jd_cloud_limits(b.business_id)->>'row_limit')::integer;
    for item in select value from jsonb_array_elements(b.recipients) loop
      addr := item->>'email';
      update public.jd_cloud_rows
         set data = data || jsonb_build_object('last_contacted', today)
                         || case when coalesce(data->>'status', 'new') = 'new' then '{"status":"contacted"}'::jsonb else '{}'::jsonb end,
             updated_at = clock_timestamp()
       where table_id = contacts and dedupe_key = 'e:' || addr;
      if found then
        touched := touched + 1;
      elsif b.save_contacts and business_rows < row_cap then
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
    'public.jd_cloud_plan_catalogue()',
    'public.jd_cloud_plan_entry(text)',
    'public.jd_cloud_limits(uuid)',
    'public.jd_cloud_plan_view(uuid)',
    'public.jd_cloud_quote_receipt(uuid,uuid)',
    'public.jd_cloud_plan_quote(uuid,uuid,text,uuid,text)',
    'public.jd_cloud_plan_decide(uuid,uuid,text)',
    'public.jd_cloud_plan_cancel(uuid,uuid)',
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

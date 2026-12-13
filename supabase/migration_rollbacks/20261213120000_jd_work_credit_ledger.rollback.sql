-- Rollback for 20261213120000_jd_work_credit_ledger.sql.
-- Restores the previous Builder catalogue amounts. Does not rewrite
-- historical payment rows. Specialist approve/settle hooks live in
-- 20261213121000; roll that back first.
--
-- Refuses to drop work-credit rows that already granted credits.

do $guard$
begin
  if exists (select 1 from public.jd_work_credit_allowances)
     or exists (select 1 from public.jd_work_credit_topups)
     or exists (select 1 from public.jd_work_credit_reservations) then
    raise exception 'Work-credit rows exist; export or clear them before rolling back'
      using errcode = '55000';
  end if;
end;
$guard$;

create or replace function public.jd_builder_plan_amount(p_plan_key text)
returns bigint language sql immutable set search_path = '' as $plans$
  select case p_plan_key
    when 'builder_1m'  then 2990000::bigint
    when 'builder_2m'  then 5490000::bigint
    when 'builder_3m'  then 7990000::bigint
    when 'builder_12m' then 28990000::bigint
  end;
$plans$;

alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_builder_plan_amount_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_builder_plan_amount_check
  check (
    plan_key is null
    or amount_minor = case plan_key
         when 'builder_1m'  then 2990000::bigint
         when 'builder_2m'  then 5490000::bigint
         when 'builder_3m'  then 7990000::bigint
         when 'builder_12m' then 28990000::bigint
       end
  );

drop function if exists public.jd_work_credit_finalize_topup(uuid, text, bigint, text, timestamptz, text, uuid, uuid);
drop function if exists public.jd_work_credit_grant_topup(uuid, uuid);
drop function if exists public.jd_work_credit_grant_plan(uuid, uuid);
drop function if exists public.jd_work_credit_settle_proposal(uuid);
drop function if exists public.jd_work_credit_hold_proposal(uuid);
drop function if exists public.jd_work_credit_settle(uuid, uuid, boolean);
drop function if exists public.jd_work_credit_reserve(uuid, uuid, integer);
drop function if exists public.jd_work_credit_state(uuid);
drop function if exists public.jd_work_credit_included_per_month();
drop function if exists public.jd_work_credit_charging_enabled();
drop function if exists public.jd_work_credit_pack_amount(text);
drop function if exists public.jd_work_credit_pack_credits(text);
drop function if exists public.jd_builder_plan_amount_is_approved(text, bigint);

drop table if exists public.jd_work_credit_topups;
drop table if exists public.jd_work_credit_reservations;
drop table if exists public.jd_work_credit_allowances;
drop table if exists public.jd_work_credit_accounts;
drop table if exists public.jd_work_credit_policy;

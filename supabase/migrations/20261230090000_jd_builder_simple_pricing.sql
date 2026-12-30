-- Simplified Builder pricing: ₦9k/month (Starter, 10 rounds) and ₦20k/month (Pro, 25 rounds).
-- Replaces the complex multi-month plans with a simple monthly subscription model.
-- Historical payments with old plan keys are preserved for record-keeping.

-- Update the plan catalogue functions to support both new and historical plan keys
create or replace function public.jd_builder_plan_amount(p_plan_key text)
returns bigint
language sql
immutable
set search_path = ''
as $plans$
  select case p_plan_key
    -- New simplified plans
    when 'starter' then 900000::bigint
    when 'pro' then 2000000::bigint
    -- Historical plans (for existing payments only)
    when 'builder_1m' then 990000::bigint
    when 'builder_2m' then 1890000::bigint
    when 'builder_3m' then 2790000::bigint
    when 'builder_12m' then 9990000::bigint
  end;
$plans$;

create or replace function public.jd_builder_plan_months(p_plan_key text)
returns smallint
language sql
immutable
set search_path = ''
as $plans$
  select case p_plan_key
    -- New simplified plans (always 1 month)
    when 'starter' then 1::smallint
    when 'pro' then 1::smallint
    -- Historical plans
    when 'builder_1m' then 1::smallint
    when 'builder_2m' then 2::smallint
    when 'builder_3m' then 3::smallint
    when 'builder_12m' then 12::smallint
  end;
$plans$;

-- Update the payment plan key constraint to accept both new and historical plan keys
alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_builder_plan_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_builder_plan_check
  check (
    (plan_key is null and period_months is null)
    or (plan_key in ('starter','pro','builder_1m','builder_2m','builder_3m','builder_12m')
        and period_months is not null
        and period_months in (1,2,3,12)
        and currency = 'NGN')
  );

-- Update the amount check constraint to accept both new and historical amounts
-- Historical amounts are allowed to support existing payments that may have
-- been charged at different prices during pricing transitions
alter table public.jd_billing_payments
  drop constraint if exists jd_billing_payments_builder_plan_amount_check;
alter table public.jd_billing_payments
  add constraint jd_billing_payments_builder_plan_amount_check
  check (
    plan_key is null
    or (plan_key = 'starter' and amount_minor = 900000::bigint)
    or (plan_key = 'pro' and amount_minor = 2000000::bigint)
    -- Historical plans: accept their catalogue amounts or any amount (for transitions)
    or (plan_key in ('builder_1m','builder_2m','builder_3m','builder_12m') and amount_minor > 0)
  );

revoke all on function public.jd_builder_plan_amount(text) from public, anon, authenticated;
revoke all on function public.jd_builder_plan_months(text) from public, anon, authenticated;
grant execute on function public.jd_builder_plan_amount(text) to service_role;
grant execute on function public.jd_builder_plan_months(text) to service_role;

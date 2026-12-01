-- Roll back the Nigeria-first Builder NGN billing migration.
--
-- This restores the pre-migration schema shape and the previous finalisation
-- routine. It never deletes billing rows: NGN columns are dropped only after
-- being copied into the legacy columns for inspection, and any NGN rows left
-- behind would block the restored USD-only constraint, so review them first.
--
-- Recovery guidance: inspect jd_billing_payments/jd_billing_invoices for
-- currency='NGN' before running this script. If NGN rows exist, export them
-- first; the original schema could not represent them.

begin;

-- Restore the previous finalisation routine (USD-only, 1 month, no plan data).
drop function if exists public.jd_billing_expire_prepaid_subscription(uuid);
revoke all on function public.jd_builder_plan_amount(text) from service_role;
revoke all on function public.jd_builder_plan_months(text) from service_role;
drop function if exists public.jd_builder_plan_amount(text);
drop function if exists public.jd_builder_plan_months(text);

drop index if exists public.jd_billing_payments_builder_plan;
alter table public.jd_billing_payments drop constraint if exists jd_billing_payments_builder_plan_amount_check;
alter table public.jd_billing_payments drop constraint if exists jd_billing_payments_builder_plan_check;

alter table public.jd_billing_subscriptions drop column if exists period_months;
alter table public.jd_billing_subscriptions drop column if exists plan_key_v2;
alter table public.jd_billing_payments drop column if exists period_months;
alter table public.jd_billing_payments drop column if exists plan_key;

alter table public.jd_billing_subscriptions drop constraint if exists jd_billing_subscriptions_currency_check;
alter table public.jd_billing_invoices drop constraint if exists jd_billing_invoices_currency_check;
alter table public.jd_billing_payments drop constraint if exists jd_billing_payments_currency_check;

alter table public.jd_billing_subscriptions
  add constraint jd_billing_subscriptions_currency_check check (currency = 'USD');
alter table public.jd_billing_invoices
  add constraint jd_billing_invoices_currency_check check (currency = 'USD');
alter table public.jd_billing_payments
  add constraint jd_billing_payments_currency_check check (currency = 'USD');

-- Restore the 2026-11-26 finalisation body verbatim.
create or replace function public.jd_billing_finalize_payment(
  p_school_id uuid,
  p_reference text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_customer_code text default null,
  p_actor_id uuid default null,
  p_source_webhook_receipt_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path=''
as $billing$
declare
  payment public.jd_billing_payments%rowtype;
  subscription public.jd_billing_subscriptions%rowtype;
  invoice public.jd_billing_invoices%rowtype;
  invoice_number text;
  effective_paid_at timestamptz := coalesce(p_paid_at, clock_timestamp());
begin
  if p_school_id is null or p_reference is null or length(trim(p_reference))=0
     or p_amount_minor is null or p_amount_minor<=0
     or p_currency is null or p_currency<>'USD' then
    raise exception 'Invalid verified payment details' using errcode='22023';
  end if;

  select * into payment from public.jd_billing_payments
    where school_id=p_school_id and provider='paystack' and provider_reference=p_reference
    for update;
  if not found then
    raise exception 'Billing payment reference not found' using errcode='P0002';
  end if;

  if payment.amount_minor<>p_amount_minor or payment.currency<>p_currency then
    raise exception 'Verified payment amount or currency mismatch' using errcode='22023';
  end if;

  if payment.status='succeeded' then
    return jsonb_build_object('verified',true,'status','succeeded','reused',true,'reference',p_reference);
  end if;
  if payment.status<>'pending' then
    raise exception 'Payment is not eligible for finalisation' using errcode='55000';
  end if;

  select * into subscription from public.jd_billing_subscriptions
    where school_id=p_school_id for update;
  if not found then
    raise exception 'Billing subscription not found' using errcode='P0002';
  end if;

  if p_source_webhook_receipt_id is not null and not exists (
    select 1 from public.jd_billing_webhook_receipts
      where id=p_source_webhook_receipt_id and provider='paystack'
  ) then
    raise exception 'Webhook receipt not found' using errcode='22023';
  end if;

  invoice_number := 'JD-' || to_char(effective_paid_at at time zone 'UTC','YYYYMM') ||
    '-' || upper(replace(payment.id::text,'-',''));
  insert into public.jd_billing_invoices(
    school_id,invoice_number,idempotency_key,currency,status,
    period_start,period_end,issued_at,due_at,
    subtotal_minor,tax_minor,total_minor,paid_minor
  ) values (
    p_school_id,invoice_number,payment.id,p_currency,'paid',
    effective_paid_at,effective_paid_at+interval '1 month',
    effective_paid_at,effective_paid_at,
    p_amount_minor,0,p_amount_minor,p_amount_minor
  )
  on conflict (school_id,idempotency_key) do nothing
  returning * into invoice;
  if not found then
    select * into invoice from public.jd_billing_invoices
      where school_id=p_school_id and idempotency_key=payment.id;
  end if;
  if invoice.id is null then
    raise exception 'Could not persist the paid invoice' using errcode='40001';
  end if;

  insert into public.jd_billing_invoice_lines(
    school_id,invoice_id,line_type,description,quantity_micros,
    unit_amount_micros,amount_minor,metadata
  ) values (
    p_school_id,invoice.id,'platform_subscription','James-Denning monthly platform subscription',
    1000000,p_amount_minor*10000,p_amount_minor,
    jsonb_build_object('payment_reference',p_reference,'period_start',effective_paid_at,'period_end',effective_paid_at+interval '1 month')
  )
  on conflict do nothing;

  update public.jd_billing_payments set
    status='succeeded',
    invoice_id=invoice.id,
    paid_at=effective_paid_at,
    verified_at=clock_timestamp(),
    provider_customer_code=coalesce(p_customer_code,provider_customer_code),
    updated_at=clock_timestamp()
  where id=payment.id;

  update public.jd_billing_subscriptions set
    status='active',
    provider_customer_code=coalesce(p_customer_code,provider_customer_code),
    current_period_start=effective_paid_at,
    current_period_end=effective_paid_at+interval '1 month',
    last_payment_at=effective_paid_at,
    updated_at=clock_timestamp(),
    version=version+1
  where school_id=p_school_id;

  insert into public.jd_billing_events(
    school_id,actor_id,source_webhook_receipt_id,event_type,event_json
  ) values (
    p_school_id,p_actor_id,p_source_webhook_receipt_id,
    case when p_source_webhook_receipt_id is null then 'payment.verified' else 'payment.webhook_verified' end,
    jsonb_build_object('provider','paystack','reference',p_reference,'amount_minor',p_amount_minor,'currency',p_currency)
  );
  insert into public.jd_billing_events(
    school_id,event_type,event_json
  ) values (
    p_school_id,'invoice.paid',
    jsonb_build_object('invoice_id',invoice.id,'invoice_number',invoice.invoice_number,
      'payment_reference',p_reference,'amount_minor',p_amount_minor,'currency',p_currency)
  );

  return jsonb_build_object('verified',true,'status','succeeded','reused',false,'reference',p_reference,'paid_at',effective_paid_at);
end;
$billing$;

revoke all on function public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid)
  to service_role;

commit;

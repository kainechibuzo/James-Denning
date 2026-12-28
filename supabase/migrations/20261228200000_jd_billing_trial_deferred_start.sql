-- A Builder plan bought during a free trial starts when the trial ends, so
-- the customer never pays for trial time already gifted and paid monthly work-credit
-- allowances never overlap the trial allowance.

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
  catalogue_months smallint;
  work_credits jsonb;
  effective_paid_at timestamptz := coalesce(p_paid_at, clock_timestamp());
  period_start timestamptz;
  period_end timestamptz;
  is_builder boolean := false;
  line_description text;
begin
  if p_school_id is null or p_reference is null or length(trim(p_reference))=0
     or p_amount_minor is null or p_amount_minor<=0
     or p_currency is null or p_currency not in ('NGN','USD') then
    raise exception 'Invalid verified payment details' using errcode='22023';
  end if;

  select * into payment from public.jd_billing_payments
    where school_id=p_school_id and provider='paystack' and provider_reference=p_reference
    for update;
  if not found then
    raise exception 'Billing payment reference not found' using errcode='P0002';
  end if;
  if payment.purpose = 'specialist_credit' then
    raise exception 'Specialist credit top-ups are finalised separately' using errcode='22023';
  end if;
  if payment.purpose = 'work_credit' then
    raise exception 'Work-credit top-ups are finalised separately' using errcode='22023';
  end if;

  if payment.amount_minor<>p_amount_minor or payment.currency<>p_currency then
    raise exception 'Verified payment amount or currency mismatch' using errcode='22023';
  end if;

  if payment.status='succeeded' then
    select * into subscription from public.jd_billing_subscriptions
      where school_id=p_school_id;
    return jsonb_build_object(
      'verified',true,'status','succeeded','reused',true,'reference',p_reference,
      'plan_key',payment.plan_key,'period_months',payment.period_months,
      'current_period_end',subscription.current_period_end,
      'invoice_id',payment.invoice_id
    );
  end if;
  if payment.status<>'pending' then
    raise exception 'Payment is not eligible for finalisation' using errcode='55000';
  end if;

  if payment.plan_key is not null then
    is_builder := true;
    catalogue_months := public.jd_builder_plan_months(payment.plan_key);
    if catalogue_months is null then
      raise exception 'Payment references an unknown Builder plan' using errcode='22023';
    end if;
    if payment.currency<>'NGN' or not public.jd_builder_plan_amount_is_approved(payment.plan_key, payment.amount_minor)
       or catalogue_months<>coalesce(payment.period_months, catalogue_months) then
      raise exception 'Builder payment does not match an approved plan price' using errcode='22023';
    end if;
    if p_amount_minor<>payment.amount_minor or p_currency<>'NGN' then
      raise exception 'Verified Builder payment does not match the payment record' using errcode='22023';
    end if;
  elsif payment.period_months is not null then
    raise exception 'Payment duration without a plan identifier' using errcode='22023';
  end if;

  select * into subscription from public.jd_billing_subscriptions
    where school_id=p_school_id for update;
  if not found then
    insert into public.jd_billing_subscriptions(school_id,provider,status,currency,amount_minor)
    values (p_school_id,'paystack','checkout_required','NGN',p_amount_minor)
    on conflict (school_id) do nothing;
    select * into subscription from public.jd_billing_subscriptions
      where school_id=p_school_id for update;
    if not found then
      raise exception 'Billing subscription not found' using errcode='P0002';
    end if;
  end if;

  if p_source_webhook_receipt_id is not null and not exists (
    select 1 from public.jd_billing_webhook_receipts
      where id=p_source_webhook_receipt_id and provider='paystack'
  ) then
    raise exception 'Webhook receipt not found' using errcode='22023';
  end if;

  if is_builder then
    if subscription.status = 'trialing'
       and subscription.trial_ends_at is not null
       and subscription.trial_ends_at > effective_paid_at then
      period_start := subscription.trial_ends_at;
    elsif subscription.status in ('active','past_due')
       and subscription.current_period_end is not null
       and subscription.current_period_end > effective_paid_at then
      period_start := subscription.current_period_end;
    else
      period_start := effective_paid_at;
    end if;
    period_end := period_start + make_interval(months => catalogue_months);
    line_description := 'James-Denning Builder plan ' || payment.plan_key ||
      ' (' || catalogue_months::text || ' month' || case when catalogue_months=1 then '' else 's' end || ', prepaid)';
  else
    period_start := effective_paid_at;
    period_end := effective_paid_at + interval '1 month';
    line_description := 'James-Denning monthly platform subscription';
  end if;

  invoice_number := 'JD-' || to_char(effective_paid_at at time zone 'UTC','YYYYMM') ||
    '-' || upper(replace(payment.id::text,'-',''));
  insert into public.jd_billing_invoices(
    school_id,invoice_number,idempotency_key,currency,status,
    period_start,period_end,issued_at,due_at,
    subtotal_minor,tax_minor,total_minor,paid_minor
  ) values (
    p_school_id,invoice_number,payment.id,payment.currency,'paid',
    period_start,period_end,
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
    p_school_id,invoice.id,'platform_subscription',line_description,
    1000000,p_amount_minor*10000,p_amount_minor,
    jsonb_build_object(
      'payment_reference',p_reference,
      'plan_key',payment.plan_key,
      'period_months',payment.period_months,
      'billing_mode',case when is_builder then 'one_time' else 'recurring' end,
      'period_start',period_start,
      'period_end',period_end,
      'included_work_credits_per_month', case when is_builder then public.jd_work_credit_included_per_month() else null end
    )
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
    current_period_start=period_start,
    current_period_end=period_end,
    last_payment_at=effective_paid_at,
    cancel_at_period_end=case when is_builder then false else cancel_at_period_end end,
    next_payment_at=case when is_builder then null else next_payment_at end,
    plan_key_v2=coalesce(case when is_builder then payment.plan_key end, plan_key_v2),
    period_months=coalesce(case when is_builder then payment.period_months end, period_months),
    currency=case when is_builder then payment.currency else currency end,
    amount_minor=case when is_builder then payment.amount_minor else amount_minor end,
    plan_key=case when is_builder then payment.plan_key else plan_key end,
    updated_at=clock_timestamp(),
    version=version+1
  where school_id=p_school_id;

  insert into public.jd_billing_events(
    school_id,actor_id,source_webhook_receipt_id,event_type,event_json
  ) values (
    p_school_id,p_actor_id,p_source_webhook_receipt_id,
    case when p_source_webhook_receipt_id is null then 'payment.verified' else 'payment.webhook_verified' end,
    jsonb_build_object('provider','paystack','reference',p_reference,
      'amount_minor',p_amount_minor,'currency',p_currency,
      'plan_key',payment.plan_key,'period_months',payment.period_months,
      'billing_mode',case when is_builder then 'one_time' else 'recurring' end)
  );
  insert into public.jd_billing_events(
    school_id,event_type,event_json
  ) values (
    p_school_id,'invoice.paid',
    jsonb_build_object('invoice_id',invoice.id,'invoice_number',invoice.invoice_number,
      'payment_reference',p_reference,'amount_minor',p_amount_minor,'currency',p_currency,
      'plan_key',payment.plan_key,'period_months',payment.period_months)
  );
  if is_builder then
    insert into public.jd_billing_events(
      school_id,event_type,event_json
    ) values (
      p_school_id,'subscription.period_granted',
      jsonb_build_object('plan_key',payment.plan_key,'period_months',catalogue_months,
        'period_start',period_start,'period_end',period_end,
        'previous_period_end',subscription.current_period_end,
        'extended',subscription.current_period_end is not null and period_start>effective_paid_at,
        'payment_reference',p_reference,'auto_renews',false)
    );
    work_credits := public.jd_work_credit_grant_plan(p_school_id, payment.id);
  end if;

  return jsonb_build_object(
    'verified',true,'status','succeeded','reused',false,'reference',p_reference,
    'paid_at',effective_paid_at,
    'plan_key',payment.plan_key,'period_months',payment.period_months,
    'period_start',period_start,'period_end',period_end,
    'invoice_id',invoice.id,'invoice_number',invoice.invoice_number,
    'currency',payment.currency,'amount_minor',p_amount_minor,
    'work_credits',work_credits
  );
end;
$billing$;

revoke all on function public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.jd_billing_finalize_payment(uuid,text,bigint,text,timestamptz,text,uuid,uuid) to service_role;

drop trigger if exists jd_billing_subscription_trial_credits on public.jd_billing_subscriptions;
drop function if exists public.jd_billing_grant_trial_work_credits();
drop function if exists public.jd_work_credit_grant_trial(uuid);

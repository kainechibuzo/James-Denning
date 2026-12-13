-- Rollback for 20261213141000_jd_work_credit_hire_pacing.sql.
-- Drops rate_limited as a waiting reason. Re-apply 20261212210000's
-- jd_specialist_hire_dispatch to restore the previous exception handler.

alter table public.jd_specialist_hires drop constraint if exists jd_specialist_hires_waiting_reason_check;
alter table public.jd_specialist_hires add constraint jd_specialist_hires_waiting_reason_check check (
  waiting_reason is null or waiting_reason in
    ('daily_cap_reached','capacity_busy','previous_round_running','retry_after_error','standby','credit_low','credit_approval_required'));

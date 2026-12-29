-- Add cancellation_requested status to execution jobs and runs.
-- This provides an intermediate state between running and cancelled so the UI
-- can show "cancelling..." while the worker processes the request.
alter table public.jd_execution_jobs
  drop constraint jd_execution_jobs_status_check;

alter table public.jd_execution_jobs
  add constraint jd_execution_jobs_status_check
  check (status in ('queued','running','retry_wait','cancellation_requested','completed','partially_completed','failed','cancelled'));

alter table public.jd_automation_runs
  drop constraint jd_automation_runs_status_check;

alter table public.jd_automation_runs
  add constraint jd_automation_runs_status_check
  check (status in ('queued','planning','awaiting_approval','running','cancellation_requested','completed','partially_completed','failed','cancelled'));

-- Index for finding cancellation_requested jobs quickly
create index if not exists jd_execution_jobs_cancellation_idx
  on public.jd_execution_jobs (school_id, status, created_at desc)
  where status = 'cancellation_requested';

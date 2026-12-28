-- Restore the database to the state before the trial-cancellation RPC existed.
-- The trial-deferred finalisation (20261228200000) is a separate migration and
-- is not touched by this rollback.

drop function if exists public.jd_billing_cancel_trial(uuid, uuid);

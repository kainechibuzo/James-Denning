begin;

-- This is a trigger-only SECURITY DEFINER function. Its trigger must keep
-- working, but it must not be directly executable through the exposed API.
-- Preserve the existing service_role grant for controlled server operations.
revoke all on function public.jd_workforce_apply_team_usage_budget()
  from public, anon, authenticated;

commit;

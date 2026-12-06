-- Self-healing dispatch heartbeat, credential path.
--
-- The original tick (20261125120000) is a documented no-op until an operator
-- inserts the bundle worker secret into Supabase Vault by hand. On projects
-- where that step never happened, every tick skipped, the scheduler was never
-- woken, and orphaned retry_wait execution jobs sat forever — durable runs
-- stalled at "waiting for a confirmed execution event" with no server error.
--
-- This migration gives the tick its own credential so the heartbeat works
-- without exposing or retyping the bundle worker secret:
--   1. the tick prefers vault secret 'jd_tick_secret' (operator-inserted,
--      never committed) and falls back to 'jd_worker_secret';
--   2. a security-definer RPC lets the service role read the tick credential
--      so jd-task-scheduler can accept it as a second authorised caller.
-- Insert the credential with:
--   select vault.create_secret('<random 64 hex>', 'jd_tick_secret');

create or replace function public.jd_dispatch_tick()
returns jsonb language plpgsql security definer set search_path='' as $tick$
declare
  v_secret text;
  v_url text;
begin
  select decrypted_secret into v_secret
    from vault.decrypted_secrets
   where name in ('jd_tick_secret','jd_worker_secret')
     and decrypted_secret is not null and length(btrim(decrypted_secret))>=32
   order by (name='jd_tick_secret') desc
   limit 1;
  v_url := coalesce(
    (select decrypted_secret from vault.decrypted_secrets where name='jd_project_url' limit 1),
    'https://thklwiybjuhrjqrrxyid.supabase.co'
  );
  if v_secret is null then
    return jsonb_build_object('tick','skipped','reason','no dispatch credential in vault (jd_tick_secret or jd_worker_secret)');
  end if;
  perform net.http_post(
    url => btrim(v_url)||'/functions/v1/jd-task-scheduler',
    headers => jsonb_build_object('Content-Type','application/json','x-jd-worker-secret',btrim(v_secret)),
    body => '{}'::jsonb
  );
  return jsonb_build_object('tick','dispatched');
end;
$tick$;

revoke all on function public.jd_dispatch_tick() from public,anon,authenticated;
grant execute on function public.jd_dispatch_tick() to service_role;

-- Service-role-only read of the tick credential so the scheduler can verify
-- the heartbeat caller without embedding the bundle worker secret in vault.
create or replace function public.jd_dispatch_tick_token()
returns text language plpgsql security definer set search_path='' as $token$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
    from vault.decrypted_secrets
   where name='jd_tick_secret' and decrypted_secret is not null
   limit 1;
  return v_secret;
end;
$token$;

revoke all on function public.jd_dispatch_tick_token() from public,anon,authenticated;
grant execute on function public.jd_dispatch_tick_token() to service_role;

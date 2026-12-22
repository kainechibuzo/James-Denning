-- Roll back JD-236 capability registry persistence (2026-12-22 migration).
--
-- Refuses to run while override or event rows exist: those rows are the
-- audit trail for workspace capability decisions. Export them first if a
-- genuine rollback is required, then re-run this script.

begin;

do $$
begin
  if exists (select 1 from public.jd_tenant_capabilities)
     or exists (select 1 from public.jd_capability_events) then
    raise exception 'JD-236 rollback refused: jd_tenant_capabilities/jd_capability_events still contain records. Export them first.' using errcode = '55000';
  end if;
end $$;

drop table if exists public.jd_capability_events;
drop table if exists public.jd_tenant_capabilities;

commit;

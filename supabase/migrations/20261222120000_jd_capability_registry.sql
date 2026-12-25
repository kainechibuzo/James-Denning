-- JD-236 (2026-12-22): tenant capability overrides + audit events for the
-- unified capability registry (JAMES-DENNING 2.0 Phase 1/2).
--
-- The registry itself lives in code (jd-capability-registry.mjs) and is
-- resolved from real configuration/evidence on every read. This migration
-- only persists what a workspace administrator deliberately records:
-- an override (for example disabling a capability) and the event trail.
-- Overrides can restrict a capability; they can never make a missing
-- configuration "available" (enforced again in the resolver).
--
-- Access model matches the JD business platform tables: RLS enabled, no
-- direct anon/authenticated access, server-side service_role only. The
-- browser reaches these rows exclusively through the authenticated
-- jd-automation Edge Function, which re-checks the actor's workspace role.

create table if not exists public.jd_tenant_capabilities (
  school_id uuid not null references public.schools(id) on delete cascade,
  capability_id text not null check (capability_id ~ '^[a-z][a-z0-9_]{1,63}$'),
  status text not null check (status in ('available','unverified','unavailable','disabled')),
  reason text not null default '' check (char_length(reason) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (school_id, capability_id)
);

create table if not exists public.jd_capability_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  capability_id text not null check (capability_id ~ '^[a-z][a-z0-9_]{1,63}$'),
  event_type text not null check (event_type in ('override_set','override_cleared')),
  actor_id uuid references auth.users(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists jd_capability_events_school_created_idx
  on public.jd_capability_events(school_id, created_at desc);

alter table public.jd_tenant_capabilities enable row level security;
alter table public.jd_capability_events enable row level security;

revoke all on public.jd_tenant_capabilities from public, anon, authenticated, service_role;
revoke all on public.jd_capability_events from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.jd_tenant_capabilities to service_role;
grant select, insert, update, delete on public.jd_capability_events to service_role;

comment on table public.jd_tenant_capabilities is
  'JD-236: per-workspace capability registry overrides. Service-role only; written via jd-automation capability.override.set after owner/admin role check.';
comment on table public.jd_capability_events is
  'JD-236: append-only audit trail for capability override changes. Service-role only.';

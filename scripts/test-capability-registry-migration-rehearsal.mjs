// JD-236 migration rehearsal on disposable Postgres (PGlite).
//
// Why: production branching requires the Pro plan (402 entitlement_required
// when attempted 2026-12-22), so these migrations cannot be rehearsed on a
// Supabase dev branch yet. This harness reconstructs only the objects the
// two JD-236 migrations touch — roles, schools/profiles/auth.users, and a
// faithful stub of jd_save_agent_definition (tenant-locked, idempotent by
// request id, writes current_version rows like the real RPC) — then applies
// the real migration files verbatim and asserts schema, RLS/grants, seed
// scope (owner/admin workspaces only), seed idempotency, and rollback guard.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = (path) => readFileSync(path, "utf8");
const REGISTRY_MIGRATION = "supabase/migrations/20261222120000_jd_capability_registry.sql";
const SEED_MIGRATION = "supabase/migrations/20261222121000_jd_seed_specialist_registry.sql";
const ROLLBACK = "supabase/rollback/20261222120000_jd_capability_registry.rollback.sql";

const SCHOOL_A = "11111111-1111-1111-1111-111111111111"; // owner + admin profiles
const SCHOOL_B = "22222222-2222-2222-2222-222222222222"; // manager only -> skipped by seed
const SCHOOL_C = "33333333-3333-3333-3333-333333333333"; // admin only
const OWNER_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ADMIN_A = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const MANAGER_B = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const ADMIN_C = "dddddddd-dddd-dddd-dddd-dddddddddddd";

const SHAPE = `
  create role anon;
  create role authenticated;
  create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table public.schools(id uuid primary key);
  create table public.profiles(id uuid primary key, school_id uuid not null references public.schools(id), role text not null);

  -- Minimal agent-registry shape the seed reads/writes through the RPC stub.
  create table public.jd_agent_definitions(id uuid primary key, school_id uuid not null, current_version integer not null default 1);
  create table public.jd_agent_definition_versions(agent_id uuid not null, version integer not null, content jsonb not null, primary key (agent_id, version));
  create table public.jd_agent_registry_requests(request_id uuid primary key, agent_id uuid not null);

  -- Faithful stub of the real jd_save_agent_definition(uuid,uuid,uuid,integer,jsonb):
  -- resolves tenant from the actor profile, idempotent by request id, inserts
  -- a new definition at version 1 with the supplied content.
  create function public.jd_save_agent_definition(p_actor uuid, p_request uuid, p_agent uuid, p_expected integer, p_content jsonb)
  returns uuid language plpgsql as $fn$
  declare v_school uuid; v_existing uuid; v_agent uuid;
  begin
    select agent_id into v_existing from public.jd_agent_registry_requests where request_id = p_request;
    if v_existing is not null then return v_existing; end if;
    select school_id into v_school from public.profiles where id = p_actor;
    if v_school is null then raise exception 'actor has no workspace' using errcode='42501'; end if;
    v_agent := coalesce(p_agent, gen_random_uuid());
    insert into public.jd_agent_definitions(id, school_id, current_version) values (v_agent, v_school, 1)
      on conflict (id) do nothing;
    insert into public.jd_agent_definition_versions(agent_id, version, content) values (v_agent, 1, p_content)
      on conflict (agent_id, version) do nothing;
    insert into public.jd_agent_registry_requests(request_id, agent_id) values (p_request, v_agent);
    return v_agent;
  end; $fn$;

  insert into auth.users(id) values ('${OWNER_A}'),('${ADMIN_A}'),('${MANAGER_B}'),('${ADMIN_C}');
  insert into public.schools(id) values ('${SCHOOL_A}'),('${SCHOOL_B}'),('${SCHOOL_C}');
  insert into public.profiles(id, school_id, role) values
    ('${OWNER_A}','${SCHOOL_A}','owner'),
    ('${ADMIN_A}','${SCHOOL_A}','admin'),
    ('${MANAGER_B}','${SCHOOL_B}','manager'),
    ('${ADMIN_C}','${SCHOOL_C}','admin');
`;

let db;
before(async () => {
  db = new PGlite();
  await db.exec(SHAPE);
});
after(async () => { await db?.close(); });

test("registry migration creates both tables with RLS and service-role-only grants", async () => {
  await db.exec(read(REGISTRY_MIGRATION));
  const tables = await db.query(
    `select tablename, rowsecurity from pg_tables
      where schemaname='public' and tablename in ('jd_tenant_capabilities','jd_capability_events') order by tablename`);
  assert.equal(tables.rows.length, 2);
  for (const row of tables.rows) assert.equal(row.rowsecurity, true, `${row.tablename} must have RLS enabled`);

  const grants = await db.query(
    `select grantee, table_name, string_agg(privilege_type, ',' order by privilege_type) as privs
       from information_schema.role_table_grants
      where table_schema='public' and table_name in ('jd_tenant_capabilities','jd_capability_events')
      group by grantee, table_name order by grantee, table_name`);
  // The table owner (postgres in this harness) always holds grants; every
  // other grantee besides service_role — especially anon/authenticated —
  // must hold none.
  for (const g of grants.rows) {
    if (g.grantee === "postgres") continue;
    assert.equal(g.grantee, "service_role", `unexpected grantee ${g.grantee} on ${g.table_name} (${g.privs})`);
    for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
      assert.ok(g.privs.split(",").includes(priv), `service_role needs ${priv} on ${g.table_name}`);
    }
  }
  const serviceGrants = grants.rows.filter((g) => g.grantee === "service_role");
  assert.equal(serviceGrants.length, 2, "service_role granted on both tables");
});

test("override/event CHECK constraints reject invalid rows", async () => {
  const bad = [
    `insert into public.jd_tenant_capabilities(school_id, capability_id, status) values ('${SCHOOL_A}','openrouter_model_api','live')`,
    `insert into public.jd_tenant_capabilities(school_id, capability_id, status) values ('${SCHOOL_A}','Bad Capability','disabled')`,
    `insert into public.jd_tenant_capabilities(school_id, capability_id, status, reason) values ('${SCHOOL_A}','openrouter_model_api','disabled', repeat('x',501))`,
    `insert into public.jd_capability_events(school_id, capability_id, event_type) values ('${SCHOOL_A}','openrouter_model_api','something_else')`,
    `insert into public.jd_tenant_capabilities(school_id, capability_id, status) values ('99999999-9999-9999-9999-999999999999','openrouter_model_api','disabled')`,
  ];
  for (const sql of bad) {
    await assert.rejects(db.query(sql), /check constraint|violates foreign key|duplicate|Key \(/i, sql.slice(0, 80));
  }
  await db.query(
    `insert into public.jd_tenant_capabilities(school_id, capability_id, status, reason, updated_by)
     values ('${SCHOOL_A}','openrouter_model_api','disabled','paused for maintenance','${ADMIN_A}')`);
  await db.query(
    `insert into public.jd_capability_events(school_id, capability_id, event_type, actor_id, detail)
     values ('${SCHOOL_A}','openrouter_model_api','override_set','${ADMIN_A}','{"to":"disabled"}'::jsonb)`);
});

test("rollback refuses while override/event records exist", async () => {
  await assert.rejects(db.exec(read(ROLLBACK)), /rollback refused/i);
  // The rollback script opens its own BEGIN; clear the aborted transaction
  // so later tests start from a clean connection state.
  await db.exec("rollback").catch(() => {});
});

test("seed registers 16 draft templates for owner/admin workspaces only, and is idempotent", async () => {
  await db.exec(read(SEED_MIGRATION));
  const counts = await db.query(
    `select d.school_id, count(*)::integer as definitions, count(distinct v.content->>'templateId')::integer as templates
       from public.jd_agent_definitions d
       join public.jd_agent_definition_versions v on v.agent_id=d.id and v.version=d.current_version
      group by d.school_id order by d.school_id`);
  assert.deepEqual(
    counts.rows.map((r) => [r.school_id, r.definitions, r.templates]),
    [[SCHOOL_A, 16, 16], [SCHOOL_C, 16, 16]],
    "owner/admin workspaces get all 16 templates; manager-only workspace gets none");
  assert.ok(!counts.rows.some((r) => r.school_id === SCHOOL_B));

  // Every seeded version must be schemaVersion 1 template content, still draft-shaped:
  // the stub only records what the RPC would store, so assert the content contract.
  const shape = await db.query(
    `select count(*)::integer as n from public.jd_agent_definition_versions
      where content->>'schemaVersion' = '1' and content ? 'templateId' and content ? 'evaluationCases'`);
  assert.equal(shape.rows[0].n, 32);

  await db.exec(read(SEED_MIGRATION));
  const afterSecond = await db.query(`select count(*)::integer as n from public.jd_agent_definitions`);
  assert.equal(afterSecond.rows[0].n, 32, "second seed run must not duplicate definitions");
});

test("rollback succeeds once records are exported/cleared and drops both tables", async () => {
  await db.exec(`delete from public.jd_capability_events; delete from public.jd_tenant_capabilities;`);
  await db.exec(read(ROLLBACK));
  const tables = await db.query(
    `select tablename from pg_tables where schemaname='public' and tablename in ('jd_tenant_capabilities','jd_capability_events')`);
  assert.equal(tables.rows.length, 0);
});

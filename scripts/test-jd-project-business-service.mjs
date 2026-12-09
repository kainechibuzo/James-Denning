import test from "node:test";
import assert from "node:assert/strict";
import { handleProjects } from "../supabase/functions/_shared/jd-projects-service.ts";
import { handleBusinesses } from "../supabase/functions/_shared/jd-businesses-service.ts";
import { readFileSync } from "node:fs";

const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const schoolId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const profile = { id: actorId, school_id: schoolId, role: "manager", full_name: "Test Manager" };
function mockAdmin(results = {}) {
  const queues = new Map(Object.entries(results).map(([key, value]) => [key, value && value.__sequence ? [...value.__sequence] : [value]]));
  const calls = [];
  return {
    calls,
    from(table) {
      const queue = queues.get(table) || [];
      const rawResult = queue.length ? queue.shift() : null;
      const result = rawResult && Object.prototype.hasOwnProperty.call(rawResult, "__data") ? rawResult.__data : rawResult;
      const q = {
        select(value) { calls.push([table, "select", value]); return this; },
        insert(value) { calls.push([table, "insert", value]); return this; },
        update(value) { calls.push([table, "update", value]); return this; },
        delete(value) { calls.push([table, "delete", value]); return this; },
        eq(key, value) { calls.push([table, "eq", key, value]); return this; },
        neq(key, value) { calls.push([table, "neq", key, value]); return this; },
        in(key, value) { calls.push([table, "in", key, value]); return this; },
        is(key, value) { calls.push([table, "is", key, value]); return this; },
        order(key, value) { calls.push([table, "order", key, value]); return this; },
        limit(value) { calls.push([table, "limit", value]); return this; },
        single() { return Promise.resolve({ data: result, error: null }); },
        maybeSingle() { return Promise.resolve({ data: result, error: null }); },
        then(resolve, reject) { return Promise.resolve({ data: result, error: null, count: rawResult?.__count }).then(resolve, reject); },
      };
      return q;
    },
  };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("project create persists workspace and creator scope", async () => {
  const created = { id: "11111111-1111-4111-8111-111111111111", school_id: schoolId, created_by: actorId, name: "Website rebuild", status: "active" };
  const admin = mockAdmin({ jd_projects: created, jd_audit_events: null });
  const response = await handleProjects({ payload: { action: "projects.create", name: "Website rebuild" }, admin, profile, actorId, json });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).project.id, "11111111-1111-4111-8111-111111111111");
  const insert = admin.calls.find(c => c[0] === "jd_projects" && c[1] === "insert");
  assert.equal(insert[2].school_id, schoolId);
  assert.equal(insert[2].created_by, actorId);
});

test("project list is scoped to the authenticated workspace", async () => {
  const admin = mockAdmin({ jd_projects: { __data: [{ id: "11111111-1111-4111-8111-111111111111", name: "Workspace project" }] } });
  const response = await handleProjects({ payload: { action: "projects.list" }, admin, profile, actorId, json });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).projects.length, 1);
  assert.ok(admin.calls.some(c => c[0] === "jd_projects" && c[1] === "eq" && c[2] === "school_id" && c[3] === schoolId));
});

test("project update checks ownership and writes only inside the workspace", async () => {
  const existing = { id: "11111111-1111-4111-8111-111111111111", school_id: schoolId, created_by: actorId, name: "Old name", status: "active" };
  const updated = { ...existing, name: "New name" };
  const admin = mockAdmin({ jd_projects: { __sequence: [existing, updated] }, jd_audit_events: null });
  const response = await handleProjects({ payload: { action: "projects.update", projectId: "11111111-1111-4111-8111-111111111111", name: "New name" }, admin, profile, actorId, json });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).project.name, "New name");
  assert.ok(admin.calls.some(c => c[0] === "jd_projects" && c[1] === "eq" && c[2] === "school_id" && c[3] === schoolId));
});

test("project linking is routed through the tenant-checking database RPC", () => {
  const submit = readFileSync(new URL("../supabase/functions/_shared/jd-chat-submission.mjs", import.meta.url), "utf8");
  assert.match(submit, /jd_link_conversation_project/);
  assert.match(submit, /p_conversation_id:conversationId,p_project_id:requestedProjectId,p_actor_id:actorId/);
});

test("business create and list use the authenticated workspace scope", async () => {
  const created = { id: "22222222-2222-4222-8222-222222222222", school_id: schoolId, created_by: actorId, name: "Test business", status: "active", settings: {} };
  const createAdmin = mockAdmin({ jd_businesses: created, jd_audit_events: null });
  const createResponse = await handleBusinesses({ payload: { action: "businesses.create", name: "Test business" }, admin: createAdmin, profile, actorId, json });
  assert.equal(createResponse.status, 201);
  assert.equal((await createResponse.json()).business.id, "22222222-2222-4222-8222-222222222222");
  const insert = createAdmin.calls.find(c => c[0] === "jd_businesses" && c[1] === "insert");
  assert.equal(insert[2].school_id, schoolId);

  const listAdmin = mockAdmin({ jd_businesses: { __data: [created] } });
  const listResponse = await handleBusinesses({ payload: { action: "businesses.list" }, admin: listAdmin, profile, actorId, json });
  assert.equal(listResponse.status, 200);
  assert.equal((await listResponse.json()).businesses.length, 1);
  assert.ok(listAdmin.calls.some(c => c[0] === "jd_businesses" && c[1] === "eq" && c[2] === "school_id" && c[3] === schoolId));
});

test("business archive uses the supported archived status", async () => {
  const archived = { id: "22222222-2222-4222-8222-222222222222", school_id: schoolId, name: "Test business", status: "archived", settings: {} };
  const admin = mockAdmin({ jd_businesses: archived, jd_audit_events: null });
  const response = await handleBusinesses({ payload: { action: "businesses.update", businessId: "22222222-2222-4222-8222-222222222222", status: "archived" }, admin, profile, actorId, json });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).business.status, "archived");
  const update = admin.calls.find(c => c[0] === "jd_businesses" && c[1] === "update");
  assert.equal(update[2].status, "archived");
});

test("business delete is tenant-scoped and returns a confirmed delete receipt", async () => {
  const admin = mockAdmin({ jd_businesses: { id: "22222222-2222-4222-8222-222222222222", name: "Test business" }, jd_audit_events: null });
  const response = await handleBusinesses({ payload: { action: "businesses.delete", businessId: "22222222-2222-4222-8222-222222222222" }, admin, profile, actorId, json });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).deleted, true);
  assert.ok(admin.calls.some(c => c[0] === "jd_businesses" && c[1] === "eq" && c[2] === "school_id" && c[3] === schoolId));
});

const NAIJAHAUL = "22222222-2222-4222-8222-222222222222";
const NEXUS = "33333333-3333-4333-8333-333333333333";
const WORKSPACE_NOTES = [
  { id: "44444444-4444-4444-8444-444444444441", memory_key: "operations.startup_model_decision", category: "operations_decision", content: "Proposed launch model for NaijaHaul Logistics: start asset-light." },
  { id: "44444444-4444-4444-8444-444444444442", memory_key: "organisation.business_setup", category: "organisation_setup", content: "Business: Nexus Technologies Nigeria. Industry: Technology Services." },
  { id: "44444444-4444-4444-8444-444444444443", memory_key: "workspace.name_confirmed", category: "business_branding", content: "Business name set to James-Denning for the JAMB/WAEC study SaaS project." },
];

test("a business's memory lists the workspace notes its chats use, and only those", async () => {
  const admin = mockAdmin({
    jd_businesses: { __sequence: [{ id: NAIJAHAUL, status: "active" }, { __data: [{ id: NAIJAHAUL, name: "NaijaHaul Logistics Limited" }, { id: NEXUS, name: "Nexus Technologies Nigeria" }] }] },
    jd_business_memory: { __sequence: [{ __data: [{ id: "55555555-5555-4555-8555-555555555555", memory_key: "sales.focus", category: "business_context", content: "FMCG haulage." }] }, { __data: WORKSPACE_NOTES }] },
    schools: { name: "James-Denning" },
  });
  const response = await handleBusinesses({ payload: { action: "businesses.memory.list", businessId: NAIJAHAUL }, admin, profile, actorId, json });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.memories.map((note) => note.memory_key), ["sales.focus"]);
  assert.deepEqual(body.workspaceMemories.map((note) => note.memory_key), ["operations.startup_model_decision"], "notes naming Nexus or the account stay out");
  assert.ok(admin.calls.some((c) => c[0] === "jd_business_memory" && c[1] === "is" && c[2] === "business_id" && c[3] === null), "workspace notes are the ones with no business");
  assert.ok(admin.calls.filter((c) => c[0] === "jd_business_memory" && c[1] === "eq" && c[2] === "school_id").every((c) => c[3] === schoolId), "tenant-scoped");
});

test("forgetting a workspace note takes an owner or administrator and touches only notes with no business", async () => {
  const noteId = WORKSPACE_NOTES[2].id;
  const payload = { action: "businesses.memory.forget", businessId: NAIJAHAUL, memoryId: noteId, scope: "workspace" };
  const refused = await handleBusinesses({ payload, admin: mockAdmin({ jd_businesses: { id: NAIJAHAUL, status: "active" } }), profile, actorId, json });
  assert.equal(refused.status, 403, "a manager cannot forget a note every business uses");

  const admin = mockAdmin({ jd_businesses: { id: NAIJAHAUL, status: "active" }, jd_business_memory: { __count: 1 }, jd_audit_events: null });
  const response = await handleBusinesses({ payload, admin, profile: { ...profile, role: "admin" }, actorId, json });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).forgotten, true);
  const filters = admin.calls.filter((c) => c[0] === "jd_business_memory");
  assert.ok(filters.some((c) => c[1] === "is" && c[2] === "business_id" && c[3] === null), "only a note with no business");
  assert.ok(!filters.some((c) => c[1] === "eq" && c[2] === "business_id"), "not this business's own notes");
  assert.ok(filters.some((c) => c[1] === "eq" && c[2] === "id" && c[3] === noteId));
  const audit = admin.calls.find((c) => c[0] === "jd_audit_events" && c[1] === "insert");
  assert.deepEqual(audit[2].event_json, { business_id: NAIJAHAUL, memory_id: noteId, scope: "workspace" });
});

test("forgetting a business's own fact stays inside that business", async () => {
  const admin = mockAdmin({ jd_businesses: { id: NAIJAHAUL, status: "active" }, jd_business_memory: { __count: 1 }, jd_audit_events: null });
  const response = await handleBusinesses({ payload: { action: "businesses.memory.forget", businessId: NAIJAHAUL, memoryId: "55555555-5555-4555-8555-555555555555" }, admin, profile, actorId, json });
  assert.equal(response.status, 200);
  assert.ok(admin.calls.some((c) => c[0] === "jd_business_memory" && c[1] === "eq" && c[2] === "business_id" && c[3] === NAIJAHAUL));
  assert.ok(!admin.calls.some((c) => c[0] === "jd_business_memory" && c[1] === "is"));
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  validateReadyChatAttachments,
  linkReadyChatAttachments,
} from "../supabase/functions/_shared/jd-chat-attachments-service.ts";

function makeReadAdmin(data, error = null) {
  const calls = [];
  const query = {
    select(value) { calls.push(["select", value]); return this; },
    in(key, values) { calls.push(["in", key, values]); return this; },
    eq(key, value) { calls.push(["eq", key, value]); return this; },
    then(resolve, reject) { return Promise.resolve({ data, error }).then(resolve, reject); },
  };
  return { calls, from(table) { calls.push(["from", table]); return query; } };
}

function makeWriteAdmin() {
  const calls = [];
  const query = {
    update(value) { calls.push(["update", value]); return this; },
    in(key, values) { calls.push(["in", key, values]); return this; },
    eq(key, value) { calls.push(["eq", key, value]); return this; },
    then(resolve, reject) { return Promise.resolve({ error: null }).then(resolve, reject); },
  };
  return { calls, from(table) { calls.push(["from", table]); return query; } };
}

test("attachment ID lookup is restricted to the authenticated tenant, actor and ready state", async () => {
  const admin = makeReadAdmin([{ id: "11111111-1111-4111-8111-111111111111", school_id: "school-a", created_by: "user-a", status: "ready", conversation_id: null }]);
  const result = await validateReadyChatAttachments({
    admin, schoolId: "school-a", actorId: "user-a",
    attachmentIds: ["11111111-1111-4111-8111-111111111111"],
  });
  assert.deepEqual(result.ids, ["11111111-1111-4111-8111-111111111111"]);
  assert.ok(admin.calls.some(([kind, key, value]) => kind === "eq" && key === "school_id" && value === "school-a"));
  assert.ok(admin.calls.some(([kind, key, value]) => kind === "eq" && key === "created_by" && value === "user-a"));
  assert.ok(admin.calls.some(([kind, key, value]) => kind === "eq" && key === "status" && value === "ready"));
});

test("foreign, missing, or non-ready attachment IDs fail closed", async () => {
  const admin = makeReadAdmin([]);
  const result = await validateReadyChatAttachments({
    admin, schoolId: "school-a", actorId: "user-a",
    attachmentIds: ["22222222-2222-4222-8222-222222222222"],
  });
  assert.match(result.error, /unavailable in this workspace/);
});

test("duplicate or malformed attachment IDs are rejected before database access", async () => {
  const admin = makeReadAdmin([]);
  const id = "33333333-3333-4333-8333-333333333333";
  const duplicate = await validateReadyChatAttachments({ admin, schoolId: "school-a", actorId: "user-a", attachmentIds: [id, id] });
  const malformed = await validateReadyChatAttachments({ admin, schoolId: "school-a", actorId: "user-a", attachmentIds: ["not-a-uuid"] });
  assert.match(duplicate.error, /invalid/);
  assert.match(malformed.error, /invalid/);
  assert.deepEqual(admin.calls, []);
});

test("attachment cannot be rebound to a different conversation", async () => {
  const admin = makeWriteAdmin();
  const result = await linkReadyChatAttachments({
    admin, schoolId: "school-a", actorId: "user-a",
    conversationId: "44444444-4444-4444-8444-444444444444",
    rows: [{ id: "55555555-5555-4555-8555-555555555555", conversation_id: "66666666-6666-4666-8666-666666666666" }],
  });
  assert.match(result.error, /another conversation/);
  assert.deepEqual(admin.calls, []);
});

test("attachment linking remains tenant- and owner-scoped", async () => {
  const admin = makeWriteAdmin();
  const result = await linkReadyChatAttachments({
    admin, schoolId: "school-a", actorId: "user-a",
    conversationId: "77777777-7777-4777-8777-777777777777",
    rows: [{ id: "88888888-8888-4888-8888-888888888888", conversation_id: null }],
  });
  assert.equal(result.ok, true);
  assert.ok(admin.calls.some(([kind, key, value]) => kind === "eq" && key === "school_id" && value === "school-a"));
  assert.ok(admin.calls.some(([kind, key, value]) => kind === "eq" && key === "created_by" && value === "user-a"));
  assert.ok(admin.calls.some(([kind, key, value]) => kind === "eq" && key === "status" && value === "ready"));
});

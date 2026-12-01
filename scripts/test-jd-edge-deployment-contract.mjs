import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const automation = read("../supabase/functions/jd-automation/index.ts");
const attachments = read("../supabase/functions/_shared/jd-chat-attachments-service.ts");
const chatSubmit = read("../supabase/functions/_shared/jd-chat-submission.mjs");
const projects = read("../supabase/functions/_shared/jd-projects-service.ts");
const businesses = read("../supabase/functions/_shared/jd-businesses-service.ts");
const directRelease = read("../.github/workflows/jd-production-functions-direct.yml");
const deployWorkflow = read("../.github/workflows/deploy.yml");
const attachmentMigrationPath = "../supabase/migrations/20261130054525_jd_chat_attachments.sql";
const attachmentMigration = read(attachmentMigrationPath);

test("production direct-release commands pass the optional --remote value with equals syntax", () => {
  for (const fn of ["jd-execution-worker", "jd-automation", "jd-mcp", "jd-connect"]) {
    assert.match(directRelease, new RegExp(`supabase functions deploy ${fn} --use-api --yes --remote=\\"\\$PROJECT_REF\\"`));
  }
  assert.doesNotMatch(directRelease, /supabase functions deploy [^\\n]+ --remote \\\"\\$PROJECT_REF\\\"/);
  assert.match(directRelease, /supabase\/functions\/jd-connect\/index\.ts/);
  assert.match(directRelease, /\[functions\.jd-connect\]/);
  assert.match(directRelease, /Functions deployed: jd-execution-worker, jd-automation, jd-mcp, jd-connect/);
});

test("production catch-up workflow compares and deploys Edge Functions without applying migrations", () => {
  assert.match(deployWorkflow, /workflow_dispatch/);
  assert.match(deployWorkflow, /supabase functions download --project-ref/);
  assert.ok(deployWorkflow.includes("node scripts/jd-edge-function-sync.mjs --plan"));
  assert.match(deployWorkflow, /supabase functions deploy/);
  assert.match(deployWorkflow, /Re-download production source and verify catch-up is complete/);
  assert.doesNotMatch(deployWorkflow, /supabase db push/);
  assert.doesNotMatch(deployWorkflow, /functions delete|--prune/);
});
test("jd-automation source routes project and business APIs", () => {
  assert.match(automation, /handleProjects/);
  assert.match(automation, /handleBusinesses/);
  assert.match(automation, /payload\.action\.startsWith\("projects\."\)/);
  assert.match(automation, /payload\.action\.startsWith\("businesses\."\)/);
});

test("attachment prepare and confirm are authenticated service handlers", () => {
  assert.match(automation, /handleChatAttachment/);
  assert.match(attachments, /createSignedUploadUrl/);
  assert.match(attachments, /chat\.attachment\.prepare/);
  assert.match(attachments, /chat\.attachment\.confirm/);
  assert.match(attachments, /eq\("school_id", profile\.school_id\)/);
  assert.match(attachments, /eq\("created_by", actorId\)/);
  assert.match(attachments, /eq\("status", "pending"\)/);
});

test("chat submit validates ready attachment IDs and binds them to one conversation", () => {
  assert.match(chatSubmit, /validateReadyChatAttachments/);
  assert.match(chatSubmit, /linkReadyChatAttachments/);
  assert.match(chatSubmit, /attachmentIds: payload\.attachmentIds/);
});

test("attachment schema is tracked as the applied private migration", () => {
  assert.equal(existsSync(new URL(attachmentMigrationPath, import.meta.url)), true);
  assert.match(attachmentMigration, /create table if not exists public\.jd_chat_attachments/);
  assert.match(attachmentMigration, /alter table public\.jd_chat_attachments enable row level security/);
  assert.match(attachmentMigration, /revoke all on public\.jd_chat_attachments from public, anon, authenticated/);
  assert.match(attachmentMigration, /'jd-chat-attachments',[\s\S]*?false/);
  assert.doesNotMatch(attachmentMigration, /create policy .*jd_chat_attachments/i);
});

test("project and admin-intelligence migration names match production history", () => {
  assert.equal(existsSync(new URL("../supabase/migrations/20261129145733_jd_projects_and_modes.sql", import.meta.url)), true);
  assert.equal(existsSync(new URL("../supabase/migrations/20261128101041_jd_admin_intelligence_snapshot.sql", import.meta.url)), true);
  assert.equal(existsSync(new URL("../supabase/migrations/20261128120000_jd_projects_and_modes.sql", import.meta.url)), false);
  assert.equal(existsSync(new URL("../supabase/migrations/20261127230000_jd_admin_intelligence_snapshot.sql", import.meta.url)), false);
});

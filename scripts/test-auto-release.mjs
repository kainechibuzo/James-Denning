// Static contract for the merge-to-master release inspection workflow.
// It identifies a precise function profile but must never bypass the
// independent staging-acceptance and production-approval gates.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const workflow = readFileSync('.github/workflows/auto-release.yml', 'utf8');
const deploy = readFileSync('.github/workflows/deploy.yml', 'utf8');

test('inspection triggers on master pushes and manual re-runs only', () => {
  assert.match(workflow, /on:\s*\n\s*push:\s*\n\s*branches:\s*\n\s*- master/);
  assert.match(workflow, /workflow_dispatch:\s*\{\}/);
});

test('inspection needs read-only repository permissions and never dispatches a deploy', () => {
  assert.match(workflow, /contents:\s*read/);
  assert.doesNotMatch(workflow, /actions:\s*write/);
  assert.doesNotMatch(workflow, /gh workflow run/);
  assert.doesNotMatch(workflow, /deploy_functions=true/);
  assert.doesNotMatch(workflow, /apply_migrations=true/);
});

test('profile detection allowlists only the two reviewed function sets', () => {
  assert.ok(workflow.includes('jd-automation|jd-execution-worker|jd-mcp'));
  assert.ok(workflow.includes('jd-connect|scheduled-digest|send-email|send-email-batch|manage-account'));
  assert.match(workflow, /PROFILE=core/);
  assert.match(workflow, /PROFILE=parity/);
  assert.match(workflow, /PROFILE=none/);
  assert.match(workflow, /pulls\/\$NUMBER\/files/);
});

test('a detected profile still requires separate staging and production approvals', () => {
  assert.match(workflow, /No deployment was dispatched/);
  assert.match(workflow, /independent staging approval, staging acceptance, and then production approval/);
  // The production workflow is now a separately approved, manual catch-up.
  // It intentionally has no release_stage inputs or staging-SHA dispatch path.
  assert.match(deploy, /workflow_dispatch:/);
  assert.match(deploy, /environment: supabase-production/);
  assert.match(deploy, /JD_PRODUCTION_PROJECT_REF: thklwiybjuhrjqrrxyid/);
  assert.match(deploy, /supabase functions download --project-ref/);
  assert.match(deploy, /node scripts\/jd-edge-function-sync\.mjs --plan/);
  assert.match(deploy, /supabase functions deploy/);
  assert.doesNotMatch(deploy, /supabase db push|functions delete|--prune/);
});

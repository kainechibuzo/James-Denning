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
  assert.match(workflow, /independent production approval; staging remains the default release path, with a separately gated direct-production parity exception/);
  assert.ok(deploy.includes('options: [core, parity]'));
  assert.match(deploy, /JD_BACKEND_STAGING_VERIFIED_SHA/);
  assert.match(deploy, /release_stage/);
  assert.match(deploy, /deploy-reviewed-jd-backend/);
});

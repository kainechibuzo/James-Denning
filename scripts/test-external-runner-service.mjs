// JD-236 Phase 2 external-execution service tests.
// The pure decision core is exercised directly: runner-backed capability
// selection, read/write operation classification, and the persisted-approval
// gate (present + approved + unexpired). The adapter tests live in
// test-capability-registry.mjs; here we prove the service never lets a write
// through without a real approved approval row.
import test from "node:test";
import assert from "node:assert/strict";
import {
  runnerCapabilityFor, operationEffect, evaluateSubmission,
} from "../supabase/functions/_shared/jd-external-execution-service.ts";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const future = new Date(NOW.getTime() + 3600000).toISOString();
const past = new Date(NOW.getTime() - 3600000).toISOString();
const approved = { id: "appr-1", status: "approved", action_key: "runner.edit_files", expires_at: future };
const pending = { id: "appr-2", status: "pending", action_key: "runner.edit_files", expires_at: future };
const expired = { id: "appr-3", status: "approved", action_key: "runner.edit_files", expires_at: past };
const rejected = { id: "appr-4", status: "rejected", action_key: "runner.edit_files", expires_at: future };

test("only webhook-runner capabilities are runner-backed", () => {
  assert.equal(runnerCapabilityFor("claude_code_runner")?.execution.mode, "webhook_runner");
  assert.equal(runnerCapabilityFor("openai_codex_runner")?.execution.mode, "webhook_runner");
  assert.equal(runnerCapabilityFor("browser_automation")?.execution.mode, "webhook_runner");
  assert.equal(runnerCapabilityFor("image_generation"), null, "API-key media is not a runner capability");
  assert.equal(runnerCapabilityFor("openrouter_model_api"), null);
  assert.equal(runnerCapabilityFor("does_not_exist"), null);
  assert.equal(runnerCapabilityFor(undefined), null);
  assert.equal(runnerCapabilityFor(""), null);
});

test("operation effects: inspection/browsing are reads, everything else writes", () => {
  const code = runnerCapabilityFor("claude_code_runner");
  const browser = runnerCapabilityFor("browser_automation");
  assert.equal(operationEffect(code, "inspect_repository"), "read");
  assert.equal(operationEffect(code, "edit_files"), "write");
  assert.equal(operationEffect(code, "run_tests"), "write");
  assert.equal(operationEffect(code, "propose_changes"), "write");
  assert.equal(operationEffect(browser, "browse_page"), "read");
  assert.equal(operationEffect(browser, "fill_form"), "write");
  assert.equal(operationEffect(code, ""), "write", "unknown operations default to write (fail closed)");
  assert.equal(operationEffect(code, "anything_new"), "write");
});

test("read operations need no approval; writes need an approved, unexpired one", () => {
  const code = runnerCapabilityFor("claude_code_runner");

  assert.deepEqual(evaluateSubmission({ capability: code, operation: "inspect_repository", approval: null, now: NOW }), { ok: true, effect: "read" });

  const noApproval = evaluateSubmission({ capability: code, operation: "edit_files", approval: null, now: NOW });
  assert.equal(noApproval.ok, false);
  assert.equal(noApproval.status, 403);
  assert.equal(noApproval.code, "approval_required");

  const pendingVerdict = evaluateSubmission({ capability: code, operation: "edit_files", approval: pending, now: NOW });
  assert.equal(pendingVerdict.ok, false);
  assert.equal(pendingVerdict.code, "approval_not_approved");

  const rejectedVerdict = evaluateSubmission({ capability: code, operation: "edit_files", approval: rejected, now: NOW });
  assert.equal(rejectedVerdict.ok, false);
  assert.equal(rejectedVerdict.code, "approval_not_approved");

  const expiredVerdict = evaluateSubmission({ capability: code, operation: "edit_files", approval: expired, now: NOW });
  assert.equal(expiredVerdict.ok, false);
  assert.equal(expiredVerdict.code, "approval_expired");

  assert.deepEqual(evaluateSubmission({ capability: code, operation: "edit_files", approval: approved, now: NOW }), { ok: true, effect: "write" });

  // An approval without an expiry is still gated on status alone.
  assert.equal(evaluateSubmission({ capability: code, operation: "edit_files", approval: { status: "approved", expires_at: null }, now: NOW }).ok, true);
});

test("unknown capability is rejected before any approval logic runs", () => {
  const verdict = evaluateSubmission({ capability: null, operation: "inspect_repository", approval: approved, now: NOW });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.code, "unknown_capability");
});

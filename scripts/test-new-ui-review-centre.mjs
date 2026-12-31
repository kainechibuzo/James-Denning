// Test the new Review Centre feature: routing, access, and backend contracts.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('review-centre route exists in access.ts', () => {
  const access = readFileSync('src/config/access.ts', 'utf-8');
  assert.ok(access.includes('"review-centre"'), 'Missing review-centre route ID');
  assert.ok(access.includes('page:review-centre'), 'Missing page:review-centre permission');
});

test('review-centre is in ROLE_DEFAULTS for owner and manager', () => {
  const access = readFileSync('src/config/access.ts', 'utf-8');
  assert.match(access, /owner:.*page:review-centre/s, 'owner should have review-centre default');
  assert.match(access, /manager:.*page:review-centre/s, 'manager should have review-centre default');
});

test('review-centre is gated in routeAllowed', () => {
  const access = readFileSync('src/config/access.ts', 'utf-8');
  assert.match(access, /case\s+"review-centre"/, 'Missing review-centre in routeAllowed switch');
});

test('review-centre contracts are in contracts.ts', () => {
  const contracts = readFileSync('src/data/contracts.ts', 'utf-8');
  assert.ok(contracts.includes('reviewCentre'), 'Missing reviewCentre contract');
  assert.ok(contracts.includes('reviewDecide'), 'Missing reviewDecide contract');
  assert.ok(contracts.includes('"approvals.list"'), 'reviewCentre should call approvals.list');
  assert.ok(contracts.includes('"approvals.decide"'), 'reviewDecide should call approvals.decide');
  assert.ok(contracts.includes('"jd-automation"'), 'Both should target jd-automation');
});

test('review-centre is in Shell navigation', () => {
  const shell = readFileSync('src/shell/Shell.tsx', 'utf-8');
  assert.ok(shell.includes('"review-centre"'), 'Missing review-centre in Shell');
  assert.ok(shell.includes('Review Centre'), 'Missing Review Centre nav label');
  assert.ok(shell.includes('CheckCircle2'), 'Missing CheckCircle2 icon for Review Centre');
});

test('ReviewCentre feature file exists', () => {
  const content = readFileSync('src/features/ReviewCentre.tsx', 'utf-8');
  assert.ok(content.includes('ReviewCentre'), 'Missing ReviewCentre export');
  assert.ok(content.includes('useQuery("reviewCentre")'), 'Should load approvals via useQuery');
  assert.ok(content.includes('reviewDecide'), 'Should call reviewDecide action');
  assert.ok(content.includes('Approve'), 'Should have Approve button');
  assert.ok(content.includes('Reject'), 'Should have Reject button');
  assert.ok(content.includes('proposal_json'), 'Should show proposal details');
  assert.ok(content.includes('decision_note'), 'Should show decision notes');
});

test('client.ts normalises review centre responses', () => {
  const client = readFileSync('src/data/client.ts', 'utf-8');
  assert.match(client, /case\s+"reviewCentre"/, 'Missing reviewCentre normalization case');
  assert.match(client, /case\s+"reviewDecide"/, 'Missing reviewDecide normalization case');
  assert.ok(client.includes('approvals'), 'Should handle approvals array');
});

test('preview.ts mocks review centre operations', () => {
  const preview = readFileSync('src/data/preview.ts', 'utf-8');
  assert.ok(preview.includes('reviewCentre:'), 'Missing reviewCentre in preview');
  assert.ok(preview.includes('reviewDecide:'), 'Missing reviewDecide in preview');
});

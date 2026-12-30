// Test that all contracts are verified (brief), not assumed.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('all contracts are verified (brief)', () => {
  const content = readFileSync('src/data/contracts.ts', 'utf-8');
  const assumedMatches = content.match(/\ba\(/g) || [];
  assert.strictEqual(assumedMatches.length, 0, 'Found unverified assumed contracts (a() calls)');
});

test('contracts file has brief helper', () => {
  const content = readFileSync('src/data/contracts.ts', 'utf-8');
  assert.ok(content.includes('const b = '), 'Missing brief helper function');
});

test('contracts cover all edge functions', () => {
  const content = readFileSync('src/data/contracts.ts', 'utf-8');
  const requiredFns = ['jd-automation', 'jd-admin', 'jd-site', 'jd-team', 'jd-billing', 'jd-connect', 'manage-account'];
  for (const fn of requiredFns) {
    assert.ok(content.includes(`"${fn}"`), `Missing edge function reference: ${fn}`);
  }
});

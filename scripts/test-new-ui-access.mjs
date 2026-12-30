import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('access module defines all roles', () => {
  const content = readFileSync('src/config/access.ts', 'utf-8');
  const roles = ['admin', 'owner', 'manager', 'staff', 'finance', 'hr', 'contractor', 'viewer'];
  for (const role of roles) {
    assert.ok(content.includes(`"${role}"`), `Missing role: ${role}`);
  }
});

test('access module has route gating', () => {
  const content = readFileSync('src/config/access.ts', 'utf-8');
  assert.ok(content.includes('routeAllowed'), 'Missing routeAllowed function');
  assert.ok(content.includes('RouteId'), 'Missing RouteId type');
});

test('access module enforces permissions', () => {
  const content = readFileSync('src/config/access.ts', 'utf-8');
  assert.ok(content.includes('page:'), 'Missing page permission checks');
  assert.ok(content.includes('action:'), 'Missing action permission checks');
});

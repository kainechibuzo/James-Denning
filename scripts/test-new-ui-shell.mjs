import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('shell has navigation structure', () => {
  const content = readFileSync('src/shell/Shell.tsx', 'utf-8');
  assert.ok(content.includes('Work'), 'Missing Work nav group');
  assert.ok(content.includes('Administration'), 'Missing Administration nav group');
  assert.ok(content.includes('Workspace'), 'Missing Workspace nav group');
});

test('shell has command palette', () => {
  const content = readFileSync('src/shell/Shell.tsx', 'utf-8');
  assert.ok(content.includes('palette'), 'Missing command palette');
});

test('shell has theme toggle', () => {
  const content = readFileSync('src/shell/Shell.tsx', 'utf-8');
  assert.ok(content.includes('dark'), 'Missing dark mode toggle');
});

test('shell has workspace switcher', () => {
  const content = readFileSync('src/shell/Shell.tsx', 'utf-8');
  assert.ok(content.includes('switchWorkspace'), 'Missing workspace switcher');
});

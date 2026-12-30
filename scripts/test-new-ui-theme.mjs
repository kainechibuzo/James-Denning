import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('theme has light mode tokens', () => {
  const content = readFileSync('src/index.css', 'utf-8');
  const tokens = ['--bg', '--surface', '--ink', '--muted', '--accent', '--ok', '--bad'];
  for (const token of tokens) {
    assert.ok(content.includes(token), `Missing theme token: ${token}`);
  }
});

test('theme has dark mode', () => {
  const content = readFileSync('src/index.css', 'utf-8');
  assert.ok(content.includes('data-theme="dark"'), 'Missing dark theme selector');
});

test('theme integrates with Tailwind', () => {
  const content = readFileSync('src/index.css', 'utf-8');
  assert.ok(content.includes('@import "tailwindcss"'), 'Missing Tailwind import');
  assert.ok(content.includes('@theme'), 'Missing Tailwind theme block');
});

test('theme defines typography', () => {
  const content = readFileSync('src/index.css', 'utf-8');
  assert.ok(content.includes('--font-sans'), 'Missing sans font');
  assert.ok(content.includes('--font-display'), 'Missing display font');
  assert.ok(content.includes('--font-mono'), 'Missing mono font');
});

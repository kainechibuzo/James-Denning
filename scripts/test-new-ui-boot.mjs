import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('App has boot sequence', () => {
  const content = readFileSync('src/App.tsx', 'utf-8');
  assert.ok(content.includes('getSession'), 'Missing getSession call');
  assert.ok(content.includes('getUser'), 'Missing getUser call');
  assert.ok(content.includes('profiles'), 'Missing profiles table query');
});

test('App handles auth state changes', () => {
  const content = readFileSync('src/App.tsx', 'utf-8');
  assert.ok(content.includes('onAuthStateChange'), 'Missing auth state listener');
});

test('App supports preview mode', () => {
  const content = readFileSync('src/App.tsx', 'utf-8');
  assert.ok(content.includes('CONFIGURED'), 'Missing CONFIGURED check');
  assert.ok(content.includes('preview'), 'Missing preview mode support');
});

test('App has toast notifications', () => {
  const content = readFileSync('src/App.tsx', 'utf-8');
  assert.ok(content.includes('toast'), 'Missing toast function');
});

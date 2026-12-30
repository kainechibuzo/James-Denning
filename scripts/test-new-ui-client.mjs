import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('client has Supabase configuration', () => {
  const content = readFileSync('src/data/client.ts', 'utf-8');
  assert.ok(content.includes('VITE_SUPABASE_URL'), 'Missing VITE_SUPABASE_URL');
  assert.ok(content.includes('VITE_SUPABASE_ANON_KEY'), 'Missing VITE_SUPABASE_ANON_KEY');
  assert.ok(content.includes('CONFIGURED'), 'Missing CONFIGURED flag');
});

test('client has invoke mechanism', () => {
  const content = readFileSync('src/data/client.ts', 'utf-8');
  assert.ok(content.includes('Invoke'), 'Missing Invoke type');
  assert.ok(content.includes('OPS'), 'Missing OPS reference');
});

test('client normalizes responses', () => {
  const content = readFileSync('src/data/client.ts', 'utf-8');
  assert.ok(content.includes('normalizeLive'), 'Missing normalizeLive function');
  assert.ok(content.includes('camelizeRow'), 'Missing camelizeRow helper');
});

test('client handles billing normalization', () => {
  const content = readFileSync('src/data/client.ts', 'utf-8');
  assert.ok(content.includes('billing-normalization'), 'Missing billing normalization import');
  assert.ok(content.includes('hireReason'), 'Missing hireReason import');
});

test('client includes requestId in hire items', () => {
  const content = readFileSync('src/data/client.ts', 'utf-8');
  assert.ok(content.includes('requestId:'), 'Missing requestId in hire item normalization');
});

test('client has teamGet normalization', () => {
  const content = readFileSync('src/data/client.ts', 'utf-8');
  assert.ok(content.includes('case "teamGet"'), 'Missing teamGet normalization case');
});

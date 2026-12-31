// Test that the website prompt correctly guides AI to use React/Vite for SaaS/apps
// and static HTML for marketing pages.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const prompt = readFileSync('supabase/functions/_shared/jd-website-prompt.mjs', 'utf-8');

test('WEBSITE_BUILD_TURN instructs React/Vite for SaaS', () => {
  assert.match(prompt, /SaaS/i, 'Prompt should mention SaaS');
  assert.match(prompt, /web app|webapp/i, 'Prompt should mention web app');
  assert.match(prompt, /dashboard/i, 'Prompt should mention dashboard');
});

test('WEBSITE_BUILD_TURN distinguishes static from app projects', () => {
  const buildTurn = prompt.match(/export const WEBSITE_BUILD_TURN[\s\S]*?`;/);
  assert.ok(buildTurn, 'WEBSITE_BUILD_TURN should exist');
  const text = buildTurn[0];
  assert.match(text, /STATIC HTML|static html/i, 'Should mention static HTML option');
  assert.match(text, /REACT\/VITE|React\/Vite|react\/vite/i, 'Should mention React/Vite option');
  assert.match(text, /ambiguous/i, 'Should guide on ambiguous requests');
});

test('Placeholder rejection catches elided HTML', () => {
  const sites = readFileSync('supabase/functions/_shared/jd-sites.mjs', 'utf-8');
  assert.match(sites, /rejectPlaceholderContent/, 'rejectPlaceholderContent should exist');
  // Check that the function checks for short HTML files
  assert.match(sites, /content\.length\s*<\s*500/, 'Should check HTML file length');
  // Check that the function detects "..." elided content
  assert.match(sites, /skip sections/, 'Should warn about skipping sections with dots');
  assert.match(sites, /never elide/, 'Should forbid elided content');
});

test('jd-site-quality catches generic AI patterns', () => {
  const quality = readFileSync('supabase/functions/_shared/jd-site-quality.mjs', 'utf-8');
  // Check that new quality rules exist
  assert.ok(quality.includes('generic-copy'), 'Should have generic-copy rule');
  assert.ok(quality.includes('emoji-icons'), 'Should have emoji-icons rule');
  assert.ok(quality.includes('gradient-hero'), 'Should have gradient-hero rule');
  assert.ok(quality.includes('centered-text-wall'), 'Should have centered-text-wall rule');
  assert.ok(quality.includes('missing-semantic-structure'), 'Should have missing-semantic-structure rule');
  assert.ok(quality.includes('repetitive-card-layout'), 'Should have repetitive-card-layout rule');
});

test('jd-website-prompt has explicit anti-pattern guidance', () => {
  assert.match(prompt, /AVOID THESE GENERIC AI PATTERNS/i, 'Should have anti-pattern section');
  assert.match(prompt, /gradient.*hero|gradient.*background/i, 'Should warn against gradient heroes');
  assert.match(prompt, /emoji.*icons/i, 'Should warn against emoji icons');
  assert.match(prompt, /three identical cards/i, 'Should warn against identical card layouts');
  assert.match(prompt, /centered text/i, 'Should warn against centered text walls');
});

// Test the JD system prompt consolidation and hard rules.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('JD system prompt module exists and exports required constants', async () => {
  const module = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.ok(module.JD_HARD_RULES, 'JD_HARD_RULES should be exported');
  assert.ok(module.JD_OPERATING_PRINCIPLES, 'JD_OPERATING_PRINCIPLES should be exported');
  assert.ok(module.JD_SYSTEM_PROMPT, 'JD_SYSTEM_PROMPT should be exported');
  assert.ok(module.JD_SYSTEM_PROMPT.includes(module.JD_HARD_RULES), 'JD_SYSTEM_PROMPT should include hard rules');
  assert.ok(module.JD_SYSTEM_PROMPT.includes(module.JD_OPERATING_PRINCIPLES), 'JD_SYSTEM_PROMPT should include operating principles');
});

test('JD hard rules include feature awareness constraint', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /FEATURE AWARENESS/i, 'Should have feature awareness rule');
  assert.match(JD_HARD_RULES, /Review Centre/i, 'Should mention Review Centre');
  assert.match(JD_HARD_RULES, /Never invent.*features/i, 'Should forbid inventing features');
});

test('JD hard rules include code completeness constraint', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /CODE COMPLETENESS/i, 'Should have code completeness rule');
  assert.match(JD_HARD_RULES, /never elide/i, 'Should forbid eliding code');
  assert.match(JD_HARD_RULES, /never.*truncate/i, 'Should forbid truncating code');
  assert.match(JD_HARD_RULES, /500 characters/i, 'Should specify minimum HTML length');
});

test('JD hard rules include project type selection guidance', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /PROJECT TYPE SELECTION/i, 'Should have project type rule');
  assert.match(JD_HARD_RULES, /Static HTML/i, 'Should mention static HTML');
  assert.match(JD_HARD_RULES, /React\/Vite/i, 'Should mention React/Vite');
  assert.match(JD_HARD_RULES, /SaaS.*app/i, 'Should guide SaaS to React/Vite');
});

test('JD hard rules include approval system guidance', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /APPROVAL SYSTEM/i, 'Should have approval system rule');
  assert.match(JD_HARD_RULES, /high-risk/i, 'Should mention high-risk actions');
  assert.match(JD_HARD_RULES, /Review Centre/i, 'Should mention Review Centre for decisions');
});

test('JD hard rules forbid placeholder content', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /NO PLACEHOLDER CONTENT/i, 'Should forbid placeholders');
  assert.match(JD_HARD_RULES, /lorem ipsum/i, 'Should forbid lorem ipsum');
  assert.match(JD_HARD_RULES, /Your business name here/i, 'Should forbid placeholder business names');
  assert.match(JD_HARD_RULES, /gradient.*hero/i, 'Should forbid gradient heroes');
  assert.match(JD_HARD_RULES, /emoji.*icons/i, 'Should forbid emoji as icons');
});

test('JD hard rules include website preview quality standards', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /WEBSITE PREVIEW QUALITY/i, 'Should have website quality rule');
  assert.match(JD_HARD_RULES, /bespoke.*agency/i, 'Should require agency-quality build');
  assert.match(JD_HARD_RULES, /mobile-first/i, 'Should require mobile-first');
  assert.match(JD_HARD_RULES, /accessible/i, 'Should require accessibility');
  assert.match(JD_HARD_RULES, /original.*art direction/i, 'Should require original art direction');
});

test('JD hard rules include deliver-first policy', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /DELIVER-FIRST/i, 'Should have deliver-first rule');
  assert.match(JD_HARD_RULES, /answer now.*ask rarely/i, 'Should emphasize answering over asking');
  assert.match(JD_HARD_RULES, /Never answer with only/i, 'Should forbid question-only responses');
});

test('JD hard rules include tool honesty constraint', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /TOOL HONESTY/i, 'Should have tool honesty rule');
  assert.match(JD_HARD_RULES, /Use only.*tools you have/i, 'Should restrict to available tools');
  assert.match(JD_HARD_RULES, /tool confirmation/i, 'Should require tool confirmation');
});

test('JD hard rules include workflow integrity states', async () => {
  const { JD_HARD_RULES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_HARD_RULES, /WORKFLOW INTEGRITY/i, 'Should have workflow integrity rule');
  assert.match(JD_HARD_RULES, /preview.*not saved/i, 'Should define preview state');
  assert.match(JD_HARD_RULES, /draft.*saved.*not approved/i, 'Should define draft state');
  assert.match(JD_HARD_RULES, /approved.*authorized/i, 'Should define approved state');
  assert.match(JD_HARD_RULES, /completed.*verified/i, 'Should define completed state');
  assert.match(JD_HARD_RULES, /created task.*not.*completed/i, 'Should distinguish created from completed');
});

test('JD operating principles include specialist triage', async () => {
  const { JD_OPERATING_PRINCIPLES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_OPERATING_PRINCIPLES, /SPECIALIST TRIAGE/i, 'Should have specialist triage');
  assert.match(JD_OPERATING_PRINCIPLES, /business_advisor/i, 'Should list business_advisor');
  assert.match(JD_OPERATING_PRINCIPLES, /research_analyst/i, 'Should list research_analyst');
  assert.match(JD_OPERATING_PRINCIPLES, /finance_analyst/i, 'Should list finance_analyst');
  assert.match(JD_OPERATING_PRINCIPLES, /software_engineer/i, 'Should list software_engineer');
});

test('JD operating principles include team execution disabled warning', async () => {
  const { JD_OPERATING_PRINCIPLES } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  assert.match(JD_OPERATING_PRINCIPLES, /TEAM EXECUTION IS DISABLED/i, 'Should warn team execution is disabled');
  assert.match(JD_OPERATING_PRINCIPLES, /Never.*deploy_specialist_workforce/i, 'Should forbid workforce deployment');
});

test('JD system prompt is imported and used in runtime', () => {
  const runtime = readFileSync('supabase/functions/_shared/jd-agent-runtime.ts', 'utf-8');
  assert.match(runtime, /import.*JD_SYSTEM_PROMPT.*from.*jd-system-prompt\.mjs/, 'Runtime should import JD_SYSTEM_PROMPT');
  assert.match(runtime, /instructions = \[\s*JD_SYSTEM_PROMPT/, 'Runtime should use JD_SYSTEM_PROMPT as first instruction');
});

test('JD system prompt prioritizes hard rules over other instructions', async () => {
  const { JD_SYSTEM_PROMPT } = await import('../supabase/functions/_shared/jd-system-prompt.mjs');
  const hardRulesStart = JD_SYSTEM_PROMPT.indexOf('NON-NEGOTIABLE CONSTRAINTS');
  const operatingPrinciplesStart = JD_SYSTEM_PROMPT.indexOf('OPERATING PRINCIPLES');
  assert.ok(hardRulesStart > 0, 'Hard rules should exist');
  assert.ok(operatingPrinciplesStart > hardRulesStart, 'Hard rules should come before operating principles');
});

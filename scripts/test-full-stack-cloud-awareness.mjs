import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JD_CAPABILITIES, capabilitiesInstruction } from '../supabase/functions/_shared/jd-capabilities.mjs';

test('full-stack requests distinguish available business data from unavailable app backends', () => {
  const cloud = JD_CAPABILITIES.find((item) => item.id === 'jd_cloud');
  assert.match(cloud.summary, /not a hosted backend or database API/);
  for (const tool of ['get_business_cloud_data', 'create_business_cloud_table', 'create_business_cloud_rows']) assert.ok(cloud.tools.includes(tool));
  const instruction = capabilitiesInstruction();
  assert.match(instruction, /full-stack app or website request/);
  assert.match(instruction, /inspect existing tables/);
  assert.match(instruction, /does not currently provision an app backend/);
  assert.match(instruction, /without verified tool results/);
  assert.match(instruction, /Never invent integrations or credentials/);
});

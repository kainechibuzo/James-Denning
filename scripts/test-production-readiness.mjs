import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { assessSpecialistNeed, buildTurnSpecialistGuidance } from "../supabase/functions/_shared/jd-specialist-policy.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const exists = (path) => existsSync(new URL(`../${path}`, import.meta.url));

test("Node 22 and one trusted verification entrypoint are explicit", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.engines?.node, ">=22.0.0");
  assert.match(pkg.packageManager || "", /^npm@/);
  for (const step of [
    "test:foundation",
    "test:guards",
    "test:dependency-security",
    "test:jd-edge-contract",
    "test:approval-reconciliation",
    "test:production-readiness",
    "verify:web",
  ]) {
    assert.ok(pkg.scripts?.verify?.includes(step), `verify is missing ${step}`);
  }
  assert.equal(read(".nvmrc").trim(), "22");
});

test("task scheduler source is self-contained through the standard shared-module layout", () => {
  const scheduler = read("supabase/functions/jd-task-scheduler/index.ts");
  assert.match(scheduler, /from "\.\.\/_shared\/jd-scheduler\.ts"/);
  assert.match(scheduler, /from "\.\.\/_shared\/jd-secrets\.ts"/);
  assert.doesNotMatch(scheduler, /from ["']\.\/_shared\//);
});

test("production-reconciled migration and rollback filenames are the ones tests use", () => {
  for (const path of [
    "supabase/migrations/20261129145733_jd_projects_and_modes.sql",
    "supabase/migrations/20261128101041_jd_admin_intelligence_snapshot.sql",
    "supabase/rollback/20261129145733_jd_projects_and_modes.rollback.sql",
    "supabase/rollback/20261128101041_jd_admin_intelligence_snapshot.rollback.sql",
  ]) {
    assert.equal(exists(path), true, `${path} should exist`);
  }
  for (const path of [
    "supabase/migrations/20261128120000_jd_projects_and_modes.sql",
    "supabase/migrations/20261127230000_jd_admin_intelligence_snapshot.sql",
    "supabase/rollback/20261128120000_jd_projects_and_modes.rollback.sql",
    "supabase/rollback/20261127230000_jd_admin_intelligence_snapshot.rollback.sql",
  ]) {
    assert.equal(exists(path), false, `${path} should stay retired`);
  }
});

test("production CSP is narrowed to sources the app actually uses", () => {
  const vercel = read("vercel.json");
  assert.doesNotMatch(vercel, /cdn\.jsdelivr\.net/);
  assert.doesNotMatch(vercel, /www\.gstatic\.com/);
  assert.doesNotMatch(vercel, /img-src[^;"]*\shttps:\s*[;"]/);
  assert.match(vercel, /script-src 'self' https:\/\/cdnjs\.cloudflare\.com/);
  assert.match(vercel, /img-src 'self' data: blob: https:\/\/\*\.supabase\.co/);
});

test("public positioning matches the approved-work operating-system story and NGN billing", () => {
  // Commit 141d81a3 replaced src/pages/public-landing.jsx with the Landing
  // surface in src/public/Entry.tsx. The story and the currency rules carry
  // over unchanged; the rates are asserted against what the server enforces.
  const landing = read("src/public/Entry.tsx");
  assert.doesNotMatch(landing, /AI-powered operations assistant/);
  assert.doesNotMatch(landing, /\$[134](?:\s*\/|\s*–|\b)/);
  assert.match(landing, /approves the exact action/);
  assert.match(landing, /Nothing runs without a signature\./);
  // jd_agentic_naira_pricing sets agentic_rate_minor_per_hour to 150000 kobo,
  // so 1,500 Naira per active hour is the default the server will quote. The
  // old page also advertised a 6,000 blended team rate; nothing in
  // supabase/functions computes it, so it is not asserted here.
  assert.match(landing, /₦1,500 \/ active hour/);
  assert.match(landing, /Naira through Paystack/);
});

test("research capability prompts answer from the registry without claiming a specialist ran", () => {
  const assessment = assessSpecialistNeed("Research agent sounds nice");
  assert.equal(assessment.decision, "capability_question");
  assert.equal(assessment.shouldCallSpecialist, false);
  assert.equal(assessment.primary?.displayLabel, "Market Research Analyst");
  const guidance = buildTurnSpecialistGuidance("Research agent sounds nice");
  assert.match(guidance, /CAPABILITY QUESTION/);
  assert.match(guidance, /Do not call delegate_to_specialist_agent/);
  assert.doesNotMatch(guidance, /research_analyst/);
});

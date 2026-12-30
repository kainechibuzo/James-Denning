// Verify that all contracts in the new TypeScript codebase are verified ("brief").
// No contract should remain "assumed" — every action must be traced to a real edge function.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const contracts = readFileSync("src/data/contracts.ts", "utf8");

describe("contracts.ts — all operations verified", () => {
  it("has no remaining 'assumed' operations (all promoted to 'brief')", () => {
    // Count calls to the old 'a(' helper (assumed) vs 'b(' (brief)
    const assumedCalls = (contracts.match(/\ba\("/g) || []).length;
    assert.equal(assumedCalls, 0, `Found ${assumedCalls} unverified (assumed) contracts. All must be promoted to verified (brief).`);
  });

  it("has the 'a' helper removed (no longer needed)", () => {
    assert.ok(!contracts.includes('const a = '), "The unused 'a' helper should be removed from contracts.ts");
  });

  it("every contract uses source 'brief'", () => {
    // All OPS entries should use b() which sets source: "brief"
    const opsMatch = contracts.match(/export const OPS = \{[\s\S]*?\} satisfies/);
    assert.ok(opsMatch, "OPS export not found");
    const opsBody = opsMatch[0];
    // No a() calls should exist
    assert.ok(!opsBody.match(/:\s*a\(/), "Found a() call in OPS — all should use b()");
  });

  it("has a reasonable number of verified contracts", () => {
    const briefCalls = (contracts.match(/b\("/g) || []).length;
    assert.ok(briefCalls >= 80, `Expected 80+ verified contracts, found ${briefCalls}`);
  });
});

describe("contracts.ts — edge function coverage", () => {
  const expectedFunctions = [
    "jd-automation", "jd-admin", "jd-site", "jd-team",
    "jd-business-platform", "jd-connect", "jd-connect-oauth",
    "jd-billing", "public-careers", "manage-account",
  ];

  for (const fn of expectedFunctions) {
    it(`references ${fn}`, () => {
      assert.ok(contracts.includes(`"${fn}"`), `Contract should reference ${fn} edge function`);
    });
  }
});

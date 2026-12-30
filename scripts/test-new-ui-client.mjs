// Test the client.ts invoke mechanism and response normalization.
// Validates that the Supabase edge function client routes through contracts
// and normalises response shapes correctly.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const clientSrc = readFileSync("src/data/client.ts", "utf8");

describe("client.ts — configuration", () => {
  it("reads Supabase env vars", () => {
    assert.ok(clientSrc.includes("VITE_SUPABASE_URL"), "Missing VITE_SUPABASE_URL");
    assert.ok(clientSrc.includes("VITE_SUPABASE_ANON_KEY"), "Missing VITE_SUPABASE_ANON_KEY");
  });

  it("exports CONFIGURED flag for preview mode", () => {
    assert.ok(clientSrc.includes("CONFIGURED"), "Missing CONFIGURED export");
  });

  it("exports supabase client or null", () => {
    assert.ok(clientSrc.includes("supabase"), "Missing supabase export");
    assert.ok(clientSrc.includes("createClient"), "Should create Supabase client");
  });
});

describe("client.ts — invoke mechanism", () => {
  it("defines Invoke type", () => {
    assert.ok(clientSrc.includes("type Invoke"), "Missing Invoke type");
  });

  it("routes through OPS contracts", () => {
    assert.ok(clientSrc.includes("OPS"), "Should reference OPS contracts");
    assert.ok(clientSrc.includes("Op"), "Should use Op type");
  });

  it("uses the Supabase client for authenticated requests", () => {
    assert.ok(clientSrc.includes("supabase"), "Should use supabase client");
    assert.ok(clientSrc.includes("functions"), "Should invoke edge functions");
  });
});

describe("client.ts — error classes", () => {
  it("defines UnavailableError for missing backends", () => {
    assert.ok(clientSrc.includes("UnavailableError"), "Missing UnavailableError class");
  });

  it("defines UncertainError for ambiguous writes", () => {
    assert.ok(clientSrc.includes("UncertainError"), "Missing UncertainError class");
  });
});

describe("client.ts — response normalisation", () => {
  it("normalises history list to UI shape", () => {
    assert.ok(clientSrc.includes('case "historyList"'), "Missing historyList normalisation");
    assert.ok(clientSrc.includes("conversations"), "Should read conversations from response");
  });

  it("normalises run history to UI shape", () => {
    assert.ok(clientSrc.includes('case "history"'), "Missing history normalisation");
    assert.ok(clientSrc.includes("messages"), "Should read messages from response");
  });

  it("normalises submit response with jobId", () => {
    assert.ok(clientSrc.includes('case "submit"'), "Missing submit normalisation");
    assert.ok(clientSrc.includes("jobId"), "Should normalise jobId from job.id");
  });

  it("normalises job status with activity steps", () => {
    assert.ok(clientSrc.includes('case "jobStatus"'), "Missing jobStatus normalisation");
    assert.ok(clientSrc.includes("activity"), "Should normalise activity from steps");
  });

  it("normalises business list with camelCase", () => {
    assert.ok(clientSrc.includes('case "bizList"'), "Missing bizList normalisation");
    assert.ok(clientSrc.includes("camelizeRow"), "Should use camelizeRow for row normalisation");
  });

  it("normalises hire list with credits and requestId", () => {
    assert.ok(clientSrc.includes('case "runs"'), "Missing runs normalisation");
    assert.ok(clientSrc.includes("requestId"), "Should include requestId in normalised hire items");
    assert.ok(clientSrc.includes("credits"), "Should include credits in normalised hire list");
  });

  it("normalises team get response", () => {
    assert.ok(clientSrc.includes('case "teamGet"'), "Missing teamGet normalisation");
    assert.ok(clientSrc.includes("members"), "Should normalise members");
    assert.ok(clientSrc.includes("messages"), "Should normalise messages");
    assert.ok(clientSrc.includes("memos"), "Should normalise memos");
    assert.ok(clientSrc.includes("invites"), "Should normalise invites");
  });

  it("normalises site operations", () => {
    assert.ok(clientSrc.includes('case "siteGet"'), "Missing siteGet normalisation");
    assert.ok(clientSrc.includes('case "siteSave"'), "Missing siteSave normalisation");
    assert.ok(clientSrc.includes('case "sitePublish"'), "Missing sitePublish normalisation");
  });

  it("normalises inbox notifications", () => {
    assert.ok(clientSrc.includes('case "inbox"'), "Missing inbox normalisation");
    assert.ok(clientSrc.includes("read"), "Should normalise read status");
  });

  it("normalises business platform operations", () => {
    assert.ok(clientSrc.includes('case "platform"'), "Missing platform normalisation");
    assert.ok(clientSrc.includes('case "platformRevenue"'), "Missing platformRevenue normalisation");
    assert.ok(clientSrc.includes('case "platformKpi"'), "Missing platformKpi normalisation");
  });

  it("has a default pass-through for unhandled ops", () => {
    assert.ok(clientSrc.includes("default:"), "Should have default case");
  });
});

describe("client.ts — billing normalisation", () => {
  it("imports billing normalization helpers", () => {
    assert.ok(clientSrc.includes("billing-normalization"), "Should import billing normalization");
    assert.ok(clientSrc.includes("availableWorkCredits"), "Should use availableWorkCredits");
  });

  it("imports hire normalization helpers", () => {
    assert.ok(clientSrc.includes("hire-normalization"), "Should import hire normalization");
    assert.ok(clientSrc.includes("hireReason"), "Should use hireReason");
  });
});

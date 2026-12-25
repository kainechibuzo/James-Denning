import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync("supabase/functions/jd-execution-worker/index.ts", "utf8");
const envExample = readFileSync(".env.example", "utf8");

test("production execution worker routes Gemini through OpenRouter Responses API", () => {
  assert.ok(worker.includes("OPENROUTER_API_KEY"));
  assert.ok(worker.includes("JD_MODEL_NAME"));
  assert.ok(worker.includes("selectJdModel("));
  assert.ok(worker.includes("JD_MODEL_BASE_URL"));
  assert.ok(worker.includes("baseUrl: modelBaseUrl"));
  assert.ok(!worker.includes("GEMINI_API_KEY"));
  assert.ok(!worker.includes("generativelanguage.googleapis.com"));
});

test("worker supports NVIDIA NIM through its server-side OpenAI-compatible endpoint", () => {
  assert.ok(worker.includes("JD_MODEL_PROVIDER"));
  assert.ok(worker.includes("NVIDIA_NIM_API_KEY"));
  assert.ok(worker.includes("NVIDIA_NIM_BASE_URL"));
  assert.ok(worker.includes("https://integrate.api.nvidia.com/v1"));
  assert.ok(worker.includes("JD_MODEL_NAME must be set to a NVIDIA NIM model ID"));
});

test("worker supports Wekoya bridge and the configured Nemotron models", () => {
  assert.ok(worker.includes('selectedProvider === "wekoya"'));
  assert.ok(worker.includes("WEKOYA_API_KEY"));
  assert.ok(worker.includes("WEKOYA_BASE_URL"));
  assert.ok(worker.includes("https://wekoya-api.wekoya.tech/v1"));
  assert.ok(worker.includes("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"));
  assert.ok(worker.includes("JD_MODEL_REASONING_NAME"));
  assert.ok(envExample.includes("nvidia/nemotron-3.5-super-vl-120b-a12b"));
});

test("worker keeps provider/model selection server-side and supports routing overrides", () => {
  assert.ok(worker.includes("JD_MODEL_FAST_NAME"));
  assert.ok(worker.includes("JD_MODEL_REASONING_NAME"));
  assert.ok(worker.includes("OpenRouter API key is not configured"));
});

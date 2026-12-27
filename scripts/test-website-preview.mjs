import test from "node:test";
import assert from "node:assert/strict";
import {
  WEBSITE_PREVIEW_HTML_LIMIT,
  createWebsitePreview,
  websiteTurnGuidance,
} from "../supabase/functions/_shared/jd-website-preview.mjs";
import {
  hardenWebsitePreviewHtml,
  websiteDownloadName,
} from "../src/utils/website-preview.ts";

test("website requests select the preview flow without hijacking how-to or repair questions", () => {
  for (const prompt of [
    "MAKE A MILLON DOLLAR WEBSITE FOR ME",
    "Build a landing page for SEOBoost AI",
    "I need a frontend for my product",
  ]) {
    assert.equal(websiteTurnGuidance(prompt)?.force, "create_website_preview", prompt);
  }
  for (const prompt of [
    "The website is not working",
    "How do I build a website?",
    "I want to know how to build a website",
    "[JD BUILD BUSINESS] Build this business now",
  ]) {
    assert.equal(websiteTurnGuidance(prompt), null, prompt);
  }
});

test("website previews are isolated documents with scripts and external loads removed", () => {
  const preview = createWebsitePreview({
    title: "Test <site>",
    html: `<style>body{color:#123} @import url(https://example.com/x.css)</style><main><h1>Preview</h1><a href="#details" onclick="alert(1)">Details</a><img src="https://example.com/pixel.png"><script>fetch('https://example.com')</script><section id="details">Visible content</section></main>`,
  });
  assert.equal(preview.created, true);
  assert.match(preview.html, /Content-Security-Policy/);
  assert.match(preview.html, /<h1>Preview<\/h1>/);
  assert.match(preview.html, /href="#details"/);
  assert.doesNotMatch(preview.html, /<script|onclick|example\.com/);
  assert.match(preview.html, /&lt;site&gt;/);
  assert.match(preview.note, /not published/);
  assert.match(createWebsitePreview({ title: "Site", html: "x".repeat(WEBSITE_PREVIEW_HTML_LIMIT + 1) }).error, /characters/);
});

test("coding-harness edits keep the preview isolated and download a clean filename", () => {
  const original = createWebsitePreview({
    title: "Lekki Laundry",
    html: "<main><h1>Fresh laundry</h1><p>Pickup and delivery for busy professionals and short-let hosts across Lekki and Ajah.</p></main>",
  }).html;
  const edited = original.replace("Fresh laundry", "Same-day laundry");
  const hardened = hardenWebsitePreviewHtml(edited);
  assert.match(hardened, /Content-Security-Policy/);
  assert.match(hardened, /script-src 'none'/);
  assert.match(hardened, /connect-src 'none'/);
  assert.match(hardened, /Same-day laundry/);
  assert.equal((hardenWebsitePreviewHtml(edited).match(/http-equiv="Content-Security-Policy"/g) || []).length, 2, "an injected policy also applies if the editable document removes the generated one");
  assert.match(hardenWebsitePreviewHtml("<main><h1>Bare fragment</h1></main>"), /^<!doctype html><html><head>.*Content-Security-Policy.*<\/head><body><main>/);
  assert.equal(websiteDownloadName("Lekki Laundry Co!"), "lekki-laundry-co.html");
  assert.equal(websiteDownloadName("!!!"), "website.html");
});

test("JD forces the website tool and lists it as a preview capability", async () => {
  const { JD_AGENT_TOOL_NAMES, executeJdMcpTool, runAgent } = await import("../supabase/functions/_shared/jd-agent-runtime.ts");
  assert.ok(JD_AGENT_TOOL_NAMES.includes("create_website_preview"));
  const toolResult = await executeJdMcpTool("create_website_preview", {
    title: "Test preview",
    html: "<main><h1>Test preview</h1><p>Generated frontend with a clear headline and details.</p><section><h2>Features</h2><p>Useful information for visitors.</p></section></main>",
  }, {
    role: "owner",
    userId: "owner-1",
    schoolId: "school-1",
    admin: { from: () => { throw new Error("A preview must not access the database"); } },
  });
  assert.equal(toolResult.type, "website_preview");
  assert.equal(toolResult.published, false);

  const oldFetch = globalThis.fetch;
  const oldDeno = globalThis.Deno;
  const requests = [];
  globalThis.Deno = { env: { get: () => undefined } };
  globalThis.fetch = async (_url, request) => {
    requests.push(JSON.parse(request.body));
    const response = {
      id: "synthetic",
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Synthetic preview." }] }],
    };
    return new Response(`data: ${JSON.stringify({ type: "response.completed", response })}\n\ndata: [DONE]\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
  };
  const empty = {
    select() { return empty; }, eq() { return empty; }, in() { return empty; }, is() { return empty; }, order() { return empty; },
    limit: async () => ({ data: [], error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
    insert: async () => ({ error: null }),
  };
  const context = {
    role: "owner",
    userId: "owner-1",
    schoolId: "school-1",
    admin: { from: () => empty, rpc: async () => ({ data: null, error: null }) },
  };
  try {
    await runAgent({
      message: "MAKE A MILLON DOLLAR WEBSITE FOR ME",
      history: [],
      context,
      executionMode: "execute",
      apiKey: "synthetic",
      model: "synthetic-model",
      baseUrl: "https://example.invalid",
    });
    const request = requests[0];
    assert.deepEqual(request.tool_choice, { type: "function", name: "create_website_preview" });
    assert.ok(request.tools.some((tool) => tool.name === "create_website_preview"));
    assert.match(request.instructions, /WEBSITE PREVIEW/);
    assert.match(request.instructions, /What you can do in JD/);
    assert.match(request.instructions, /Website frontend previews/);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldDeno === undefined) delete globalThis.Deno;
    else globalThis.Deno = oldDeno;
  }
});

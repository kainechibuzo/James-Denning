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
    assert.equal(websiteTurnGuidance(prompt)?.force, "create_site_project", prompt);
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

test("store, app and edit requests get the full build contract", () => {
  const store = websiteTurnGuidance("pls jd should generate the store with guardrails");
  assert.equal(store?.force, "create_site_project");
  assert.equal(store?.kind, "store");
  assert.match(store.instruction, /STORE CONTRACT/);
  assert.match(store.instruction, /app\.json MUST be included/);
  assert.match(store.instruction, /products table/);
  assert.match(store.instruction, /orders table/);
  assert.match(store.instruction, /localStorage/);
  assert.match(store.instruction, /signInAdmin/);
  assert.match(store.instruction, /Never collect card or bank details/);
  assert.match(store.instruction, /NEVER ask clarifying questions/);
  assert.match(store.instruction, /sensible assumption/);
  const app = websiteTurnGuidance("Build a booking app for my salon");
  assert.equal(app?.kind, "app");
  assert.match(app.instruction, /APP CONTRACT/);
  const website = websiteTurnGuidance("Build a landing page for SEOBoost AI");
  assert.equal(website?.kind, "website");
  assert.match(website.instruction, /WEBSITE BUILD TURN/);
  assert.match(website.instruction, /supported React\/Vite stack/);
  assert.match(website.instruction, /NEVER ask clarifying questions/);
  for (const prompt of ["store my files safely", "fix store hours", "How do I build a website?", "The website is not working"]) {
    assert.equal(websiteTurnGuidance(prompt), null, prompt);
  }
  const edit = websiteTurnGuidance("Change the hero heading", { editing: true });
  assert.equal(edit?.force, "create_website_preview");
  assert.equal(edit?.kind, "edit");
  assert.match(edit.instruction, /change only what the user asked/i);
});

test("website manual carries an OpenCode-quality build bar and guardrails", async () => {
  const { WEBSITE_SYSTEM_GUIDE, isWebsiteRelatedMessage } = await import("../supabase/functions/_shared/jd-website-prompt.mjs");
  for (const phrase of [
    "senior product designer",
    "TOOLS AND FILE CONTRACT",
    "WORKFLOW: EXTRACT, PLAN, BUILD, VERIFY, FIX",
    "React mode use Tailwind utilities",
    "4.5:1",
    "prefers-reduced-motion",
    "React + TypeScript + Vite + Tailwind",
    "Never fabricate",
    "If a tool call returns an error",
    "app.json",
    "window.JDApp",
    "localStorage",
    "Static mode uses vanilla HTML, CSS and JavaScript.",
    "raw model control tokens",
  ]) assert.ok(WEBSITE_SYSTEM_GUIDE.includes(phrase), phrase);
  assert.equal(isWebsiteRelatedMessage("generate the store"), true);
  assert.equal(isWebsiteRelatedMessage("update my landing page"), true);
  assert.equal(isWebsiteRelatedMessage("fix store hours"), false);
});

test("website previews are isolated documents: inline scripts run, external loads and forms stay blocked", () => {
  const preview = createWebsitePreview({
    title: "Test <site>",
    html: `<style>body{color:#123} @import url(https://example.com/x.css)</style><main><h1>Preview</h1><a href="#details" onclick="alert(1)">Details</a><img src="https://example.com/pixel.png"><script>fetch('https://example.com')</script><section id="details">Visible content</section></main>`,
  });
  assert.equal(preview.created, true);
  assert.match(preview.html, /Content-Security-Policy/);
  assert.match(preview.html, /script-src 'unsafe-inline'/);
  assert.match(preview.html, /fonts\.googleapis\.com/);
  assert.match(preview.html, /font-src data: https:\/\/fonts\.gstatic\.com/);
  assert.match(preview.html, /<h1>Preview<\/h1>/);
  assert.match(preview.html, /href="#details"/);
  assert.doesNotMatch(preview.html, /onclick/i);
  assert.doesNotMatch(preview.html, /@import url\(https:\/\/example\.com/);
  assert.doesNotMatch(preview.html, /<img src="https:\/\/example\.com/);
  assert.match(preview.html, /&lt;site&gt;/);
  assert.match(preview.note, /not published/);
  assert.match(createWebsitePreview({ title: "Site", html: "x".repeat(WEBSITE_PREVIEW_HTML_LIMIT + 1) }).error, /characters/);
});

test("the generated shell moves the model's title and styles into <head>", () => {
  const preview = createWebsitePreview({
    title: "Bakery",
    html: `<!doctype html><html><head><title>Sweet Crumb</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display"><link rel="stylesheet" href="https://example.com/bad.css"></head><body><main><h1>Fresh bread</h1><p>Baked every morning in our shop.</p></main></body></html>`,
  });
  assert.equal(preview.created, true);
  assert.equal((preview.html.match(/<title>/g) || []).length, 1);
  assert.match(preview.html, /<head>.*<title>Sweet Crumb<\/title>.*<\/head><body>/);
  assert.match(preview.html, /href="https:\/\/fonts\.googleapis\.com\/css2/);
  assert.doesNotMatch(preview.html, /bad\.css/);
  const fragment = createWebsitePreview({ title: "Fragment", html: `<title>Old title</title><style>h1{font-size:44px}</style><main><h1>Hello</h1><p>Some visible copy for the fragment test.</p></main>` });
  assert.equal(fragment.created, true);
  assert.match(fragment.html, /<head>.*<title>Old title<\/title>.*<style>h1\{font-size:44px\}<\/style>.*<\/head><body><main>/);
  assert.doesNotMatch(fragment.html, /<body>[\s\S]*<style>/);
});

test("coding-harness edits keep the preview isolated and download a clean filename", () => {
  const original = createWebsitePreview({
    title: "Lekki Laundry",
    html: "<main><h1>Fresh laundry</h1><p>Pickup and delivery for busy professionals and short-let hosts across Lekki and Ajah.</p></main>",
  }).html;
  const edited = original.replace("Fresh laundry", "Same-day laundry");
  const hardened = hardenWebsitePreviewHtml(edited);
  assert.match(hardened, /Content-Security-Policy/);
  assert.match(hardened, /script-src 'unsafe-inline'/);
  assert.match(hardened, /connect-src 'none'/);
  assert.match(hardened, /Same-day laundry/);
  assert.match(hardenWebsitePreviewHtml("<main><h1>Bare fragment</h1></main>"), /^<!doctype html><html><head>.*Content-Security-Policy.*<\/head><body><main>/);
  assert.equal(websiteDownloadName("Lekki Laundry Co!"), "lekki-laundry-co.html");
  assert.equal(websiteDownloadName("!!!"), "website.html");
});

test("JD forces the website tool and lists it as a preview capability", async () => {
  const { JD_AGENT_TOOL_NAMES, executeJdMcpTool, runAgent } = await import("../supabase/functions/_shared/jd-agent-runtime.ts");
  assert.ok(JD_AGENT_TOOL_NAMES.includes("create_website_preview"));
  const toolResult = await executeJdMcpTool("create_website_preview", {
    title: "Test preview",
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test preview</title><style>body{font-size:18px}h1{font-size:48px}p{font-size:17px}</style></head><body><main><h1>Test preview</h1><p>Generated frontend with a clear headline and details.</p><section><h2>Features</h2><p>Useful information for visitors.</p></section></main></body></html>`,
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
    assert.deepEqual(request.tool_choice, { type: "function", name: "create_site_project" });
    assert.ok(request.tools.some((tool) => tool.name === "create_site_project"));
    assert.match(request.instructions, /WEBSITE, APP & STORE BUILD MANUAL/);
    assert.match(request.instructions, /WEBSITE BUILD TURN/);
    assert.match(request.instructions, /What you can do in JD/);
    assert.match(request.instructions, /Website frontend previews/);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldDeno === undefined) delete globalThis.Deno;
    else globalThis.Deno = oldDeno;
  }
});

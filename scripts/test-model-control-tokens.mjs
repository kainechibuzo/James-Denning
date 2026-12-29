import test from "node:test";
import assert from "node:assert/strict";
import { hasModelControlTokens, stripModelControlTokens, createModelTokenFilter } from "../supabase/functions/_shared/jd-model-text.mjs";
import { createWebsitePreview, websitePreviewFromReply, stripWebsiteHtmlFromReply } from "../supabase/functions/_shared/jd-website-preview.mjs";
import { cleanSiteFiles, cleanSiteNotes } from "../supabase/functions/_shared/jd-sites.mjs";
import { readResponsesStream, readChatCompletionsStream, responseOutputText } from "../supabase/functions/_shared/jd-agent-stream.ts";
import { executeJdMcpTool } from "../supabase/functions/_shared/jd-agent-runtime.ts";
import { hideRawHtml } from "../src/utils/website-preview.ts";

// Exact payload from production message a0de2fbc-1cd1-4568-aef2-a8ca28ccae41.
const LEAKED_TITLE = "Check JD capability inventory";
const LEAKED_HTML = "<get_jd_capability_inventory/></h:analysis<| end |></thinking><| message|><tool_call><|tool_call_begin|>get_jd_capability_inventory<|/tool_call_begin|><|/tool_call|>";

const streamOf = (chunks) => new ReadableStream({
  start(controller) {
    const encoder = new TextEncoder();
    for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
    controller.close();
  },
});

test("raw model control tokens are detected and removed", () => {
  assert.equal(hasModelControlTokens(LEAKED_HTML), true);
  assert.equal(hasModelControlTokens("<main><h1>Clean site</h1></main>"), false);
  const stripped = stripModelControlTokens(`Done. ${LEAKED_HTML}`);
  assert.equal(stripped, "Done. <get_jd_capability_inventory/>get_jd_capability_inventory");
  assert.equal(hasModelControlTokens(stripped), false);
});

test("stream filter removes control tokens split across arbitrary chunks", () => {
  const filter = createModelTokenFilter();
  const streamed = [
    filter.push("Hello <| mess"),
    filter.push("age|><thin"),
    filter.push("king>world <|tool"),
    filter.push("_call_begin|><|/tool_call|>"),
    filter.flush(),
  ].join("");
  assert.equal(streamed, "Hello world ");
  const flushFilter = createModelTokenFilter();
  assert.equal(flushFilter.push("Done.") + flushFilter.push("<| message"), "Done.");
  assert.equal(flushFilter.flush(), "");
});

test("production leaked markup is rejected as a website preview and reply fallback", () => {
  const preview = createWebsitePreview({ title: LEAKED_TITLE, html: LEAKED_HTML });
  assert.equal(preview.created, undefined);
  assert.match(preview.error, /model control tokens/i);
  assert.equal(websitePreviewFromReply("Update the website code: run the capability audit", LEAKED_HTML), null);
  assert.equal(
    websitePreviewFromReply("Update the website code: run the capability audit", `<main><h1>Audit</h1><p>${LEAKED_HTML}</p></main>`),
    null,
  );
  const cleanPreview = createWebsitePreview({
    title: "Audit dashboard",
    html: "<main><h1>Capability audit</h1><p>Clean website copy for a real preview that visitors can read.</p><section><h2>Summary</h2><p>All checks are visible and no raw model markup remains in the page.</p></section></main>",
  });
  assert.equal(cleanPreview.created, true);
  assert.doesNotMatch(cleanPreview.html, /<\|/);
});

test("website files, notes and tool arguments reject leaked model tokens", async () => {
  const files = cleanSiteFiles([{ path: "index.html", content: `<!doctype html><html><body>${LEAKED_HTML}</body></html>` }]);
  assert.match(files.error, /model control tokens/i);
  const notes = cleanSiteNotes([{ title: "How it works", body: LEAKED_HTML }]);
  assert.match(notes.error, /model control tokens/i);
  await assert.rejects(
    () => executeJdMcpTool("create_website_preview", { title: LEAKED_TITLE, html: `<main><h1>Audit</h1><p>${LEAKED_HTML}</p></main>` }, { role: "owner", userId: "owner-1", schoolId: "school-1", admin: {} }),
    /model control tokens/i,
  );
  await assert.rejects(
    () => executeJdMcpTool("create_site_project", { title: LEAKED_TITLE, files: [{ path: "index.html", content: LEAKED_HTML }] }, { role: "owner", userId: "owner-1", schoolId: "school-1", admin: {} }),
    /model control tokens/i,
  );
});

test("Responses and Chat Completions streams filter split model control tokens", async () => {
  const deltas = [];
  const responses = await readResponsesStream(streamOf([
    'data: {"type":"response.output_text.delta","delta":"Hello <| mess"}\n\n',
    'data: {"type":"response.output_text.delta","delta":"age|><thin"}\n\n',
    'data: {"type":"response.output_text.delta","delta":"king>world <|tool_call_begin|><|/tool_call|>"}\n\n',
    'data: {"type":"response.completed","response":{"status":"completed","output_text":"Hello <| message|><thinking>world <|tool_call_begin|><|/tool_call|>"}}\n\n',
    "data: [DONE]\n\n",
  ]), (delta) => deltas.push(delta));
  assert.equal(deltas.join(""), "Hello world ");
  assert.equal(responseOutputText(responses), "Hello world");

  const chatDeltas = [];
  const chat = await readChatCompletionsStream(streamOf([
    'data: {"choices":[{"delta":{"content":"Checking<| mess"},"finish_reason":null}]}\n\n',
    'data: {"choices":[{"delta":{"content":"age|><thin"},"finish_reason":null}]}\n\n',
    'data: {"choices":[{"delta":{"content":"king> now <tool_call>"},"finish_reason":null}]}\n\n',
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
    "data: [DONE]\n\n",
  ]), (delta) => chatDeltas.push(delta));
  assert.equal(chatDeltas.join(""), "Checking now ");
  assert.equal(responseOutputText(chat), "Checking now");
});

test("chat replies never display raw control tokens, including legacy stored text", () => {
  const shown = hideRawHtml(`Finished.${LEAKED_HTML}`);
  assert.doesNotMatch(shown, /<\|[^<>]*\|>|<tool_call|<\/?thinking|h:analysis/i);
  const cleaned = stripWebsiteHtmlFromReply(`Finished.${LEAKED_HTML}`);
  assert.doesNotMatch(cleaned, /<\|[^<>]*\|>|<tool_call|<\/?thinking|h:analysis/i);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ELEMENT_EDIT_PROMPT } from "../supabase/functions/_shared/jd-element-edit-prompt.mjs";
import {
  ELEMENT_HTML_LIMIT, extractElementReplacement, isUnsafeElementHtml,
  normalizeElementEditRequest, requestElementEdit,
} from "../supabase/functions/_shared/jd-element-edit.mjs";

const REQUIRED_SENTENCE = "Return ONLY the replacement HTML for this one element. Keep the same tag unless the instruction needs a different one. Keep inline styles. Do not add <html>, <head>, <body>, <style> or <script>. Do not change anything outside this element.";

test("the element-edit prompt module matches prompts/element-edit.md and holds the required rule", () => {
  const source = readFileSync(resolve("prompts/element-edit.md"), "utf8");
  assert.equal(ELEMENT_EDIT_PROMPT, source);
  assert.ok(ELEMENT_EDIT_PROMPT.includes(REQUIRED_SENTENCE));
});

test("the request is capped at 6000 characters and carries only the element, not a whole page", () => {
  const okInput = normalizeElementEditRequest({
    instruction: "make this shorter",
    elementHtml: "<p>Hello</p>",
    description: "p in section#about",
    tokens: { colors: ["#111111", "#111111", "#ffffff"], fonts: ["DM Serif Display"] },
  });
  assert.equal(okInput.ok, true);
  assert.deepEqual(okInput.tokens, { colors: ["#111111", "#ffffff"], fonts: ["DM Serif Display"] });
  const long = normalizeElementEditRequest({ instruction: "make it bold", elementHtml: `<p>${"a".repeat(9000)}</p>` });
  assert.equal(long.elementHtml.length, ELEMENT_HTML_LIMIT);
  assert.equal(normalizeElementEditRequest({ instruction: "", elementHtml: "<p>x</p>" }).error !== undefined, true);
  assert.equal(normalizeElementEditRequest({ instruction: "x", elementHtml: "<p>x</p>" }).ok, undefined);
  const probe = normalizeElementEditRequest({ instruction: "ab", elementHtml: "<p>x</p>" });
  assert.ok(probe.ok, `probe: ${JSON.stringify(probe)}`);
  const twoChars = normalizeElementEditRequest({ instruction: "ab", elementHtml: "<p>x</p>" });
  assert.equal(twoChars.ok, true);
  assert.equal(normalizeElementEditRequest({ instruction: "100", elementHtml: "<p>x</p>" }).ok, true);
  assert.equal(normalizeElementEditRequest({ instruction: "a1", elementHtml: "<p>x</p>" }).ok, true);
  assert.equal(normalizeElementEditRequest({ instruction: "1a", elementHtml: "<p>x</p>" }).ok, true);
  const blank = normalizeElementEditRequest({ instruction: "  ", elementHtml: "<p>x</p>" });
  assert.equal(blank.ok, undefined);
  assert.equal(normalizeElementEditRequest({ instruction: "0", elementHtml: "<p>x</p>" }).ok, undefined);
  assert.equal(normalizeElementEditRequest({ instruction: "x", elementHtml: "<p>x</p>" }).ok, undefined);
  const spaced = normalizeElementEditRequest({ instruction: "  ab  ", elementHtml: "<p>x</p>" });
  assert.equal(spaced.ok, true);
  assert.equal(normalizeElementEditRequest({ instruction: "change it", elementHtml: "not html" }).error !== undefined, true);
});

test("replacement extraction takes one element and rejects unsafe or full-document markup", () => {
  assert.equal(extractElementReplacement('```html\n<h1 style="color:#c2471c">Shorter</h1>\n```').html, '<h1 style="color:#c2471c">Shorter</h1>');
  assert.equal(extractElementReplacement('Here is the new heading: <h1>New</h1>').html, "<h1>New</h1>");
  assert.equal(extractElementReplacement("").error, "The AI returned an empty answer. Nothing was changed.");
  for (const bad of [
    '<p onclick="alert(1)">Hi</p>',
    '<a href="javascript:alert(1)">Go</a>',
    '<script>alert(1)</script>',
    '<iframe src="https://example.com"></iframe>',
    '<style>body{display:none}</style>',
    '<html><body><p>x</p></body></html>',
    '<p>' + "x".repeat(21000) + "</p>",
  ]) {
    assert.ok(extractElementReplacement(bad).error, bad.slice(0, 40));
  }
  assert.equal(isUnsafeElementHtml('<p onmouseover="x">a</p>'), true);
  assert.equal(isUnsafeElementHtml('<p style="color:#111">a</p>'), false);
});

test("requestElementEdit sends only the element context and returns the replacement HTML", async () => {
  let sent = null;
  const fetchImpl = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers };
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '```html\n<h1 style="font-size:44px">Fresh bread, every day</h1>\n```' } }] }),
    };
  };
  const result = await requestElementEdit({
    payload: {
      instruction: "make this shorter",
      elementHtml: "<h1>Fresh bread every morning</h1>",
      description: "h1 in section#hero",
      tokens: { colors: ["#b4491e"], fonts: ["DM Serif Display"] },
    },
    env: (name) => (name === "OPENROUTER_API_KEY" ? "test-key" : name === "JD_MODEL_NAME" ? "test/model" : ""),
    fetchImpl,
  });
  assert.equal(result.ok, true);
  assert.equal(result.html, '<h1 style="font-size:44px">Fresh bread, every day</h1>');
  assert.equal(sent.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(sent.headers.Authorization, "Bearer test-key");
  const user = JSON.parse(sent.body.messages[1].content);
  assert.deepEqual(Object.keys(user).sort(), ["element_description", "element_html", "instruction", "page_tokens"]);
  assert.equal(JSON.stringify(user).includes("<!doctype"), false);
  const system = sent.body.messages[0].content;
  assert.ok(system.includes(REQUIRED_SENTENCE));
});

test("requestElementEdit rejects an unsafe model answer with the exact user message", async () => {
  const result = await requestElementEdit({
    payload: { instruction: "add a button", elementHtml: "<p>Hi</p>", description: "p in section#hero" },
    env: (name) => (name === "OPENROUTER_API_KEY" ? "test-key" : ""),
    fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '<button onclick="run()">Go</button>' } }] }) }),
  });
  assert.equal(result.error, "The AI returned unsafe markup. Nothing was changed.");
  assert.equal(result.status, 422);
});

test("requestElementEdit reports missing configuration and provider errors", async () => {
  const noKey = await requestElementEdit({
    payload: { instruction: "make this shorter", elementHtml: "<p>Hi</p>" },
    env: () => "",
    fetchImpl: async () => { throw new Error("should not be called"); },
  });
  assert.equal(noKey.status, 503);
  const providerDown = await requestElementEdit({
    payload: { instruction: "make this shorter", elementHtml: "<p>Hi</p>" },
    env: (name) => (name === "OPENROUTER_API_KEY" ? "test-key" : ""),
    fetchImpl: async () => ({ ok: false, status: 502, json: async () => ({}) }),
  });
  assert.equal(providerDown.error, "JD could not edit the element right now. Nothing was changed.");
  assert.equal(providerDown.status, 502);
});

// JSDOM suite for a business's page (December 2026): its lists never say
// "Loading chats…" for good. supabase.functions.invoke has no deadline, so a
// request that stalled on a phone left the chats panel loading forever with
// no error and no Retry. Each list now settles within its deadline (one quiet
// retry, then a message with Retry), only the newest answer is shown, and the
// chat beside the list keeps it current. The chat itself is stubbed here: its
// own suites cover it.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { transformWithOxc } from "vite";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";

mkdirSync("node_modules/.cache", { recursive: true });
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/business-workspace-`);
after(() => rmSync(temp, { recursive: true, force: true }));

const staged = new Set();
async function stageModule(absPath) {
  if (staged.has(absPath)) return;
  staged.add(absPath);
  const rel = absPath.slice(process.cwd().length + 1);
  const mapExt = (p) => (p.endsWith(".json") ? p + ".mjs" : p.replace(/\.jsx$/, ".mjs"));
  const outPath = resolve(temp, mapExt(rel));
  mkdirSync(dirname(outPath), { recursive: true });
  if (absPath.endsWith("supabaseClient.js")) {
    writeFileSync(outPath, "export const supabase = { functions: { invoke: (...args) => globalThis.__jdInvokeImpl(...args) } };\n");
    return;
  }
  if (absPath.endsWith("src/chat/ChatHome.jsx")) {
    writeFileSync(outPath, [
      'import React from "react";',
      "export function ChatHome(props) {",
      "  globalThis.__chatHomeProps = props;",
      '  return React.createElement("div", { "data-chat-home": props.businessId || "" }, "Chat");',
      "}",
      "",
    ].join("\n"));
    return;
  }
  if (absPath.endsWith(".json")) {
    writeFileSync(outPath, `export default ${readFileSync(absPath, "utf8")};`);
    return;
  }
  let source = readFileSync(absPath, "utf8");
  source = source.replace(/^\s*import\s+['"][^'"]+\.css['"];?\s*$/gm, "");
  const matches = [...source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)];
  for (const [, spec] of matches) {
    let target = resolve(dirname(absPath), spec);
    for (const ext of [".jsx", ".mjs", ".js", ".json"]) if (!existsSync(target) && existsSync(target + ext)) target += ext;
    if (existsSync(target) && target.startsWith(process.cwd())) {
      await stageModule(target);
      const targetOut = resolve(temp, mapExt(target.slice(process.cwd().length + 1)));
      source = source.replaceAll(`'${spec}'`, `'${pathToFileURL(targetOut).href}'`);
      source = source.replaceAll(`"${spec}"`, `"${pathToFileURL(targetOut).href}"`);
    }
  }
  if (absPath.endsWith(".jsx")) {
    const transformed = await transformWithOxc(source, absPath, { jsx: { runtime: "classic" } });
    writeFileSync(outPath, transformed.code);
  } else {
    writeFileSync(outPath, source);
  }
}

await stageModule(resolve("src/shell/BusinessWorkspace.jsx"));
await stageModule(resolve("src/lib/edge-invoke.mjs"));
const { BusinessWorkspace } = await import(pathToFileURL(resolve(temp, "src/shell/BusinessWorkspace.mjs")).href);
// The staged copy the workspace imports, so a test can answer its confirm dialogs.
const { ConfirmCtx } = await import(pathToFileURL(resolve(temp, "src/contexts/confirm.mjs")).href);
const { invokeWithin, invokeWithRetry, isTransientInvokeError, edgeInvokeTiming } = await import(pathToFileURL(resolve(temp, "src/lib/edge-invoke.mjs")).href);

// Short waits so the suite runs in milliseconds; production waits 15 s.
edgeInvokeTiming.timeoutMs = 40;
edgeInvokeTiming.retryDelayMs = 10;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const settle = (ms = 0) => act(async () => { await sleep(ms); });
const STALL = () => new Promise(() => {});
const ok = (data) => ({ data, error: null });

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/businesses" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = dom.window.document.getElementById("root");
  const root = createRoot(container);
  return {
    container,
    cleanup() {
      act(() => root.unmount());
      dom.window.close();
    },
    async render({ confirm, ...extraProps } = {}) {
      await act(async () => {
        const workspace = React.createElement(BusinessWorkspace, {
          business: { id: "biz-1", name: "NaijaHaul Logistics Limited", industry: "Trucking and logistics", status: "active" },
          user: { id: "user-1", school_id: "org-1", name: "Kaine" },
          notify: () => {},
          onBack: () => {},
          onOpenChats: () => {},
          ...extraProps,
        });
        root.render(confirm ? React.createElement(ConfirmCtx.Provider, { value: confirm }, workspace) : workspace);
      });
    },
  };
}

// Routes each action to its own handler and counts the calls.
function backend(handlers) {
  const calls = [];
  globalThis.__jdInvokeImpl = (fn, options) => {
    assert.equal(fn, "jd-automation");
    const action = options?.body?.action;
    calls.push(action);
    const handler = handlers[action];
    if (!handler) return Promise.resolve(ok({}));
    return handler(calls.filter((name) => name === action).length, options);
  };
  return { count: (action) => calls.filter((name) => name === action).length };
}
const text = (env) => env.container.textContent;
const alerts = (env) => [...env.container.querySelectorAll("[role='alert']")].map((node) => node.textContent);
const button = (env, label) => [...env.container.querySelectorAll("button")].find((node) => node.textContent.trim() === label || node.getAttribute("aria-label") === label);
const threadTitles = (env) => [...env.container.querySelectorAll(".business-thread-title")].map((node) => node.textContent);

test("invokeWithin settles within its deadline and aborts a stalled request", async () => {
  let seen = null;
  const answering = { functions: { invoke: async (name, options) => { seen = { name, options }; return ok({ conversations: [] }); } } };
  assert.deepEqual(await invokeWithin(answering, "jd-automation", { action: "history.list" }), ok({ conversations: [] }));
  assert.equal(seen.name, "jd-automation");
  assert.deepEqual(seen.options.body, { action: "history.list" });
  assert.ok(seen.options.signal && seen.options.signal.aborted === false, "the request can be aborted");

  let signal = null;
  const stalled = { functions: { invoke: (name, options) => { signal = options.signal; return STALL(); } } };
  const started = Date.now();
  const late = await invokeWithin(stalled, "jd-automation", {}, { timeoutMs: 30 });
  assert.equal(late.data, null);
  assert.equal(late.error.timedOut, true);
  assert.ok(Date.now() - started < 1000, "it does not wait for the stalled request");
  assert.equal(signal.aborted, true, "the stalled request is aborted");

  const throwing = { functions: { invoke: () => { throw new Error("no network"); } } };
  assert.equal((await invokeWithin(throwing, "jd-automation", {})).error.message, "no network");
  const rejecting = { functions: { invoke: () => Promise.reject(new Error("dropped")) } };
  assert.equal((await invokeWithin(rejecting, "jd-automation", {})).error.message, "dropped");
});

test("only a timeout, a dropped connection or a server error is retried, once", async () => {
  for (const error of [{ timedOut: true }, { name: "FunctionsFetchError" }, { name: "FunctionsRelayError" }, { context: { status: 503 } }, { context: { status: 500 } }, { status: 429 }]) {
    assert.equal(isTransientInvokeError(error), true, JSON.stringify(error));
  }
  for (const error of [null, undefined, { context: { status: 401 } }, { context: { status: 403 } }, { context: { status: 404 } }, { message: "Invalid request" }]) {
    assert.equal(isTransientInvokeError(error), false, JSON.stringify(error));
  }
  let calls = 0;
  const flaky = { functions: { invoke: async () => (++calls === 1 ? { data: null, error: { name: "FunctionsFetchError" } } : ok({ projects: [1] })) } };
  assert.deepEqual(await invokeWithRetry(flaky, "jd-automation", {}), ok({ projects: [1] }));
  assert.equal(calls, 2);
  calls = 0;
  const refusing = { functions: { invoke: async () => { calls += 1; return { data: null, error: { context: { status: 403 } } }; } } };
  assert.equal((await invokeWithRetry(refusing, "jd-automation", {})).error.context.status, 403);
  assert.equal(calls, 1, "a refusal is not retried");
  calls = 0;
  const stalled = { functions: { invoke: () => { calls += 1; return STALL(); } } };
  assert.equal((await invokeWithRetry(stalled, "jd-automation", {})).error.timedOut, true);
  assert.equal(calls, 2, "a stalled read is tried twice, then reported");
});

test("a stalled chat list stops loading, says so, and Retry loads it", async () => {
  const server = backend({
    "history.list": (n) => (n <= 2 ? STALL() : Promise.resolve(ok({ conversations: [{ id: "c1", title: "Fleet pricing for Q1", updated_at: "2026-12-08T10:00:00Z" }] }))),
    "projects.list": () => Promise.resolve(ok({ projects: [] })),
  });
  const env = setupDom();
  try {
    await env.render();
    assert.match(text(env), /Loading chats…/);
    assert.match(text(env), /No initiatives in this business yet\./, "initiatives answered while the chats stalled");
    await settle(250);
    assert.doesNotMatch(text(env), /Loading chats…/, "the panel does not load for good");
    assert.equal(server.count("history.list"), 2, "the stalled read was retried once, quietly");
    assert.deepEqual(alerts(env), ["Chats are taking too long to load. Check your connection, then retry.Retry"]);
    await act(async () => { Simulate.click(button(env, "Retry")); });
    await settle(20);
    assert.deepEqual(threadTitles(env), ["Fleet pricing for Q1"]);
    assert.deepEqual(alerts(env), []);
    assert.equal(server.count("history.list"), 3);
  } finally {
    env.cleanup();
  }
});

test("a dropped request is retried quietly; a refusal is shown at once", async () => {
  let server = backend({
    "history.list": (n) => Promise.resolve(n === 1 ? { data: null, error: { name: "FunctionsFetchError", message: "Failed to send a request" } } : ok({ conversations: [{ id: "c1", title: "Driver onboarding" }] })),
    "projects.list": () => Promise.resolve(ok({ projects: [] })),
  });
  let env = setupDom();
  try {
    await env.render();
    await settle(60);
    assert.deepEqual(threadTitles(env), ["Driver onboarding"]);
    assert.deepEqual(alerts(env), []);
    assert.equal(server.count("history.list"), 2);
  } finally {
    env.cleanup();
  }

  server = backend({
    "history.list": () => Promise.resolve({ data: null, error: { name: "FunctionsHttpError", context: { status: 403 } } }),
    "projects.list": () => Promise.resolve(ok({ projects: [] })),
  });
  env = setupDom();
  try {
    await env.render();
    await settle(60);
    assert.deepEqual(alerts(env), ["Chats could not be loadedRetry"]);
    assert.equal(server.count("history.list"), 1, "a refusal is not retried");
  } finally {
    env.cleanup();
  }
});

test("the chat beside the list keeps it current, and a late answer cannot overwrite it", async () => {
  let answerLate;
  backend({
    "history.list": (n) => (n === 1 ? new Promise((done) => { answerLate = done; }) : STALL()),
    "projects.list": () => Promise.resolve(ok({ projects: [] })),
  });
  const env = setupDom();
  try {
    await env.render();
    const chat = globalThis.__chatHomeProps;
    assert.equal(chat.businessId, "biz-1", "the chat is scoped to the business");
    assert.equal(typeof chat.onConversationsChange, "function");
    assert.match(text(env), /Loading chats…/);
    // The chat read the same list (or a message started a new chat).
    await act(async () => { chat.onConversationsChange([{ id: "c9", title: "Started in the chat" }, null, { title: "no id" }]); });
    assert.deepEqual(threadTitles(env), ["Started in the chat"]);
    assert.doesNotMatch(text(env), /Loading chats…/);
    // The panel's own, older request answers afterwards with an older list.
    await act(async () => { answerLate(ok({ conversations: [{ id: "old", title: "Stale list" }] })); });
    await settle(150);
    assert.deepEqual(threadTitles(env), ["Started in the chat"], "the newer list stays");
    assert.deepEqual(alerts(env), [], "a superseded request reports nothing");
  } finally {
    env.cleanup();
  }
});

test("initiatives and memory never load for good either", async () => {
  const server = backend({
    "history.list": () => Promise.resolve(ok({ conversations: [] })),
    "projects.list": (n) => (n <= 2 ? STALL() : Promise.resolve(ok({ projects: [{ id: "p1", name: "Lagos to Kano route" }] }))),
    "businesses.memory.list": (n) => (n <= 2 ? STALL() : Promise.resolve(ok({ memories: [{ id: "m1", memory_key: "fleet", content: "We run 14 trucks." }] }))),
  });
  const env = setupDom();
  try {
    await env.render();
    await settle(250);
    assert.match(text(env), /No chats in this business yet\./);
    assert.deepEqual(alerts(env), ["Initiatives are taking too long to load. Check your connection, then retry.Retry"]);
    await act(async () => { Simulate.click(button(env, "Retry")); });
    await settle(20);
    assert.match(text(env), /Lagos to Kano route/);
    assert.equal(server.count("projects.list"), 3);

    await act(async () => { Simulate.click(button(env, "Business memory")); });
    assert.match(text(env), /Loading memory…/);
    await settle(250);
    assert.doesNotMatch(text(env), /Loading memory…/);
    assert.deepEqual(alerts(env), ["Memory is taking too long to load. Check your connection, then retry.Retry"]);
    await act(async () => { Simulate.click(button(env, "Retry")); });
    await settle(20);
    assert.match(text(env), /We run 14 trucks\./);
    assert.deepEqual(alerts(env), []);
  } finally {
    env.cleanup();
  }
});

test("the memory panel shows the workspace notes JD uses here, in plain words, and forgets one everywhere", async () => {
  const forgets = [];
  const server = backend({
    "history.list": () => Promise.resolve(ok({ conversations: [] })),
    "projects.list": () => Promise.resolve(ok({ projects: [] })),
    "businesses.memory.list": () => Promise.resolve(ok({
      memories: [{ id: "m1", memory_key: "sales.focus", category: "business_context", content: "Haulage contracts with FMCG distributors." }],
      workspaceMemories: [{ id: "w1", memory_key: "operations.startup_model_decision", category: "operations_decision", confidence: "assumption", content: "Start asset-light with owner-driver trucks." }],
    })),
    "businesses.memory.forget": (_count, options) => { forgets.push(options.body); return Promise.resolve(ok({ forgotten: true })); },
  });
  const env = setupDom();
  try {
    let confirmed = null;
    await env.render({ confirm: async (request) => { confirmed = request; return true; } });
    await settle(20);
    await act(async () => { Simulate.click(button(env, "Business memory")); });
    await settle(20);
    assert.match(text(env), /Haulage contracts with FMCG distributors\./);
    assert.match(text(env), /Workspace notes JD also uses here/);
    assert.match(text(env), /Start asset-light with owner-driver trucks\./);
    const labels = [...env.container.querySelectorAll(".business-memory-cat")].map((node) => node.textContent);
    assert.deepEqual(labels, ["business context", "operations decision · assumption"], "categories in plain words, never codes");
    assert.doesNotMatch(text(env), /operations_decision|business_context|startup_model_decision/);

    await act(async () => { Simulate.click(button(env, "Forget this workspace note everywhere")); });
    await settle(20);
    assert.equal(confirmed.title, "Forget this workspace note?");
    assert.match(confirmed.message, /every chat, for all your businesses/);
    assert.deepEqual(forgets, [{ action: "businesses.memory.forget", businessId: "biz-1", memoryId: "w1", scope: "workspace" }]);
    assert.doesNotMatch(text(env), /Workspace notes JD also uses here/, "the group goes with its last note");
    assert.match(text(env), /Haulage contracts with FMCG distributors\./, "the business's own facts stay");
    assert.equal(server.count("businesses.memory.forget"), 1);
  } finally {
    env.cleanup();
  }
});

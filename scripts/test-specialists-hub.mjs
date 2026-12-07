// JSDOM interaction suite for the Specialists page: the states the Chromium
// geometry suite does not reach — an older server without hiring, a server
// whose database half of the release is missing (named as such, then
// re-checked in place once it lands), a manager
// who can see but not approve, a failed approval retried without creating a
// second hire, and the Stop confirmation.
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
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/specialists-hub-`);
after(() => rmSync(temp, { recursive: true, force: true }));

const staged = new Set();
async function stageModule(absPath) {
  if (staged.has(absPath)) return;
  staged.add(absPath);
  const rel = absPath.slice(process.cwd().length + 1);
  const mapExt = (p) => (p.endsWith(".json") ? `${p}.mjs` : p.replace(/\.jsx$/, ".mjs"));
  const outPath = resolve(temp, mapExt(rel));
  mkdirSync(dirname(outPath), { recursive: true });
  if (absPath.endsWith("supabaseClient.js")) {
    writeFileSync(outPath, "export const supabase = { functions: { invoke: (...args) => globalThis.__jdInvokeImpl(...args) } };\n");
    return;
  }
  if (absPath.endsWith(".json")) {
    writeFileSync(outPath, `export default ${readFileSync(absPath, "utf8")};`);
    return;
  }
  let source = readFileSync(absPath, "utf8");
  source = source.replace(/^\s*import\s+['"][^'"]+\.css['"];?\s*$/gm, "");
  for (const [, spec] of [...source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)]) {
    let target = resolve(dirname(absPath), spec);
    for (const ext of [".jsx", ".mjs", ".js", ".json"]) if (!existsSync(target) && existsSync(target + ext)) target += ext;
    if (existsSync(target) && target.startsWith(process.cwd())) {
      await stageModule(target);
      const href = pathToFileURL(resolve(temp, mapExt(target.slice(process.cwd().length + 1)))).href;
      source = source.replaceAll(`'${spec}'`, `'${href}'`).replaceAll(`"${spec}"`, `"${href}"`);
    }
  }
  writeFileSync(outPath, absPath.endsWith(".jsx") ? (await transformWithOxc(source, absPath, { jsx: { runtime: "classic" } })).code : source);
}

await stageModule(resolve("src/specialists/SpecialistsHub.jsx"));
await stageModule(resolve("src/contexts/confirm.jsx"));
const { SpecialistsHub } = await import(pathToFileURL(resolve(temp, "src/specialists/SpecialistsHub.mjs")).href);
const { ConfirmProvider } = await import(pathToFileURL(resolve(temp, "src/contexts/confirm.mjs")).href);

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/specialists" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(dom.window.document.getElementById("root"));
  return { dom, root, cleanup() { act(() => root.unmount()); dom.window.close(); } };
}
const flush = () => act(async () => { for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0)); });
const byText = (selector, text) => [...document.querySelectorAll(selector)].find((el) => el.textContent.trim() === text);
const failure = (message, extra = {}) => ({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: { json: async () => ({ error: message, ...extra }) } } });
const listing = (over = {}) => ({ data: { hiring: { hires: [], can_hire: true, rate_minor_per_hour: 150000, currency: "NGN", spend_ceiling_seconds: 3600, subscription_status: "active", charging_enabled: false, ...over } } });
const HIRE = { hire_id: "hire-1", status: "active", specialist_role: "software_engineer", brief: "Plan the architecture and a staged build for our attendance SaaS MVP.",
  cadence: "weekly", round_seconds: 3600, daily_cap_seconds: 3600, ends_at: "2027-01-05T09:00:00Z", next_run_at: "2026-12-13T09:00:00Z", used_today_seconds: 0,
  conversation_id: "conv-1", last_round: { round_number: 2, run_status: "completed" }, updated_at: "2026-12-06T09:00:00Z" };

async function render(env, impl, { withConfirm = false, notify = () => {} } = {}) {
  const calls = [];
  globalThis.__jdInvokeImpl = async (name, options) => { calls.push(options.body); return impl(options.body, calls); };
  const hub = React.createElement(SpecialistsHub, { businesses: [], notify, onOpenChat: () => {} });
  act(() => env.root.render(withConfirm ? React.createElement(ConfirmProvider, null, hub) : hub));
  await flush();
  return calls;
}

test("an older server without hiring explains itself and disables hiring", async () => {
  const env = setupDom();
  try {
    await render(env, () => failure("Unsupported action"));
    assert.match(document.querySelector(".jd-specialists-notice").textContent, /needs the latest server update/);
    assert.equal(document.querySelector('[role="alert"]'), null, "an unreleased feature is not an error");
    const buttons = [...document.querySelectorAll(".jd-specialist-hire")];
    assert.equal(buttons.length, 8);
    assert.ok(buttons.every((button) => button.disabled));
  } finally { env.cleanup(); }
});

test("a missing database update is named as such, and Check again picks up the fix in place", async () => {
  // Production on 6 December 2026: the server functions were live, the
  // database half was not. The page said "server update", which was already on.
  const env = setupDom();
  try {
    let migrated = false;
    const calls = await render(env, (body) => (body.action !== "agent.hire.list" ? failure("unexpected")
      : migrated ? listing()
        : failure("Specialist hiring needs a database update that hasn't been applied yet. Nothing was changed.", { releaseEnabled: false })));
    const notice = document.querySelector(".jd-specialists-notice");
    assert.match(notice.textContent, /waiting for its database update, which hasn't been applied yet/);
    assert.doesNotMatch(notice.textContent, /server update/, "a live server update is never blamed");
    assert.equal(notice.getAttribute("role"), "status");
    assert.equal(document.querySelector('[role="alert"]'), null);
    assert.ok([...document.querySelectorAll(".jd-specialist-hire")].every((button) => button.disabled));

    migrated = true;
    act(() => Simulate.click(byText(".jd-specialists-notice button", "Check again")));
    await flush();
    assert.equal(calls.filter((c) => c.action === "agent.hire.list").length, 2, "Check again asks the server once more");
    assert.equal(document.querySelector(".jd-specialists-notice"), null, "the notice clears once hiring is live");
    const buttons = [...document.querySelectorAll(".jd-specialist-hire")];
    assert.equal(buttons.length, 8);
    assert.ok(buttons.every((button) => !button.disabled), "every Hire button is enabled");
  } finally { env.cleanup(); }
});

test("hiring switched off for the workspace says exactly that", async () => {
  const env = setupDom();
  try {
    await render(env, () => failure("Specialist hiring isn't switched on for this workspace yet.", { releaseEnabled: false }));
    const text = document.querySelector(".jd-specialists-notice").textContent;
    assert.match(text, /isn't switched on for this workspace yet/);
    assert.doesNotMatch(text, /server update|database update/);
  } finally { env.cleanup(); }
});

test("a manager can open the form but only an owner or admin can approve", async () => {
  const env = setupDom();
  try {
    const calls = await render(env, (body) => (body.action === "agent.hire.list" ? listing({ can_hire: false }) : failure("unexpected")));
    assert.match(document.body.textContent, /Only a workspace owner or admin can approve specialist time/);
    act(() => Simulate.click(document.querySelector('[aria-label="Hire Market Research Analyst"]')));
    const dialog = document.querySelector('[role="dialog"]');
    assert.equal(dialog.getAttribute("aria-labelledby"), "jd-hire-title");
    assert.equal(document.getElementById("jd-hire-title").textContent, "Market Research Analyst");
    assert.ok(byText(".jd-hire-footer button", "Approve schedule").disabled);
    assert.equal(calls.filter((c) => c.action === "agent.hire.create").length, 0);
  } finally { env.cleanup(); }
});

test("a failed approval shows the server's reason and a retry reuses its request, so it can never hire twice", async () => {
  const env = setupDom();
  try {
    let attempts = 0;
    const calls = await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing();
      attempts += 1;
      return attempts < 3 ? failure("Time per round is above this workspace's agent-time limit. Choose a shorter round or raise the limit in Settings.") : { data: { hire: { ...HIRE, hire_id: "hire-9" }, round: { outcome: "dispatched" } } };
    });
    act(() => Simulate.click(document.querySelector('[aria-label="Hire Finance & Forecast Analyst"]')));
    const textarea = document.querySelector(".jd-hire-sheet textarea");
    act(() => { textarea.value = "Update our cash-flow forecast every week from the figures in this brief."; Simulate.change(textarea); });
    act(() => Simulate.change(document.querySelector('input[name="jd-hire-cadence"][value="weekly"]'), { target: { checked: true } }));
    await act(async () => { Simulate.submit(document.querySelector(".jd-hire-sheet")); });
    await flush();
    assert.match(document.querySelector(".jd-hire-error").textContent, /agent-time limit/);
    assert.equal(document.querySelector(".jd-hire-error").getAttribute("role"), "alert");
    await act(async () => { Simulate.submit(document.querySelector(".jd-hire-sheet")); });
    await flush();
    const creates = calls.filter((c) => c.action === "agent.hire.create");
    assert.equal(creates.length, 2);
    assert.equal(creates[1].requestId, creates[0].requestId, "retrying the same approval reuses its request identifier");
    assert.deepEqual([creates[0].cadence, creates[0].specialist, creates[0].roundSeconds, creates[0].dailyCapSeconds], ["weekly", "finance_analyst", 1800, 14400]);
    act(() => { textarea.value = "Update our cash-flow forecast every week from the latest figures."; Simulate.change(textarea); });
    await act(async () => { Simulate.submit(document.querySelector(".jd-hire-sheet")); });
    await flush();
    const third = calls.filter((c) => c.action === "agent.hire.create")[2];
    assert.notEqual(third.requestId, creates[0].requestId, "a changed approval is a new request");
    assert.equal(document.querySelector('[role="dialog"]'), null, "the sheet closes once the hire is approved");
  } finally { env.cleanup(); }
});

test("stopping a hire asks first; cancelling sends nothing", async () => {
  const env = setupDom();
  try {
    const notes = [];
    let current = HIRE;
    const calls = await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing({ hires: [current] });
      if (body.action === "agent.hire.stop") { current = { ...HIRE, status: "stopped" }; return { data: { hire: current, round: null } }; }
      return failure("unexpected");
    }, { withConfirm: true, notify: (message) => notes.push(message) });
    assert.equal(document.querySelector(".jd-hire-status").textContent, "Next round on Sun 13 Dec");
    await act(async () => { Simulate.click(document.querySelector('[aria-label="Stop Frontend Developer Agent"]')); });
    await flush();
    assert.ok(document.querySelector('[role="dialog"][aria-label="Stop Frontend Developer Agent?"]'));
    await act(async () => { Simulate.click(byText('[role="dialog"] button', "Cancel")); });
    await flush();
    assert.equal(calls.filter((c) => c.action === "agent.hire.stop").length, 0);
    await act(async () => { Simulate.click(document.querySelector('[aria-label="Stop Frontend Developer Agent"]')); });
    await flush();
    await act(async () => { Simulate.click(byText('[role="dialog"] button', "Stop")); });
    await flush();
    const stops = calls.filter((c) => c.action === "agent.hire.stop");
    assert.equal(stops.length, 1);
    assert.deepEqual([stops[0].confirm, stops[0].hireId], [true, "hire-1"]);
    assert.equal(document.querySelector(".jd-hire-status").textContent, "Stopped");
    assert.deepEqual(notes, ["Frontend Developer Agent has stopped."]);
  } finally { env.cleanup(); }
});

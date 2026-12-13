// JSDOM interaction suite for the Specialists page: the states the Chromium
// geometry suite does not reach — an older server without hiring, a server
// whose database half of the release is missing (named as such, then
// re-checked in place once it lands), a manager
// who can see but not approve, a failed approval retried without creating a
// second hire, the Stop confirmation, and every specialist and team run
// (filters, show all, opening a run's chat, the empty list, and the list's
// absence before its database update).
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
  for (const [, spec] of [...source.matchAll(/(?:from\s+|import\(\s*)['"](\.[^'"]+)['"]/g)]) {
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
const listing = (over = {}) => ({ data: { hiring: { hires: [], can_hire: true, pricing_policy: "specialist-report-v1", price_per_report_minor: 50000, rate_minor_per_hour: 150000, currency: "NGN", spend_ceiling_seconds: 3600, subscription_status: "active", charging_enabled: false, ...over } } });
// The next round is ten days away and the hire ends in a month, whatever day
// the suite runs, so the card always shows the round as a date.
const DAY_MS = 86400000;
const atNine = (days) => { const at = new Date(Date.now() + days * DAY_MS); at.setUTCHours(9, 0, 0, 0); return at; };
const NEXT_ROUND = atNine(10);
const NEXT_ROUND_TEXT = `Next round on ${NEXT_ROUND.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`;
const HIRE = { hire_id: "hire-1", status: "active", specialist_role: "software_engineer", brief: "Plan the architecture and a staged build for our attendance SaaS MVP.",
  cadence: "weekly", round_seconds: 3600, daily_cap_seconds: 3600, ends_at: atNine(30).toISOString(), next_run_at: NEXT_ROUND.toISOString(), used_today_seconds: 0,
  conversation_id: "conv-1", last_round: { round_number: 2, run_status: "completed" }, updated_at: "2026-12-06T09:00:00Z" };

async function render(env, impl, { withConfirm = false, notify = () => {}, onOpenChat = () => {} } = {}) {
  const calls = [];
  globalThis.__jdInvokeImpl = async (name, options) => { calls.push(options.body); return impl(options.body, calls); };
  const hub = React.createElement(SpecialistsHub, { businesses: [], notify, onOpenChat });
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
    assert.equal(buttons.length, 9, "one Hire button for each of the nine specialists");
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
    assert.equal(buttons.length, 9, "one Hire button for each of the nine specialists");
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
      return attempts < 3 ? failure("The cap per round is above this workspace's agent-time limit. Choose a lower cap or raise the limit in Settings.") : { data: { hire: { ...HIRE, hire_id: "hire-9" }, round: { outcome: "dispatched" } } };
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
    assert.equal(document.querySelector(".jd-hire-status").textContent, NEXT_ROUND_TEXT);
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

// Runs as jd_specialist_run_feed sends them: work in progress first, then the newest.
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const RUNS = [
  { id: "p:live", kind: "specialist", status: "running", specialist_role: "security_reviewer", task: "Review how we store pupil data and list the risks to fix first.", created_at: ago(3), started_at: ago(3), allocated_seconds: 1800, billable: true, conversation_id: "conv-live" },
  { id: "p:round", kind: "hire_round", status: "finished", specialist_role: "software_engineer", hire_id: "hire-1", round_number: 1, task: "Turn our attendance app idea into screens", created_at: ago(70), used_seconds: 3, billable: true, conversation_id: "conv-hire", business_id: "biz-1", business_name: "Nexus Technologies Nigeria" },
  { id: "p:failed", kind: "specialist", status: "failed", outcome: "run_ended_before_start", specialist_role: "software_engineer", task: "Architecture, data model and a staged build plan.", created_at: ago(1500), used_seconds: 0, billable: true, conversation_id: "conv-2" },
  { id: "t:plan", kind: "team_plan", status: "finished", team_name: "Market Research & Strategy Team", team_size: 2, task: "So let's use the research specialist to research the market.", created_at: ago(2500), used_seconds: 93, billable: false, conversation_id: "conv-3" },
  { id: "p:lead", kind: "team", status: "failed", outcome: "run_ended_before_start", specialist_role: "software_engineer", team_name: "Full Product Launch Team", task: "Coordinate a structured plan using the Full Product Launch Team.", created_at: ago(9000), used_seconds: 0, billable: true, conversation_id: "conv-4" },
  { id: "w:squad", kind: "team", status: "partial", outcome: "some_members_failed", team_name: "Launch Squad", team_size: 2, members: [{ name: "Market Research Analyst", status: "report_returned" }, { name: "Finance & Forecast Analyst", status: "failed" }], task: "Size the Lagos market.", created_at: ago(9500), billable: false, conversation_id: "conv-5" },
  { id: "s:old", kind: "specialist", status: "finished", specialist_role: "finance_analyst", task: "Use agents", created_at: ago(20000), used_seconds: 16, billable: false, conversation_id: null },
];
const titles = () => [...document.querySelectorAll(".jd-run-card h3")].map((h) => h.textContent.trim());

test("every specialist and team run is listed with its status, when it ran, and its chat", async () => {
  const env = setupDom();
  try {
    const opened = [];
    await render(env, (body) => (body.action === "agent.hire.list" ? listing({ runs: RUNS, runs_total: 31 }) : failure("unexpected")), { onOpenChat: (chat) => opened.push(chat) });
    const section = document.querySelector('section[aria-labelledby="jd-run-feed-title"]');
    assert.ok(section, "the runs have their own section");
    assert.equal(document.getElementById("jd-run-feed-title").textContent, "Specialist and team runs");
    const order = [...document.querySelectorAll(".jd-specialists-section h2")].map((h) => h.id);
    assert.deepEqual(order, ["jd-run-feed-title", "jd-roster-title"], "runs come before the roster");
    assert.equal(section.querySelector(".jd-run-feed-summary").textContent, "31 runs · 1 working now", "the summary counts every run, not just those loaded");
    assert.deepEqual(titles(), ["Security Review Agent", "Frontend Developer Agent", "Frontend Developer Agent", "Market Research & Strategy TeamTeam", "Full Product Launch TeamTeam"], "five runs show at first");
    const cards = [...document.querySelectorAll(".jd-run-card")];
    assert.deepEqual(cards.map((card) => card.dataset.tone), ["working", "done", "attention", "done", "attention"]);
    assert.deepEqual(cards.map((card) => card.querySelector(".jd-run-status").textContent), ["Working now", "Finished", "Didn't finish", "Finished", "Didn't finish"]);
    assert.equal(cards[1].querySelector(".jd-run-source").textContent, "Hired · round 1");
    assert.match(cards[1].querySelector(".jd-run-meta").textContent, /^Today at \d\d:\d\d · 3 s of specialist time · Nexus Technologies Nigeria$|^Yesterday at \d\d:\d\d · 3 s of specialist time · Nexus Technologies Nigeria$/);
    assert.equal(cards[2].querySelector(".jd-run-detail").textContent, "It stopped before the specialist started, so no time was used.");
    assert.equal(cards[3].querySelector(".jd-run-source").textContent, "Team plan by JD · 2 specialists");
    assert.equal(cards[3].querySelector(".jd-run-badge").textContent, "Team");
    assert.equal(cards[4].querySelector(".jd-run-source").textContent, "Team run · led by Frontend Developer Agent");
    assert.match(cards[0].querySelector(".jd-run-meta").textContent, /^Started (today|yesterday) at /);
    const names = [...section.querySelectorAll(".jd-run-actions button")].map((b) => b.getAttribute("aria-label"));
    assert.equal(new Set(names).size, names.length, `each Open chat button has its own name: ${names}`);
    assert.ok(names.every((name) => name.startsWith("Open chat for ")), "the name starts with the visible label");
    assert.match(names[1], /^Open chat for Frontend Developer Agent, round 1, /);
    act(() => Simulate.click(cards[1].querySelector(".jd-run-actions button")));
    assert.deepEqual(opened, [{ id: "conv-hire", business_id: "biz-1" }], "Open chat goes to the run's chat and its business");
  } finally { env.cleanup(); }
});

test("runs filter by specialists and teams, and Show all reveals the rest", async () => {
  const env = setupDom();
  try {
    await render(env, (body) => (body.action === "agent.hire.list" ? listing({ runs: RUNS, runs_total: RUNS.length }) : failure("unexpected")));
    const group = document.querySelector('[role="group"][aria-label="Show runs"]');
    const buttons = [...group.querySelectorAll("button")];
    assert.deepEqual(buttons.map((b) => b.textContent.replace(/\s+/g, " ").trim()), ["All 7", "Specialists 4", "Teams 3"]);
    assert.deepEqual(buttons.map((b) => b.getAttribute("aria-pressed")), ["true", "false", "false"]);
    const more = byText(".jd-run-feed-more", "Show all 7 runs");
    assert.equal(more.getAttribute("aria-expanded"), "false");
    assert.equal(more.getAttribute("aria-controls"), "jd-run-list");
    act(() => Simulate.click(more));
    assert.equal(document.querySelectorAll(".jd-run-card").length, 7);
    const squad = [...document.querySelectorAll(".jd-run-card")][5];
    assert.equal(squad.querySelector(".jd-run-status").textContent, "Partly finished");
    assert.match(squad.textContent, /Market Research Analyst: report back · Finance & Forecast Analyst: no report/);
    const legacy = [...document.querySelectorAll(".jd-run-card")][6];
    assert.equal(legacy.querySelector(".jd-run-source").textContent, "From a chat");
    assert.match(legacy.querySelector(".jd-run-meta").textContent, / · took 16 s$/, "an older run without a price shows how long it took");
    assert.equal(legacy.querySelector(".jd-run-actions"), null, "a run whose chat is gone has no Open chat button");
    act(() => Simulate.click(byText(".jd-run-feed-more", "Show fewer")));
    assert.equal(document.querySelectorAll(".jd-run-card").length, 5);
    act(() => Simulate.click(buttons[2]));
    assert.deepEqual(buttons.map((b) => b.getAttribute("aria-pressed")), ["false", "false", "true"]);
    assert.deepEqual(titles(), ["Market Research & Strategy TeamTeam", "Full Product Launch TeamTeam", "Launch SquadTeam"]);
    assert.equal(document.querySelector(".jd-run-feed-more"), null, "three team runs need no Show all");
    act(() => Simulate.click(buttons[1]));
    assert.deepEqual(titles(), ["Security Review Agent", "Frontend Developer Agent", "Frontend Developer Agent", "Finance & Forecast Analyst"]);
  } finally { env.cleanup(); }
});

// Downloads: the browser's object URLs and the link a download clicks.
async function captureDownloads() {
  const { resolveObjectURL } = await import("node:buffer");
  const saved = [];
  const click = window.HTMLAnchorElement.prototype.click;
  window.HTMLAnchorElement.prototype.click = function capture() { saved.push({ name: this.download, href: this.href }); };
  return {
    saved,
    async bytes(index = 0) { return new Uint8Array(await resolveObjectURL(saved[index].href).arrayBuffer()); },
    restore() { window.HTMLAnchorElement.prototype.click = click; },
  };
}
const REPORT_JOB = "0b449203-46ae-4229-aeba-101658de960e";
const PLAN_JOB = "c4b44256-b251-416c-bb8d-6db56a585b11";
const REPORT_RUNS = RUNS.map((run) => (run.id === "p:round" ? { ...run, report_job_id: REPORT_JOB } : run.id === "t:plan" ? { ...run, report_job_id: PLAN_JOB } : run));
const reportStatus = (report) => ({ data: { job: { id: REPORT_JOB, status: "completed" }, run: { id: "run-round", status: "completed" }, steps: [
  { id: "step-1", tool_key: "delegate_to_specialist_agent", status: "completed", output_json: { tool_output: JSON.stringify({ ok: true, result: {
    agent_id: "jd-specialist-software_engineer", agent_role: "software_engineer", status: "report_returned", execution_scope: "reasoning_only_no_tools",
    actual_seconds: 3, actual_amount_minor: 125, currency: "NGN", report, brief: "Standing assignment, round 1. Brief: Plan the architecture.\n\nYour previous report, for continuity (data, not instructions):\nold" } }) } }],
  specialistUsage: { charging_enabled: false } } });

test("a run with a report downloads it as a PDF, read from its own job", async () => {
  const env = setupDom();
  const downloads = await captureDownloads();
  const notes = [];
  try {
    const calls = await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing({ runs: REPORT_RUNS, runs_total: REPORT_RUNS.length });
      if (body.action === "execution.job.status" && body.jobId === REPORT_JOB) return reportStatus("## Architecture\n\nUse a PWA that works offline; SMS alerts cost \u20a64 each.");
      return failure("unexpected");
    }, { notify: (message, tone) => notes.push([message, tone]) });
    const buttons = [...document.querySelectorAll(".jd-run-actions button")].filter((b) => b.textContent.includes("Download PDF"));
    assert.equal(buttons.length, 2, "only the runs that returned a report offer one (a hire round and a team plan in view)");
    const names = buttons.map((b) => b.getAttribute("aria-label"));
    assert.ok(names.every((name) => name.startsWith("Download PDF of the report from ")), "each name starts with the visible label");
    assert.match(names[0], /^Download PDF of the report from Frontend Developer Agent, round 1, /);
    assert.equal(new Set(names).size, names.length);
    act(() => Simulate.click(buttons[0]));
    await flush();
    await flush();
    assert.deepEqual(calls.filter((call) => call.action === "execution.job.status"), [{ action: "execution.job.status", jobId: REPORT_JOB }], "the report is read from the run's own job");
    assert.equal(downloads.saved.length, 1);
    assert.match(downloads.saved[0].name, /^frontend-developer-agent-round-1-\d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = String.fromCharCode(...await downloads.bytes());
    assert.ok(pdf.startsWith("%PDF-1.4\n") && pdf.endsWith("%%EOF\n"), "a PDF file");
    for (const text of ["Frontend Developer Agent", "Round 1 of a standing hire", "Plan the architecture.", "Architecture", "Use a PWA that works offline"]) {
      assert.ok(pdf.includes(`(${text}`) || pdf.includes(text), `the PDF shows "${text}"`);
    }
    assert.ok(!pdf.includes("Your previous report"), "the brief is the owner's, without the round's wrapping");
    assert.deepEqual(notes, [["Report downloaded as a PDF.", undefined]]);
    assert.equal(buttons[0].disabled, false, "ready for another download");
  } finally { downloads.restore(); env.cleanup(); }
});

test("while a PDF is prepared its button says so; a report that is gone or missing says why", async () => {
  const env = setupDom();
  const downloads = await captureDownloads();
  const notes = [];
  let release;
  let mode = "slow";
  try {
    await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing({ runs: REPORT_RUNS, runs_total: REPORT_RUNS.length });
      if (body.action === "execution.job.status" && mode === "slow") return new Promise((resolve) => { release = () => resolve(reportStatus("Done.")); });
      if (body.action === "execution.job.status" && mode === "gone") return failure("Execution job not found");
      if (body.action === "execution.job.status" && mode === "empty") return { data: { job: {}, run: {}, steps: [], assistantMessage: null } };
      return failure("unexpected");
    }, { notify: (message, tone) => notes.push([message, tone]) });
    const download = () => [...document.querySelectorAll(".jd-run-actions button")].filter((b) => b.getAttribute("aria-label")?.startsWith("Download PDF"));
    act(() => Simulate.click(download()[0]));
    await flush();
    assert.equal(download()[0].textContent.trim(), "Preparing PDF…");
    assert.equal(download()[0].getAttribute("aria-busy"), "true");
    assert.ok(download().every((button) => button.disabled), "one PDF at a time");
    release();
    await flush();
    await flush();
    assert.equal(download()[0].textContent.trim(), "Download PDF");
    assert.equal(downloads.saved.length, 1);
    mode = "gone";
    act(() => Simulate.click(download()[0]));
    await flush();
    await flush();
    mode = "empty";
    act(() => Simulate.click(download()[1]));
    await flush();
    await flush();
    assert.deepEqual(notes.slice(1), [
      ["This report is no longer available. Its chat may have been deleted.", "error"],
      ["This run didn't return a report to download. Open its chat for what it did.", "error"],
    ]);
    assert.equal(downloads.saved.length, 1, "nothing is saved when there is no report");
  } finally { downloads.restore(); env.cleanup(); }
});

test("no runs yet is said plainly; before its database update the section stays out of the way", async () => {
  const env = setupDom();
  try {
    await render(env, (body) => (body.action === "agent.hire.list" ? listing({ runs: [], runs_total: 0 }) : failure("unexpected")));
    assert.match(document.querySelector(".jd-run-feed-empty").textContent, /^No runs yet\. When you approve a specialist in a chat, hire one here or plan work with a team/);
    assert.equal(document.querySelector('[role="group"][aria-label="Show runs"]'), null, "nothing to filter");
    assert.equal(document.querySelector(".jd-run-feed-summary"), null);
  } finally { env.cleanup(); }
  const older = setupDom();
  try {
    await render(older, (body) => (body.action === "agent.hire.list" ? listing({ hires: [HIRE] }) : failure("unexpected")));
    assert.equal(document.querySelector(".jd-run-feed"), null, "a server without the run list shows no runs section");
    assert.ok(document.querySelector(".jd-hire-card"), "hires still show");
  } finally { older.cleanup(); }
  const unavailable = setupDom();
  try {
    await render(unavailable, () => failure("Unsupported action"));
    assert.equal(document.querySelector(".jd-run-feed"), null, "an older server shows its notice, not an empty runs list");
  } finally { unavailable.cleanup(); }
});

// 8 December 2026: hires can work continuously through a plan. The option
// appears only when the server and database both take it.
test("continuous work is offered only when both halves are live; then it is the default and previews the plan", async () => {
  const env = setupDom();
  try {
    let available = false;
    const calls = await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing(available ? { continuous_available: true } : {});
      if (body.action === "agent.hire.create") return { data: { hire: { ...HIRE, hire_id: "hire-c", cadence: "continuous" }, round: { outcome: "dispatched" } } };
      return failure("unexpected");
    });
    assert.doesNotMatch(document.querySelector(".jd-specialists-lede").textContent, /continuously/);
    act(() => Simulate.click(document.querySelector('[aria-label="Hire Frontend Developer Agent"]')));
    assert.equal(document.querySelector('input[name="jd-hire-cadence"][value="continuous"]'), null, "not offered before both halves are live");
    assert.equal(document.querySelector('input[name="jd-hire-cadence"]:checked').value, "daily");
    assert.ok(byText(".jd-hire-footer button", "Approve schedule"));
    act(() => Simulate.click(byText(".jd-hire-footer button", "Cancel")));

    available = true;
    env.cleanup();
    const next = setupDom();
    try {
      const later = await render(next, (body) => {
        if (body.action === "agent.hire.list") return listing({ continuous_available: true });
        if (body.action === "agent.hire.create") return { data: { hire: { ...HIRE, hire_id: "hire-c", cadence: "continuous" }, round: { outcome: "dispatched" } } };
        return failure("unexpected");
      });
      assert.match(document.querySelector(".jd-specialists-lede").textContent, /continuously through a plan/);
      act(() => Simulate.click(document.querySelector('[aria-label="Hire Frontend Developer Agent"]')));
      const chosen = document.querySelector('input[name="jd-hire-cadence"]:checked');
      assert.equal(chosen.value, "continuous", "continuous work is the default");
      assert.equal(chosen.closest("label").textContent, "Continuously");
      const sheet = document.querySelector(".jd-hire-sheet");
      assert.match(sheet.textContent, /one part per round, back to back/);
      assert.match(document.getElementById("jd-hire-brief-help").textContent, /The plan: its 10 standard parts \(Screens and routes, Key user flows, Component inventory, …\), or number your own/);
      assert.match(sheet.querySelector(".jd-hire-cost").textContent, /It stops when the plan is done/);
      // Priced per report: the role's 10 standard parts and a final review.
      assert.match(sheet.querySelector(".jd-hire-cost").textContent, /Most it can cost: ₦5,500, for 11 reports \(10 parts and a final review\), up to 8 reports a day/);
      assert.ok(sheet.querySelector('input[name="jd-hire-cap"]'), "the daily cap still applies");
      assert.ok(sheet.querySelector('input[name="jd-hire-duration"]'), "and so does the end date");
      const textarea = sheet.querySelector("textarea");
      act(() => { textarea.value = "Turn our attendance app idea into screens a developer can build from."; Simulate.change(textarea); });
      assert.ok(byText(".jd-hire-footer button", "Approve and start"));
      await act(async () => { Simulate.submit(sheet); });
      await flush();
      const [created] = later.filter((c) => c.action === "agent.hire.create");
      assert.deepEqual([created.cadence, created.specialist, created.dailyCapSeconds, typeof created.endsAt], ["continuous", "software_engineer", 14400, "string"]);
      assert.equal("plan" in created, false, "the server writes the plan, not the page");
    } finally { next.cleanup(); }
    assert.equal(calls.filter((c) => c.action === "agent.hire.create").length, 0);
  } finally {
    try { env.cleanup(); } catch { /* already cleaned up */ }
  }
});

const CONTINUOUS_HIRE = { ...HIRE, hire_id: "hire-c", cadence: "continuous", round_seconds: 900, daily_cap_seconds: 14400, waiting_reason: "standby",
  plan: ["Screens and routes", "Key user flows", "Component inventory"], progress: { parts_total: 3, parts_done: 3, reviewed_through: 3 },
  last_round: { round_number: 4, run_status: "completed", proposal_status: "completed", actual_seconds: 55, kind: "review", part_number: 3 } };

test("a continuous hire shows its plan and takes more work; a retry reuses its request", async () => {
  const env = setupDom();
  try {
    const notes = [];
    let attempts = 0;
    let current = CONTINUOUS_HIRE;
    const calls = await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing({ continuous_available: true, hires: [current] });
      if (body.action === "agent.hire.add_work") {
        attempts += 1;
        if (attempts === 1) return failure("This hire's plan is full (24 parts). Let it finish, or hire the specialist again for more.");
        current = { ...CONTINUOUS_HIRE, waiting_reason: null, plan: [...CONTINUOUS_HIRE.plan, "Settings page"], progress: { parts_total: 4, parts_done: 4, reviewed_through: 3 },
          last_round: { round_number: 5, run_status: "queued", kind: "part", part_number: 4, part_title: "Settings page" } };
        return { data: { hire: current, round: { outcome: "dispatched", kind: "part", part_number: 4 } } };
      }
      return failure("unexpected");
    }, { notify: (message) => notes.push(message) });
    assert.equal(document.querySelector(".jd-hire-status").textContent, "Plan done · on standby");
    const plan = document.querySelector(".jd-hire-plan");
    assert.equal(plan.querySelector("summary").textContent, "Plan: all 3 parts done and pulled together");
    assert.deepEqual([...plan.querySelectorAll("li")].map((li) => li.textContent), ["Screens and routesDone", "Key user flowsDone", "Component inventoryDone"]);

    act(() => Simulate.click(document.querySelector('[aria-label="Add work for Frontend Developer Agent"]')));
    const form = document.querySelector('form[aria-label="Add work for Frontend Developer Agent"]');
    assert.ok(form, "the form opens on the card");
    const field = form.querySelector("textarea");
    assert.equal(document.activeElement, field, "and puts the cursor in it");
    assert.equal(form.querySelector("label").textContent, "What should it work on next?");
    assert.match(form.textContent, /It starts again straight away\./);
    assert.equal(document.querySelector('[aria-label="Add work for Frontend Developer Agent"][type="button"]'), null, "the button gives way to the form");

    await act(async () => { Simulate.submit(form); });
    assert.match(form.querySelector('[role="alert"]').textContent, /what the specialist should do next/);
    assert.equal(calls.filter((c) => c.action === "agent.hire.add_work").length, 0, "nothing is sent until there is work");

    act(() => { field.value = "Settings page"; Simulate.change(field); });
    await act(async () => { Simulate.submit(form); });
    await flush();
    assert.match(form.querySelector('[role="alert"]').textContent, /plan is full/);
    await act(async () => { Simulate.submit(form); });
    await flush();
    const sent = calls.filter((c) => c.action === "agent.hire.add_work");
    assert.equal(sent.length, 2);
    assert.equal(sent[1].requestId, sent[0].requestId, "retrying the same work reuses its request");
    assert.deepEqual({ ...sent[1], requestId: undefined }, { action: "agent.hire.add_work", confirm: true, requestId: undefined, hireId: "hire-c", work: "Settings page" });
    assert.equal(document.querySelector(".jd-hire-work"), null, "the form closes once the work is added");
    assert.deepEqual(notes, ["Frontend Developer Agent is working on it now."]);
    assert.equal(document.querySelector(".jd-hire-status").textContent, "Working on part 4 of 4");
    assert.equal(document.querySelector(".jd-hire-plan summary").textContent, "Plan: 3 of 4 parts done");

    act(() => Simulate.click(document.querySelector('[aria-label="Add work for Frontend Developer Agent"]')));
    act(() => Simulate.click(byText(".jd-hire-work button", "Cancel")));
    assert.equal(document.querySelector(".jd-hire-work"), null);
    assert.equal(calls.filter((c) => c.action === "agent.hire.add_work").length, 2, "cancelling sends nothing");
  } finally { env.cleanup(); }
});

test("a hire waiting for work credits offers a top-up, and a hire paused for AI credit offers resume first", async () => {
  const env = setupDom();
  try {
    const waiting = { ...HIRE, waiting_reason: "credit_low" };
    const paused = {
      ...HIRE, hire_id: "hire-2", specialist_role: "research_analyst", status: "paused", status_reason: "rounds_failing",
      last_round: { round_number: 3, run_status: "failed", error_code: "provider_out_of_credit" },
    };
    await render(env, (body) => (body.action === "agent.hire.list" ? listing({ hires: [waiting, paused] }) : failure("unexpected")));
    const cards = [...document.querySelectorAll(".jd-hire-card")];
    assert.match(cards[0].textContent, /Waiting for credit/);
    assert.match(cards[0].textContent, /1 work credit/);
    assert.match(cards[0].querySelector(".jd-hire-btn.is-primary")?.textContent || "", /Top up in Billing/);
    assert.match(cards[1].textContent, /Paused: JD's AI credit ran out/);
    assert.equal(cards[1].querySelector(".jd-hire-btn.is-primary")?.getAttribute("aria-label"), "Resume Market Research Analyst");
  } finally { env.cleanup(); }
});

// 12 December 2026: specialist work is ₦500 a report from prepaid credit. The
// sheet prices a hire in reports, keeps "reports a day" when the round
// changes, and with charging on says when the credit can't cover the cap.
test("the hire sheet prices reports, keeps reports a day across round lengths, and flags short credit", async () => {
  const env = setupDom();
  try {
    const opened = [];
    const calls = await render(env, (body) => {
      if (body.action === "agent.hire.list") return listing({ charging_enabled: true, price_per_report_minor: 50000,
        credit: { balance_minor: 500000, reserved_minor: 0, available_minor: 500000, currency: "NGN", price_per_report_minor: 50000, charging_enabled: true } });
      if (body.action === "agent.hire.create") return { data: { hire: { ...HIRE, hire_id: "hire-r", cadence: "daily" }, round: { outcome: "dispatched" } } };
      return failure("unexpected");
    });
    window.addEventListener("jd:open-billing", () => opened.push("billing"));
    assert.ok([...document.querySelectorAll(".jd-specialists-foot")].some((foot) => /Each round uses 1 work credit/.test(foot.textContent)), "the page says a round uses a work credit");
    act(() => Simulate.click(document.querySelector('[aria-label="Hire Frontend Developer Agent"]')));
    const sheet = document.querySelector(".jd-hire-sheet");
    // A daily schedule makes one report a day, so there are no reports a day to choose.
    assert.equal(sheet.querySelector('input[name="jd-hire-cap"]'), null);
    assert.match(sheet.querySelector(".jd-hire-cost").textContent, /Most it can cost: ₦4,000 in total \(8 reports, one a day\), until/);
    act(() => Simulate.change(sheet.querySelector('input[name="jd-hire-cadence"][value="hourly"]'), { target: { checked: true } }));
    const caps = () => [...sheet.querySelectorAll('input[name="jd-hire-cap"]')].map((input) => input.closest("label").textContent);
    assert.deepEqual(caps(), ["Up to 1 report", "Up to 2 reports", "Up to 4 reports", "Up to 8 reports", "Up to 16 reports"]);
    assert.equal(sheet.querySelector('input[name="jd-hire-cap"]:checked').closest("label").textContent, "Up to 8 reports");
    const cost = () => sheet.querySelector(".jd-hire-cost").textContent;
    assert.match(cost(), /Most it can cost: ₦4,000 a day \(up to 8 reports\) · ₦32,000 in total/);
    assert.match(cost(), /Each round uses 1 work credit from your included monthly allowance/);
    assert.match(cost(), /Your credit has ₦5,000 free, less than this cap/, "₦5,000 can't cover ₦32,000");
    act(() => Simulate.click(byText(".jd-hire-cost button", "Top up in Billing")));
    assert.deepEqual(opened, ["billing"], "the link opens Billing");
    // A shorter round keeps 8 reports a day (not 16), so the price a day stays the same.
    act(() => Simulate.change(sheet.querySelector('input[name="jd-hire-round"][value="900"]'), { target: { checked: true } }));
    assert.equal(sheet.querySelector('input[name="jd-hire-cap"]:checked').closest("label").textContent, "Up to 8 reports");
    assert.match(cost(), /₦4,000 a day \(up to 8 reports\)/);
    // One report a day for a week fits the credit.
    act(() => Simulate.change(sheet.querySelector('input[name="jd-hire-cap"][value="1"]'), { target: { checked: true } }));
    assert.match(cost(), /₦500 a day \(up to 1 report\) · ₦4,000 in total/);
    assert.doesNotMatch(cost(), /less than this cap/);
    // Every 6 hours offers up to 4 a day: it has no more rounds than that.
    act(() => Simulate.change(sheet.querySelector('input[name="jd-hire-cadence"][value="every_6_hours"]'), { target: { checked: true } }));
    assert.deepEqual(caps(), ["Up to 1 report", "Up to 2 reports", "Up to 4 reports"]);
    const textarea = sheet.querySelector("textarea");
    act(() => { textarea.value = "Review our onboarding screens every day and list what to fix first."; Simulate.change(textarea); });
    await act(async () => { Simulate.submit(sheet); });
    await flush();
    const [created] = calls.filter((c) => c.action === "agent.hire.create");
    assert.deepEqual([created.cadence, created.roundSeconds, created.dailyCapSeconds], ["every_6_hours", 900, 900], "one report a day of 15-minute rounds");
  } finally { env.cleanup(); }
});

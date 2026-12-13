// JSDOM suite for the company builder's cards and JD Cloud plan quotes
// (December 2026). Three ideas each get a Build button that sends exactly the
// Build message; what Build set up is listed; the Launch Manager is quoted
// like specialist time and hired only after one tap on Approve (never twice);
// a JD Cloud plan quote is approved or declined by an owner or admin, in the
// chat and in the Cloud panel, which also offers a bigger plan at its limit.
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
import { buildLaunchControlPrompt } from "../supabase/functions/_shared/jd-launch-control.mjs";

mkdirSync("node_modules/.cache", { recursive: true });
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/launch-cards-ui-`);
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
      const targetOut = resolve(temp, mapExt(target.slice(process.cwd().length + 1)));
      source = source.replaceAll(`'${spec}'`, `'${pathToFileURL(targetOut).href}'`).replaceAll(`"${spec}"`, `"${pathToFileURL(targetOut).href}"`);
    }
  }
  if (absPath.endsWith(".jsx")) writeFileSync(outPath, (await transformWithOxc(source, absPath, { jsx: { runtime: "classic" } })).code);
  else writeFileSync(outPath, source);
}

await stageModule(resolve("src/chat/LaunchCards.jsx"));
await stageModule(resolve("src/cloud/CloudPanel.jsx"));
const { LaunchCards } = await import(pathToFileURL(resolve(temp, "src/chat/LaunchCards.mjs")).href);
const { CloudPanel } = await import(pathToFileURL(resolve(temp, "src/cloud/CloudPanel.mjs")).href);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const settle = (ms = 0) => act(async () => { await sleep(ms); });
const ok = (data) => ({ data, error: null });
const refused = (body, status = 400) => ({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: { status, json: async () => body } } });

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const proto = dom.window.HTMLDialogElement.prototype;
  proto.showModal = function showModal() { this.setAttribute("open", ""); };
  proto.close = function close() { this.removeAttribute("open"); };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
  const container = dom.window.document.getElementById("root");
  const root = createRoot(container);
  return {
    container,
    async render(element) { await act(async () => { root.render(element); }); await settle(5); },
    cleanup() { act(() => root.unmount()); dom.window.close(); },
  };
}

function backend(handlers) {
  const calls = [];
  globalThis.__jdInvokeImpl = (fn, options) => {
    const body = options?.body || {};
    calls.push({ fn, body });
    const handler = handlers[body.action];
    return Promise.resolve(handler ? handler(body, calls) : ok({}));
  };
  return calls;
}
const buttons = (root) => [...root.querySelectorAll("button")];
const button = (root, label) => buttons(root).find((node) => node.textContent.trim().startsWith(label) || node.getAttribute("aria-label") === label);
const click = async (node) => { assert.ok(node, "the button exists"); await act(async () => { Simulate.click(node); }); await settle(5); };
const text = (root) => root.textContent.replace(/\s+/g, " ");

const BUSINESS = "00000000-0000-4000-8000-0000000000b1";
const IDEAS = [
  { name: "Lekki Laundry Co", industry: "Laundry", location: "Lekki", pitch: "Pickup and delivery laundry for busy Lekki professionals", price: "₦4,500 a bag", startup_cost: "₦1.2m", first_sale: "2 weeks", customers: "Busy professionals", million: "1,500 subscribers at ₦45,000 a month", risk: "Fuel costs" },
  { name: "Ikeja Meal Prep", industry: "Food", pitch: "Weekly healthy meal boxes delivered to offices in Ikeja" },
  { name: "Yaba Device Repairs", industry: "Repairs", pitch: "Same-day phone and laptop repairs with pickup in Yaba" },
];
const event = (name, result, status = "completed") => ({ name, status, toolOutput: JSON.stringify({ ok: true, result }) });
const ideasEvent = event("suggest_business_ideas", { ideas: IDEAS, recommended: 1, assumptions: "₦1,550 to $1; a ₦2m starting budget" });
const PLAN = ["Validate demand with twenty customer interviews in Lekki", "Set prices, costs and margins", "Write launch posts and WhatsApp scripts"];
const launchEvent = event("launch_business", {
  launched: true, business: { id: BUSINESS, name: "Lekki Laundry Co", industry: "Laundry", created: true }, notes_saved: 5,
  cloud: { tables: [{ name: "Orders", status: "created" }, { name: "Riders", status: "not_created", reason: "This business has reached the Free plan limit of 5 tables." }], plan: { key: "free", name: "Free", table_limit: 5, row_limit: 1000 } },
  checklist: { saved: 6, tasks: ["Register the business name with CAC"] }, plan: PLAN,
  launch_manager: { role: "business_advisor", label: "Launch Manager", brief: `You are the Launch Manager for Lekki Laundry Co.\n${PLAN.map((part, i) => `${i + 1}. ${part}`).join("\n")}`, started: false },
});
const HIRING = { rate_minor_per_hour: 150000, spend_ceiling_seconds: 3600, can_hire: true, pricing_policy: "specialist-report-v1", price_per_report_minor: 50000, continuous_available: true, charging_enabled: false, work_credit: { charging_enabled: false, credits_per_round: 1, included_per_month: 20, included_remaining: 20, purchased_available: 0 }, work_credits_per_round: 1, work_credit_charging_enabled: false, hires: [] };
const QUOTE = {
  quote_id: "00000000-0000-4000-8000-0000000000c1", business_id: BUSINESS, business_name: "Lekki Laundry Co", plan: "growth", plan_name: "Growth",
  from_plan: "free", from_plan_name: "Free", amount_minor: 500000, currency: "NGN", table_limit: 20, row_limit: 10000,
  usage: { tables: 5, rows: 12 }, fits: true, status: "awaiting_approval", expires_at: "2026-12-18T10:00:00Z", can_decide: true,
};

test("three ideas, JD's pick marked, and Build sends exactly the Build message once", async () => {
  const env = setupDom();
  backend({});
  const sent = [];
  try {
    await env.render(React.createElement(LaunchCards, { events: [ideasEvent], role: "owner", onBuild: async (message, idea) => { sent.push([message, idea.name]); return true; } }));
    const cards = [...env.container.querySelectorAll(".jd-launch-idea")];
    assert.equal(cards.length, 3);
    assert.ok(cards[1].classList.contains("is-pick") && /JD's pick/.test(cards[1].textContent));
    assert.match(text(cards[0]), /Price ₦4,500 a bag/);
    assert.match(text(cards[0]), /The maths to \$1M a year1,500 subscribers/);
    assert.match(text(env.container), /Assumptions: ₦1,550 to \$1/);
    await click(button(env.container, "Build Ikeja Meal Prep"));
    assert.deepEqual(sent, [[buildLaunchControlPrompt(IDEAS[1]), "Ikeja Meal Prep"]]);
    assert.ok(IDEAS.every((idea) => button(env.container, `Build ${idea.name}`).disabled), "one build at a time");
    assert.match(text(env.container), /Building Ikeja Meal Prep: JD is setting it up below/);
  } finally { env.cleanup(); }
});

test("a failed Build says so and can be tapped again; people who can't build see why", async () => {
  const env = setupDom();
  backend({});
  try {
    await env.render(React.createElement(LaunchCards, { events: [ideasEvent], role: "owner", onBuild: async () => false }));
    await click(button(env.container, "Build Lekki Laundry Co"));
    assert.match(text(env.container), /couldn't start building Lekki Laundry Co/);
    assert.equal(button(env.container, "Build Lekki Laundry Co").disabled, false);
    await env.render(React.createElement(LaunchCards, { events: [ideasEvent], role: "viewer", onBuild: async () => true }));
    assert.equal(buttons(env.container).some((node) => /^Build /.test(node.textContent)), false);
    assert.match(text(env.container), /A workspace owner, admin or manager can build one of these/);
    // A Build already sent in this chat shows on its idea after a reload.
    await env.render(React.createElement(LaunchCards, { events: [ideasEvent], role: "owner", building: ["yaba device repairs"], onBuild: async () => true }));
    assert.equal(button(env.container, "Build Yaba Device Repairs").textContent.trim(), "Building…");
  } finally { env.cleanup(); }
});

test("what Build set up is listed, and the Launch Manager is hired only after Approve, never twice", async () => {
  const env = setupDom();
  const calls = backend({
    "agent.hire.list": () => ok({ hiring: HIRING }),
    "agent.hire.create": (body) => ok({ hire: { hire_id: "00000000-0000-4000-8000-0000000000e1", status: "active", business_id: body.businessId }, round: null }),
  });
  const opened = [];
  const launched = [];
  try {
    const props = { events: [launchEvent], role: "owner", onOpenBusiness: (id) => opened.push(["business", id]), onOpenSpecialists: () => opened.push(["specialists"]), onLaunched: (id) => launched.push(id) };
    await env.render(React.createElement(LaunchCards, props));
    const page = text(env.container);
    assert.match(page, /Lekki Laundry Co is set up/);
    assert.match(page, /5 key decisions saved to its memory/);
    assert.match(page, /JD Cloud tables: Contacts, Orders/);
    assert.match(page, /Not added to JD Cloud: Riders \(This business has reached the Free plan limit of 5 tables\.\)/);
    assert.match(page, /JD Cloud Free plan: 5 tables · 1,000 rows/);
    assert.match(page, /Launch checklist: 6 tasks saved/);
    assert.deepEqual(launched, [BUSINESS], "the business list is refreshed once");
    await click(button(env.container, "Open Lekki Laundry Co"));
    assert.deepEqual(opened, [["business", BUSINESS]]);

    // The quote, per work credit: three parts and the final review, before
    // anything starts. Charging stays off.
    assert.equal(calls.filter((call) => call.body.action === "agent.hire.create").length, 0, "nothing is hired before Approve");
    assert.match(page, /1 work credit a report/);
    assert.match(page, /4 reports: 3 parts and a final review/);
    assert.match(page, /Within 7 days · at most 4 work credits/);
    assert.match(page, /Each part uses 1 work credit, up to 8 a day/);
    assert.match(page, /Nothing is charged while charging is off/);
    assert.doesNotMatch(page, /\/ hour|an hour/);
    await click(button(env.container, "Approve up to 4 work credits"));
    const created = calls.filter((call) => call.body.action === "agent.hire.create");
    assert.equal(created.length, 1);
    assert.deepEqual([created[0].body.specialist, created[0].body.cadence, created[0].body.businessId, created[0].body.roundSeconds, created[0].body.dailyCapSeconds, created[0].body.rateMinorPerHour, created[0].body.confirm],
      ["business_advisor", "continuous", BUSINESS, 1800, 14400, 150000, true]);
    assert.match(created[0].body.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(text(env.container), /Approved\. The Launch Manager starts its first part within a minute/);
    await click(button(env.container, "Open Specialists"));
    assert.deepEqual(opened.at(-1), ["specialists"]);

    // The same card after a reload sends the same request id, so the database
    // returns the same hire instead of starting a second one.
    env.cleanup();
    const again = setupDom();
    try {
      await again.render(React.createElement(LaunchCards, props));
      await click(button(again.container, "Approve up to 4 work credits"));
      const both = calls.filter((call) => call.body.action === "agent.hire.create");
      assert.equal(both[1].body.requestId, both[0].body.requestId);
    } finally { again.cleanup(); }
  } catch (error) { try { env.cleanup(); } catch { /* already closed */ } throw error; }
});

test("the Launch Manager offer explains an existing hire, managers, and hiring that is switched off", async () => {
  const env = setupDom();
  try {
    backend({ "agent.hire.list": () => ok({ hiring: { ...HIRING, hires: [{ hire_id: "h-1", business_id: BUSINESS, specialist_role: "business_advisor", cadence: "continuous", status: "active" }] } }) });
    await env.render(React.createElement(LaunchCards, { events: [launchEvent], role: "owner" }));
    assert.match(text(env.container), /A Launch Manager is already working on Lekki Laundry Co\./);
    assert.equal(button(env.container, "Approve up to"), undefined);

    const calls = backend({});
    await env.render(React.createElement(LaunchCards, { events: [launchEvent], role: "manager" }));
    assert.match(text(env.container), /A workspace owner or admin can approve this/);
    assert.equal(calls.length, 0, "a manager's card does not ask for hiring terms");

    backend({ "agent.hire.list": () => refused({ error: "Specialist hiring is not switched on.", releaseEnabled: false }, 503) });
    await env.render(React.createElement(LaunchCards, { events: [launchEvent, ideasEvent], role: "admin", key: "off" }));
    assert.match(text(env.container), /Specialist hiring isn't switched on for this workspace yet/);

    backend({ "agent.hire.list": () => ok({ hiring: { ...HIRING, continuous_available: false } }) });
    await env.render(React.createElement(LaunchCards, { events: [launchEvent], role: "owner", key: "old-server" }));
    assert.match(text(env.container), /Continuous hires need the latest server update/);
    await click(button(env.container, "Not now"));
    assert.doesNotMatch(text(env.container), /Keep it cooking/);
  } finally { env.cleanup(); }
});

test("a JD Cloud plan quote in the chat is approved or declined by an owner or admin", async () => {
  const env = setupDom();
  try {
    const calls = backend({ "cloud.plan.approve": () => ok({ receipt: { ...QUOTE, status: "approved" }, charging: false }) });
    await env.render(React.createElement(LaunchCards, { events: [event("quote_jd_cloud_plan", { quoted: true, quote: QUOTE, charging: false })], role: "owner" }));
    const page = text(env.container);
    assert.match(page, /JD Cloud Growth for Lekki Laundry Co: your quote/);
    assert.match(page, /₦5,000 \/ month/);
    assert.match(page, /20 tables · 10,000 rows/);
    assert.match(page, /Now on Free: 5 tables and 12 rows\./);
    assert.match(page, /Nothing is charged while charging is off/);
    await click(button(env.container, "Approve Growth"));
    assert.deepEqual(calls.at(-1).body, { action: "cloud.plan.approve", businessId: BUSINESS, quoteId: QUOTE.quote_id, confirm: true });
    assert.match(text(env.container), /Approved\. Lekki Laundry Co is on JD Cloud Growth now\./);

    backend({ "cloud.plan.decline": () => ok({ receipt: { ...QUOTE, status: "declined" }, charging: false }) });
    await env.render(React.createElement(LaunchCards, { events: [event("quote_jd_cloud_plan", { quote: QUOTE })], role: "owner", key: "decline" }));
    await click(button(env.container, "Decline"));
    assert.match(text(env.container), /No problem\. Nothing changed\./);

    backend({ "cloud.plan.approve": () => refused({ error: "This business keeps more than the Growth plan holds.", code: "limit_reached" }, 409) });
    await env.render(React.createElement(LaunchCards, { events: [event("quote_jd_cloud_plan", { quote: QUOTE })], role: "owner", key: "refused" }));
    await click(button(env.container, "Approve Growth"));
    assert.match(text(env.container), /keeps more than the Growth plan holds/);
    assert.equal(button(env.container, "Approve Growth").disabled, false, "it can be tried again");

    await env.render(React.createElement(LaunchCards, { events: [event("quote_jd_cloud_plan", { quote: { ...QUOTE, can_decide: false } })], role: "manager", key: "manager" }));
    assert.match(text(env.container), /A workspace owner or admin can approve this quote/);
    assert.equal(button(env.container, "Approve Growth"), undefined);
  } finally { env.cleanup(); }
});

const overview = (plan, usage, extra = {}) => ({
  business: { id: BUSINESS, name: "Lekki Laundry Co" },
  tables: [{ id: "t-contacts", name: "Contacts", system_key: "contacts", row_count: 12, columns: [{ key: "name", label: "Name", type: "text" }] }],
  usage: { rows: 12, row_limit: plan.row_limit, tables: 5, table_limit: plan.table_limit, opted_out: 0, searches_24h: 0, emails_sent_30d: 0, ...usage },
  plan: { amount_minor: 0, currency: "NGN", period: "month", billing_status: "not_charged", ...plan },
  quote: null,
  ...extra,
});

test("the Cloud panel shows the plan, offers a bigger one at its limit, and approves it", async () => {
  const env = setupDom();
  let current = overview({ key: "free", name: "Free", table_limit: 5, row_limit: 1000 }, {});
  try {
    const calls = backend({
      "cloud.overview": () => ok(current),
      "cloud.rows.list": () => ok({ total: 0, rows: [] }),
      "cloud.plan.quote": (body) => ok({ quote: { ...QUOTE, plan: body.plan, plan_name: body.plan === "scale" ? "Scale" : "Growth" }, charging: false }),
      "cloud.plan.approve": () => {
        current = overview({ key: "growth", name: "Growth", table_limit: 20, row_limit: 10000, amount_minor: 500000 }, {});
        return ok({ receipt: { ...QUOTE, status: "approved" }, charging: false });
      },
    });
    await env.render(React.createElement(CloudPanel, { business: { id: BUSINESS, name: "Lekki Laundry Co" }, role: "owner", onClose: () => {} }));
    let page = text(env.container);
    assert.match(page, /JD Cloud Free plan/);
    assert.match(page, /5 tables · 1,000 rows · Free/);
    assert.match(page, /This business has used its Free plan's tables\. Growth holds 20 tables · 10,000 rows for ₦5,000 a month\./);
    assert.equal(button(env.container, "New table").disabled, true, "no new table past the plan's limit");
    assert.ok(button(env.container, "Quote Scale: ₦15,000 a month"));
    await click(button(env.container, "Quote Growth: ₦5,000 a month"));
    const quote = calls.find((call) => call.body.action === "cloud.plan.quote").body;
    assert.deepEqual([quote.businessId, quote.plan, quote.source], [BUSINESS, "growth", "limit"]);
    assert.match(quote.requestId, /^[0-9a-f-]{36}$/);
    assert.match(text(env.container), /Quote: JD Cloud Growth/);
    await click(button(env.container, "Approve Growth"));
    await settle(20);
    page = text(env.container);
    assert.match(page, /Lekki Laundry Co is on JD Cloud Growth now\./);
    assert.match(page, /JD Cloud Growth plan/);
    assert.match(page, /20 tables · 10,000 rows · ₦5,000 a month \(not charged yet\)/);
    assert.equal(calls.filter((call) => call.body.action === "cloud.overview").length, 2, "the panel reloads after the decision");
  } finally { env.cleanup(); }
});

test("an owner can switch back to Free; an open quote shows first; older servers show no plan", async () => {
  const env = setupDom();
  try {
    let current = overview({ key: "growth", name: "Growth", table_limit: 20, row_limit: 10000, amount_minor: 500000 }, { tables: 2 });
    const calls = backend({
      "cloud.overview": () => ok(current),
      "cloud.rows.list": () => ok({ total: 0, rows: [] }),
      "cloud.plan.cancel": () => { current = overview({ key: "free", name: "Free", table_limit: 5, row_limit: 1000 }, { tables: 2 }); return ok({ plan: current.plan, changed: true }); },
    });
    await env.render(React.createElement(CloudPanel, { business: { id: BUSINESS, name: "Lekki Laundry Co" }, role: "owner", onClose: () => {} }));
    await click(button(env.container, "Switch back to Free"));
    assert.match(text(env.container), /Free holds 5 tables · 1,000 rows\. JD switches only if this business's data fits; nothing is deleted\./);
    await click(button(env.container, "Switch to Free"));
    await settle(20);
    assert.deepEqual(calls.find((call) => call.body.action === "cloud.plan.cancel").body, { action: "cloud.plan.cancel", businessId: BUSINESS, confirm: true });
    assert.match(text(env.container), /This business is on the Free plan now\./);

    current = overview({ key: "free", name: "Free", table_limit: 5, row_limit: 1000 }, { tables: 2 }, { quote: { ...QUOTE, plan: "scale", plan_name: "Scale", amount_minor: 1500000, table_limit: 50, row_limit: 100000 } });
    await env.render(React.createElement(CloudPanel, { business: { id: BUSINESS, name: "Lekki Laundry Co" }, role: "manager", onClose: () => {}, key: "open-quote" }));
    assert.match(text(env.container), /Quote: JD Cloud Scale/);
    assert.equal(button(env.container, "Quote Growth"), undefined, "one open quote at a time");
    assert.equal(button(env.container, "Switch back to Free"), undefined);

    const { plan: _plan, plans: _plans, quote: _quote, ...older } = overview({ key: "free", name: "Free", table_limit: 20, row_limit: 10000 }, { tables: 2 });
    current = older;
    await env.render(React.createElement(CloudPanel, { business: { id: BUSINESS, name: "Lekki Laundry Co" }, role: "owner", onClose: () => {}, key: "older" }));
    assert.equal(env.container.querySelector(".jd-cloud-plan"), null);
  } finally { env.cleanup(); }
});

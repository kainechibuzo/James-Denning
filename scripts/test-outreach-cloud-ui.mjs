// JSDOM suite for the Outreach kit and JD Cloud screens (December 2026).
// The Outreach kit shows the agent's emails, posts and prospects; sharing
// opens the right channel; prospects are saved to the business's contacts;
// an email goes out only after the person reviews it and presses Approve,
// through their own connected email service. JD Cloud lists a business's
// tables and rows, adds and edits contacts, designs tables, imports CSV and
// explains a missing update instead of failing silently.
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
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/outreach-cloud-ui-`);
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

await stageModule(resolve("src/outreach/OutreachKit.jsx"));
await stageModule(resolve("src/cloud/CloudPanel.jsx"));
const { OutreachKit } = await import(pathToFileURL(resolve(temp, "src/outreach/OutreachKit.mjs")).href);
const { CloudPanel } = await import(pathToFileURL(resolve(temp, "src/cloud/CloudPanel.mjs")).href);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const settle = (ms = 0) => act(async () => { await sleep(ms); });
const ok = (data) => ({ data, error: null });
const refused = (body) => ({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: { status: 400, json: async () => body } } });

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/businesses" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // JSDOM has no modal dialogs: opening marks them open, closing clears it.
  const proto = dom.window.HTMLDialogElement.prototype;
  proto.showModal = function showModal() { this.setAttribute("open", ""); };
  proto.close = function close() { this.removeAttribute("open"); };
  const copied = [];
  Object.defineProperty(dom.window.navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { copied.push(value); } } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
  const downloads = [];
  globalThis.Blob = dom.window.Blob;
  globalThis.URL.createObjectURL = (blob) => { downloads.push(blob); return "blob:synthetic"; };
  globalThis.URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = function click() { downloads.push(this.download); };
  const container = dom.window.document.getElementById("root");
  const root = createRoot(container);
  return {
    container, copied, downloads,
    async render(element) { await act(async () => { root.render(element); }); },
    cleanup() { act(() => root.unmount()); dom.window.close(); },
  };
}

function backend(handlers) {
  const calls = [];
  globalThis.__jdInvokeImpl = (fn, options) => {
    const body = options?.body || {};
    calls.push({ fn, body });
    const handler = handlers[`${fn}:${body.action}`] || handlers[body.action];
    return Promise.resolve(handler ? handler(body, calls) : ok({}));
  };
  return calls;
}
const byText = (root, selector, label) => [...root.querySelectorAll(selector)].find((node) => node.textContent.trim().startsWith(label) || node.getAttribute("aria-label") === label);
const type = (input, value) => act(() => { Simulate.change(input, { target: { value } }); });
const click = (node) => act(() => { Simulate.click(node); });
// A submit button submits its form (Simulate.click alone does not).
const submit = (button) => act(() => { assert.equal(button.disabled, false, `${button.textContent.trim()} is enabled`); Simulate.submit(button.closest("form")); });
const labelled = (root, label) => [...root.querySelectorAll("label")].find((node) => node.textContent.trim().startsWith(label))?.querySelector("input, textarea, select");

const KIT_AGENT = {
  id: "jd-specialist-outreach_specialist", roleId: "outreach_specialist", label: "Outreach & Distribution Agent", shortCode: "OR",
  report: "## Brief and assumptions\n...", scope: "reasoning_with_web_search",
  sources: [{ n: 1, title: "Ikeja Freight | Contact", url: "https://ikejafreight.ng/contact" }],
  outreachKit: {
    version: 1,
    emails: [
      { label: "First email", subject: "Same-day delivery for {company}", body: "Hi {first_name}, we deliver across Ikeja the same day.", wait_days: 0 },
      { label: "Follow-up 1", subject: "Following up", body: "Hi {first_name}, did you see my note?", wait_days: 3 },
    ],
    posts: [
      { channel: "whatsapp", text: "Same-day delivery in Ikeja & Yaba" },
      { channel: "x", text: "x".repeat(290) },
      { channel: "instagram", text: "Fast. Local. #Lagos" },
    ],
    prospects: [
      { name: "Ikeja Freight", why: "Ships daily", website: "https://ikejafreight.ng/", email: "info@ikejafreight.ng", phone: "", city: "Ikeja", source: 1 },
      { name: "Yaba Movers", why: "Growing fast", website: "", email: "", phone: "", city: "Yaba", source: null },
    ],
  },
};
const BUSINESSES = [{ id: "biz-1", name: "NaijaHaul Logistics" }, { id: "biz-2", name: "Lagoon Studio" }];

test("the kit shows emails, posts with one-tap sharing and prospects", async () => {
  const env = setupDom();
  backend({});
  try {
    await env.render(React.createElement(OutreachKit, { agent: KIT_AGENT, businessId: "biz-1", businesses: BUSINESSES }));
    const tabs = [...env.container.querySelectorAll("[role='tab']")].map((tab) => tab.textContent.replace(/\s+/g, " ").trim());
    assert.deepEqual(tabs, ["Emails 2", "Posts 3", "Prospects 2"]);
    assert.match(env.container.textContent, /Same-day delivery for \{company\}/);
    assert.match(env.container.textContent, /3 days after the last one/);
    await click(byText(env.container, "button", "Copy"));
    await settle();
    assert.equal(env.copied[0], "Subject: Same-day delivery for {company}\n\nHi {first_name}, we deliver across Ikeja the same day.");
    assert.match(env.container.querySelector("[role='status']").textContent, /Email copied/);

    await click(byText(env.container, "[role='tab']", "Posts"));
    const whatsapp = byText(env.container, "a", "Share on WhatsApp");
    assert.equal(whatsapp.getAttribute("href"), "https://wa.me/?text=Same-day%20delivery%20in%20Ikeja%20%26%20Yaba");
    assert.equal(whatsapp.getAttribute("target"), "_blank");
    assert.equal(whatsapp.getAttribute("rel"), "noopener noreferrer");
    assert.match(env.container.textContent, /290 of 280 characters \(too long: shorten before posting\)/);
    assert.match(env.container.textContent, /Instagram has no share link/);
    assert.equal(byText(env.container, "a", "Share on Instagram"), undefined);

    await click(byText(env.container, "[role='tab']", "Prospects"));
    assert.match(env.container.textContent, /No public email or phone in the search results/);
    const source = byText(env.container, "a", "Source 1");
    assert.equal(source.getAttribute("href"), "https://ikejafreight.ng/contact");
  } finally { env.cleanup(); }
});

test("saving prospects writes them to the chosen business's contacts with their source", async () => {
  const env = setupDom();
  const calls = backend({
    "cloud.overview": (body) => ok({ tables: [{ id: "table-contacts", system_key: "contacts", name: "Contacts" }], business: { id: body.businessId } }),
    "cloud.rows.save": () => ok({ inserted: 1, updated: 0, skipped: [], row_count: 1 }),
  });
  try {
    await env.render(React.createElement(OutreachKit, { agent: KIT_AGENT, businessId: null, businesses: BUSINESSES }));
    await click(byText(env.container, "[role='tab']", "Prospects"));
    const save = byText(env.container, "button", "Save 2 to contacts");
    assert.equal(save.disabled, true, "a business must be chosen first when the chat has none");
    await act(() => { Simulate.change(labelled(env.container, "Save to"), { target: { value: "biz-2" } }); });
    const boxes = [...env.container.querySelectorAll(".jd-outreach-prospects input[type='checkbox']")];
    await act(() => { Simulate.change(boxes[1], { target: { checked: false } }); });
    await click(byText(env.container, "button", "Save 1 to contacts"));
    await settle();
    assert.deepEqual(calls.map((call) => call.body.action), ["cloud.overview", "cloud.rows.save"]);
    const saved = calls[1].body;
    assert.deepEqual([saved.businessId, saved.tableId, saved.source], ["biz-2", "table-contacts", "import"]);
    assert.deepEqual(saved.rows, [{ data: { name: "Ikeja Freight", email: "info@ikejafreight.ng", website: "https://ikejafreight.ng/", city: "Ikeja", status: "new", basis: "legitimate_interest", source: "Found by JD Outreach: https://ikejafreight.ng/contact", notes: "Ships daily" } }]);
    assert.match(env.container.textContent, /Saved to JD Cloud: 1 new, 0 updated/);
  } finally { env.cleanup(); }
});

test("an email goes out only after review and approval, through the person's own email connection", async () => {
  const env = setupDom();
  let connected = false;
  const calls = backend({
    "jd-automation:outreach.email.status": () => ok({ connected, server: connected ? "Resend" : undefined, tool: "send-batch-emails", batchLimit: 50 }),
    "jd-automation:outreach.email.prepare": () => ok({
      batchId: "batch-1", approvalId: "approval-1", expiresAt: "2026-12-09T10:15:00Z", server: "Resend", recipients: 1,
      blocked: [{ email: "gone@x.ng", reason: "unsubscribed" }],
      preview: { to: "Ikeja Freight <info@ikejafreight.ng>", subject: "Same-day delivery for your team", text: "Hi there, we deliver across Ikeja the same day.\n\nReply \"unsubscribe\" and we won't email you again." },
    }),
    "jd-connect:approvals.resolve": () => ok({ approved: true, executionId: "exec-1" }),
    "jd-automation:outreach.email.settle": () => ok({ batch_id: "batch-1", status: "sent", recipient_count: 1, contacts_updated: 0, contacts_added: 1 }),
    "jd-connect:servers.token_setup": () => ok({ ready: true, providerId: "resend" }),
  });
  try {
    await env.render(React.createElement(OutreachKit, { agent: KIT_AGENT, businessId: "biz-1", businesses: BUSINESSES }));
    await click(byText(env.container, "button", "Send first email from your email"));
    await settle();
    const dialog = env.container.querySelector(".jd-outreach-dialog");
    assert.ok(dialog.hasAttribute("open"), "the send dialog opens");
    assert.match(dialog.textContent, /Connect your email service first/);
    assert.equal(byText(dialog, "button", "Review before sending").disabled, true, "nothing can be sent without a connection");
    await click(byText(dialog, "button", "Connect Resend"));
    await settle();
    assert.ok(env.container.querySelector(".jd-token-dialog"), "Resend connects with JD's own token dialog");
    connected = true;
    await click(byText(env.container.querySelector(".jd-token-dialog"), "button", "Cancel"));
    await click(byText(dialog, "button", "Close"));
    await click(byText(env.container, "button", "Send first email from your email"));
    await settle();
    const fresh = env.container.querySelector(".jd-outreach-dialog");
    assert.match(fresh.textContent, /Sends from your own email through Resend/);
    assert.equal(labelled(fresh, "To").value, "Ikeja Freight <info@ikejafreight.ng>", "prospects with a public address are filled in");
    assert.match(fresh.textContent, /1 person/);
    await type(labelled(fresh, "From"), "Ada at NaijaHaul <ada@naijahaul.com>");
    await submit(byText(fresh, "button", "Review before sending"));
    await settle();
    const prepare = calls.find((call) => call.body.action === "outreach.email.prepare").body;
    assert.deepEqual([prepare.confirm, prepare.businessId, prepare.from, prepare.subject, prepare.saveContacts], [true, "biz-1", "Ada at NaijaHaul <ada@naijahaul.com>", "Same-day delivery for {company}", true]);
    assert.deepEqual(prepare.recipients, [{ email: "info@ikejafreight.ng", name: "Ikeja Freight", company: "" }]);
    assert.equal(calls.filter((call) => call.body.action === "approvals.resolve").length, 0, "nothing approved yet");
    assert.match(fresh.textContent, /1 email ready to send through Resend/);
    assert.match(fresh.textContent, /gone@x\.ng: opted out/);
    assert.match(fresh.querySelector(".jd-outreach-preview").textContent, /Reply "unsubscribe" and we won't email you again/);
    await click(byText(fresh, "button", "Approve and send 1 email"));
    await settle();
    const resolve = calls.find((call) => call.body.action === "approvals.resolve");
    assert.deepEqual([resolve.fn, resolve.body.approvalId, resolve.body.decision], ["jd-connect", "approval-1", "approve"]);
    assert.ok(calls.findIndex((call) => call.body.action === "outreach.email.settle") > calls.indexOf(resolve), "settled after the approval");
    assert.match(fresh.textContent, /Sent\. Your email service accepted 1 email/);
    assert.match(fresh.textContent, /1 new contact was added to JD Cloud/);
  } finally { env.cleanup(); }
});

test("declining at review sends nothing and records the refusal", async () => {
  const env = setupDom();
  const calls = backend({
    "jd-automation:outreach.email.status": () => ok({ connected: true, server: "Resend" }),
    "jd-automation:outreach.email.prepare": () => ok({ batchId: "batch-2", approvalId: "approval-2", server: "Resend", recipients: 1, blocked: [], preview: { to: "a@b.ng", subject: "Hi", text: "Hello" } }),
    "jd-connect:approvals.resolve": () => ok({ approved: false, denied: true }),
    "jd-automation:outreach.email.settle": () => ok({ status: "denied" }),
  });
  try {
    await env.render(React.createElement(OutreachKit, { agent: KIT_AGENT, businessId: "biz-1", businesses: BUSINESSES }));
    await click(byText(env.container, "button", "Send follow-up 1 from your email"));
    await settle();
    const dialog = env.container.querySelector(".jd-outreach-dialog");
    await type(labelled(dialog, "From"), "ada@naijahaul.com");
    await submit(byText(dialog, "button", "Review before sending"));
    await settle();
    await click(byText(dialog, "button", "Don't send"));
    await settle();
    const resolve = calls.find((call) => call.body.action === "approvals.resolve");
    assert.equal(resolve.body.decision, "deny");
    assert.ok(calls.some((call) => call.body.action === "outreach.email.settle"));
    assert.equal(env.container.querySelector(".jd-outreach-dialog"), null, "the dialog closes");
  } finally { env.cleanup(); }
});

const CONTACTS = {
  id: "table-contacts", name: "Contacts", system_key: "contacts", description: "People", row_count: 1,
  columns: [{ key: "name", label: "Name", type: "text" }, { key: "email", label: "Email", type: "email" }, { key: "status", label: "Status", type: "select", options: ["new", "contacted", "opted_out"] }],
};
const OVERVIEW = { business: { id: "biz-1", name: "NaijaHaul" }, tables: [CONTACTS], usage: { rows: 1, row_limit: 10000, tables: 1, table_limit: 20, opted_out: 0, searches_24h: 4, emails_sent_30d: 12 } };

test("JD Cloud opens a business's tables, lists rows, adds a contact and shows refusals plainly", async () => {
  const env = setupDom();
  let saveAnswer = ok({ inserted: 1, updated: 0, skipped: [], row_count: 2 });
  const calls = backend({
    "cloud.overview": () => ok(OVERVIEW),
    "cloud.rows.list": (body) => ok({ table: CONTACTS, rows: body.search ? [] : [{ id: "row-1", data: { name: "Ada Obi", email: "ada@x.ng", status: "opted_out" } }], total: body.search ? 0 : 1, limit: 50, offset: 0 }),
    "cloud.rows.save": () => saveAnswer,
  });
  try {
    await env.render(React.createElement(CloudPanel, { business: { id: "biz-1", name: "NaijaHaul" }, onClose: () => {} }));
    await settle();
    assert.match(env.container.querySelector(".jd-cloud-usage").textContent, /1 of 10,000 rows.*1 of 20 tables.*4 web searches in 24 hours.*12 outreach emails in 30 days.*0 opted out/s);
    assert.equal(env.container.querySelector(".jd-cloud-table-button.is-active").textContent.replace(/\s+/g, ""), "Contacts1");
    const row = env.container.querySelector("tbody tr");
    assert.match(row.textContent, /Ada Obi.*ada@x\.ng.*Opted out/);
    assert.equal(row.className, "is-muted", "an opted-out contact is shown muted");

    await type(env.container.querySelector("input[type='search']"), "nobody");
    await settle(350);
    assert.equal(calls.filter((call) => call.body.action === "cloud.rows.list").at(-1).body.search, "nobody", "search waits for typing to pause");
    assert.match(env.container.textContent, /Nothing matches that search/);

    await click(byText(env.container, "button", "Add contact"));
    const dialog = env.container.querySelector(".jd-cloud-dialog");
    assert.equal(labelled(dialog, "Status").value, "new", "a new contact starts as new");
    await type(labelled(dialog, "Name"), "Ngozi Eze");
    await type(labelled(dialog, "Email"), "ngozi@shipco.ng");
    saveAnswer = ok({ inserted: 0, updated: 0, skipped: [{ index: 1, reason: "Email must be an email address" }], row_count: 1 });
    await submit(byText(dialog, "button", "Save"));
    await settle();
    assert.match(dialog.querySelector("[role='alert']").textContent, /Email must be an email address/, "the database's reason is shown");
    saveAnswer = ok({ inserted: 1, updated: 0, skipped: [], row_count: 2 });
    await submit(byText(dialog, "button", "Save"));
    await settle();
    const save = calls.filter((call) => call.body.action === "cloud.rows.save").at(-1).body;
    assert.deepEqual(save.rows, [{ data: { status: "new", name: "Ngozi Eze", email: "ngozi@shipco.ng" } }]);
    assert.equal(env.container.querySelector(".jd-cloud-dialog"), null);
    assert.match(env.container.textContent, /Added\./);
  } finally { env.cleanup(); }
});

test("JD Cloud designs a table and imports a CSV into it", async () => {
  const env = setupDom();
  const orders = { id: "table-orders", name: "Orders", system_key: null, description: "", row_count: 0, columns: [{ key: "customer", label: "Customer", type: "text" }, { key: "channel", label: "Channel", type: "select", options: ["WhatsApp", "Walk-in"] }] };
  let tables = [CONTACTS];
  const calls = backend({
    "cloud.overview": () => ok({ ...OVERVIEW, tables }),
    "cloud.rows.list": () => ok({ table: tables.at(-1), rows: [], total: 0, limit: 50, offset: 0 }),
    "cloud.table.save": () => { tables = [CONTACTS, orders]; return ok({ table: orders }); },
    "cloud.rows.save": (body) => ok({ inserted: body.rows.length - 1, updated: 0, skipped: [{ index: 2, reason: "Channel must be one of: WhatsApp, Walk-in" }], row_count: body.rows.length - 1 }),
  });
  try {
    await env.render(React.createElement(CloudPanel, { business: { id: "biz-1", name: "NaijaHaul" }, onClose: () => {} }));
    await settle();
    await click(byText(env.container, "button", "New table"));
    let dialog = env.container.querySelector(".jd-cloud-dialog");
    await type(labelled(dialog, "Name"), "Orders");
    await type(labelled(dialog, "Column name"), "Customer");
    await click(byText(dialog, "button", "Add column"));
    const names = [...dialog.querySelectorAll(".jd-cloud-column-row")];
    await type(names[1].querySelector("input"), "Channel");
    await act(() => { Simulate.change(names[1].querySelector("select"), { target: { value: "select" } }); });
    await type(labelled(dialog, "Choices, separated by commas"), "WhatsApp, Walk-in");
    await submit(byText(dialog, "button", "Create table"));
    await settle();
    const saved = calls.find((call) => call.body.action === "cloud.table.save").body;
    assert.deepEqual([saved.name, saved.columns], ["Orders", [{ key: "customer", label: "Customer", type: "text" }, { key: "channel", label: "Channel", type: "select", options: ["WhatsApp", "Walk-in"] }]]);
    assert.match(env.container.textContent, /Table created\./);
    assert.equal(env.container.querySelector(".jd-cloud-table-button.is-active").textContent.replace(/\s+/g, ""), "Orders0", "the new table opens");

    await click(byText(env.container, "button", "Import CSV"));
    dialog = env.container.querySelector(".jd-cloud-dialog");
    await type(labelled(dialog, "Or paste CSV text"), "Customer,Channel,Notes\nBisi,WhatsApp,first\nChidi,Fax,second\n");
    const maps = [...dialog.querySelectorAll(".jd-cloud-map select")].map((select) => select.value);
    assert.deepEqual(maps, ["customer", "channel", ""], "headers find their columns; unknown ones are skipped");
    await click(byText(dialog, "button", "Import 2 rows"));
    await settle();
    const imported = calls.filter((call) => call.body.action === "cloud.rows.save").at(-1).body;
    assert.deepEqual([imported.source, imported.rows], ["import", [{ data: { customer: "Bisi", channel: "WhatsApp" } }, { data: { customer: "Chidi", channel: "Fax" } }]]);
    assert.match(dialog.textContent, /Imported: 1 new, 0 updated, 1 skipped/);
    assert.match(dialog.textContent, /Row 2: Channel must be one of: WhatsApp, Walk-in/);
  } finally { env.cleanup(); }
});

test("JD Cloud says plainly when its database update is not applied yet", async () => {
  const env = setupDom();
  backend({ "cloud.overview": () => refused({ error: "JD Cloud is not switched on for this workspace yet.", code: "backend_not_applied" }) });
  try {
    await env.render(React.createElement(CloudPanel, { business: { id: "biz-1", name: "NaijaHaul" }, onClose: () => {} }));
    await settle();
    assert.match(env.container.querySelector("[role='alert']").textContent, /waiting for its database update on this server\. Nothing is lost/);
    assert.ok(byText(env.container, "button", "Retry"));
  } finally { env.cleanup(); }
});

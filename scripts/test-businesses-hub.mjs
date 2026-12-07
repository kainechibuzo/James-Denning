// JSDOM interaction suite for the Businesses directory (org-oriented, real data only).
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
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/businesses-hub-`);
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
    writeFileSync(
      outPath,
      "export const supabase = { functions: { invoke: (...args) => globalThis.__jdInvokeImpl(...args) } };\n"
    );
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
    if (!existsSync(target) && existsSync(target + ".jsx")) target += ".jsx";
    if (!existsSync(target) && existsSync(target + ".mjs")) target += ".mjs";
    if (!existsSync(target) && existsSync(target + ".js")) target += ".js";
    if (!existsSync(target) && existsSync(target + ".json")) target += ".json";
    if (existsSync(target) && target.startsWith(process.cwd())) {
      await stageModule(target);
      const targetRel = mapExt(target.slice(process.cwd().length + 1));
      const targetOut = resolve(temp, targetRel);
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

await stageModule(resolve("src/shell/BusinessesHub.jsx"));
await stageModule(resolve("src/contexts/confirm.jsx"));
const { blueprintsAwaitingBusiness, blueprintBusinessPayload, businessForBlueprint, normaliseBusinessName } = await import(pathToFileURL(resolve(temp, "src/shell/business-blueprints.mjs")).href);
const { BusinessesHub, buildBusinessRows, businessInitials, formatBusinessDate, BUSINESSES_BACKEND_NOTE } = await import(pathToFileURL(resolve(temp, "src/shell/BusinessesHub.mjs")).href);
const { ConfirmProvider } = await import(pathToFileURL(resolve(temp, "src/contexts/confirm.mjs")).href);

const BLUEPRINTS = [
  { id: "bp-1", title: "NaijaHaul", industry: "Logistics", status: "provisioned", created_at: "2026-11-15T09:00:00.000Z" },
  { id: "bp-2", title: "Nexus Technologies Nigeria", industry: "Technology", status: "draft", created_at: "2026-11-24T09:00:00.000Z" },
];
const SERVER_BUSINESSES = [
  { id: "biz-1", name: "James Beats Records", industry: "Music", status: "active", owner_name: "Ada Lovelace", description: "Independent label", created_at: "2026-11-20T09:00:00.000Z" },
];

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/businesses" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = dom.window.document.getElementById("root");
  const root = createRoot(container);
  return {
    dom,
    container,
    root,
    cleanup() {
      act(() => root.unmount());
      dom.window.close();
    },
  };
}

const ORG = { id: "org-1", name: "Personal", created_at: "2026-01-01T00:00:00.000Z" };

function renderHub(env, props = {}, { withConfirm = false } = {}) {
  const hub = React.createElement(BusinessesHub, {
    user: { name: "Ada Lovelace", role: "admin" },
    organisation: ORG,
    canManageBusinesses: true,
    onOpenWorkspace: () => {},
    ...props,
  });
  return withConfirm ? React.createElement(ConfirmProvider, null, hub) : hub;
}

const actionsOf = (calls) => calls.map(([, options]) => options?.body?.action);

test("pure helpers: initials, date formatting, row building", () => {
  assert.equal(businessInitials("NaijaHaul"), "N");
  assert.equal(businessInitials("Nexus Technologies Nigeria"), "NT");
  assert.equal(businessInitials(""), "JD");
  assert.equal(formatBusinessDate("2026-11-15T09:00:00.000Z").length > 0, true);
  assert.equal(formatBusinessDate("not-a-date"), null);
  assert.equal(formatBusinessDate(null), null);

  const rows = buildBusinessRows({
    organisation: { id: "org-1", name: "Personal", created_at: "2026-01-01T00:00:00.000Z" },
    blueprints: BLUEPRINTS,
    businesses: SERVER_BUSINESSES,
    userName: "Ada Lovelace",
  });
  assert.equal(rows[0].kind, "current");
  assert.equal(rows[0].name, "Personal");
  assert.equal(rows[0].owner, "Ada Lovelace");
  assert.equal(rows.filter((row) => row.kind === "blueprint").length, 2);
  assert.equal(rows.filter((row) => row.kind === "business").length, 1);
  // No invented rows beyond current org + real blueprints + real server businesses
  assert.equal(rows.length, 4);
});

test("renders current organisation, blueprints and server businesses; pins persist; menu opens", async () => {
  const invokeCalls = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    invokeCalls.push([fn, options]);
    assert.equal(fn, "jd-automation");
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: BLUEPRINTS }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: SERVER_BUSINESSES }, error: null };
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env));
    });
    assert.match(env.container.textContent, /Personal/);
    assert.match(env.container.textContent, /Ada Lovelace/);
    assert.match(env.container.textContent, /NaijaHaul/);
    assert.match(env.container.textContent, /Nexus Technologies Nigeria/);
    assert.match(env.container.textContent, /James Beats Records/);
    // The workspace row reads as the workspace, never as a "current" business
    // (December 2026: a workspace named like the product looked like a stray
    // business with a CURRENT badge above the real ones).
    const workspaceRow = env.container.querySelector(".jd-business-row");
    assert.equal(workspaceRow.querySelector(".jd-business-name").textContent, "Personal");
    assert.equal(workspaceRow.querySelector(".jd-business-tag").textContent, "Workspace");
    assert.equal(workspaceRow.querySelector(".jd-business-meta").textContent, "Your workspace · Ada Lovelace");
    assert.doesNotMatch(env.container.textContent, /\bCurrent\b|current workspace/);
    assert.match(env.container.querySelector(".jd-businesses-foot").textContent, /^\d+ business(es)? in this workspace/);
    assert.deepEqual(new Set(actionsOf(invokeCalls)), new Set(["organisation.blueprints.list", "businesses.list"]));
    assert.ok([...env.container.querySelectorAll("button")].some((b) => /New business/.test(b.textContent)));
    const menuButtons = [...env.container.querySelectorAll("button")].filter((b) => /More options for NaijaHaul/.test(b.getAttribute("aria-label") || ""));
    assert.equal(menuButtons.length, 1);
    await act(async () => { Simulate.click(menuButtons[0]); });
    const pinItem = [...env.container.querySelectorAll("[role='menuitem']")].find((b) => /Pin business/.test(b.textContent));
    assert.ok(pinItem, "pin action is offered");
    await act(async () => { Simulate.click(pinItem); });
    assert.match(env.dom.window.localStorage.getItem("jd_businesses_pins_v1"), /blueprint:bp-1/);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("businesses.list unavailable shows an honest notice instead of fake data", async () => {
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: BLUEPRINTS }, error: null };
    return { data: null, error: { message: "Unknown action: businesses.list" } };
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env));
    });
    assert.match(env.container.textContent, /pending businesses migration/i);
    assert.match(env.container.textContent, /Personal/);
    assert.doesNotMatch(env.container.textContent, /James Beats Records/);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("create business: modal posts businesses.create and the new row renders", async () => {
  const invokeCalls = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    invokeCalls.push([fn, options]);
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: [] }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: [] }, error: null };
    if (options.body.action === "businesses.create") {
      return { data: { business: { id: "biz-new", name: options.body.name, industry: options.body.industry, description: options.body.description, status: "active", owner_name: "Ada Lovelace", created_at: "2026-11-28T09:00:00.000Z" } }, error: null };
    }
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env));
    });
    const newBtn = [...env.container.querySelectorAll("button")].find((b) => /New business/.test(b.textContent));
    await act(async () => { Simulate.click(newBtn); });
    const form = env.container.querySelector("form[role='dialog'], form.jd-sheet");
    assert.ok(form, "create dialog opened");
    const nameInput = form.querySelector("input[placeholder*='James Beats']");
    nameInput.value = "Skyline Logistics";
    await act(async () => { Simulate.change(nameInput); });
    await act(async () => { Simulate.submit(form); });
    assert.match(env.container.textContent, /Skyline Logistics/);
    assert.ok(actionsOf(invokeCalls).includes("businesses.create"));
    const createCall = invokeCalls.find(([, options]) => options.body.action === "businesses.create")[1];
    assert.equal(createCall.body.name, "Skyline Logistics");
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("delete business: type-to-confirm gates businesses.delete; row removed after success", async () => {
  const invokeCalls = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    invokeCalls.push([fn, options]);
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: [] }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: SERVER_BUSINESSES }, error: null };
    if (options.body.action === "businesses.delete") return { data: { ok: true }, error: null };
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env, {}, { withConfirm: true }));
    });
    assert.match(env.container.textContent, /James Beats Records/);
    const menuBtn = [...env.container.querySelectorAll("button")].find((b) => /More options for James Beats Records/.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(menuBtn); });
    const deleteItem = [...env.container.querySelectorAll("[role='menuitem']")].find((b) => /Delete business/.test(b.textContent));
    assert.ok(deleteItem, "delete action offered to manager");
    await act(async () => { Simulate.click(deleteItem); });
    // Type-to-confirm dialog appears; confirm stays disabled until the name matches
    const dialog = env.container.querySelector("[role='dialog'][aria-label='Delete business']");
    assert.ok(dialog, "confirm dialog opened");
    const typedInput = dialog.querySelector("input");
    const confirmBtn = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Delete");
    assert.equal(confirmBtn.disabled, true);
    typedInput.value = "James Beats Records";
    await act(async () => { Simulate.change(typedInput); });
    assert.equal(confirmBtn.disabled, false);
    await act(async () => { Simulate.click(confirmBtn); });
    assert.ok(actionsOf(invokeCalls).includes("businesses.delete"));
    const deleteCall = invokeCalls.find(([, options]) => options.body.action === "businesses.delete")[1];
    assert.equal(deleteCall.body.businessId, "biz-1");
    assert.doesNotMatch(env.container.textContent, /James Beats Records/);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("archive business: businesses.update flips status to archived", async () => {
  const invokeCalls = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    invokeCalls.push([fn, options]);
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: [] }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: SERVER_BUSINESSES }, error: null };
    if (options.body.action === "businesses.update") {
      return { data: { business: { ...SERVER_BUSINESSES[0], status: options.body.status } }, error: null };
    }
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env));
    });
    const menuBtn = [...env.container.querySelectorAll("button")].find((b) => /More options for James Beats Records/.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(menuBtn); });
    const archiveItem = [...env.container.querySelectorAll("[role='menuitem']")].find((b) => /Archive business/.test(b.textContent));
    assert.ok(archiveItem, "archive action offered to manager");
    await act(async () => { Simulate.click(archiveItem); });
    const updateCall = invokeCalls.find(([, options]) => options.body.action === "businesses.update");
    assert.ok(updateCall, "businesses.update invoked");
    assert.equal(updateCall[1].body.status, "archived");
    assert.equal(updateCall[1].body.businessId, "biz-1");
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("non-privileged member sees the directory read-only, with no backend fetch and no mutating actions", async () => {
  let invokeCalls = 0;
  globalThis.__jdInvokeImpl = async () => { invokeCalls += 1; return { data: {}, error: null }; };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(
        React.createElement(BusinessesHub, {
          user: { name: "Grace Hopper", role: "staff" },
          organisation: ORG,
          canManageBusinesses: false,
        })
      );
    });
    assert.match(env.container.textContent, /Personal/);
    assert.equal(invokeCalls, 0);
    assert.ok(![...env.container.querySelectorAll("button")].some((b) => /New business/.test(b.textContent)));
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("blueprint service failure shows an honest error and still lists the current organisation", async () => {
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: null, error: { message: "denied" } };
    return { data: { businesses: [] }, error: null };
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env));
    });
    assert.match(env.container.textContent, /could not be loaded/i);
    assert.match(env.container.textContent, /Personal/);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("search filters rows and clearing restores them", async () => {
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: BLUEPRINTS }, error: null };
    return { data: { businesses: [] }, error: null };
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env));
    });
    const searchToggle = [...env.container.querySelectorAll("button")].find((b) => /search businesses/i.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(searchToggle); });
    const input = env.container.querySelector("input[type='search']");
    assert.ok(input);
    input.value = "nexus";
    await act(async () => { Simulate.change(input); });
    assert.match(env.container.textContent, /Nexus Technologies Nigeria/);
    assert.doesNotMatch(env.container.textContent, /NaijaHaul/);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

assert.ok(BUSINESSES_BACKEND_NOTE.length > 0);

// ---------------------------------------------------------------------------
// Planned businesses: an Operations blueprint becomes a business profile so it
// can be chosen in the chat picker (December 2026).


test("planned-business helpers: pending list, payload and matching", () => {
  assert.equal(normaliseBusinessName("  NaijaHaul   Logistics "), "naijahaul logistics");
  const blueprints = [
    { id: "bp-a", title: "NaijaHaul Logistics Limited", industry: "Trucking", status: "provisioned", blueprint_json: { businessModel: "  Per-trip haulage.  " } },
    { id: "bp-b", title: "Nexus Technologies Nigeria", industry: "Technology", status: "draft" },
    { id: "bp-c", title: "naijahaul logistics limited", status: "approved" },
    { id: "bp-d", title: "Rejected Plan", status: "rejected" },
    { id: "bp-e", title: " ", status: "draft" },
    { title: "No id", status: "draft" },
  ];
  // Nothing set up yet: duplicates collapse to the newest, rejected/blank/id-less are never offered.
  assert.deepEqual(blueprintsAwaitingBusiness(blueprints, []).map((bp) => bp.id), ["bp-a", "bp-b"]);
  // A profile with the same name (any case/spacing) or linked by source_blueprint_id takes the blueprint off the list.
  assert.deepEqual(blueprintsAwaitingBusiness(blueprints, [{ id: "biz-1", name: "NAIJAHAUL  Logistics Limited" }]).map((bp) => bp.id), ["bp-b"]);
  assert.deepEqual(blueprintsAwaitingBusiness(blueprints, [{ id: "biz-2", name: "Renamed", source_blueprint_id: "bp-b" }]).map((bp) => bp.id), ["bp-a"]);
  assert.deepEqual(blueprintsAwaitingBusiness(null, null), []);

  assert.deepEqual(blueprintBusinessPayload(blueprints[0]), {
    action: "businesses.create", name: "NaijaHaul Logistics Limited", industry: "Trucking", description: "Per-trip haulage.", sourceBlueprintId: "bp-a",
  });
  assert.equal(blueprintBusinessPayload(blueprints[1]).description, "", "no business model, no invented description");
  assert.equal(businessForBlueprint([{ id: "biz-1", name: "naijahaul logistics limited" }], blueprints[0])?.id, "biz-1");
  assert.equal(businessForBlueprint([{ id: "biz-2", name: "Other", source_blueprint_id: "bp-a" }], blueprints[0])?.id, "biz-2");
  assert.equal(businessForBlueprint([{ id: "biz-3", name: "Other" }], blueprints[0]), null);
});

test("a blueprint that already has a business profile is listed once, as that business", () => {
  const rows = buildBusinessRows({
    organisation: ORG,
    blueprints: BLUEPRINTS,
    businesses: [...SERVER_BUSINESSES, { id: "biz-naija", name: "naijahaul", status: "active", created_at: "2026-11-29T09:00:00.000Z" }],
    userName: "Ada Lovelace",
  });
  assert.deepEqual(rows.filter((row) => /naijahaul/i.test(row.name)).map((row) => row.kind), ["business"]);
  assert.equal(rows.filter((row) => row.kind === "blueprint").length, 1);
  assert.equal(rows.find((row) => row.kind === "blueprint").raw.id, "bp-2", "blueprint rows keep their source record");
});

test("opening a planned business sets it up in one tap, moves its pin and opens it", async () => {
  const opened = [];
  const adopted = [];
  const created = { id: "biz-from-bp", name: "NaijaHaul", industry: "Logistics", status: "active", created_at: "2026-12-06T09:00:00.000Z" };
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: BLUEPRINTS }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: [] }, error: null };
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  env.dom.window.localStorage.setItem("jd_businesses_pins_v1", JSON.stringify(["blueprint:bp-1"]));
  try {
    await act(async () => {
      env.root.render(renderHub(env, {
        onAdoptBlueprint: async (blueprint) => { adopted.push(blueprint); return created; },
        onOpenBusiness: (business) => opened.push(business),
      }));
    });
    assert.match(env.container.textContent, /Tap a planned business to set it up for chats/);
    const open = env.container.querySelector("button[aria-label='Open business: NaijaHaul']");
    assert.ok(open, "planned rows are labelled as businesses to open");
    await act(async () => { Simulate.click(open); });
    assert.deepEqual(adopted.map((bp) => bp.id), ["bp-1"], "the full blueprint record is handed over");
    assert.equal(adopted[0].industry, "Logistics");
    assert.deepEqual(opened, [created]);
    assert.deepEqual(JSON.parse(env.dom.window.localStorage.getItem("jd_businesses_pins_v1")), ["business:biz-from-bp"], "the pin follows the row to its business");
    assert.equal(env.container.querySelector("button[aria-label='Open business: NaijaHaul']"), null, "the planned row is replaced by the business row");
    assert.ok(env.container.querySelector("button[aria-label='Open workspace: NaijaHaul']"));
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("a failed set-up keeps the planned row and opens nothing", async () => {
  const opened = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: BLUEPRINTS }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: [] }, error: null };
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env, { onAdoptBlueprint: async () => null, onOpenBusiness: (business) => opened.push(business) }));
    });
    await act(async () => { Simulate.click(env.container.querySelector("button[aria-label='Open business: NaijaHaul']")); });
    assert.deepEqual(opened, []);
    const row = env.container.querySelector("button[aria-label='Open business: NaijaHaul']");
    assert.ok(row, "the planned row stays");
    assert.equal(row.disabled, false, "the row is usable again");
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("without set-up support a planned row still opens its blueprint", async () => {
  const blueprintOpens = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: BLUEPRINTS }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: [] }, error: null };
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env, { onOpenBlueprint: (row) => blueprintOpens.push(row.id) }));
    });
    assert.doesNotMatch(env.container.textContent, /Tap a planned business/);
    await act(async () => { Simulate.click(env.container.querySelector("button[aria-label='View blueprint: NaijaHaul']")); });
    assert.deepEqual(blueprintOpens, ["blueprint:bp-1"]);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("creating a business tells the app so the chat picker refreshes", async () => {
  let changed = 0;
  globalThis.__jdInvokeImpl = async (fn, options) => {
    if (options.body.action === "organisation.blueprints.list") return { data: { blueprints: [] }, error: null };
    if (options.body.action === "businesses.list") return { data: { businesses: [] }, error: null };
    if (options.body.action === "businesses.create") return { data: { business: { id: "biz-new", name: options.body.name, status: "active" } }, error: null };
    throw new Error(`unexpected action ${options.body.action}`);
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env, { onBusinessesChanged: () => { changed += 1; } }));
    });
    await act(async () => { Simulate.click([...env.container.querySelectorAll("button")].find((b) => /New business/.test(b.textContent))); });
    const form = env.container.querySelector("form[role='dialog'], form.jd-sheet");
    const nameInput = form.querySelector("input[placeholder*='James Beats']");
    nameInput.value = "Harbour Freight Co";
    await act(async () => { Simulate.change(nameInput); });
    await act(async () => { Simulate.submit(form); });
    assert.equal(changed, 1);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

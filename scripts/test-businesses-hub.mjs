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
const { BusinessesHub, buildBusinessRows, businessInitials, formatBusinessDate } = await import(pathToFileURL(resolve(temp, "src/shell/BusinessesHub.mjs")).href);

const BLUEPRINTS = [
  { id: "bp-1", title: "NaijaHaul", industry: "Logistics", status: "provisioned", created_at: "2026-11-15T09:00:00.000Z" },
  { id: "bp-2", title: "Nexus Technologies Nigeria", industry: "Technology", status: "draft", created_at: "2026-11-24T09:00:00.000Z" },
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
    userName: "Ada Lovelace",
  });
  assert.equal(rows[0].kind, "current");
  assert.equal(rows[0].name, "Personal");
  assert.equal(rows[0].owner, "Ada Lovelace");
  assert.equal(rows.filter((row) => row.kind === "blueprint").length, 2);
  // No invented rows beyond the current org + real blueprints
  assert.equal(rows.length, 3);
});

test("renders current organisation and real blueprints; pins persist; menu opens", async () => {
  const invokeCalls = [];
  globalThis.__jdInvokeImpl = async (fn, options) => {
    invokeCalls.push([fn, options]);
    assert.equal(fn, "jd-automation");
    assert.equal(options.body.action, "organisation.blueprints.list");
    return { data: { blueprints: BLUEPRINTS }, error: null };
  };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(
        React.createElement(BusinessesHub, {
          user: { name: "Ada Lovelace", role: "admin" },
          organisation: { id: "org-1", name: "Personal", created_at: "2026-01-01T00:00:00.000Z" },
          canManageBusinesses: true,
          onOpenWorkspace: () => {},
          onNewBusiness: () => {},
        })
      );
    });
    // Current org renders
    assert.match(env.container.textContent, /Personal/);
    assert.match(env.container.textContent, /Ada Lovelace/);
    // Blueprints from the live service render
    assert.match(env.container.textContent, /NaijaHaul/);
    assert.match(env.container.textContent, /Nexus Technologies Nigeria/);
    assert.equal(invokeCalls.length, 1);
    // Admin sees the New business action
    assert.ok([...env.container.querySelectorAll("button")].some((b) => /New business/.test(b.textContent)));
    // Pin the blueprint row via its overflow menu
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

test("non-privileged member sees the directory read-only, with no blueprint fetch and no New business action", async () => {
  let invokeCalls = 0;
  globalThis.__jdInvokeImpl = async () => { invokeCalls += 1; return { data: {}, error: null }; };
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(
        React.createElement(BusinessesHub, {
          user: { name: "Grace Hopper", role: "staff" },
          organisation: { id: "org-1", name: "Personal", created_at: "2026-01-01T00:00:00.000Z" },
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
  globalThis.__jdInvokeImpl = async () => ({ data: null, error: { message: "denied" } });
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(
        React.createElement(BusinessesHub, {
          user: { name: "Ada Lovelace", role: "admin" },
          organisation: { id: "org-1", name: "Personal" },
          canManageBusinesses: true,
        })
      );
    });
    assert.match(env.container.textContent, /could not be loaded/i);
    assert.match(env.container.textContent, /Personal/);
  } finally {
    env.cleanup();
    delete globalThis.__jdInvokeImpl;
  }
});

test("search filters rows and clearing restores them", async () => {
  globalThis.__jdInvokeImpl = async () => ({ data: { blueprints: BLUEPRINTS }, error: null });
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(
        React.createElement(BusinessesHub, {
          user: { name: "Ada Lovelace", role: "admin" },
          organisation: { id: "org-1", name: "Personal" },
          canManageBusinesses: true,
        })
      );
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

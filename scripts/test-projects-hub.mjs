// JSDOM suite for the Projects hub rename flow (mocked onRenameProject prop).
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
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/projects-hub-`);
after(() => rmSync(temp, { recursive: true, force: true }));

const staged = new Set();
async function stageModule(absPath) {
  if (staged.has(absPath)) return;
  staged.add(absPath);
  const rel = absPath.slice(process.cwd().length + 1);
  const mapExt = (p) => (p.endsWith(".json") ? p + ".mjs" : p.replace(/\.jsx$/, ".mjs"));
  const outPath = resolve(temp, mapExt(rel));
  mkdirSync(dirname(outPath), { recursive: true });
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

await stageModule(resolve("src/shell/ProjectsHub.jsx"));
const { ProjectsHub } = await import(pathToFileURL(resolve(temp, "src/shell/ProjectsHub.mjs")).href);

const PROJECTS = [
  { id: "p-1", name: "Q4 Launch", description: "Ship the launch", kind: "initiative", status: "active", pinned: false, updated_at: "2026-11-20T09:00:00.000Z", metadata_json: { owner_name: "Ada Lovelace" } },
];

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/projects" });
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
    cleanup() { act(() => root.unmount()); dom.window.close(); },
  };
}

function renderHub(env, props = {}) {
  return React.createElement(ProjectsHub, {
    projects: PROJECTS,
    loading: false,
    error: "",
    canCreate: true,
    onRefresh: () => {},
    onOpenProject: () => {},
    onNewProject: () => {},
    onTogglePin: () => {},
    onArchiveProject: () => {},
    ...props,
  });
}

test("rename menu item opens a dialog prefilled with the project name", async () => {
  const env = setupDom();
  try {
    await act(async () => { env.root.render(renderHub(env, { onRenameProject: async () => ({ ok: true }) })); });
    const more = [...env.container.querySelectorAll("button")].find((b) => /More options for Q4 Launch/.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(more); });
    const item = [...env.container.querySelectorAll("[class*='jd-sheet-row'],button")].find((b) => /Rename project/.test(b.textContent));
    assert.ok(item, "rename action offered");
    await act(async () => { Simulate.click(item); });
    const dialog = env.container.querySelector("[role='dialog'][aria-labelledby='jd-rename-project-title']");
    assert.ok(dialog, "rename dialog opened");
    const nameInput = dialog.querySelector("input");
    assert.equal(nameInput.value, "Q4 Launch");
  } finally { env.cleanup(); }
});

test("rename submit passes name and description to onRenameProject; dialog closes on success", async () => {
  const calls = [];
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env, {
        onRenameProject: async (project, values) => { calls.push([project.id, values]); return { ok: true }; },
      }));
    });
    const more = [...env.container.querySelectorAll("button")].find((b) => /More options/.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(more); });
    const item = [...env.container.querySelectorAll("button")].find((b) => /Rename project/.test(b.textContent));
    await act(async () => { Simulate.click(item); });
    const dialog = env.container.querySelector("[role='dialog']");
    const nameInput = dialog.querySelector("input");
    nameInput.value = "Q4 Mega Launch";
    await act(async () => { Simulate.change(nameInput); });
    await act(async () => { Simulate.submit(dialog); });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "p-1");
    assert.equal(calls[0][1].name, "Q4 Mega Launch");
    assert.equal(calls[0][1].description, "Ship the launch");
    assert.equal(env.container.querySelector("[role='dialog']"), null, "dialog closed after success");
  } finally { env.cleanup(); }
});

test("rename failure keeps the dialog open and shows the honest error", async () => {
  const env = setupDom();
  try {
    await act(async () => {
      env.root.render(renderHub(env, {
        onRenameProject: async () => ({ ok: false, error: "The projects backend isn't enabled on this server yet" }),
      }));
    });
    const more = [...env.container.querySelectorAll("button")].find((b) => /More options/.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(more); });
    const item = [...env.container.querySelectorAll("button")].find((b) => /Rename project/.test(b.textContent));
    await act(async () => { Simulate.click(item); });
    const dialog = env.container.querySelector("[role='dialog']");
    await act(async () => { Simulate.submit(dialog); });
    assert.ok(env.container.querySelector("[role='dialog']"), "dialog stays open on failure");
    assert.match(env.container.textContent, /isn't enabled on this server yet/i);
  } finally { env.cleanup(); }
});

test("rename action is not offered when onRenameProject is not provided", async () => {
  const env = setupDom();
  try {
    await act(async () => { env.root.render(renderHub(env)); });
    const more = [...env.container.querySelectorAll("button")].find((b) => /More options/.test(b.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(more); });
    assert.ok(![...env.container.querySelectorAll("button")].some((b) => /Rename project/.test(b.textContent)));
  } finally { env.cleanup(); }
});

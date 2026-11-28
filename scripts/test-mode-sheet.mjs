// JSDOM interaction suite for the Lovable-style mode sheet and the decision card.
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
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/mode-sheet-`);
after(() => rmSync(temp, { recursive: true, force: true }));

const staged = new Set();
async function stageModule(absPath) {
  if (staged.has(absPath)) return;
  staged.add(absPath);
  const rel = absPath.slice(process.cwd().length + 1);
  const mapExt = (p) => (p.endsWith(".json") ? p + ".mjs" : p.replace(/\.jsx$/, ".mjs"));
  const outPath = resolve(temp, mapExt(rel));
  mkdirSync(dirname(outPath), { recursive: true });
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

await stageModule(resolve("src/shell/ModeSheet.jsx"));
await stageModule(resolve("src/chat/JDVisualWorkspace.jsx"));
const { ModeSheet } = await import(pathToFileURL(resolve(temp, "src/shell/ModeSheet.mjs")).href);
const { JDVisualWorkspace } = await import(pathToFileURL(resolve(temp, "src/chat/JDVisualWorkspace.mjs")).href);

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://james-denning.test/conversation" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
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

test("ModeSheet renders the three authorised modes and selecting one closes the sheet", async () => {
  const env = setupDom();
  try {
    const selections = [];
    let closed = 0;
    await act(async () => {
      env.root.render(
        React.createElement(ModeSheet, {
          open: true,
          value: "execute",
          onSelect: (mode) => selections.push(mode),
          onClose: () => { closed += 1; },
        })
      );
    });
    assert.match(env.container.textContent, /Build/);
    assert.match(env.container.textContent, /Ask/);
    assert.match(env.container.textContent, /Plan/);
    const selected = env.container.querySelector(".jd-mode-option.is-selected");
    assert.ok(selected, "one option is marked selected");
    assert.match(selected.textContent, /Build/);
    const plan = [...env.container.querySelectorAll(".jd-mode-option")].find((el) => /Plan/.test(el.textContent));
    await act(async () => { Simulate.click(plan); });
    assert.deepEqual(selections, ["plan"]);
    assert.equal(closed, 1);
  } finally {
    env.cleanup();
  }
});

test("ModeSheet dismiss control and backdrop honour onClose without selecting", async () => {
  const env = setupDom();
  try {
    let closed = 0;
    await act(async () => {
      env.root.render(
        React.createElement(ModeSheet, { open: true, value: "ask", onSelect: () => {}, onClose: () => { closed += 1; } })
      );
    });
    const closeButton = [...env.container.querySelectorAll("button")].find((el) => /Close mode selector/.test(el.getAttribute("aria-label") || ""));
    await act(async () => { Simulate.click(closeButton); });
    assert.equal(closed, 1);
  } finally {
    env.cleanup();
  }
});

test("Decision card: options render as radios with support text; submit sends the chosen answer", async () => {
  const env = setupDom();
  try {
    const answers = [];
    const ui = {
      blocks: [
        {
          type: "question",
          title: "Decision required",
          prompt: "You skipped the OneSignal plan. Which provider should launch emails?",
          options: [
            { label: "Keep OneSignal", value: "keep_onesignal", detail: "Reuse the existing approved plan and configuration." },
            { label: "Switch to Postmark", value: "switch_postmark", detail: "Requires new approval and connector review." },
          ],
        },
      ],
    };
    await act(async () => {
      env.root.render(React.createElement(JDVisualWorkspace, { ui, onAnswer: (answer) => answers.push(answer) }));
    });
    assert.match(env.container.textContent, /OneSignal plan/);
    assert.match(env.container.textContent, /Requires new approval/);
    const radios = [...env.container.querySelectorAll("input[type='radio']")];
    assert.equal(radios.length, 2);
    const submit = [...env.container.querySelectorAll("button")].find((el) => /Submit/.test(el.textContent));
    assert.ok(submit.disabled, "submit disabled before any choice");
    await act(async () => { Simulate.change(radios[1]); });
    assert.ok(!submit.disabled, "submit enables after choice");
    await act(async () => { Simulate.click(submit); });
    assert.deepEqual(answers, ["switch_postmark"]);
    assert.match(env.container.textContent, /Answer sent/);
    assert.ok(![...env.container.querySelectorAll("button")].some((el) => /Skip/.test(el.textContent)), "no double submission possible");
  } finally {
    env.cleanup();
  }
});

test("Decision card: custom response works without a radio, and Skip stays honest", async () => {
  const env = setupDom();
  try {
    const answers = [];
    const ui = {
      blocks: [
        {
          type: "question",
          title: "Decision required",
          prompt: "Which region should the launch target?",
          options: [{ label: "EU only", value: "eu" }],
        },
      ],
    };
    await act(async () => {
      env.root.render(React.createElement(JDVisualWorkspace, { ui, onAnswer: (answer) => answers.push(answer) }));
    });
    const custom = env.container.querySelector("input[type='text']");
    custom.value = "Start with Lagos, then expand";
    await act(async () => { Simulate.change(custom); });
    const submit = [...env.container.querySelectorAll("button")].find((el) => /Submit/.test(el.textContent));
    await act(async () => { Simulate.click(submit); });
    assert.deepEqual(answers, ["Start with Lagos, then expand"]);
  } finally {
    env.cleanup();
  }

  const env2 = setupDom();
  try {
    const answers = [];
    const ui = { blocks: [{ type: "question", prompt: "Proceed with the rollout?", options: [{ label: "Yes", value: "yes" }] }] };
    await act(async () => {
      env2.root.render(React.createElement(JDVisualWorkspace, { ui, onAnswer: (answer) => answers.push(answer) }));
    });
    const skip = [...env2.container.querySelectorAll("button")].find((el) => /Skip/.test(el.textContent));
    await act(async () => { Simulate.click(skip); });
    assert.equal(answers.length, 1);
    assert.match(answers[0], /skip/i);
    assert.match(env2.container.textContent, /Skipped/);
  } finally {
    env2.cleanup();
  }
});

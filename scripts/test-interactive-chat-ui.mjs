// JSDOM interaction suite for StructuredResponse, InlineConnectorCard, and SpecialistSelectorCard.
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
const temp = mkdtempSync(`${process.cwd()}/node_modules/.cache/interactive-chat-ui-`);
after(() => rmSync(temp, { recursive: true, force: true }));

const staged = new Set();
async function stageModule(absPath) {
  if (staged.has(absPath)) return;
  staged.add(absPath);
  const rel = absPath.slice(process.cwd().length + 1);
  const mapExt = (p) => p.endsWith(".json") ? p + ".mjs" : p.replace(/\.jsx$/, ".mjs");
  const outPath = resolve(temp, mapExt(rel));
  mkdirSync(dirname(outPath), { recursive: true });
  if (absPath.endsWith(".json")) {
    writeFileSync(outPath, `export default ${readFileSync(absPath, "utf8")};`);
    return;
  }
  let source = readFileSync(absPath, "utf8");
  // Strip CSS imports and import attributes on converted JSON modules for JSDOM
  source = source.replace(/^\s*import\s+['"][^'"]+\.css['"];?\s*$/gm, "");
  source = source.replace(/\s+with\s*\{\s*type\s*:\s*['"]json['"]\s*\}/g, "");
  // Rewrite relative imports that point to .jsx or .json files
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

const srPath = resolve("src/chat/StructuredResponse.jsx");
const ssPath = resolve("src/chat/SpecialistSelectorCard.jsx");
await stageModule(srPath);
await stageModule(ssPath);

const { StructuredResponse } = await import(pathToFileURL(resolve(temp, "src/chat/StructuredResponse.mjs")).href);
const { SpecialistSelectorCard } = await import(pathToFileURL(resolve(temp, "src/chat/SpecialistSelectorCard.mjs")).href);
const { specialistRetryOffer } = await import(pathToFileURL(resolve(temp, "src/chat/agent-recommendations.mjs")).href);

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://jd.test/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.sessionStorage = dom.window.sessionStorage;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.querySelector("#root"));
  return {
    root,
    cleanup: async () => {
      await act(async () => root.unmount());
      dom.window.close();
      delete globalThis.window;
      delete globalThis.document;
      delete globalThis.sessionStorage;
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    },
  };
}

test("StructuredResponse renders tactile multi-choice cards, recommended pills, deliverables, and connector prompts", async () => {
  const { root, cleanup } = setupDom();
  const submitted = [];
  const connected = [];
  const response = {
    version: 1,
    blocks: [
      { id: "intro", type: "message", variant: "callout", content: "Welcome to JD planning." },
      {
        id: "team-pick",
        type: "choice",
        variant: "specialist_teams",
        question: "Which build approach fits?",
        subtitle: "Pick one option below.",
        multiple: false,
        options: [
          {
            label: "Full Product Launch",
            value: "full",
            recommended: true,
            subtitle: "4-agent team",
            rateLabel: "$4 / hour",
            highlights: ["Market research", "Architecture & QA"],
            estTime: "1.5–2.5 hrs",
            estCost: "$6–$10",
          },
          {
            label: "Lean MVP",
            value: "mvp",
            subtitle: "3-agent team",
            rateLabel: "$3 / hour",
          },
        ],
      },
      {
        id: "gh-prompt",
        type: "connector_prompt",
        connectorId: "github",
        reason: "Connect GitHub to read repository source.",
        capabilities: ["Read selected files", "Search code"],
      },
    ],
  };

  try {
    await act(async () => {
      root.render(
        React.createElement(StructuredResponse, {
          response,
          messageId: "msg-1",
          scope: "org:user",
          role: "owner",
          answers: [],
          streaming: false,
          disabled: false,
          renderMarkdown: (txt) => React.createElement("p", null, txt),
          onAnswer: async (payload, reqId) => {
            submitted.push({ payload, reqId });
            return true;
          },
          onConnectService: (entry) => connected.push(entry),
        }),
      );
    });

    const text = document.body.textContent;
    assert.match(text, /Welcome to JD planning\./);
    assert.match(text, /Full Product Launch/);
    assert.match(text, /Recommended/);
    assert.match(text, /\$4 \/ hour/);
    assert.match(text, /Market research/);
    assert.match(text, /Est\. time: 1\.5–2\.5 hrs/);
    assert.match(text, /Connect GitHub/);

    // Select option A and submit
    const radios = [...document.querySelectorAll('input[type="radio"]')];
    assert.equal(radios.length, 2);
    await act(async () => {
      Simulate.change(radios[0], { target: { checked: true } });
    });
    const form = document.querySelector("form.jd-response-interaction");
    await act(async () => {
      Simulate.submit(form);
    });
    assert.equal(submitted.length, 1);
    assert.deepEqual(submitted[0].payload, { messageId: "msg-1", blockId: "team-pick", values: ["full"] });
    assert.match(document.body.textContent, /Answer recorded/);

    // Connect GitHub prompt button
    const connectBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Connect GitHub"));
    assert.ok(connectBtn);
    await act(async () => connectBtn.click());
    assert.equal(connected.length, 1);
    assert.equal(connected[0].id, "github");

    // Not now dismisses connector card cleanly
    const notNowBtn = [...document.querySelectorAll("button")].find((b) => b.textContent === "Not now");
    await act(async () => notNowBtn.click());
    assert.match(document.body.textContent, /Skipped GitHub connection for now/);
  } finally {
    await cleanup();
  }
});

test("SpecialistSelectorCard offers one optional deep-dive, lets the user change specialist and time, and runs only after an approved server quote", async () => {
  const { root, cleanup } = setupDom();
  const quotes = [];
  const decisions = [];
  const teamPlans = [];
  let duration = 1800;
  let dismissed = false;

  try {
    const render = (extra = {}) =>
      act(async () => {
        root.render(
          React.createElement(SpecialistSelectorCard, {
            item: { id: "msg-spec", toolEvents: [] },
            recommendation: {
              id: "software_engineer",
              name: "Frontend Developer",
              mode: "team",
              task: "Build and launch our SaaS dashboard",
            },
            duration,
            onDurationChange: (next) => {
              duration = next;
            },
            onRequestQuote: (target) => quotes.push(target),
            onDecideProposal: (proposal, decision) => decisions.push([proposal.proposal_id, decision]),
            onCoordinateTeam: (team) => teamPlans.push(team.title),
            onDismiss: () => {
              dismissed = true;
            },
            ...extra,
          }),
        );
      });

    await render();
    const text = document.body.textContent;
    assert.match(text, /Go deeper with a Frontend Developer Agent/);
    assert.match(text, /the app's screens, components, states, offline support and starter code/);
    assert.doesNotMatch(text, /architecture|data model/, "the frontend offer promises frontend work, not backend design");
    // The time is a cap, and the figure the most it can cost, not a forecast.
    assert.match(text, /30 mins cap/);
    assert.match(text, /At most ₦[\d,]+ \(estimate\)/);
    assert.doesNotMatch(text, /Up to \d/);
    // The heavy team roster and legal-sounding disclaimers are gone.
    assert.doesNotMatch(text, /Recommended Specialist Teams|Server-verified|indicative default|planning previews only/);
    assert.equal(document.querySelector('select[aria-label="Choose single specialist agent"]'), null, "options stay folded until asked for");

    const button = (label) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label));
    await act(async () => button("Change specialist or time").click());
    const agentSelect = document.querySelector('select[aria-label="Choose single specialist agent"]');
    const timeSelect = document.querySelector('select[aria-label="Time cap"]');
    assert.ok(agentSelect && timeSelect);
    await act(async () => {
      Simulate.change(agentSelect, { target: { value: "finance_analyst" } });
      Simulate.change(timeSelect, { target: { value: "900" } });
    });
    assert.equal(duration, 900);

    await act(async () => button("Get exact quote").click());
    assert.equal(quotes.length, 1);
    assert.equal(quotes[0].id, "finance_analyst");
    // The quote carries a complete brief aimed at the chosen specialist,
    // ending with the numbered deliverables its report is checked against.
    assert.equal(quotes[0].task, "A cash-flow forecast, unit economics and break-even point for: Build and launch our SaaS dashboard. Deliver: 1) Assumptions; 2) Unit economics; 3) 12-month cash-flow forecast; 4) Break-even point; 5) Sensitivity; 6) Funding need and runway.");

    // A team is only ever a planning prompt, never an approval.
    await act(async () => button("Bigger job? Plan it with the").click());
    assert.deepEqual(teamPlans, ["Full Product Launch Team"]);

    await act(async () => button("No thanks").click());
    assert.equal(dismissed, true);

    // Server quote: plain figures and one-tap approval.
    await render({
      proposal: {
        proposal_id: "prop-1",
        role: "finance_analyst",
        status: "awaiting_approval",
        rate_minor_per_hour: 150000,
        allocated_seconds: 900,
        spend_cap_seconds: 900,
        estimated_amount_minor: 37500,
        currency: "NGN",
      },
    });
    const quoteText = document.body.textContent;
    assert.match(quoteText, /Finance & Forecast Analyst: your quote/);
    // A 15-minute approval is a spending cap: the quote never reads as 15 minutes of work.
    assert.match(quoteText, /15 min cap/);
    assert.match(quoteText, /At most ₦375/);
    assert.match(quoteText, /This is a cap, not working time: the specialist's work stops after about 75 seconds, and only the time it uses counts\. Specialist time isn't charged yet\./);
    assert.doesNotMatch(quoteText, /Up to 15 min|stops automatically at 15 minutes/);
    await act(async () => button("Approve & run").click());
    assert.deepEqual(decisions, [["prop-1", "approve"]]);

    // A quote that cannot run explains why in plain words and offers no approval.
    await render({
      proposal: {
        proposal_id: "prop-2",
        role: "research_analyst",
        status: "quote_only",
        authorization_block_reason: "subscription_expired",
        rate_minor_per_hour: 150000,
        allocated_seconds: 1800,
        estimated_amount_minor: 75000,
        currency: "NGN",
      },
    });
    assert.match(document.body.textContent, /can't run yet: your plan or trial has ended/);
    assert.equal(button("Approve & run"), undefined);

    // A quote that failed shows a plain-language notice (a straight-ruled
    // inline alert) and keeps the quote button available for a retry.
    await render({ proposal: { error: "JD couldn't prepare this quote: the brief, specialist or time didn't fit the quote rules. Nothing was charged or started. Try again, or pick another specialist or time." } });
    const notice = document.querySelector(".jd-response-error[role='alert']");
    assert.ok(notice, "the failure is announced as an alert");
    assert.match(notice.textContent, /couldn't prepare this quote/);
    assert.doesNotMatch(document.body.textContent, /discovery/i, "no discovery-service wording in a quote");
    assert.ok(button("Get exact quote"), "the user can retry the quote");
  } finally {
    await cleanup();
  }
});

test("a failed approved specialist run offers the same specialist, task and time again with a fresh quote", async () => {
  const task = "Architecture, data model and a staged build plan for: An attendance SaaS for Nigerian schools.";
  const approved = (extra = "") => "[JD APPROVED SPECIALIST RUN] Execute the exact approved task below. Do not reinterpret it, add another approval request, or ask the user to repeat it.\n\nSpecialist: software_engineer\nApproved allocation: 30 minutes\n" + extra + "\nApproved task:\n" + task;
  const offer = specialistRetryOffer(approved());
  assert.equal(offer.id, "software_engineer");
  assert.equal(offer.exactTask, task);
  assert.equal(offer.seconds, 1800);
  assert.equal(offer.retry, true);
  assert.equal(specialistRetryOffer(approved("Standing assignment: round 3\n")), null, "a standing hire retries on its own schedule");
  assert.equal(specialistRetryOffer("Research the EV market in Nigeria"), null, "ordinary prompts have their own Retry button");
  assert.equal(specialistRetryOffer(approved().replace("software_engineer", "astrologer")), null, "unknown specialists are not offered");

  const { root, cleanup } = setupDom();
  const quotes = [];
  try {
    const render = (item) => act(async () => {
      root.render(React.createElement(SpecialistSelectorCard, {
        item, recommendation: offer, duration: offer.seconds,
        onRequestQuote: (target) => quotes.push(target), onDismiss: () => {},
      }));
    });
    const button = (label) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label));

    await render({ id: "msg-failed", toolEvents: [] });
    const text = document.body.textContent;
    assert.match(text, /Try the Frontend Developer Agent again/);
    assert.match(text, /stopped before the specialist started, so no specialist time was used/);
    assert.doesNotMatch(text, /Go deeper|second pass/);
    assert.equal(document.querySelector("section").getAttribute("aria-label"), "Try the specialist again");
    await act(async () => button("Get a new quote").click());
    assert.deepEqual(quotes, [{ id: "software_engineer", name: "Frontend Developer", task, seconds: 1800 }], "the exact approved task and time, re-quoted");

    // If the specialist had started, the card doesn't claim no time was used.
    await render({ id: "msg-failed-later", toolEvents: [{ name: "delegate_to_specialist_agent", status: "failed" }] });
    assert.match(document.body.textContent, /stopped before it finished/);
    assert.doesNotMatch(document.body.textContent, /no specialist time was used/);
  } finally {
    await cleanup();
  }
});

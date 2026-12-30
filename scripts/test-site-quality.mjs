import test from "node:test";
import assert from "node:assert/strict";
import {
  SITE_QUALITY_RULES,
  checkSiteHtmlQuality,
  siteQualityRetryMessage,
} from "../supabase/functions/_shared/jd-site-quality.mjs";
import { websiteTurnGuidance } from "../supabase/functions/_shared/jd-website-preview.mjs";
import { SITE_GENERATOR_PROMPT } from "../supabase/functions/_shared/jd-site-design-prompt.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const good = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sweet Crumb Bakery</title><style>body{margin:0;font-size:18px}h1{font-size:clamp(44px,6vw,72px)}p{font-size:17px}</style></head><body><main><h1>Fresh bread every morning</h1><p>Baked at our shop in Yaba. Order on WhatsApp.</p></main></body></html>`;

test("a clean site passes all quality rules", () => {
  assert.deepEqual(SITE_QUALITY_RULES.map((r) => r.id), [
    "title-in-head", "lorem-ipsum", "banned-heading-phrases", "start-free-trial-repeat",
    "distinct-font-sizes", "remote-image", "viewport-meta",
  ]);
  const result = checkSiteHtmlQuality(good);
  assert.equal(result.ok, true);
  assert.equal(result.failed.length, 0);
});

test("each quality rule fails on its own and the retry message names it", () => {
  const cases = [
    ["title-in-head", good.replace("<title>Sweet Crumb Bakery</title>", ""), "title-in-head"],
    ["lorem-ipsum", good.replace("Fresh bread every morning", "Lorem Ipsum dolor"), "lorem-ipsum"],
    ["banned-heading-phrases", good.replace("Fresh bread every morning", "Unlock your bakery"), "banned-heading-phrases"],
    ["start-free-trial-repeat", good.replace("</main>", "</main><p>Start Free Trial</p><p>Start Free Trial</p><p>Start Free Trial</p>"), "start-free-trial-repeat"],
    ["distinct-font-sizes", good.replace(/<style>[\s\S]*?<\/style>/, "<style>body{font-size:18px}</style>").replace(/<h1>/, '<h1 style="font-size:18px">'), "distinct-font-sizes"],
    ["remote-image", good.replace("</main>", '<img src="https://example.com/a.jpg" alt=""></main>'), "remote-image"],
    ["viewport-meta", good.replace(/<meta name="viewport"[^>]*>/, ""), "viewport-meta"],
  ];
  for (const [name, html, expectedId] of cases) {
    const result = checkSiteHtmlQuality(html);
    assert.equal(result.ok, false, name);
    assert.ok(result.failed.some((r) => r.id === expectedId), name);
    assert.match(siteQualityRetryMessage(result.failed), new RegExp(expectedId), name);
  }
});

test("the runtime prompt module matches prompts/site-generator.md and both guidance paths include it", () => {
  const source = readFileSync(resolve("prompts/site-generator.md"), "utf8");
  assert.equal(SITE_GENERATOR_PROMPT, source);
  const create = websiteTurnGuidance("Build a website for my bakery");
  assert.ok(create?.instruction.includes(SITE_GENERATOR_PROMPT));
  assert.match(create.instruction, /PROJECT OUTPUT CONTRACT FOR create_site_project/);
  assert.doesNotMatch(create.instruction, /entrance transitions/i);
  const edit = websiteTurnGuidance("Change the hero heading", { editing: true });
  assert.ok(edit?.instruction.includes(SITE_GENERATOR_PROMPT));
  assert.match(edit.instruction, /OUTPUT CONTRACT FOR THIS TOOL/);
});

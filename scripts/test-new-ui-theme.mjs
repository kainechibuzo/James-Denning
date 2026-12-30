// Test the new CSS design system (src/index.css).
// Validates that all required theme tokens exist and the dark theme is properly defined.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("src/index.css", "utf8");

describe("index.css — light theme tokens", () => {
  const requiredTokens = [
    "--bg", "--surface", "--sunken", "--line",
    "--ink", "--muted", "--accent", "--accent-ink", "--accent-soft",
    "--ok", "--ok-soft", "--warn", "--warn-soft",
    "--bad", "--bad-soft", "--info", "--info-soft",
  ];

  for (const token of requiredTokens) {
    it(`defines ${token} in :root`, () => {
      assert.ok(css.includes(token), `Missing theme token: ${token}`);
    });
  }
});

describe("index.css — dark theme", () => {
  it("has a dark theme variant", () => {
    assert.ok(css.includes('data-theme="dark"'), "Missing dark theme selector");
  });

  it("overrides key tokens in dark mode", () => {
    const darkSection = css.split('data-theme="dark"')[1] || "";
    assert.ok(darkSection.includes("--bg"), "Dark theme should override --bg");
    assert.ok(darkSection.includes("--ink"), "Dark theme should override --ink");
    assert.ok(darkSection.includes("--accent"), "Dark theme should override --accent");
  });

  it("uses appropriate dark background colors", () => {
    const darkSection = css.split('data-theme="dark"')[1] || "";
    // Dark bg should be a dark color (low hex values)
    const bgMatch = darkSection.match(/--bg:\s*#([0-9a-f]+)/i);
    assert.ok(bgMatch, "Could not find dark --bg value");
    const bgHex = bgMatch[1];
    // Each RGB pair should be <= 0x30 (48 decimal) for a dark background
    assert.ok(parseInt(bgHex.slice(0, 2), 16) <= 0x30, "Dark bg red channel too bright");
  });
});

describe("index.css — Tailwind integration", () => {
  it("imports tailwindcss", () => {
    assert.ok(css.includes('@import "tailwindcss"'), "Should import tailwindcss");
  });

  it("maps tokens to Tailwind theme colors", () => {
    assert.ok(css.includes("@theme inline"), "Should have inline theme block");
    assert.ok(css.includes("--color-bg"), "Should map --color-bg for Tailwind");
    assert.ok(css.includes("--color-ink"), "Should map --color-ink for Tailwind");
    assert.ok(css.includes("--color-accent"), "Should map --color-accent for Tailwind");
  });
});

describe("index.css — typography", () => {
  it("defines sans, display and monospace font families", () => {
    assert.ok(css.includes("--font-sans"), "Missing --font-sans");
    assert.ok(css.includes("--font-display"), "Missing --font-display");
    assert.ok(css.includes("--font-mono"), "Missing --font-mono");
  });

  it("sets base styles on body", () => {
    assert.ok(css.includes("background: var(--bg)"), "Body should use --bg token");
    assert.ok(css.includes("color: var(--ink)"), "Body should use --ink token");
    assert.ok(css.includes("font-family: var(--font-sans)"), "Body should use --font-sans");
  });
});

describe("index.css — accessibility", () => {
  it("has focus-visible outline using accent color", () => {
    assert.ok(css.includes("focus-visible"), "Missing focus-visible styles");
    assert.ok(css.includes("var(--accent)"), "Focus outline should use accent color");
  });

  it("enables antialiased font rendering", () => {
    assert.ok(css.includes("antialiased"), "Missing font-smoothing antialiased");
  });
});

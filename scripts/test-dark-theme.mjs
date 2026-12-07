import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const [theme, css, app, entry] = await Promise.all([
  read("src/config/theme.js"),
  read("src/styles/dark-theme.css"),
  read("src/styles/app.css"),
  read("src/main.jsx"),
]);

test("dark mode is navy paper with ivory type, not true black", () => {
  assert.match(css, /--jd-night-0:oklch\(0\.225 0\.033 262\)/);
  assert.match(css, /--jd-night-ink:oklch\(0\.95 0\.012 85\)/);
  assert.match(css, /--jd-canvas:var\(--jd-night-0\)/);
  assert.match(css, /--jd-card:var\(--jd-night-1\)/);
  assert.match(css, /--jd-paper:var\(--jd-night-0\)/);
  assert.match(css, /--jd-text:var\(--jd-night-ink\)/);
  assert.match(css, /color-scheme:dark/);
  assert.doesNotMatch(css, /#000000|#090909|#050505/i);
});

test("inline-style palette mirrors the night tokens exactly", () => {
  const dark = theme.slice(theme.indexOf("export const DARK="));
  assert.match(dark, /white:"#131c2b",offWhite:"#131c2b",card:"#1a2333",filter:"#222b3c"/);
  assert.match(dark, /text:"#f2eee6",textSoft:"#d4d1c8",muted:"#c1bdb5"/);
  assert.doesNotMatch(dark, /#000000|#090909|#111111|#262626/i);
});

test("the night palette loads last, from the one shared stylesheet entry", () => {
  const imports = [...app.matchAll(/@import '([^']+)'/g)].map((match) => match[1]);
  assert.equal(imports.at(-1), "./dark-theme.css");
  assert.match(entry, /import '\.\/styles\/app\.css'/);
  assert.doesNotMatch(entry, /true-black-theme/);
});

test("dark workspace removes the light reference background artwork", () => {
  assert.match(css, /\.jd-workspace-page\{\s*background-image:none!important;/);
});

// A rule written for dark mode must not paint opaque neutral black or grey
// islands on the navy paper; colours come from the --jd-night-* tokens.
// Black shadows and white or black alpha tints stay allowed.
test("no dark rule paints true-black or neutral-grey surfaces", async () => {
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (entry.name.endsWith(".css")) files.push(path);
    }
  };
  await walk("src");
  const offenders = [];
  for (const file of files) {
    const source = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of source.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (!/data-theme\s*=\s*['"]?dark/.test(selector)) continue;
      for (const hex of body.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []) {
        const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16));
        if (Math.max(r, g, b) - Math.min(r, g, b) <= 6 && Math.max(r, g, b) <= 0x60) offenders.push(`${file}: ${selector.trim().slice(0, 80)} → ${hex}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

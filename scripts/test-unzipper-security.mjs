// Guards the unzipper (GHSA-2756-j7rr-9464) backport.
//
// unzipper 0.12.3 and earlier let a crafted archive write outside the
// extraction folder: Extract checked that the target path started with the
// folder's path, so a sibling such as "/out-evil" passed a check for "/out".
// unzipper reaches this project only through exceljs, which asks for
// ^0.10.11, so npm cannot pick the fix by itself and the override in
// package.json pins it. (The browser loads exceljs's own prebuilt bundle and
// never this copy; the app reads statements with workbook.xlsx.load, which
// uses JSZip.) These tests fail closed before the `npm audit --audit-level=high`
// gate in CI.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const lock = JSON.parse(readFileSync(resolve(root, "package-lock.json"), "utf8"));
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

// First release outside the advisory range.
const MINIMUM_FIXED = [0, 12, 4];
const ADVISORY = "GHSA-2756-j7rr-9464";

const parse = (version) => String(version).split("-")[0].split(".").map(Number);
const isFixed = (version) => {
  const [maj, min, pat] = parse(version);
  if (maj !== MINIMUM_FIXED[0]) return maj > MINIMUM_FIXED[0];
  if (min !== MINIMUM_FIXED[1]) return min > MINIMUM_FIXED[1];
  return pat >= MINIMUM_FIXED[2];
};

test(`${ADVISORY}: every resolved unzipper is outside the vulnerable range`, () => {
  const copies = Object.entries(lock.packages).filter(([name]) => name.endsWith("node_modules/unzipper"));
  assert.ok(copies.length > 0, "unzipper must be present in the lockfile");
  for (const [path, entry] of copies) {
    assert.equal(isFixed(entry.version), true, `${path} pinned to vulnerable unzipper ${entry.version}`);
    assert.equal(entry.resolved, `https://registry.npmjs.org/unzipper/-/unzipper-${entry.version}.tgz`,
      `${path} must resolve from the npm registry`);
  }
});

test("exceljs resolves the single patched copy", () => {
  const unzipperRoot = require.resolve("unzipper/package.json");
  const exceljsRequire = createRequire(require.resolve("exceljs/package.json"));
  assert.equal(exceljsRequire.resolve("unzipper/package.json"), unzipperRoot, "exceljs must not carry its own nested unzipper copy");
  const installed = JSON.parse(readFileSync(unzipperRoot, "utf8")).version;
  assert.equal(isFixed(installed), true, `installed unzipper ${installed} is vulnerable`);
});

test("the override that guarantees the fix is declared and pinned", () => {
  assert.equal(pkg.overrides?.unzipper, "^0.12.5",
    "package.json overrides.unzipper must stay at or above the first patched release");
});

test("deno.lock records the same overrides, so the frozen Edge Function deploy still resolves", () => {
  // Deno copies package.json's overrides into deno.lock; when they differ,
  // `deno cache --frozen` in the production functions deploy stops with
  // "The lockfile is out of date".
  const denoLock = JSON.parse(readFileSync(resolve(root, "deno.lock"), "utf8"));
  assert.deepEqual(denoLock.workspace?.packageJson?.overrides, pkg.overrides);
});

test("the patched extraction check is present in the installed copy", () => {
  // The fix compares the resolved target with the folder by relative path, so
  // a sibling folder that merely shares a prefix is rejected.
  const extract = readFileSync(resolve(root, "node_modules/unzipper/lib/extract.js"), "utf8");
  assert.match(extract, /path\.relative\(opts\.path, extractPath\)/, "the target must be checked relative to the folder");
  assert.match(extract, /rel\.startsWith\('\.\.'\)/, "paths that leave the folder must be rejected");
  assert.match(extract, /path\.isAbsolute\(rel\)/, "absolute targets must be rejected");
  assert.doesNotMatch(extract, /extractPath\.indexOf\(opts\.path\)\s*!=\s*0/, "the old prefix check must be gone");
});

test("an unpatched unzipper build would be rejected by these tests", () => {
  const vulnerable = ["0.10.14", "0.11.6", "0.12.1", "0.12.3"];
  const patched = ["0.12.4", "0.12.5", "0.13.0", "1.0.0"];
  for (const version of vulnerable) assert.equal(isFixed(version), false, `${version} must be rejected`);
  for (const version of patched) assert.equal(isFixed(version), true, `${version} must be accepted`);
});

test("exceljs still reads workbooks through the patched unzipper", async () => {
  const { default: ExcelJS } = await import("exceljs");
  const { Readable } = await import("node:stream");
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Statement").addRows([["Date", "Amount"], ["2026-12-08", 1500]]);
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  const streamed = new ExcelJS.Workbook();
  await streamed.xlsx.read(Readable.from([buffer]));
  assert.deepEqual(streamed.worksheets[0].getRow(2).values.slice(1), ["2026-12-08", 1500]);
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer);
  assert.deepEqual(loaded.worksheets[0].getRow(2).values.slice(1), ["2026-12-08", 1500]);
});

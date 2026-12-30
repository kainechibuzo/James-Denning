import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  SITE_BUILDER_PACKAGES,
  validateReactViteProject,
} from "../supabase/functions/_shared/jd-site-build-contract.mjs";
import {
  signSiteBuildRequest,
  verifySiteBuildRequest,
} from "../supabase/functions/_shared/jd-site-build-protocol.mjs";
import { createSiteBuildHandler } from "../site-build-worker/worker.mjs";
import { REACT_STARTER_SITE } from "../src/utils/site-project.ts";

globalThis.crypto ||= webcrypto;

const secret = "a".repeat(32);
const files = [
  { path: "index.html", content: "<div id=\"root\"></div><script type=\"module\" src=\"/src/main.tsx\"></script>" },
  { path: "package.json", content: JSON.stringify({
    dependencies: {
      react: SITE_BUILDER_PACKAGES.react,
      "react-dom": SITE_BUILDER_PACKAGES["react-dom"],
      vite: SITE_BUILDER_PACKAGES.vite,
      "@vitejs/plugin-react": SITE_BUILDER_PACKAGES["@vitejs/plugin-react"],
      "@tailwindcss/vite": SITE_BUILDER_PACKAGES["@tailwindcss/vite"],
      tailwindcss: SITE_BUILDER_PACKAGES.tailwindcss,
      typescript: SITE_BUILDER_PACKAGES.typescript,
    },
  }) },
  { path: "tsconfig.json", content: "{}" },
  { path: "vite.config.ts", content: "export default {}" },
  { path: "src/main.tsx", content: "import React from 'react';" },
];

test("React project validator accepts the supported baseline and rejects unpinned packages", () => {
  assert.deepEqual(validateReactViteProject(files), { files });
  assert.equal(validateReactViteProject(REACT_STARTER_SITE.files).error, undefined);
  const extraPackage = JSON.parse(files[1].content);
  extraPackage.dependencies["some-package"] = "1.0.0";
  assert.match(validateReactViteProject([
    ...files.filter((file) => file.path !== "package.json"),
    { path: "package.json", content: JSON.stringify(extraPackage) },
  ]).error, /not in the supported build-worker package set/);
  assert.match(validateReactViteProject([
    ...files,
    { path: "src/../secret.txt", content: "no" },
  ]).error, /Unsupported project path/);
  assert.match(validateReactViteProject([
    ...files,
    { path: "src/.env", content: "secret" },
  ]).error, /Environment and private-key files/);
});

test("the builder lockfile pins every exact package allowed by the contract", async () => {
  const lock = JSON.parse(await readFile(resolve("site-build-worker/container/package-lock.json"), "utf8"));
  const locked = lock.packages[""].dependencies;
  assert.deepEqual(locked, SITE_BUILDER_PACKAGES);
  for (const [name, version] of Object.entries(SITE_BUILDER_PACKAGES)) {
    assert.equal(lock.packages[`node_modules/${name}`]?.version, version, name);
  }
});

test("build request signatures bind the timestamp, request ID and exact body", async () => {
  const now = 1_800_000_000_000;
  const timestamp = String(Math.floor(now / 1000));
  const requestId = randomUUID();
  const body = JSON.stringify({ files });
  const signature = await signSiteBuildRequest(secret, timestamp, requestId, body);
  assert.equal(await verifySiteBuildRequest(secret, timestamp, requestId, body, signature, now), true);
  assert.equal(await verifySiteBuildRequest(secret, timestamp, requestId, `${body} `, signature, now), false);
  assert.equal(await verifySiteBuildRequest(secret, timestamp, randomUUID(), body, signature, now), false);
  assert.equal(await verifySiteBuildRequest("short", timestamp, requestId, body, signature, now), false);
});

test("worker authenticates requests, blocks replay, and returns build diagnostics", async () => {
  const now = 1_800_000_000_000;
  const timestamp = String(Math.floor(now / 1000));
  let calls = 0;
  const handler = createSiteBuildHandler({
    secret,
    now: () => now,
    runBuild: async () => {
      calls += 1;
      return { ok: false, error: "TypeScript type check failed.", logs: "Cannot find name 'missing'." };
    },
  });
  const requestId = randomUUID();
  const body = JSON.stringify({ files });
  const signature = await signSiteBuildRequest(secret, timestamp, requestId, body);
  const request = {
    method: "POST",
    pathname: "/v1/build",
    headers: {
      "x-jd-site-build-timestamp": timestamp,
      "x-jd-site-build-request-id": requestId,
      "x-jd-site-build-signature": signature,
    },
    body,
  };
  const failed = await handler(request);
  assert.equal(failed.status, 422);
  assert.equal(failed.body.status, "failed");
  assert.match(failed.body.logs, /Cannot find name/);
  assert.equal(calls, 1);
  assert.equal((await handler(request)).status, 409);
  assert.equal(calls, 1);

  const invalidRequestId = randomUUID();
  const invalidTimestamp = String(Math.floor(now / 1000));
  const invalid = await handler({
    ...request,
    headers: {
      ...request.headers,
      "x-jd-site-build-request-id": invalidRequestId,
      "x-jd-site-build-timestamp": invalidTimestamp,
      "x-jd-site-build-signature": "0".repeat(64),
    },
  });
  assert.equal(invalid.status, 401);
});

test("worker accepts a successful bundle only when it is a bounded HTML document", async () => {
  const now = 1_800_000_000_000;
  const timestamp = String(Math.floor(now / 1000));
  const handler = createSiteBuildHandler({
    secret,
    now: () => now,
    runBuild: async () => ({ ok: true, html: "<!doctype html><html><body>built</body></html>", logs: "Vite build passed." }),
  });
  const body = JSON.stringify({ files });
  const requestId = randomUUID();
  const signature = await signSiteBuildRequest(secret, timestamp, requestId, body);
  const response = await handler({
    method: "POST",
    pathname: "/v1/build",
    headers: {
      "x-jd-site-build-timestamp": timestamp,
      "x-jd-site-build-request-id": requestId,
      "x-jd-site-build-signature": signature,
    },
    body,
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.status, "completed");
  assert.match(response.body.html, /<html>/);
});

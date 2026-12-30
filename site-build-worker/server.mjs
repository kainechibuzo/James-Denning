import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { createSiteBuildHandler } from "./worker.mjs";
import { proxyRuntimeRequest, SiteRuntimeManager } from "./runtime-server.mjs";

const execFileAsync = promisify(execFile);
const IMAGE = process.env.JD_SITE_BUILD_IMAGE || "jd-site-builder:1";
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.JD_SITE_BUILD_HOST || "127.0.0.1";
const MAX_BUILD_MS = 120000;
const OUTPUT_MAX_BYTES = 10000000;
const BODY_MAX_BYTES = 1900000;
const RUNTIME_PATHS = new Set([
  "/v1/runtime/preview",
  "/v1/runtime/prepare",
  "/v1/runtime/activate",
  "/v1/runtime/abort",
  "/v1/runtime/deactivate",
]);

async function docker(args, options = {}) {
  return execFileAsync("docker", args, {
    encoding: "utf8",
    timeout: options.timeout || 15000,
    maxBuffer: options.maxBuffer || 32768,
    windowsHide: true,
  });
}

async function runDockerBuild(files) {
  if (process.platform !== "linux" || typeof process.getuid !== "function" || typeof process.getgid !== "function") {
    throw new Error("The build worker requires a Linux host.");
  }
  const workRoot = await mkdtemp(join(tmpdir(), "jd-site-build-"));
  const inputDir = join(workRoot, "input");
  await mkdir(inputDir, { recursive: true });
  const containerName = `jd-site-${randomUUID()}`;
  const uid = process.getuid();
  const gid = process.getgid();
  let created = false;

  try {
    for (const file of files) {
      const target = resolve(inputDir, ...file.path.split("/"));
      if (!target.startsWith(`${inputDir}${sep}`)) throw new Error("Invalid project path.");
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content, { encoding: "utf8", flag: "wx" });
    }

    await docker([
      "create",
      "--name", containerName,
      "--network", "none",
      "--cpus", "1",
      "--memory", "768m",
      "--pids-limit", "64",
      "--read-only",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "--user", `${uid}:${gid}`,
      "--tmpfs", `/tmp:rw,noexec,nosuid,nodev,size=48m,uid=${uid},gid=${gid}`,
      "--tmpfs", `/work:rw,noexec,nosuid,nodev,size=96m,uid=${uid},gid=${gid}`,
      "--tmpfs", `/out:rw,nosuid,nodev,size=8m,uid=${uid},gid=${gid}`,
      "--mount", `type=bind,source=${inputDir},target=/input,readonly`,
      IMAGE,
    ], { timeout: 15000 });
    created = true;

    let stdout = "";
    try {
      ({ stdout } = await docker(["start", "--attach", containerName], { timeout: MAX_BUILD_MS, maxBuffer: OUTPUT_MAX_BYTES }));
    } catch (error) {
      if (error?.killed || error?.code === "ETIMEDOUT") return { ok: false, error: "Build timed out after two minutes.", logs: "" };
      stdout = typeof error?.stdout === "string" ? error.stdout : "";
      if (!stdout) throw error;
    }

    const resultLine = stdout.trim().split(/\r?\n/).pop() || "";
    let result;
    try {
      result = JSON.parse(resultLine);
    } catch {
      throw new Error("The build container did not return a valid result.");
    }
    return result;
  } finally {
    if (created) {
      try { await docker(["rm", "-f", containerName], { timeout: 10000 }); } catch { /* container cleanup is retried by Docker host policy */ }
    }
    await rm(workRoot, { recursive: true, force: true });
  }
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > BODY_MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const secret = process.env.JD_SITE_BUILD_WORKER_SECRET || "";
if (new TextEncoder().encode(secret).length < 32) throw new Error("JD_SITE_BUILD_WORKER_SECRET must contain at least 32 bytes.");
await docker(["info", "--format", "{{.ServerVersion}}"], { timeout: 10000 });

const runtimeManager = new SiteRuntimeManager({ image: IMAGE });
await runtimeManager.initialize();
const handle = createSiteBuildHandler({
  secret,
  runBuild: runDockerBuild,
  runRuntime: (input) => runtimeManager.create(input),
  activateRuntime: (input) => runtimeManager.activate(input),
  abortRuntime: (input) => runtimeManager.abort(input),
  deactivateRuntime: (input) => runtimeManager.deactivate(input),
  logError: (requestId) => console.error(`Site build infrastructure failure for request ${requestId}.`),
});

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", "http://localhost").pathname;
  const runtime = runtimeManager.lookup(request.headers.host);
  if (runtime) {
    proxyRuntimeRequest(request, response, runtime);
    return;
  }
  if (pathname === "/healthz" && request.method === "GET") {
    const result = await handle({ method: "GET", pathname });
    response.writeHead(result.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(result.body));
    return;
  }
  if (request.method !== "POST" || (pathname !== "/v1/build" && !RUNTIME_PATHS.has(pathname))) {
    response.writeHead(404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ ok: false, error: "not_found" }));
    return;
  }
  const body = await readBody(request);
  if (body === null) {
    response.writeHead(413, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ ok: false, error: "request_too_large" }));
    return;
  }
  const result = await handle({
    method: request.method,
    pathname,
    headers: request.headers,
    body,
  });
  response.writeHead(result.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(result.body));
});

server.listen(PORT, HOST, () => console.log(`JD site build worker listening on ${HOST}:${PORT}.`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    void runtimeManager.close();
    server.close(() => process.exit(0));
  });
}

import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createAppSdkScript, createSiteLeadFormScript } from "../supabase/functions/_shared/jd-sites.mjs";

const execFileAsync = promisify(execFile);
const MAX_PROJECT_BYTES = 10000000;
const MAX_HTML_BYTES = 4000000;
const PREVIEW_TTL_MS = 30 * 60 * 1000;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const RUNTIME_ID_RE = /^[0-9a-f]{32}$/;

function publicBase(value) {
  try {
    const url = new URL(String(value || ""));
    const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash || !["", "/"].includes(url.pathname)) return null;
    return url;
  } catch {
    return null;
  }
}

function insertScript(html, script) {
  if (!script) return html;
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `${script}</head>`);
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, `${script}</body>`);
  return `${html}${script}`;
}

function previewSdk(config) {
  const tables = Array.isArray(config?.tables) ? config.tables.slice(0, 10).map((table) => ({
    key: String(table?.key || ""),
    name: String(table?.name || table?.key || ""),
    columns: Array.isArray(table?.columns) ? table.columns.map((column) => String(column)) : [],
  })) : [];
  const safe = JSON.stringify(tables).replace(/</g, "\\u003c");
  return `<script>(function(){var tables=${safe},rows={},user=null,n=0;tables.forEach(function(t){rows[t.key]=[]});function list(t){if(!rows[t])throw new Error("Unknown table: "+t);return rows[t]}window.JDApp={ready:Promise.resolve(),slug:"preview",config:{slug:"preview",auth:{enabled:false,minPasswordLength:8}},tables:tables,list:async function(t){return list(t).slice()},get:async function(t,id){return list(t).find(function(r){return r.id===id})||null},add:async function(t,data){var row=Object.assign({},data,{id:"preview-"+(++n)});list(t).push(row);return row},update:async function(t,id,data){var a=list(t),i=a.findIndex(function(r){return r.id===id});if(i<0)throw new Error("Record not found.");return a[i]=Object.assign({},a[i],data,{id:id})},remove:async function(t,id){var a=list(t),i=a.findIndex(function(r){return r.id===id});if(i>=0)a.splice(i,1);return {ok:true}},auth:{signUp:async function(x){user={id:"preview-user",email:String(x&&x.email||"preview@example.com"),name:String(x&&x.name||"Preview user"),role:"customer"};return user},signIn:async function(x){return this.signUp(x)},signInAdmin:async function(x){user={id:"preview-admin",email:String(x&&x.email||"owner@example.com"),name:"Preview admin",role:"admin"};return user},signOut:async function(){user=null},currentUser:async function(){return user},isAdmin:async function(){return Boolean(user&&user.role==="admin")}}};document.addEventListener("submit",function(e){var form=e.target;if(!form||!form.matches||!form.matches("form[data-jd-form],form[data-jd-lead]"))return;e.preventDefault();var message=document.createElement("p");message.setAttribute("role","status");message.textContent="Preview only; no message was sent.";form.replaceChildren(message);},true);})();</script>`;
}

function runtimeHost(base, key) {
  const host = `${key}.${base.hostname}`;
  return `${base.protocol}//${host}${base.port ? `:${base.port}` : ""}`;
}

function parseMappedPort(output) {
  const match = String(output || "").trim().match(/:(\d+)$/);
  return match ? Number(match[1]) : 0;
}

async function writeProjectFiles(directory, files) {
  let total = 0;
  for (const file of files) {
    total += Buffer.byteLength(file.content, "utf8");
    if (total > MAX_PROJECT_BYTES) throw new Error("The project is too large to run.");
    const target = resolve(directory, ...file.path.split("/"));
    if (!target.startsWith(`${directory}${sep}`)) throw new Error("Invalid project path.");
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content, { encoding: "utf8", flag: "wx", mode: 0o644 });
  }
}

export class SiteRuntimeManager {
  constructor({
    dataDir = process.env.JD_SITE_RUNTIME_DATA_DIR || "/var/lib/jd-site-runtime",
    image = process.env.JD_SITE_BUILD_IMAGE || "jd-site-builder:1",
    publicBaseUrl = process.env.JD_SITE_RUNTIME_PUBLIC_BASE_URL,
    maxRuntimes = Number(process.env.JD_SITE_RUNTIME_MAX_APPS || 10),
    maxPreviews = Number(process.env.JD_SITE_RUNTIME_MAX_PREVIEWS || 2),
    docker = (args, options = {}) => execFileAsync("docker", args, {
      encoding: "utf8",
      timeout: options.timeout || 15000,
      maxBuffer: options.maxBuffer || 32768,
      windowsHide: true,
    }),
    fetcher = fetch,
    now = Date.now,
  } = {}) {
    this.dataDir = resolve(dataDir);
    this.image = image;
    this.base = publicBase(publicBaseUrl);
    this.maxRuntimes = Math.max(1, maxRuntimes);
    this.maxPreviews = Math.max(1, maxPreviews);
    this.docker = docker;
    this.fetcher = fetcher;
    this.now = now;
    this.runtimes = new Map();
    this.activeSites = new Map();
    this.activePreviews = new Map();
    this.sweepTimer = null;
  }

  async initialize() {
    await mkdir(this.dataDir, { recursive: true });
    let active = {};
    try { active = JSON.parse(await readFile(join(this.dataDir, "active-sites.json"), "utf8")); }
    catch (error) { if (error?.code !== "ENOENT") throw error; }
    const names = await readdir(this.dataDir, { withFileTypes: true });
    for (const entry of names) {
      if (!entry.isDirectory() || !RUNTIME_ID_RE.test(entry.name)) continue;
      const directory = join(this.dataDir, entry.name);
      let metadata;
      try { metadata = JSON.parse(await readFile(join(directory, "runtime.json"), "utf8")); }
      catch { await this.removeRuntime(entry.name, directory); continue; }
      if (metadata.preview && Number(metadata.expiresAt) <= this.now()) {
        await this.removeRuntime(entry.name, directory);
        continue;
      }
      if (!metadata.preview && active[metadata.slug] !== entry.name) {
        await this.removeRuntime(entry.name, directory);
        continue;
      }
      try {
        const running = await this.docker(["inspect", "--format", "{{.State.Running}}", metadata.containerName]);
        if (String(running.stdout).trim() !== "true") await this.docker(["start", metadata.containerName]);
        const portResult = await this.docker(["port", metadata.containerName, "3000/tcp"]);
        const port = parseMappedPort(portResult.stdout);
        if (!port) throw new Error("Missing runtime port.");
        const runtime = { ...metadata, port, directory };
        this.runtimes.set(entry.name, runtime);
        if (runtime.preview) this.activePreviews.set(runtime.hostKey, entry.name);
        else this.activeSites.set(runtime.slug, entry.name);
      } catch {
        await this.removeRuntime(entry.name, directory);
      }
    }
    this.sweepTimer = setInterval(() => { void this.sweepExpired().catch(() => {}); }, 60000);
    this.sweepTimer.unref?.();
  }

  async close() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  async create({ siteId, slug, profile, files, endpoint = "", appConfig = null, preview = false }) {
    if (!this.base) throw new Error("The runtime wildcard domain is not configured.");
    if (process.platform !== "linux") throw new Error("The Node runtime requires a Linux Docker host.");
    if (!preview && (!SLUG_RE.test(String(slug || "")) || !siteId)) throw new Error("The runtime site identity is invalid.");
    const previewCount = [...this.runtimes.values()].filter((runtime) => runtime.preview).length;
    const publishedCount = [...this.runtimes.values()].filter((runtime) => !runtime.preview).length;
    if (preview && previewCount >= this.maxPreviews) throw new Error("Preview capacity is full. Close an existing preview and try again.");
    if (!preview && publishedCount >= this.maxRuntimes + 1) throw new Error("Published runtime capacity is full.");

    const id = randomUUID().replace(/-/g, "");
    const hostKey = preview ? `p-${id}` : slug;
    const directory = join(this.dataDir, id);
    const inputDir = join(directory, "input");
    const workDir = join(directory, "work");
    const containerName = `jd-app-${id}`;
    const networkName = `jd-net-${id}`;
    const expiresAt = preview ? this.now() + PREVIEW_TTL_MS : null;
    const metadata = { id, siteId: String(siteId || ""), slug: String(slug || ""), hostKey, profile, preview, expiresAt, containerName, networkName, endpoint, appConfig };
    let networkCreated = false;
    let containerCreated = false;
    try {
      await mkdir(inputDir, { recursive: true });
      await mkdir(workDir, { recursive: true });
      await chmod(workDir, 0o777);
      await writeProjectFiles(inputDir, files);
      await this.docker(["network", "create", "--internal", "--driver", "bridge", "--label", `jd.runtime=${id}`, networkName]);
      networkCreated = true;
      await this.docker([
        "create",
        "--name", containerName,
        "--network", networkName,
        "--publish", "127.0.0.1::3000",
        "--cpus", "1",
        "--memory", "1536m",
        "--pids-limit", "64",
        "--read-only",
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
        "--user", "1000:1000",
        "--restart", "unless-stopped",
        "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m,uid=1000,gid=1000",
        "--mount", `type=bind,source=${inputDir},target=/input,readonly`,
        "--mount", `type=bind,source=${workDir},target=/work`,
        "--label", `jd.runtime-id=${id}`,
        "--label", `jd.site-id=${metadata.siteId}`,
        "--label", `jd.site-slug=${metadata.slug}`,
        "--label", `jd.preview=${preview ? "true" : "false"}`,
        "--entrypoint", "node",
        this.image,
        "/opt/jd-site-builder/runtime-app.mjs",
        profile,
      ], { timeout: 20000 });
      containerCreated = true;
      await this.docker(["start", containerName]);
      const portResult = await this.docker(["port", containerName, "3000/tcp"]);
      const port = parseMappedPort(portResult.stdout);
      if (!port) throw new Error("The runtime container did not expose its internal app port.");
      const runtime = { ...metadata, port, directory };
      await this.waitUntilReady(runtime);
      this.runtimes.set(id, runtime);
      if (preview) {
        this.activePreviews.set(hostKey, id);
        await this.writeMetadata(runtime, true);
      } else {
        await this.writeMetadata(runtime, false);
      }
      return { id, runtimeUrl: runtimeHost(this.base, hostKey), hostKey };
    } catch (error) {
      if (containerCreated) await this.docker(["rm", "-f", containerName]).catch(() => {});
      if (networkCreated) await this.docker(["network", "rm", networkName]).catch(() => {});
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  async waitUntilReady(runtime) {
    const deadline = this.now() + 120000;
    while (this.now() < deadline) {
      try {
        const response = await this.fetcher(`http://127.0.0.1:${runtime.port}/`, { signal: AbortSignal.timeout(1500) });
        await response.body?.cancel();
        return;
      } catch {
        try {
          const running = await this.docker(["inspect", "--format", "{{.State.Running}}", runtime.containerName]);
          if (String(running.stdout).trim() !== "true") {
            const logs = await this.docker(["logs", "--tail", "80", runtime.containerName], { timeout: 10000, maxBuffer: 20000 }).catch(() => ({ stdout: "", stderr: "" }));
            const output = `${logs.stdout || ""}${logs.stderr || ""}`.slice(-8000);
            throw new Error(output ? `The app failed to start: ${output}` : "The app failed to start.");
          }
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("The app failed to start:")) throw error;
        }
        await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
      }
    }
    throw new Error("The app did not become ready within two minutes.");
  }

  async writeMetadata(runtime, active) {
    const record = { ...runtime, port: undefined, directory: undefined, active };
    const path = join(runtime.directory, "runtime.json");
    const temporary = `${path}.tmp`;
    await writeFile(temporary, JSON.stringify(record), "utf8");
    await rename(temporary, path);
  }

  async activate({ runtimeId, siteId, slug }) {
    const runtime = this.runtimes.get(String(runtimeId || ""));
    if (!runtime || runtime.preview || runtime.siteId !== String(siteId || "") || runtime.slug !== String(slug || "")) throw new Error("The prepared runtime could not be activated.");
    const oldId = this.activeSites.get(runtime.slug);
    await this.writeMetadata(runtime, true);
    this.activeSites.set(runtime.slug, runtime.id);
    const activeRecord = Object.fromEntries(this.activeSites);
    const activeFile = join(this.dataDir, "active-sites.json");
    await writeFile(`${activeFile}.tmp`, JSON.stringify(activeRecord), "utf8");
    await rename(`${activeFile}.tmp`, activeFile);
    if (oldId && oldId !== runtime.id) await this.removeRuntime(oldId);
    return { runtimeUrl: runtimeHost(this.base, runtime.hostKey) };
  }

  async abort(runtimeId) {
    const runtime = this.runtimes.get(String(runtimeId || ""));
    if (!runtime || runtime.preview) return false;
    await this.removeRuntime(runtime.id);
    return true;
  }

  async deactivate({ siteId, slug }) {
    const id = this.activeSites.get(String(slug || ""));
    const runtime = id ? this.runtimes.get(id) : null;
    if (!runtime || runtime.siteId !== String(siteId || "")) return false;
    const activeRecord = Object.fromEntries([...this.activeSites].filter(([activeSlug]) => activeSlug !== runtime.slug));
    const activeFile = join(this.dataDir, "active-sites.json");
    await writeFile(`${activeFile}.tmp`, JSON.stringify(activeRecord), "utf8");
    await rename(`${activeFile}.tmp`, activeFile);
    this.activeSites.delete(runtime.slug);
    await this.removeRuntime(runtime.id);
    return true;
  }

  async removeRuntime(id, knownDirectory) {
    const runtime = this.runtimes.get(String(id));
    const directory = knownDirectory || runtime?.directory || join(this.dataDir, String(id));
    let metadata = runtime;
    if (!metadata) {
      try { metadata = JSON.parse(await readFile(join(directory, "runtime.json"), "utf8")); } catch { metadata = null; }
    }
    if (metadata?.containerName) await this.docker(["rm", "-f", metadata.containerName]).catch(() => {});
    if (metadata?.networkName) await this.docker(["network", "rm", metadata.networkName]).catch(() => {});
    this.runtimes.delete(String(id));
    if (runtime?.preview && this.activePreviews.get(runtime.hostKey) === runtime.id) this.activePreviews.delete(runtime.hostKey);
    if (runtime && !runtime.preview && this.activeSites.get(runtime.slug) === runtime.id) this.activeSites.delete(runtime.slug);
    await rm(directory, { recursive: true, force: true });
  }

  async sweepExpired() {
    for (const runtime of this.runtimes.values()) {
      if (runtime.preview && runtime.expiresAt <= this.now()) await this.removeRuntime(runtime.id);
    }
  }

  lookup(hostname) {
    if (!this.base || !hostname) return null;
    const normalized = String(hostname).toLowerCase().replace(/:\d+$/, "");
    const suffix = `.${this.base.hostname.toLowerCase()}`;
    if (!normalized.endsWith(suffix)) return null;
    const key = normalized.slice(0, -suffix.length);
    if (!key || key.includes(".")) return null;
    const id = key.startsWith("p-") ? this.activePreviews.get(key) : this.activeSites.get(key);
    return id ? this.runtimes.get(id) || null : null;
  }
}

function previewCsp() {
  return "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self'; frame-src 'self'; form-action 'none'; base-uri 'self'; object-src 'none'";
}

export function proxyRuntimeRequest(request, response, runtime) {
  const originalHost = String(request.headers.host || "");
  const headers = { ...request.headers, host: originalHost, "x-forwarded-host": originalHost, "x-forwarded-proto": String(request.headers["x-forwarded-proto"] || "https") };
  for (const header of ["accept-encoding", "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"]) {
    delete headers[header];
  }
  const upstream = httpRequest({
    host: "127.0.0.1",
    port: runtime.port,
    method: request.method,
    path: request.url || "/",
    headers,
    timeout: 30000,
  });
  let requestSize = 0;
  request.on("data", (chunk) => {
    requestSize += chunk.length;
    if (requestSize > MAX_PROJECT_BYTES && !response.headersSent) {
      upstream.destroy();
      response.writeHead(413, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      response.end("Request body is too large.");
      request.destroy();
    }
  });
  request.on("aborted", () => upstream.destroy());
  upstream.on("timeout", () => upstream.destroy(new Error("upstream_timeout")));
  upstream.on("error", () => {
    if (response.headersSent) response.destroy();
    else {
      response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      response.end("The application runtime is unavailable.");
    }
  });
  upstream.on("response", (upstreamResponse) => {
    const headersOut = { ...upstreamResponse.headers };
    delete headersOut["transfer-encoding"];
    delete headersOut["content-length"];
    delete headersOut["content-encoding"];
    const contentType = String(upstreamResponse.headers["content-type"] || "");
    const shouldInject = contentType.includes("text/html") && request.method !== "HEAD" && ![204, 304].includes(upstreamResponse.statusCode || 0);
    let chunks = [];
    let size = 0;
    let streaming = !shouldInject;
    const sendHeaders = () => {
      if (runtime.preview) headersOut["content-security-policy"] = previewCsp();
      response.writeHead(upstreamResponse.statusCode || 502, headersOut);
    };
    if (streaming) sendHeaders();
    upstreamResponse.on("data", (chunk) => {
      if (streaming) { response.write(chunk); return; }
      chunks.push(chunk);
      size += chunk.length;
      if (size > MAX_HTML_BYTES) {
        streaming = true;
        sendHeaders();
        for (const buffered of chunks) response.write(buffered);
        chunks = [];
      }
    });
    upstreamResponse.on("end", () => {
      if (streaming) { response.end(); return; }
      let html = Buffer.concat(chunks).toString("utf8");
      if (runtime.preview) html = insertScript(html, previewSdk(runtime.appConfig));
      else if (runtime.appConfig && runtime.endpoint) {
        html = insertScript(html, createAppSdkScript(runtime.endpoint, runtime.slug, runtime.appConfig));
      }
      if (!runtime.preview && runtime.endpoint && runtime.slug) {
        html = insertScript(html, createSiteLeadFormScript(runtime.endpoint, runtime.slug));
      }
      if (runtime.preview) headersOut["content-security-policy"] = previewCsp();
      headersOut["content-length"] = Buffer.byteLength(html);
      response.writeHead(upstreamResponse.statusCode || 200, headersOut);
      response.end(html);
    });
    upstreamResponse.on("error", () => response.destroy());
  });

  request.pipe(upstream);
}


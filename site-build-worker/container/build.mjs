import { spawnSync } from "node:child_process";
import { readdir, readFile, mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import {
  SITE_BUILD_MAX_HTML_CHARS,
  SITE_BUILD_MAX_LOG_CHARS,
  validateReactViteProject,
} from "./jd-site-build-contract.mjs";

const INPUT = "/input";
const PROJECT = "/work";
const OUTPUT = "/out";
const ROOT = "/opt/jd-site-builder";
const MAX_CHILD_OUTPUT = 280000;

function trimLog(value) {
  return String(value || "").slice(-SITE_BUILD_MAX_LOG_CHARS);
}

async function walk(directory, base = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(absolute, base));
    else if (entry.isFile()) result.push({ path: relative(base, absolute).replace(/\\/g, "/"), content: await readFile(absolute, "utf8") });
    else throw new Error("The project contains an unsupported filesystem entry.");
  }
  return result;
}

async function copyProject(files) {
  for (const file of files) {
    const target = resolve(PROJECT, ...file.path.split("/"));
    if (!target.startsWith(`${PROJECT}${sep}`)) throw new Error("Invalid project path.");
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content, { encoding: "utf8", flag: "wx" });
  }
  await symlink(join(ROOT, "node_modules"), join(PROJECT, "node_modules"), "dir");
}

function runNode(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: PROJECT,
    env: { PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin", HOME: "/tmp", NODE_ENV: "production" },
    encoding: "utf8",
    maxBuffer: MAX_CHILD_OUTPUT,
    timeout: 90000,
    windowsHide: true,
  });
  return {
    status: result.status,
    signal: result.signal,
    output: trimLog(`${result.stdout || ""}${result.stderr || ""}`),
    error: result.error,
  };
}

function escapeEmbedded(value, tag) {
  const closeTag = tag === "script" ? /<\/script/gi : /<\/style/gi;
  return value.replace(closeTag, (match) => `<\\/${match.slice(2)}`);
}

function localAssetPath(value) {
  let decoded;
  try {
    decoded = decodeURIComponent(new URL(value, "https://jd.invalid/").pathname);
  } catch {
    return null;
  }
  const path = decoded.replace(/^\/+/, "").replace(/^\.\//, "");
  if (!/^assets\/[A-Za-z0-9._/-]+$/.test(path) || path.includes("..")) return null;
  return path;
}

async function inlineBundle(html) {
  let output = html.replace(/<link\b([^>]*\brel=["']?modulepreload["']?[^>]*)>/gi, "");
  const tags = [...output.matchAll(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script\s*>/gi)];
  for (const match of tags) {
    const asset = localAssetPath(match[2]);
    if (!asset || !/\.m?js$/i.test(asset)) throw new Error("The build produced an unsupported external script.");
    const source = await readFile(resolve(OUTPUT, ...asset.split("/")), "utf8");
    const attrs = `${match[1]}${match[3]}`.replace(/\s(?:crossorigin|defer|async)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, "");
    output = output.replace(match[0], `<script${attrs}>${escapeEmbedded(source, "script")}</script>`);
  }

  const styleTags = [...output.matchAll(/<link\b([^>]*\brel=["']?stylesheet["']?[^>]*)>/gi)];
  for (const match of styleTags) {
    const href = match[1].match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href) throw new Error("The build produced an invalid stylesheet link.");
    if (/^https?:\/\//i.test(href)) continue;
    const asset = localAssetPath(href);
    if (!asset || !/\.css$/i.test(asset)) throw new Error("The build produced an unsupported external stylesheet.");
    const source = await readFile(resolve(OUTPUT, ...asset.split("/")), "utf8");
    output = output.replace(match[0], `<style>${escapeEmbedded(source, "style")}</style>`);
  }

  if (/<script\b[^>]*\bsrc\s*=/i.test(output) || /<link\b[^>]*\brel=["']?stylesheet["']?[^>]*\bhref=["'](?:\/|\.\/)?assets\//i.test(output)) {
    throw new Error("The build output contains assets that could not be bundled into the page.");
  }
  return output;
}

async function build() {
  const files = await walk(INPUT);
  const checked = validateReactViteProject(files);
  if (checked.error) throw new Error(checked.error);
  await copyProject(checked.files);

  const typecheck = runNode([join(ROOT, "node_modules/typescript/bin/tsc"), "--project", join(PROJECT, "tsconfig.json"), "--noEmit", "--pretty", "false"]);
  if (typecheck.status !== 0) {
    return { ok: false, error: typecheck.signal ? "Type check timed out." : "TypeScript type check failed.", logs: typecheck.output };
  }

  const vite = await import(pathToFileURL(join(ROOT, "node_modules/vite/dist/node/index.js")).href);
  const resultLogs = [];
  const logger = {
    hasWarned: false,
    info: (message) => resultLogs.push(String(message)),
    warn: (message) => { resultLogs.push(String(message)); logger.hasWarned = true; },
    warnOnce: (message) => { resultLogs.push(String(message)); logger.hasWarned = true; },
    error: (message) => resultLogs.push(String(message)),
    clearScreen: () => {},
    hasErrorLogged: () => false,
  };
  try {
    await vite.build({
      root: PROJECT,
      configFile: join(PROJECT, "vite.config.ts"),
      publicDir: false,
      logLevel: "silent",
      customLogger: logger,
      build: {
        outDir: OUTPUT,
        emptyOutDir: true,
        sourcemap: false,
        assetsInlineLimit: 1000000,
        cssCodeSplit: false,
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Vite build failed.";
    return { ok: false, error: "Vite build failed.", logs: trimLog(`${resultLogs.join("\n")}\n${detail}`) };
  }

  let html = await readFile(join(OUTPUT, "index.html"), "utf8");
  html = await inlineBundle(html);
  if (html.length > SITE_BUILD_MAX_HTML_CHARS) return { ok: false, error: "The built page is larger than the supported output limit.", logs: trimLog(resultLogs.join("\n")) };
  return { ok: true, html, logs: trimLog(`TypeScript check passed.\n${resultLogs.join("\n")}\nVite build passed.`) };
}

try {
  const result = await build();
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  const detail = error instanceof Error ? error.message : "Build failed.";
  process.stdout.write(JSON.stringify({ ok: false, error: "The project could not be built.", logs: trimLog(detail) }));
}

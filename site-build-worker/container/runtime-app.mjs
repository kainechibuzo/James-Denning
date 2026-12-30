import { spawn, spawnSync } from "node:child_process";
import { cp, lstat, mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { validateNodeRuntimeProject } from "./jd-site-build-contract.mjs";

const INPUT = "/input";
const PROJECT = "/work/app";
const ROOT = "/opt/jd-site-builder";
const OUTPUT_LIMIT = 280000;
const profile = String(process.argv[2] || "");

async function walk(directory, base = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(absolute, base));
    else if (entry.isFile()) files.push({ path: relative(base, absolute).replace(/\\/g, "/"), content: await readFile(absolute, "utf8") });
    else throw new Error("The project contains an unsupported filesystem entry.");
  }
  return files;
}

function runBuild() {
  const result = spawnSync("npm", ["run", "build", "--if-present"], {
    cwd: PROJECT,
    env: process.env,
    encoding: "utf8",
    maxBuffer: OUTPUT_LIMIT,
    timeout: 90000,
    windowsHide: true,
  });
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.code === "ETIMEDOUT" ? "The application build timed out." : "The application build failed.");
  }
}

async function prepare() {
  const files = await walk(INPUT);
  const checked = validateNodeRuntimeProject(files);
  if (checked.error) throw new Error(checked.error);
  if (checked.profile !== profile) throw new Error("The project profile changed while it was being deployed.");
  await mkdir(PROJECT, { recursive: true });
  await cp(INPUT, PROJECT, { recursive: true, force: true });
  const manifest = JSON.parse((await readFile(join(PROJECT, "package.json"), "utf8")));
  const projectModules = join(PROJECT, "node_modules");
  await mkdir(projectModules, { recursive: true });
  const bins = new Set();
  for (const section of ["dependencies", "devDependencies"]) {
    for (const packageName of Object.keys(manifest[section] || {})) {
      const target = join(projectModules, packageName);
      await mkdir(dirname(target), { recursive: true });
      try { await lstat(target); }
      catch { await symlink(join(ROOT, "node_modules", packageName), target, "dir"); }
      const packageJson = JSON.parse(await readFile(join(ROOT, "node_modules", packageName, "package.json"), "utf8"));
      const packageBins = typeof packageJson.bin === "string"
        ? { [packageName.split("/").pop()]: packageJson.bin }
        : (packageJson.bin || {});
      for (const [name, binPath] of Object.entries(packageBins)) {
        bins.add([name, join(ROOT, "node_modules", packageName, binPath)]);
      }
    }
  }
  const projectBin = join(projectModules, ".bin");
  await mkdir(projectBin, { recursive: true });
  for (const [name, target] of bins) {
    try { await lstat(join(projectBin, name)); }
    catch { await symlink(target, join(projectBin, name)); }
  }
  if (profile !== "express" || manifest.scripts?.build) runBuild();
  await writeFile(join(PROJECT, ".jd-runtime-ready"), profile, "utf8");
  return manifest;
}

function startCommand(manifest) {
  if (profile === "next") return [join(PROJECT, "node_modules/next/dist/bin/next"), "start", "--hostname", "0.0.0.0", "--port", "3000"];
  if (profile === "nuxt") return [join(PROJECT, ".output/server/index.mjs")];
  if (profile === "sveltekit") return [join(PROJECT, "build/index.js")];
  if (profile === "express") return [join(PROJECT, String(manifest.main || "server.js"))];
  throw new Error("Unsupported Node runtime profile.");
}

try {
  const manifest = await prepare();
  const [entry, ...args] = startCommand(manifest);
  const child = spawn(process.execPath, [entry, ...args], {
    cwd: PROJECT,
    env: {
      PATH: `${join(PROJECT, "node_modules/.bin")}:/usr/local/bin:/usr/bin:/bin`,
      HOME: "/tmp",
      NODE_ENV: "production",
      HOST: "0.0.0.0",
      HOSTNAME: "0.0.0.0",
      PORT: "3000",
      NITRO_HOST: "0.0.0.0",
      NITRO_PORT: "3000",
    },
    stdio: "inherit",
  });
  const stop = () => child.kill("SIGTERM");
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  const exitCode = await new Promise((resolveExit) => child.once("exit", (code, signal) => resolveExit(code ?? (signal ? 1 : 0))));
  process.exitCode = exitCode;
} catch (error) {
  const message = error instanceof Error ? error.message : "The Node application could not start.";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

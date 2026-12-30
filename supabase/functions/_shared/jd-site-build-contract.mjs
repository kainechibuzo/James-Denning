export const SITE_MAX_FILES = 128;
export const SITE_MAX_FILE_CHARS = 120000;
export const SITE_MAX_TOTAL_CHARS = 1000000;
export const SITE_BUILD_MAX_HTML_CHARS = 2000000;
export const SITE_BUILD_MAX_LOG_CHARS = 20000;

export const SITE_BUILDER_PACKAGES = Object.freeze({
  "@radix-ui/react-dialog": "1.3.8",
  "@radix-ui/react-dropdown-menu": "2.3.3",
  "@radix-ui/react-label": "2.1.23",
  "@radix-ui/react-slot": "1.5.6",
  "@radix-ui/react-tabs": "1.2.8",
  "@sveltejs/adapter-node": "6.0.8",
  "@sveltejs/kit": "3.7.0",
  "@sveltejs/vite-plugin-svelte": "7.0.0",
  "@tailwindcss/vite": "4.3.5",
  "@types/node": "22.19.17",
  "@types/react": "19.3.4",
  "@types/react-dom": "19.3.0",
  "@vitejs/plugin-react": "6.3.0",
  "class-variance-authority": "0.7.1",
  clsx: "2.1.1",
  "lucide-react": "1.96.0",
  express: "5.3.0",
  next: "16.5.3",
  nuxt: "4.7.1",
  react: "19.3.1",
  "react-dom": "19.3.1",
  svelte: "5.64.0",
  tailwindcss: "4.3.5",
  "tailwind-merge": "3.4.0",
  typescript: "7.1.2",
  vue: "3.5.48",
  vite: "8.4.6",
});

const REQUIRED_NODE_PACKAGES = Object.freeze({
  next: ["next", "react", "react-dom"],
  nuxt: ["nuxt", "vue"],
  sveltekit: ["@sveltejs/adapter-node", "@sveltejs/kit", "@sveltejs/vite-plugin-svelte", "svelte", "vite"],
  express: ["express"],
});

const PATH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/;
const ENTRY_RE = /^src\/main\.(?:tsx|jsx|ts|js)$/i;
const VITE_CONFIG_RE = /^vite\.config\.(?:ts|mts|js|mjs)$/i;

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function isReactViteProject(input) {
  const files = Array.isArray(input) ? input : [];
  const paths = new Set(files.map((file) => String(file?.path || "").toLowerCase()));
  const manifest = files.find((file) => String(file?.path || "").toLowerCase() === "package.json");
  if (!manifest || !paths.has("index.html") || !paths.has("tsconfig.json")) return false;
  if (!files.some((file) => ENTRY_RE.test(String(file?.path || ""))) || !files.some((file) => VITE_CONFIG_RE.test(String(file?.path || "")))) return false;
  try {
    const parsed = JSON.parse(manifest.content);
    const dependencies = { ...(isRecord(parsed.dependencies) ? parsed.dependencies : {}), ...(isRecord(parsed.devDependencies) ? parsed.devDependencies : {}) };
    return dependencies.react === SITE_BUILDER_PACKAGES.react
      && dependencies["react-dom"] === SITE_BUILDER_PACKAGES["react-dom"]
      && dependencies.vite === SITE_BUILDER_PACKAGES.vite;
  } catch {
    return false;
  }
}

function projectDependencies(manifest) {
  return {
    ...(isRecord(manifest?.dependencies) ? manifest.dependencies : {}),
    ...(isRecord(manifest?.devDependencies) ? manifest.devDependencies : {}),
  };
}

export function detectSiteProjectProfile(input) {
  const files = Array.isArray(input) ? input : [];
  const manifestFile = files.find((file) => String(file?.path || "").toLowerCase() === "package.json");
  if (!manifestFile) return null;
  let manifest;
  try { manifest = JSON.parse(manifestFile.content); } catch { return null; }
  const deps = projectDependencies(manifest);
  if (deps.next === SITE_BUILDER_PACKAGES.next && deps.react === SITE_BUILDER_PACKAGES.react && deps["react-dom"] === SITE_BUILDER_PACKAGES["react-dom"]) return "next";
  if (deps.nuxt === SITE_BUILDER_PACKAGES.nuxt && deps.vue === SITE_BUILDER_PACKAGES.vue) return "nuxt";
  if (deps["@sveltejs/kit"] === SITE_BUILDER_PACKAGES["@sveltejs/kit"] && deps["@sveltejs/adapter-node"] === SITE_BUILDER_PACKAGES["@sveltejs/adapter-node"] && deps.svelte === SITE_BUILDER_PACKAGES.svelte) return "sveltekit";
  if (deps.express === SITE_BUILDER_PACKAGES.express) return "express";
  if (isReactViteProject(files)) return "react-vite";
  return null;
}

export function validateNodeRuntimeProject(input) {
  if (!Array.isArray(input) || input.length === 0) return { error: "Add the Node project files before building." };
  if (input.length > SITE_MAX_FILES) return { error: `Use at most ${SITE_MAX_FILES} files.` };

  const files = [];
  const seen = new Set();
  let total = 0;
  for (const raw of input) {
    if (!isRecord(raw)) return { error: "Each project file needs a path and text content." };
    const path = String(raw.path || "").replace(/\\/g, "/");
    const lower = path.toLowerCase();
    if (!PATH_RE.test(path) || path.includes("..") || /(?:^|\/)(?:\.git|node_modules)(?:\/|$)/i.test(path)) {
      return { error: `Unsupported project path: ${path || "(empty)"}` };
    }
    if (/(?:^|\/)\.env(?:\.|$)/i.test(path) || /\.(?:pem|key|p12|pfx)$/i.test(path)) {
      return { error: "Environment and private-key files cannot be sent to the runtime worker." };
    }
    if (seen.has(lower)) return { error: `Duplicate project path: ${path}` };
    seen.add(lower);
    if (typeof raw.content !== "string" || raw.content.includes("\u0000")) return { error: `${path} must contain readable text.` };
    if (raw.content.length > SITE_MAX_FILE_CHARS) return { error: `${path} is too large (max ${SITE_MAX_FILE_CHARS} characters).` };
    total += raw.content.length;
    if (total > SITE_MAX_TOTAL_CHARS) return { error: "The Node project is too large to run." };
    files.push({ path, content: raw.content });
  }

  const manifestFile = files.find((file) => file.path.toLowerCase() === "package.json");
  if (!manifestFile) return { error: "Add a package.json for a supported Node framework." };
  let manifest;
  try { manifest = JSON.parse(manifestFile.content); } catch { return { error: "package.json must contain valid JSON." }; }
  if (!isRecord(manifest)) return { error: "package.json must be a JSON object." };

  const deps = projectDependencies(manifest);
  for (const section of ["dependencies", "devDependencies"]) {
    if (manifest[section] !== undefined && !isRecord(manifest[section])) return { error: `package.json ${section} must be an object.` };
    for (const [name, version] of Object.entries(isRecord(manifest[section]) ? manifest[section] : {})) {
      if (!Object.hasOwn(SITE_BUILDER_PACKAGES, name) || version !== SITE_BUILDER_PACKAGES[name]) {
        return { error: `${name} is not in the supported runtime package set. Use the pinned framework dependencies.` };
      }
    }
  }

  const profile = detectSiteProjectProfile(files);
  if (!profile || profile === "react-vite") return { error: "Choose a supported Node app profile: Next.js, Nuxt, SvelteKit or Express." };
  for (const name of REQUIRED_NODE_PACKAGES[profile]) {
    if (deps[name] !== SITE_BUILDER_PACKAGES[name]) return { error: `package.json must include the supported ${name} dependency for ${profile}.` };
  }
  if (profile !== "express" && typeof manifest.scripts?.build !== "string") return { error: "package.json must define a build script for this framework." };
  if (profile === "express") {
    const entry = String(manifest.main || "server.js").replace(/\\/g, "/");
    if (!PATH_RE.test(entry) || entry.includes("..") || !files.some((file) => file.path.toLowerCase() === entry.toLowerCase())) {
      return { error: "Express needs a valid server entry file (server.js by default)." };
    }
  }
  return { profile, files };
}

export function validateReactViteProject(input) {
  if (!Array.isArray(input) || input.length === 0) return { error: "Add the React project files before building." };
  if (input.length > SITE_MAX_FILES) return { error: `Use at most ${SITE_MAX_FILES} files.` };

  const files = [];
  const seen = new Set();
  let total = 0;
  for (const raw of input) {
    if (!isRecord(raw)) return { error: "Each project file needs a path and text content." };
    const path = String(raw.path || "").replace(/\\/g, "/");
    const lower = path.toLowerCase();
    if (!PATH_RE.test(path) || path.includes("..") || /(?:^|\/)(?:\.git|node_modules|public)(?:\/|$)/i.test(path)) {
      return { error: `Unsupported project path: ${path || "(empty)"}` };
    }
    if (/(?:^|\/)\.env(?:\.|$)/i.test(path) || /\.(?:pem|key|p12|pfx)$/i.test(path)) {
      return { error: "Environment and private-key files cannot be sent to the build worker." };
    }
    if (seen.has(lower)) return { error: `Duplicate project path: ${path}` };
    seen.add(lower);
    if (typeof raw.content !== "string" || raw.content.includes("\u0000")) return { error: `${path} must contain readable text.` };
    if (raw.content.length > SITE_MAX_FILE_CHARS) return { error: `${path} is too large (max ${SITE_MAX_FILE_CHARS} characters).` };
    total += raw.content.length;
    if (total > SITE_MAX_TOTAL_CHARS) return { error: "The React project is too large to build." };
    files.push({ path, content: raw.content });
  }

  const byPath = new Map(files.map((file) => [file.path.toLowerCase(), file]));
  const manifestFile = byPath.get("package.json");
  if (!manifestFile) return { error: "Add a package.json for the supported React/Vite stack." };

  let manifest;
  try {
    manifest = JSON.parse(manifestFile.content);
  } catch {
    return { error: "package.json must contain valid JSON." };
  }
  if (!isRecord(manifest)) return { error: "package.json must be a JSON object." };

  const deps = {};
  for (const section of ["dependencies", "devDependencies"]) {
    const values = manifest[section] === undefined ? {} : manifest[section];
    if (!isRecord(values)) return { error: `package.json ${section} must be an object.` };
    for (const [name, version] of Object.entries(values)) {
      if (!Object.hasOwn(SITE_BUILDER_PACKAGES, name) || version !== SITE_BUILDER_PACKAGES[name]) {
        return { error: `${name} is not in the supported build-worker package set. Use the pinned React, Vite, Tailwind and shadcn dependencies.` };
      }
      deps[name] = version;
    }
  }

  for (const name of ["react", "react-dom", "vite", "@vitejs/plugin-react", "@tailwindcss/vite", "tailwindcss", "typescript"]) {
    if (!deps[name]) return { error: `package.json must include the supported ${name} dependency.` };
  }
  if (!byPath.has("index.html") || !byPath.has("tsconfig.json")) return { error: "The React project needs index.html and tsconfig.json." };
  if (!files.some((file) => ENTRY_RE.test(file.path))) return { error: "The React project needs src/main.tsx (or a supported JS entry)." };
  if (!files.some((file) => VITE_CONFIG_RE.test(file.path))) return { error: "The React project needs a Vite configuration file." };

  return { files };
}

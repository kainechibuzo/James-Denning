// The Code editor: JD's websites and codebases as real multi-file projects
// with a live preview, syntax colouring for many languages, JD's notes,
// import of existing files or folders, full screen, save, publish and ZIP export.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Code2, Download, ExternalLink, FileUp, FolderUp, Globe, Info, LoaderCircle, Maximize2, Minimize2, Play, Plus, Save, SquareTerminal } from "lucide-react";
import JSZip from "jszip";
import { useApp } from "../../data/context";
import { cn } from "../../utils/cn";
import { compileSitePreview, downloadZip, languageFor, makePreviewNonce, markdownPreview, REACT_STARTER_SITE, siteBuildProfile, STARTER_SITE, type SiteFile, type SiteProject } from "../../utils/site-project";
import { SandpackPreview } from "./SandpackPreview";

const LOCAL_KEY = "jd.siteProject.v3";
const MAX_FILES = 128;
const MAX_FILE_CHARS = 120000;
const MAX_TOTAL_CHARS = 1000000;
const IMPORT_ACCEPT = ".html,.htm,.css,.scss,.js,.mjs,.cjs,.jsx,.ts,.tsx,.json,.md,.markdown,.py,.sql,.yml,.yaml,.sh,.bash,.xml,.svg,.txt,.toml,.env,.java,.go,.rb,.php,.c,.h,.cpp,.rs,.csv";

function loadLocal(): SiteProject | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.title === "string" && Array.isArray(parsed.files) && parsed.files.length) return parsed as SiteProject;
  } catch { /* storage blocked or corrupt */ }
  return null;
}
function saveLocal(project: SiteProject) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ title: project.title, files: project.files, notes: project.notes ?? [] })); } catch { /* storage blocked */ }
}
function zipName(project: SiteProject) {
  const slug = String(project.slug || project.title || "website").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "website"}.zip`;
}

/** Small recommendation shown on the chat page before a conversation starts. */
export function CodeEditorHint({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group mx-auto mt-5 flex max-w-xl items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left transition hover:border-ink"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sunken text-ink"><Code2 size={17} aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">Code editor</span>
        <span className="block text-xs text-muted">View your website and code files, edit them, preview changes, publish or export the code.</span>
      </span>
    </button>
  );
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const KEYWORDS = /\b(?:const|let|var|function|return|if|else|elif|for|while|class|import|export|from|default|async|await|new|this|true|false|null|undefined|None|True|False|def|pass|try|except|raise|with|as|lambda|SELECT|FROM|WHERE|INSERT|INTO|VALUES|CREATE|TABLE|ALTER|DROP|UPDATE|SET|DELETE|JOIN|ON|AND|OR|NOT|PRIMARY|KEY|REFERENCES|public|private|static|void|int|string|bool|interface|type|enum|extends|implements|package|func|defer|struct|map|range|fn|pub|use|mod|match|impl|trait|echo|require|include|foreach|switch|case|break|continue|throw|catch|finally|yield|in|of|typeof|instanceof|delete|do|then|end|begin)\b/g;

function highlight(code: string, lang: string): string {
  const src = String(code || "");
  if (lang === "md" || lang === "txt" || lang === "csv") return escapeHtml(src);
  if (lang === "html" || lang === "xml") {
    return escapeHtml(src)
      .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="text-muted">$1</span>')
      .replace(/(&lt;\/?)([a-zA-Z][\w:-]*)/g, '$1<span class="text-accent font-medium">$2</span>')
      .replace(/([a-zA-Z-]+)(=)(&quot;[^&]*?&quot;)/g, '<span class="text-warn">$1</span>$2<span class="text-ink">$3</span>');
  }
  if (lang === "css") {
    return escapeHtml(src)
      .replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="text-muted">$1</span>')
      .replace(/(&quot;[^&]*?&quot;|'[^']*')/g, '<span class="text-warn">$1</span>')
      .replace(/([a-z-]+)(\s*:)/g, '<span class="text-accent">$1</span>$2')
      .replace(/\b(\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms)?)\b/g, '<span class="text-ink font-medium">$1</span>');
  }
  const token = /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)/g;
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = token.exec(src))) {
    out += escapeHtml(src.slice(last, m.index));
    if (m[1]) out += `<span class="text-muted">${escapeHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="text-warn">${escapeHtml(m[2])}</span>`;
    else out += `<span class="text-ink font-medium">${escapeHtml(m[3])}</span>`;
    last = m.index + m[0].length;
  }
  out += escapeHtml(src.slice(last));
  return out.replace(KEYWORDS, (word) => `<span class="text-accent font-medium">${word}</span>`);
}

/** Text editor with line numbers and light syntax colouring for many languages. */
function ProjectEditor({ value, onChange, path }: { value: string; onChange: (value: string) => void; path: string }) {
  const lang = languageFor(path).id;
  const gutterRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const lineCount = useMemo(() => value.split("\n").length, [value]);
  const lineNumbers = useMemo(() => Array.from({ length: lineCount }, (_, i) => i + 1).join("\n"), [lineCount]);
  const highlighted = useMemo(() => highlight(value, lang), [value, lang]);
  return (
    <div className="relative flex h-[320px] min-h-[320px] flex-1 overflow-hidden bg-sunken lg:h-[min(72vh,720px)]">
      <div ref={gutterRef} aria-hidden className="w-11 shrink-0 select-none overflow-hidden border-r border-line bg-surface/70 px-2 py-3 text-right font-mono text-xs leading-relaxed text-muted">
        <pre className="m-0 font-mono leading-relaxed">{lineNumbers}</pre>
      </div>
      <div className="relative min-w-0 flex-1">
        <pre ref={preRef} aria-hidden className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-3 font-mono text-xs leading-relaxed text-ink" dangerouslySetInnerHTML={{ __html: `${highlighted}\n` }} />
        <textarea
          aria-label={`Edit ${path}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => {
            if (preRef.current) { preRef.current.scrollTop = e.currentTarget.scrollTop; preRef.current.scrollLeft = e.currentTarget.scrollLeft; }
            if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
          onKeyDown={(e) => {
            if (e.key !== "Tab") return;
            e.preventDefault();
            const target = e.currentTarget;
            const start = target.selectionStart;
            const end = target.selectionEnd;
            onChange(`${value.slice(0, start)}  ${value.slice(end)}`);
            requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 2; });
          }}
          spellCheck={false}
          wrap="off"
          className="scroll-thin absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre border-0 bg-transparent p-3 font-mono text-xs leading-relaxed text-transparent caret-ink outline-none selection:bg-accent/30"
        />
      </div>
    </div>
  );
}

export function CodeStudioPanel({ siteId, onClose }: { siteId?: string; onClose: () => void }) {
  const { invoke } = useApp();
  const [project, setProject] = useState<SiteProject | null>(null);
  const [activePath, setActivePath] = useState("index.html");
  const [busy, setBusy] = useState<"save" | "build" | "publish" | undefined>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [builtHtml, setBuiltHtml] = useState("");
  const [runtimePreviewUrl, setRuntimePreviewUrl] = useState("");
  const [buildLogs, setBuildLogs] = useState("");
  const [buildError, setBuildError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newFile, setNewFile] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [pane, setPane] = useState<"preview" | "notes" | "build">("preview");
  const [previewNonce] = useState(() => makePreviewNonce());
  const useSandpackPreview = import.meta.env.VITE_USE_SANDPACK !== "false";
  const escAt = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const previewFrameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => { folderInput.current?.setAttribute("webkitdirectory", ""); }, []);

  // Esc closes the editor. In full screen, press Esc twice quickly to leave full screen.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (fullscreen) {
        const now = Date.now();
        if (now - escAt.current < 600) { setFullscreen(false); escAt.current = 0; }
        else escAt.current = now;
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [fullscreen, onClose]);

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const r = await invoke("siteGet", siteId ? { id: siteId } : {});
        if (stopped) return;
        const s = r?.site;
        if (s && Array.isArray(s.files) && s.files.length) {
          setProject({ id: s.id, title: s.title, slug: s.slug, status: s.status, url: s.url ?? null, files: s.files, notes: Array.isArray(s.notes) ? s.notes : [] });
          setActivePath(s.files.some((f: SiteFile) => f.path === "index.html") ? "index.html" : s.files[0].path);
          setDirty(false);
          return;
        }
        const local = loadLocal();
        setProject(local ?? { title: STARTER_SITE.title, files: STARTER_SITE.files, notes: STARTER_SITE.notes });
        setActivePath("index.html");
      } catch {
        if (stopped) return;
        setProject(loadLocal() ?? { title: STARTER_SITE.title, files: STARTER_SITE.files, notes: STARTER_SITE.notes });
        setActivePath("index.html");
      }
    })();
    return () => { stopped = true; };
  }, [invoke, siteId]);

  useEffect(() => stopPoll, []);

  const files = project?.files ?? [];
  const notes = project?.notes ?? [];
  const active = files.find((f) => f.path === activePath) ?? files[0];
  const activeLang = languageFor(active?.path ?? "");
  const buildProfile = siteBuildProfile(files);
  const isReactProject = buildProfile === "react-vite";
  const isBuildableApp = buildProfile !== null;
  const hasHtml = files.some((f) => /\.html?$/i.test(f.path));
  const previewFiles = useMemo(() => builtHtml
    ? [{ path: "index.html", content: builtHtml }, ...files.filter((f) => f.path.toLowerCase() === "app.json")]
    : files, [builtHtml, files]);
  const compiled = useMemo(() => compileSitePreview(isReactProject ? previewFiles : files, previewNonce), [files, isReactProject, previewFiles, previewNonce]);
  const markdown = useMemo(() => (active && activeLang.id === "md" ? markdownPreview(active.content) : ""), [active, activeLang.id]);

  const updateFile = (content: string) => {
    if (!project || !active) return;
    const next = { ...project, files: project.files.map((f) => (f.path === active.path ? { ...f, content } : f)) };
    setProject(next); saveLocal(next); setDirty(true); setNotice(undefined); setBuiltHtml(""); setRuntimePreviewUrl(""); setBuildError(""); setBuildLogs("");
  };
  const updateFileByPath = (path: string, content: string) => {
    if (!project) return;
    const next = { ...project, files: project.files.map((f) => (f.path === path ? { ...f, content } : f)) };
    setProject(next); saveLocal(next); setDirty(true); setNotice(undefined); setBuiltHtml(""); setRuntimePreviewUrl(""); setBuildError(""); setBuildLogs("");
  };
  const updateTitle = (title: string) => {
    if (!project) return;
    const next = { ...project, title };
    setProject(next); saveLocal(next); setDirty(true); setBuiltHtml("");
  };
  const addFile = () => {
    const path = newFile.trim().replace(/^\.?\//, "");
    if (!project || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/.test(path) || path.includes("..")) { setError("Use a name like about.html, src/App.tsx or README.md."); return; }
    if (project.files.some((f) => f.path.toLowerCase() === path.toLowerCase())) { setError("That file already exists."); return; }
    if (project.files.length >= MAX_FILES) { setError(`Use at most ${MAX_FILES} files.`); return; }
    const next = { ...project, files: [...project.files, { path, content: "" }] };
    setProject(next); saveLocal(next); setActivePath(path); setAdding(false); setNewFile(""); setError(undefined); setDirty(true);
  };

  const startTemplate = (template: SiteProject) => {
    if (!window.confirm("Start a fresh draft? Your saved website will remain in the workspace, but local unsaved edits will be replaced.")) return;
    const next = { ...template, files: template.files.map((file) => ({ ...file })), notes: template.notes?.map((note) => ({ ...note })) };
    setProject(next); saveLocal(next); setActivePath("index.html"); setDirty(true); setNotice("New draft started. Save it before building or publishing.");
    setError(undefined); setBuiltHtml(""); setRuntimePreviewUrl(""); setBuildError(""); setBuildLogs(""); setPane("preview");
  };

  const importFiles = async (list: FileList | null) => {
    if (!project || !list || !list.length) return;
    setError(undefined); setNotice(undefined);
    const incoming: SiteFile[] = [];
    let skipped = 0;
    let total = project.files.reduce((n, f) => n + f.content.length, 0);
    for (const file of Array.from(list)) {
      const rawPath: string = (String((file as any).webkitRelativePath || file.name || "")).replace(/\\/g, "/").replace(/^\.?\//, "");
      const path = rawPath.split("/").filter((part) => part && part !== "." && part !== "..").slice(-4).join("/").slice(0, 80);
      if (!path || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(path)) { skipped += 1; continue; }
      if (file.size > MAX_FILE_CHARS) { skipped += 1; continue; }
      const text = await file.text();
      if (text.length > MAX_FILE_CHARS || total + text.length > MAX_TOTAL_CHARS) { skipped += 1; continue; }
      if (text.includes("\u0000")) { skipped += 1; continue; }
      total += text.length;
      incoming.push({ path, content: text });
    }
    if (!incoming.length) { setError("No readable text or code files were found. Binary files are skipped."); return; }
    const merged = [...project.files];
    for (const f of incoming) {
      const at = merged.findIndex((x) => x.path.toLowerCase() === f.path.toLowerCase());
      if (at >= 0) merged[at] = f; else merged.push(f);
    }
    if (merged.length > MAX_FILES) { setError(`That import would make ${merged.length} files. Use at most ${MAX_FILES} files.`); return; }
    const next = { ...project, files: merged };
    setProject(next); saveLocal(next); setDirty(true); setBuiltHtml(""); setRuntimePreviewUrl("");
    setActivePath(incoming[0].path);
    setNotice(`Imported ${incoming.length} file${incoming.length === 1 ? "" : "s"}${skipped ? ` (${skipped} skipped)` : ""}.`);
  };

  const importZip = async (file: File) => {
    if (!project) return;
    setError(undefined); setNotice(undefined);
    try {
      const zip = new JSZip();
      const contents = await zip.loadAsync(file);
      const incoming: SiteFile[] = [];
      let skipped = 0;
      let total = project.files.reduce((n, f) => n + f.content.length, 0);
      for (const [name, entry] of Object.entries(contents.files)) {
        if (entry.dir) continue;
        const path = String(name).replace(/\\/g, "/").replace(/^\.?\//, "").split("/").filter((part) => part && part !== "." && part !== "..").slice(-4).join("/").slice(0, 80);
        if (!path || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(path)) { skipped += 1; continue; }
        const data = await entry.async("string");
        if (data.length > MAX_FILE_CHARS || total + data.length > MAX_TOTAL_CHARS) { skipped += 1; continue; }
        if (data.includes("\u0000")) { skipped += 1; continue; }
        total += data.length;
        incoming.push({ path, content: data });
      }
      if (!incoming.length) { setError("No readable text or code files were found in the ZIP."); return; }
      const merged = [...project.files];
      for (const f of incoming) {
        const at = merged.findIndex((x) => x.path.toLowerCase() === f.path.toLowerCase());
        if (at >= 0) merged[at] = f; else merged.push(f);
      }
      if (merged.length > MAX_FILES) { setError(`That import would make ${merged.length} files. Use at most ${MAX_FILES} files.`); return; }
      const next = { ...project, files: merged };
      setProject(next); saveLocal(next); setDirty(true); setBuiltHtml(""); setRuntimePreviewUrl("");
      setActivePath(incoming[0].path);
      setNotice(`Imported ${incoming.length} file${incoming.length === 1 ? "" : "s"} from ZIP${skipped ? ` (${skipped} skipped)` : ""}.`);
    } catch {
      setError("Could not read the ZIP file. Make sure it is a valid archive.");
    }
  };

  const saveProject = async (): Promise<SiteProject | undefined> => {
    if (!project) return undefined;
    const r = await invoke("siteSave", { id: project.id, title: project.title || "My Website", files: project.files, notes: project.notes ?? [] });
    const s = r?.site;
    if (!s) throw new Error("Could not save the project.");
    const next: SiteProject = { ...project, id: s.id, slug: s.slug, status: s.status, url: s.url ?? project.url ?? null, notes: Array.isArray(s.notes) ? s.notes : project.notes };
    setProject(next); saveLocal(next); setDirty(false);
    return next;
  };
  const onSave = async () => {
    setBusy("save"); setError(undefined); setNotice(undefined);
    try { await saveProject(); setNotice("Saved to your workspace."); }
    catch (e) { setError((e as Error).message || "Could not save the project."); }
    finally { setBusy(undefined); }
  };
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopPoll = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };

  const onBuild = async () => {
    stopPoll();
    setBusy("build"); setError(undefined); setNotice(undefined); setBuildError(""); setBuildLogs(""); setBuiltHtml(""); setRuntimePreviewUrl(""); setPane("build");
    try {
      const saved = await saveProject();
      if (!saved?.id) throw new Error("Save the app before building it.");

      // Instant preview for React/Vite via Sandpack — no build wait.
      if (buildProfile === "react-vite") {
        setBusy(undefined);
        setPane("preview");
        setNotice("Preview ready.");
        return;
      }

      const result = await invoke("siteBuild", { id: saved.id });
      const build = result?.build;
      if (build?.status === "failed") {
        setBuildError(String(build.error || "The project did not build."));
        setBuildLogs(String(build.logs || ""));
        return;
      }
      if (build?.status === "pending") {
        setNotice("Build started. Waiting for GitHub Actions to finish…");
        let elapsed = 0;
        pollRef.current = setInterval(async () => {
          elapsed += 3;
          if (elapsed > 300) { stopPoll(); setBusy(undefined); setBuildError("Build timed out. Try again."); return; }
          const fresh = await invoke("siteGet", { id: saved.id });
          const site = fresh?.site;
          if (!site) return;
          if (site.buildStatus === "completed") {
            stopPoll(); setBusy(undefined);
            setBuildLogs(String(site.buildLogs || "")); setBuildError("");
            if (typeof site.buildHtml === "string" && site.buildHtml.length) {
              setBuiltHtml(site.buildHtml);
              setNotice("Build passed. Your preview is ready.");
            } else {
              setBuildError("The build completed but no HTML was returned.");
            }
            setPane("preview");
          } else if (site.buildStatus === "failed") {
            stopPoll(); setBusy(undefined);
            setBuildError(String(site.buildLogs || "The build failed."));
          }
        }, 3000);
        return;
      }
      if (build?.status !== "completed") {
        throw new Error(result?.error || "The isolated build worker did not return a preview.");
      }
      setBuildLogs(String(build.logs || "")); setBuildError("");
      if (typeof build.runtimeUrl === "string") {
        setRuntimePreviewUrl(build.runtimeUrl);
        setNotice("Build passed. The app is running in an isolated preview; JD data is simulated.");
      } else if (typeof build.html === "string") {
        setBuiltHtml(build.html);
        setNotice("Build passed. Preview is running in an isolated frame; JD data is simulated.");
      } else {
        throw new Error("The isolated build worker did not return a preview.");
      }
      setPane("preview");
    } catch (e) {
      setBuildError((e as Error).message || "Could not build the project.");
    } finally { setBusy(undefined); }
  };
  const onPublish = async () => {
    setBusy("publish"); setError(undefined); setNotice(undefined);
    try {
      const saved = await saveProject();
      if (!saved?.id) throw new Error("Could not save before publishing.");
      const r = await invoke("sitePublish", { id: saved.id });
      const s = r?.site;
      if (!s?.url) throw new Error(r?.error || "Could not publish the website.");
      const next: SiteProject = { ...saved, status: s.status, url: s.url };
      setProject(next); setDirty(false); setNotice("Published. Your website is live.");
    } catch (e) { setError((e as Error).message || "Could not publish the website."); }
    finally { setBusy(undefined); }
  };
  const onExport = () => { if (project) downloadZip(zipName(project), project.files); };

  return (
    <div className={cn("fixed inset-0 z-50 flex justify-center bg-black/45", fullscreen ? "items-stretch" : "items-end sm:items-center sm:p-4")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Code editor"
        className={cn("rise scroll-thin flex flex-col overflow-y-auto border-line bg-bg text-ink shadow-2xl",
          fullscreen ? "h-screen w-screen max-h-none max-w-none rounded-none border-0" : "max-h-[94vh] w-full rounded-t-3xl border sm:max-w-6xl sm:rounded-3xl")}>
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-sunken"><Code2 size={15} aria-hidden /></span>
            <input aria-label="Project title" value={project?.title ?? ""} onChange={(e) => updateTitle(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 font-display text-xl outline-none hover:border-line focus:border-line" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileInput} type="file" multiple accept={IMPORT_ACCEPT} className="hidden" onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
            <input ref={folderInput} type="file" multiple className="hidden" onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
            <input ref={zipInput} type="file" accept=".zip" className="hidden" onChange={(e) => { if (e.target.files?.[0]) { void importZip(e.target.files[0]); } e.target.value = ""; }} />
            <button type="button" onClick={() => fileInput.current?.click()} disabled={!project} title="Import code files" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><FileUp size={14} aria-hidden /> Import files</button>
            <button type="button" onClick={() => folderInput.current?.click()} disabled={!project} title="Import a folder of code" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><FolderUp size={14} aria-hidden /> Import folder</button>
            <button type="button" onClick={() => zipInput.current?.click()} disabled={!project} title="Import a ZIP archive of code" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><Download size={14} aria-hidden /> Import ZIP</button>
            <button type="button" onClick={onExport} disabled={!project} title="Download the files as a ZIP" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><Download size={14} aria-hidden /> Export ZIP</button>
            <button type="button" onClick={() => startTemplate(REACT_STARTER_SITE)} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><Code2 size={14} aria-hidden /> New React app</button>
            {isReactProject && <button type="button" onClick={() => startTemplate(STARTER_SITE)} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50">New HTML site</button>}
            <button type="button" onClick={() => void onSave()} disabled={!project || Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><Save size={14} aria-hidden /> {busy === "save" ? "Saving…" : "Save"}</button>
            {isBuildableApp && <button type="button" onClick={() => void onBuild()} disabled={!project || Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent px-3 py-1.5 text-sm text-white hover:opacity-90 disabled:opacity-50">{busy === "build" ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Play size={14} aria-hidden />} {busy === "build" ? "Building…" : "Build preview"}</button>}
            <button type="button" onClick={() => void onPublish()} disabled={!project || Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-sm text-bg hover:opacity-90 disabled:opacity-50"><Globe size={14} aria-hidden /> {busy === "publish" ? "Publishing…" : "Publish"}</button>
            <button type="button" onClick={() => setFullscreen((v) => !v)} aria-label={fullscreen ? "Exit full screen" : "Enter full screen"} title={fullscreen ? "Exit full screen (press Esc twice)" : "Full screen"} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken">
              {fullscreen ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}<span className="hidden sm:inline">{fullscreen ? "Exit full screen" : "Full screen"}</span>
            </button>
            <button type="button" onClick={onClose} className="rounded-full px-3 py-1.5 text-sm text-muted hover:bg-sunken hover:text-ink">Close</button>
          </div>
        </header>
        {(notice || error || project?.url || fullscreen) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface/60 px-5 py-2 text-xs">
            {notice && <span className="inline-flex items-center gap-1 text-ink"><Check size={13} aria-hidden /> {notice}</span>}
            {error && <span className="text-bad" role="alert">{error}</span>}
            {project?.url && (
              <a href={project.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
                {project.url.replace(/^https?:\/\//, "")} <ExternalLink size={12} aria-hidden />
              </a>
            )}
            {dirty && <span className="text-muted">Unsaved changes</span>}
            {fullscreen && <span className="text-muted">Press Esc twice to leave full screen.</span>}
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-line bg-surface/70 px-3 py-2">
            {files.map((f) => (
              <button key={f.path} type="button" onClick={() => setActivePath(f.path)}
                className={cn("rounded-full px-3 py-1 font-mono text-xs", active?.path === f.path ? "bg-ink text-bg" : "text-muted hover:bg-sunken hover:text-ink")}>
                {f.path}
              </button>
            ))}
            {adding ? (
              <span className="inline-flex items-center gap-1">
                <input autoFocus aria-label="New file path" placeholder="app.py" value={newFile} onChange={(e) => setNewFile(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addFile(); }}
                  className="w-32 rounded-full border border-line bg-bg px-3 py-1 font-mono text-xs outline-none" />
                <button type="button" onClick={addFile} className="rounded-full bg-ink px-2 py-1 text-xs text-bg">Add</button>
              </span>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted hover:bg-sunken hover:text-ink"><Plus size={12} aria-hidden /> Add file</button>
            )}
            {active && <span className="ml-auto rounded-full bg-sunken px-2.5 py-1 font-mono text-[11px] text-muted">{activeLang.label}</span>}
          </div>
          {useSandpackPreview && files.length > 0 ? (
            <SandpackPreview
              files={files}
              activeFile={activePath}
              onFileChange={(path, content) => updateFileByPath(path, content)}
              readOnly={false}
            />
          ) : (
            <div className={cn("grid min-h-0 flex-1", fullscreen ? "lg:grid-cols-2" : "lg:grid-cols-2")}>
              <div className="flex min-h-[320px] min-w-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
                {active && <ProjectEditor key={active.path} value={active.content} onChange={updateFile} path={active.path} />}
              </div>
              <div className="flex min-h-[320px] min-w-0 flex-col bg-surface/40">
              <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-[11px] uppercase tracking-wider text-muted">
                <div className="flex gap-1">
                  <button type="button" onClick={() => setPane("preview")} className={cn("rounded-full px-2.5 py-1 normal-case tracking-normal", pane === "preview" ? "bg-ink text-bg" : "hover:bg-sunken")}>Preview</button>
                  <button type="button" onClick={() => setPane("notes")} className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 normal-case tracking-normal", pane === "notes" ? "bg-ink text-bg" : "hover:bg-sunken")}><Info size={12} aria-hidden /> JD notes{notes.length ? ` (${notes.length})` : ""}</button>
                  {isBuildableApp && <button type="button" onClick={() => setPane("build")} className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 normal-case tracking-normal", pane === "build" ? "bg-ink text-bg" : "hover:bg-sunken")}><SquareTerminal size={12} aria-hidden /> Build output</button>}
                </div>
                <span>{pane === "preview" ? (isBuildableApp ? buildProfile : hasHtml ? "index.html" : active?.path) : pane === "notes" ? "Codebase notes" : "Build preview"}</span>
              </div>
              {pane === "notes" ? (
                <div className="scroll-thin min-h-[300px] flex-1 space-y-3 overflow-y-auto p-4 lg:h-[min(72vh,720px)]">
                  {notes.length === 0 && <p className="text-sm text-muted">JD has not added notes for this codebase yet. Ask JD in chat to explain the files.</p>}
                  {notes.map((note, index) => (
                    <article key={`${index}-${note.title}`} className="rounded-xl border border-line bg-bg p-3">
                      {note.title && <h3 className="text-sm font-semibold">{note.title}</h3>}
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-muted">{note.body}</p>
                    </article>
                  ))}
                </div>
              ) : pane === "build" ? (
                <div className="scroll-thin min-h-[300px] flex-1 overflow-y-auto p-4 lg:h-[min(72vh,720px)]">
                  {buildError ? (
                    <div role="alert">
                      <p className="text-sm font-semibold text-bad">Build failed</p>
                      <p className="mt-1 text-sm text-muted">{buildError}</p>
                      {buildLogs && <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-xl border border-line bg-sunken p-3 font-mono text-xs leading-relaxed text-ink">{buildLogs}</pre>}
                    </div>
                  ) : buildLogs ? (
                    <div>
                      <p className="text-sm font-semibold text-ink">Build passed</p>
                      <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-xl border border-line bg-sunken p-3 font-mono text-xs leading-relaxed text-ink">{buildLogs}</pre>
                    </div>
                  ) : (
                    <div className="grid min-h-[260px] place-items-center text-center">
                      <div className="max-w-sm">
                        <SquareTerminal size={24} className="mx-auto text-muted" aria-hidden />
                        <p className="mt-3 text-sm font-medium">Build output will appear here</p>
                        <p className="mt-1 text-xs text-muted">Building your preview. Wait a few moments.</p>
                      </div>
                    </div>
                  )}
                </div>
              ) : isBuildableApp ? (
                runtimePreviewUrl ? (
                  <iframe title={`${buildProfile} app build preview`} src={runtimePreviewUrl} sandbox="allow-scripts allow-forms allow-popups allow-same-origin" className="min-h-[300px] w-full flex-1 bg-white lg:h-[min(72vh,720px)]" />
                ) : isReactProject && builtHtml ? (
                  <iframe
                    key={compiled}
                    title="React app build preview"
                    src="/preview-frame.html"
                    sandbox="allow-scripts"
                    ref={previewFrameRef}
                    onLoad={() => {
                      if (previewFrameRef.current && compiled) {
                        previewFrameRef.current.contentWindow?.postMessage(
                          { type: "set-preview-html", version: 1, html: compiled },
                          "*"
                        );
                      }
                    }}
                    className="min-h-[300px] w-full flex-1 bg-white lg:h-[min(72vh,720px)]"
                  />
                ) : (
                  <div className="grid min-h-[300px] flex-1 place-items-center p-6 text-center">
                    <div className="max-w-sm">
                      <Code2 size={24} className="mx-auto text-muted" aria-hidden />
                      <p className="mt-3 text-sm font-medium">Build this app to preview it</p>
                      <p className="mt-1 text-xs text-muted">The supported framework runs in an isolated worker. Preview data is simulated; no project code runs in the main app.</p>
                      <button type="button" onClick={() => void onBuild()} disabled={Boolean(busy)} className="mt-4 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-bg disabled:opacity-50">
                        {busy === "build" ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Play size={14} aria-hidden />}
                        {busy === "build" ? "Building…" : "Build preview"}
                      </button>
                    </div>
                  </div>
                )
              ) : hasHtml ? (
                <iframe
                  key={compiled}
                  title="Website live preview"
                  src="/preview-frame.html"
                  sandbox="allow-scripts"
                  ref={previewFrameRef}
                  onLoad={() => {
                    if (previewFrameRef.current && compiled) {
                      previewFrameRef.current.contentWindow?.postMessage(
                        { type: "set-preview-html", version: 1, html: compiled },
                        "*"
                      );
                    }
                  }}
                  className="min-h-[300px] w-full flex-1 bg-white lg:h-[min(72vh,720px)]"
                />
              ) : activeLang.id === "md" ? (
                <iframe title="Markdown preview" srcDoc={markdown} sandbox="" className="min-h-[300px] w-full flex-1 bg-white lg:h-[min(72vh,720px)]" />
              ) : (
                <div className="grid min-h-[300px] flex-1 place-items-center p-6 text-center lg:h-[min(72vh,720px)]">
                  <div className="max-w-xs">
                    <p className="text-sm font-medium">{activeLang.label} file</p>
                    <p className="mt-1 text-xs text-muted">There is no visual preview for {activeLang.label}. Edit the code on the left, then Save or Export ZIP. Add an index.html page to preview a website.</p>
                  </div>
                </div>
              )}
            </div>
          </div>
          )}
        </div>
        <p className="border-t border-line px-5 py-2 text-xs text-muted">
          Edits stay private until you publish. The published link is james-denning.com.ng/sites/&lt;your-slug&gt;. Contact forms save messages to JD Cloud. Export downloads all files as a ZIP. Import adds your own files or folder.
        </p>
      </div>
    </div>
  );
}

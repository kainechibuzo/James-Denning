// The Code editor: JD's websites as real multi-file projects (HTML, CSS, JS)
// with a live preview, direct editing, save, publish to a james-denning.com.ng
// link and ZIP export. JD's chat replies stay plain text; code lives here.
import { useEffect, useMemo, useState } from "react";
import { Check, Code2, Download, ExternalLink, Globe, Plus, Save } from "lucide-react";
import { useApp } from "../../data/context";
import { cn } from "../../utils/cn";
import { compileSitePreview, downloadZip, STARTER_SITE, type SiteFile, type SiteProject } from "../../utils/site-project";
import { CodeEditor } from "./LaunchCards";

const LOCAL_KEY = "jd.siteProject.v2";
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
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ title: project.title, files: project.files })); } catch { /* storage blocked */ }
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
        <span className="block text-xs text-muted">View your website files, edit the code, preview changes, publish or export the code.</span>
      </span>
    </button>
  );
}

export function CodeStudioPanel({ siteId, onClose }: { siteId?: string; onClose: () => void }) {
  const { invoke } = useApp();
  const [project, setProject] = useState<SiteProject | null>(null);
  const [activePath, setActivePath] = useState("index.html");
  const [busy, setBusy] = useState<"save" | "publish" | undefined>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newFile, setNewFile] = useState("");

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const r = await invoke("siteGet", siteId ? { id: siteId } : {});
        if (stopped) return;
        const s = r?.site;
        if (s && Array.isArray(s.files) && s.files.length) {
          setProject({ id: s.id, title: s.title, slug: s.slug, status: s.status, url: s.url ?? null, files: s.files });
          setActivePath(s.files.some((f: SiteFile) => f.path === "index.html") ? "index.html" : s.files[0].path);
          setDirty(false);
          return;
        }
        const local = loadLocal();
        setProject(local ?? { title: STARTER_SITE.title, files: STARTER_SITE.files });
        setActivePath("index.html");
      } catch {
        if (stopped) return;
        setProject(loadLocal() ?? { title: STARTER_SITE.title, files: STARTER_SITE.files });
        setActivePath("index.html");
      }
    })();
    return () => { stopped = true; };
  }, [invoke, siteId]);

  const files = project?.files ?? [];
  const active = files.find((f) => f.path === activePath) ?? files[0];
  const compiled = useMemo(() => compileSitePreview(files), [files]);

  const updateFile = (content: string) => {
    if (!project || !active) return;
    const next = { ...project, files: project.files.map((f) => (f.path === active.path ? { ...f, content } : f)) };
    setProject(next); saveLocal(next); setDirty(true); setNotice(undefined);
  };
  const updateTitle = (title: string) => {
    if (!project) return;
    const next = { ...project, title };
    setProject(next); saveLocal(next); setDirty(true);
  };
  const addFile = () => {
    const path = newFile.trim().replace(/^\.?\//, "");
    if (!project || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,60}$/.test(path) || path.includes("..")) { setError("Use a name like about.html or pages/faq.html."); return; }
    if (project.files.some((f) => f.path.toLowerCase() === path.toLowerCase())) { setError("That file already exists."); return; }
    const next = { ...project, files: [...project.files, { path, content: "" }] };
    setProject(next); saveLocal(next); setActivePath(path); setAdding(false); setNewFile(""); setError(undefined); setDirty(true);
  };
  const saveProject = async (): Promise<SiteProject | undefined> => {
    if (!project) return undefined;
    const r = await invoke("siteSave", { id: project.id, title: project.title || "My Website", files: project.files });
    const s = r?.site;
    if (!s) throw new Error("Could not save the website.");
    const next: SiteProject = { ...project, id: s.id, slug: s.slug, status: s.status, url: s.url ?? project.url ?? null };
    setProject(next); saveLocal(next); setDirty(false);
    return next;
  };
  const onSave = async () => {
    setBusy("save"); setError(undefined); setNotice(undefined);
    try { await saveProject(); setNotice("Saved to your workspace."); }
    catch (e) { setError((e as Error).message || "Could not save the website."); }
    finally { setBusy(undefined); }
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Code editor" className="rise scroll-thin flex max-h-[94vh] w-full flex-col overflow-y-auto rounded-t-3xl border border-line bg-bg text-ink shadow-2xl sm:max-w-6xl sm:rounded-3xl">
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-sunken"><Code2 size={15} aria-hidden /></span>
            <input aria-label="Website title" value={project?.title ?? ""} onChange={(e) => updateTitle(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 font-display text-xl outline-none hover:border-line focus:border-line" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onExport} disabled={!project} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><Download size={14} aria-hidden /> Export ZIP</button>
            <button type="button" onClick={() => void onSave()} disabled={!project || Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-sunken disabled:opacity-50"><Save size={14} aria-hidden /> {busy === "save" ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => void onPublish()} disabled={!project || Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-sm text-bg hover:opacity-90 disabled:opacity-50"><Globe size={14} aria-hidden /> {busy === "publish" ? "Publishing…" : "Publish"}</button>
            <button type="button" onClick={onClose} className="rounded-full px-3 py-1.5 text-sm text-muted hover:bg-sunken hover:text-ink">Close</button>
          </div>
        </header>
        {(notice || error || project?.url) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface/60 px-5 py-2 text-xs">
            {notice && <span className="inline-flex items-center gap-1 text-ink"><Check size={13} aria-hidden /> {notice}</span>}
            {error && <span className="text-bad" role="alert">{error}</span>}
            {project?.url && (
              <a href={project.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
                {project.url.replace(/^https?:\/\//, "")} <ExternalLink size={12} aria-hidden />
              </a>
            )}
            {dirty && <span className="text-muted">Unsaved changes</span>}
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
                <input autoFocus aria-label="New file path" placeholder="about.html" value={newFile} onChange={(e) => setNewFile(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addFile(); }}
                  className="w-32 rounded-full border border-line bg-bg px-3 py-1 font-mono text-xs outline-none" />
                <button type="button" onClick={addFile} className="rounded-full bg-ink px-2 py-1 text-xs text-bg">Add</button>
              </span>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted hover:bg-sunken hover:text-ink"><Plus size={12} aria-hidden /> Add file</button>
            )}
          </div>
          <div className="grid min-h-0 flex-1 lg:grid-cols-2">
            <div className="flex min-h-[320px] min-w-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
              {active && (
                <CodeEditor key={active.path} value={active.content} onChange={updateFile} ariaLabel={`Edit ${active.path}`} />
              )}
            </div>
            <div className="flex min-h-[320px] min-w-0 flex-col bg-surface/40">
              <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[11px] uppercase tracking-wider text-muted">
                <span>Live preview</span><span>index.html</span>
              </div>
              <iframe title="Website live preview" srcDoc={compiled} sandbox="allow-scripts" className="min-h-[300px] w-full flex-1 bg-white lg:h-[min(72vh,720px)]" />
            </div>
          </div>
        </div>
        <p className="border-t border-line px-5 py-2 text-xs text-muted">
          Edits stay private until you publish. The published link is james-denning.com.ng/sites/&lt;your-slug&gt;. Contact forms save messages to JD Cloud. Export downloads the files as a ZIP.
        </p>
      </div>
    </div>
  );
}

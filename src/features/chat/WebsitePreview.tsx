// The website-preview card: one toolbar, a live sandboxed preview with click-to-edit,
// a right-hand code drawer, download and a stubbed publish flow.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowUp, Check, Code2, Download, Eye, Globe, Link2,
  Monitor, Pencil, Plus, Redo2, RotateCcw, Smartphone, Sparkles, Tablet, Undo2, X,
} from "lucide-react";
import { Button } from "../../ui/kit";
import { Select } from "../../ui/Select";
import { cn } from "../../utils/cn";
import { buildEditorPreviewDocument, generateNonce, websiteDownloadName } from "../../utils/website-preview";
import {
  editorBridgeScript, EDITOR_FONTS, EDITOR_FONT_LINK, escapeEditorHtml,
  isValidPreviewMessage, sendToPreview, type EditorSelection,
} from "../../utils/site-editor";
import { CodeEditor } from "./CodeEditor";
import { SandpackPreview } from "./SandpackPreview";

export type WebsiteEditorProps = {
  website: { title: string; html: string };
  onAskJd?: (instruction: string, html: string) => void;
  onCodeChange?: (title: string, html: string) => void;
  heading?: string;
  conversations?: Array<{ id: string; title: string }>;
  currentConversationId?: string | null;
  onSwitchConversation?: (id: string | null) => void;
  onNewConversation?: () => void;
};

const PREVIEW_VIEWPORTS = [
  { id: "desktop", label: "Desktop", width: null, icon: Monitor },
  { id: "tablet", label: "Tablet", width: 768, icon: Tablet },
  { id: "mobile", label: "Mobile", width: 390, icon: Smartphone },
] as const;

const ALIGN_OPTIONS = [
  { value: "left", label: "Align left", icon: AlignLeft },
  { value: "center", label: "Align centre", icon: AlignCenter },
  { value: "right", label: "Align right", icon: AlignRight },
] as const;

function toHexColor(value?: string): string {
  const m = String(value || "").match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (!m) return /^#[0-9a-f]{6}$/i.test(String(value || "")) ? String(value) : "";
  const hex = (n: string) => Number(n).toString(16).padStart(2, "0");
  return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
}

export function WebsitePreview({ website, onAskJd, onCodeChange, heading, conversations, currentConversationId, onSwitchConversation, onNewConversation }: WebsiteEditorProps) {
  const [viewport, setViewport] = useState<(typeof PREVIEW_VIEWPORTS)[number]["id"]>("desktop");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editMode, setEditMode] = useState(true);
  const [draftHtml, setDraftHtml] = useState(website.html);
  const [previewNonce] = useState(() => generateNonce());
  const useSandpackPreview = import.meta.env.VITE_USE_SANDPACK === "true";
  const [doc, setDoc] = useState(() => buildEditorPreviewDocument(website.html, { edit: true, bridge: editorBridgeScript(previewNonce), fontLink: EDITOR_FONT_LINK, nonce: previewNonce }));
  const [selection, setSelection] = useState<EditorSelection | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState("");
  const [editingWait, setEditingWait] = useState<{ label: string; seconds: number; open: boolean } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishedUrl, setPublishedUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [aiNotice, setAiNotice] = useState("");
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const undo = useRef<string[]>([]);
  const redo = useRef<string[]>([]);
  const draftRef = useRef(website.html);
  const serializeAfterEdit = useRef(false);
  const selectedViewport = PREVIEW_VIEWPORTS.find((item) => item.id === viewport) ?? PREVIEW_VIEWPORTS[0];
  const isEdited = draftHtml !== website.html;

  const rebuild = (html: string, edit: boolean) => {
    draftRef.current = html;
    setDoc(buildEditorPreviewDocument(html, { edit, bridge: editorBridgeScript(previewNonce), fontLink: EDITOR_FONT_LINK, nonce: previewNonce }));
    setSelection(null);
    setFrameKey((k) => k + 1);
  };

  useEffect(() => {
    setDraftHtml(website.html);
    draftRef.current = website.html;
    undo.current = []; redo.current = [];
    rebuild(website.html, editMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [website.html]);

  useEffect(() => {
    onCodeChange?.(website.title, draftHtml);
  }, [draftHtml, website.title, onCodeChange]);

  // Code drawer typing: debounce the preview rebuild.
  useEffect(() => {
    if (draftRef.current === draftHtml) return;
    const timer = window.setTimeout(() => rebuild(draftHtml, editMode), 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftHtml]);

  useEffect(() => {
    if (!editingWait) return;
    const t = window.setInterval(() => setEditingWait((w) => (w ? { ...w, seconds: w.seconds + 1 } : w)), 1000);
    return () => window.clearInterval(t);
  }, [editingWait?.label]);

  const pushHistory = (previous: string) => {
    undo.current.push(previous);
    if (undo.current.length > 50) undo.current.shift();
    redo.current = [];
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isValidPreviewMessage(event, iframeRef.current)) return;
      const m = event.data as any;
      if (m.type === "select") { setSelection(m as EditorSelection); setAskOpen(false); setAiNotice(""); }
      else if (m.type === "text-edit" || m.type === "changed") {
        serializeAfterEdit.current = true;
        sendToPreview(iframeRef.current, { type: "serialize" });
      }
      else if (m.type === "document" && typeof m.html === "string") {
        const next = m.html;
        if (serializeAfterEdit.current) {
          pushHistory(draftRef.current);
          serializeAfterEdit.current = false;
        }
        draftRef.current = next;
        setDraftHtml(next);
      }
      else if (m.type === "error") { setAiNotice(m.reason === "element not found" ? "The element is gone. Select it again." : "Could not apply the change."); }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const doUndo = useCallback(() => {
    const prev = undo.current.pop();
    if (prev === undefined) return;
    redo.current.push(draftRef.current);
    setDraftHtml(prev);
    rebuild(prev, editMode);
  }, [editMode]);

  const doRedo = useCallback(() => {
    const next = redo.current.pop();
    if (next === undefined) return;
    undo.current.push(draftRef.current);
    setDraftHtml(next);
    rebuild(next, editMode);
  }, [editMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (drawerOpen) { setDrawerOpen(false); return; }
        if (askOpen) { setAskOpen(false); return; }
      }
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, askOpen, doUndo, doRedo]);

  const toggleEditMode = () => {
    const next = !editMode;
    setEditMode(next);
    rebuild(draftHtml, next);
  };

  const applyStyles = (styles: Record<string, string>) => {
    if (!selection) return;
    sendToPreview(iframeRef.current, { type: "apply-style", path: selection.path, styles });
  };

  const makeLink = () => {
    if (!selection) return;
    const url = window.prompt("Link URL (https://… or mailto:…)");
    if (!url) return;
    const safe = url.trim();
    if (!/^(https?:|mailto:|tel:|#)/i.test(safe)) { setAiNotice("Use a full link such as https://example.com."); return; }
    const outer = selection.html ?? `<${selection.tag}>${escapeEditorHtml(selection.text)}</${selection.tag}>`;
    sendToPreview(iframeRef.current, { type: "replace-html", path: selection.path, html: `<a href="${escapeEditorHtml(safe)}">${outer}</a>` });
  };

  const askAi = () => {
    const text = askText.trim();
    if (!text || !selection || !onAskJd) return;
    const html = (selection.html ?? `<${selection.tag}>${escapeEditorHtml(selection.text)}</${selection.tag}>`).slice(0, 6000);
    const instruction = `Change only this element (${selection.tag}): ${text}\n\nElement HTML:\n${html}`;
    setEditingWait({ label: `Editing ${selection.tag} in page`, seconds: 0, open: false });
    setAskOpen(false); setAskText("");
    onAskJd(instruction, draftRef.current);
  };

  useEffect(() => {
    if (editingWait && !isEdited) setEditingWait(null);
  }, [draftHtml]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([draftHtml], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = websiteDownloadName(website.title);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const slug = String(website.title || "site").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "site";
  const confirmPublish = () => {
    setPublishedUrl(`https://example.invalid/${slug}`);
    setPublishOpen(false);
  };

  const askJd = () => {
    const instruction = askText.trim();
    if (!instruction || !onAskJd) return;
    onAskJd(instruction, draftHtml);
    setAskText("");
  };

  const toolbarPos = (() => {
    if (!selection || !stageRef.current || !iframeRef.current || !editMode) return null;
    const stage = stageRef.current.getBoundingClientRect();
    const frame = iframeRef.current.getBoundingClientRect();
    const left = frame.left - stage.left + selection.rect.x;
    const topAbove = frame.top - stage.top + selection.rect.y - 52;
    const top = topAbove >= frame.top - stage.top ? topAbove : frame.top - stage.top + selection.rect.y + selection.rect.h + 8;
    return { left: Math.max(4, Math.min(left, Math.max(4, stage.width - 420))), top: Math.max(4, top) };
  })();

  const selectionStyles = selection?.styles ?? {};
  const selectedAlign = (selectionStyles.textAlign || "left").toLowerCase();
  const isBold = Number(selectionStyles.fontWeight || 400) >= 600;
  const isItalic = /italic|oblique/i.test(selectionStyles.fontStyle || "");
  const isUnderline = /underline/i.test(selectionStyles.textDecorationLine || "");

  return (
    <section
      className="jd-website-preview overflow-hidden rounded-2xl border border-line bg-surface"
      role="region"
      aria-label={`${website.title} website preview`}
    >
      <nav className="flex min-h-12 flex-wrap items-center gap-3 border-b border-line px-3 py-1.5" aria-label="Website preview toolbar">
        {conversations && onSwitchConversation && (
          <div className="flex items-center gap-1.5">
            <Select
              className="w-44 min-w-0"
              aria-label="Conversation"
              value={currentConversationId ?? ""}
              onChange={(value) => onSwitchConversation(value || null)}
              options={[{ value: "", label: "New conversation" }, ...(conversations ?? []).map((c) => ({ value: c.id, label: c.title }))]}
            />
            {onNewConversation && <Button size="sm" icon={Plus} onClick={onNewConversation} aria-label="New conversation"><span className="hidden sm:inline">New</span></Button>}
          </div>
        )}
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-sm font-semibold" title={heading ?? website.title}>{website.title}</h3>
          <span
            className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted"
            title="Live preview only. It isn’t published or connected to live services."
            aria-label="Draft: live preview only, not published or connected to live services"
          >Draft</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <div className="inline-flex gap-0.5 rounded-lg bg-sunken p-0.5" role="group" aria-label="Preview viewport">
            {PREVIEW_VIEWPORTS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={`${label} preview`}
                aria-pressed={viewport === id}
                onClick={() => setViewport(id)}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                  viewport === id ? "bg-ink text-bg" : "text-muted hover:bg-surface hover:text-ink",
                )}
              >
                <Icon size={13} aria-hidden />
                <span className="hidden md:inline">{label}</span>
              </button>
            ))}
          </div>
          {selectedViewport.width && <span className="font-mono text-[11px] text-muted">Up to {selectedViewport.width}px</span>}
          <button type="button" onClick={toggleEditMode} aria-pressed={editMode}
            className={cn("inline-flex min-h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium transition hover:bg-sunken", editMode && "bg-sunken")}
          >{editMode ? <Pencil size={13} aria-hidden /> : <Eye size={13} aria-hidden />}{editMode ? "Edit" : "Preview"}</button>
          <button type="button" onClick={() => setDrawerOpen((v) => !v)} aria-pressed={drawerOpen} aria-label="Code"
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium transition hover:bg-sunken"><Code2 size={13} aria-hidden /><span className="hidden sm:inline">Code</span></button>
          <button type="button" onClick={download} aria-label="Download HTML" className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium transition hover:bg-sunken"><Download size={13} aria-hidden /><span className="hidden sm:inline">Download HTML</span></button>
          <button type="button" onClick={() => setPublishOpen(true)} aria-label="Publish" className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium transition hover:bg-sunken"><Globe size={13} aria-hidden /><span className="hidden sm:inline">Publish</span></button>
        </div>
      </nav>

      <div className="flex min-h-0">
        {useSandpackPreview ? (
          <SandpackPreview
            files={[{ path: "index.html", content: draftHtml }]}
            activeFile="index.html"
            onFileChange={(_path, content) => setDraftHtml(content)}
            readOnly={false}
          />
        ) : (
          <div ref={stageRef} className="relative min-w-0 flex-1 bg-sunken p-2 sm:p-3">
            <div
              className="jd-preview-frame mx-auto overflow-hidden rounded-xl border border-line bg-surface"
              style={{ width: selectedViewport.width ? `min(100%, ${selectedViewport.width}px)` : "100%" }}
            >
              <iframe
                key={frameKey}
                ref={iframeRef}
                title="Site preview"
                src="/preview-frame.html"
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                onLoad={() => {
                  const iframe = iframeRef.current;
                  if (iframe && doc) {
                    iframe.contentWindow?.postMessage(
                      { type: "set-preview-html", version: 1, html: doc },
                      "*"
                    );
                  }
                }}
                className="block h-[min(70vh,680px)] w-full bg-white"
              />
            </div>

          {editMode && selection && toolbarPos && (
            <div
              role="toolbar"
              aria-label={`Edit ${selection.tag}`}
              className="absolute z-20 flex max-w-[calc(100%-8px)] flex-wrap items-center gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
              style={{ left: toolbarPos.left, top: toolbarPos.top }}
            >
              <select aria-label="Font family" value={EDITOR_FONTS.find((f) => (selectionStyles.fontFamily || "").includes(f)) ?? ""}
                onChange={(e) => e.target.value && applyStyles({ fontFamily: `"${e.target.value}", sans-serif` })}
                className="h-9 max-w-32 rounded-lg border border-line bg-bg px-2 text-xs">
                <option value="">Font</option>
                {EDITOR_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <input aria-label="Font size" type="number" min={8} max={200} placeholder="Size"
                value={parseInt(selectionStyles.fontSize || "", 10) || ""}
                onChange={(e) => { const n = Number(e.target.value); if (n >= 8 && n <= 200) applyStyles({ fontSize: `${n}px` }); }}
                className="h-9 w-16 rounded-lg border border-line bg-bg px-2 text-xs" />
              <button type="button" aria-label="Bold" aria-pressed={isBold} onClick={() => applyStyles({ fontWeight: isBold ? "400" : "700" })}
                className={cn("grid size-9 place-items-center rounded-lg border border-line text-xs font-bold", isBold && "bg-sunken")}>B</button>
              <button type="button" aria-label="Italic" aria-pressed={isItalic} onClick={() => applyStyles({ fontStyle: isItalic ? "normal" : "italic" })}
                className={cn("grid size-9 place-items-center rounded-lg border border-line text-xs italic", isItalic && "bg-sunken")}>I</button>
              <button type="button" aria-label="Underline" aria-pressed={isUnderline} onClick={() => applyStyles({ textDecorationLine: isUnderline ? "none" : "underline" })}
                className={cn("grid size-9 place-items-center rounded-lg border border-line text-xs underline", isUnderline && "bg-sunken")}>U</button>
              <input aria-label="Text color" type="color" title="Text colour"
                value={toHexColor(selectionStyles.color) || "#111111"}
                onChange={(e) => applyStyles({ color: e.target.value })}
                className="h-9 w-9 rounded-lg border border-line bg-bg p-1" />
              {ALIGN_OPTIONS.map(({ value, label, icon: Icon }) => (
                <button key={value} type="button" aria-label={label} aria-pressed={selectedAlign === value} onClick={() => applyStyles({ textAlign: value })}
                  className={cn("grid size-9 place-items-center rounded-lg border border-line", selectedAlign === value && "bg-sunken")}><Icon size={14} aria-hidden /></button>
              ))}
              <button type="button" aria-label="Link" onClick={makeLink} className="grid size-9 place-items-center rounded-lg border border-line"><Link2 size={14} aria-hidden /></button>
              <button type="button" aria-label="Ask AI" disabled={!onAskJd || !selection} onClick={() => setAskOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs font-medium disabled:opacity-40"><Sparkles size={13} aria-hidden />Ask AI</button>
              <button type="button" aria-label="Undo" disabled={!undo.current.length} onClick={doUndo} className="grid size-9 place-items-center rounded-lg border border-line disabled:opacity-35"><Undo2 size={14} aria-hidden /></button>
              <button type="button" aria-label="Redo" disabled={!redo.current.length} onClick={doRedo} className="grid size-9 place-items-center rounded-lg border border-line disabled:opacity-35"><Redo2 size={14} aria-hidden /></button>
              {askOpen && (
                <div className="flex w-full items-center gap-1 pt-1">
                  <input autoFocus aria-label="What should change?" value={askText} onChange={(e) => setAskText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") askAi(); if (e.key === "Escape") setAskOpen(false); }}
                    placeholder="What should change?" className="field min-w-0 flex-1" />
                  <Button size="sm" variant="primary" disabled={!askText.trim()} onClick={askAi}>Send</Button>
                </div>
              )}
            </div>
          )}

          {aiNotice && <p role="alert" className="mt-2 text-xs text-bad">{aiNotice}</p>}
          {editingWait && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted" role="status">
              <span>{editingWait.label}</span>
              <span className="font-mono">{editingWait.seconds}s</span>
              <button type="button" aria-label="Show details" onClick={() => setEditingWait({ ...editingWait, open: !editingWait.open })}>▾</button>
              {editingWait.open && <pre className="mt-1 max-h-60 w-full overflow-auto rounded-lg bg-bg p-2 font-mono text-[11px]">{askText || "Element edit requested."}</pre>}
            </div>
          )}
        </div>)}
        {drawerOpen && (
          <aside className="flex w-[420px] max-w-full shrink-0 flex-col border-l border-line bg-surface" aria-label="Code drawer">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
              <span className="text-xs font-medium">Code</span>
              <div className="flex items-center gap-1">
                <div className="relative">
                  <button type="button" aria-label="More code options" onClick={() => setResetOpen((v) => !v)} className="grid size-8 place-items-center rounded-lg hover:bg-sunken">…</button>
                  {resetOpen && (
                    <div className="absolute right-0 top-full z-10 mt-1 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg">
                      <button type="button" disabled={!isEdited} onClick={() => { setResetOpen(false); setDraftHtml(website.html); rebuild(website.html, editMode); undo.current = []; redo.current = []; }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-sunken disabled:opacity-40"><RotateCcw size={12} aria-hidden />Reset to JD’s code</button>
                    </div>
                  )}
                </div>
                <button type="button" aria-label="Close code drawer" onClick={() => setDrawerOpen(false)} className="grid size-8 place-items-center rounded-lg hover:bg-sunken"><X size={14} aria-hidden /></button>
              </div>
            </div>
            <CodeEditor value={draftHtml} onChange={setDraftHtml} ariaLabel="Website HTML code" />
            <div className="border-t border-line p-2.5">
              <div className="flex items-center gap-2">
                <input aria-label="Ask JD to change this code" value={askText} onChange={(e) => setAskText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); askJd(); } }}
                  placeholder="Tell JD what to change…" className="field min-w-0 flex-1" disabled={!onAskJd} />
                <Button size="sm" variant="primary" icon={ArrowUp} disabled={!askText.trim() || !onAskJd} onClick={askJd}>Ask JD</Button>
              </div>
              <p className="mt-1.5 text-[11px] text-muted">{draftHtml.length.toLocaleString("en-GB")} characters · scripts run only inside the sandboxed preview.</p>
            </div>
          </aside>
        )}
      </div>

      {publishOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Publish website">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-4 shadow-xl">
            <h3 className="font-semibold">Publish {website.title}?</h3>
            <p className="mt-1 text-sm text-muted">STUB: this preview screen has no deploy target yet. It will pretend to publish to <span className="break-all font-mono text-xs">https://example.invalid/{slug}</span>.</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="primary" onClick={confirmPublish}>Publish (stub)</Button>
              <Button size="sm" onClick={() => setPublishOpen(false)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
      {publishedUrl && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 text-xs">
          <span className="rounded-full bg-warn-soft px-2 py-0.5 font-medium text-warn">STUB</span>
          <span className="text-muted">Published at</span>
          <a href={publishedUrl} target="_blank" rel="noreferrer" className="break-all font-mono underline">{publishedUrl}</a>
          <Button size="sm" icon={Check} onClick={() => { navigator.clipboard?.writeText(publishedUrl); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button>
        </div>
      )}
    </section>
  );
}

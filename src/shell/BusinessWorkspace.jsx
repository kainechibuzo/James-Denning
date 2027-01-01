// Per-business workspace: one place per persistent venture.
//
// Layout: threads scoped to this business on the left, the live chat on the
// right, a business memory panel and per-business settings — all honest when
// the business backend (jd-automation businesses.*) or the portfolio migration
// is not applied: the workspace says so instead of fabricating state.
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Briefcase,
  Brain,
  Building2,
  ChevronLeft,
  ChevronRight,
  Database,
  FolderKanban,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { ChatHome } from "../chat/ChatHome.jsx";
import { useConfirm } from "../contexts/confirm.jsx";
import { invokeWithRetry } from "../lib/edge-invoke.mjs";
import { supabase } from "../supabaseClient.js";

// JD Cloud (the business's own data) loads only when it is opened.
const CloudPanel = lazy(() => import("../cloud/CloudPanel.jsx").then((module) => ({ default: module.CloudPanel })));

const BACKEND_NOTE =
  "The business backend isn't enabled on this server yet. Apply the pending business portfolio migration, then retry.";

// Chats and initiatives show the most recent few; the rest are one tap away,
// so the panel never becomes a box that scrolls inside the page on phones.
const LIST_PREVIEW = 5;

// A list that ran out of time says so (and offers Retry) instead of loading
// for good. The wording is shared so each panel reads the same.
const RETRY_LINK = { marginLeft: 8, background: "none", border: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", font: "inherit" };
const slowNote = (what) => `${what} are taking too long to load. Check your connection, then retry.`;

// Reads one of this business's lists. It never waits for good: a stalled or
// dropped request is retried once quietly, then reported (timedOut marks a
// request that ran out of time).
const readList = (action, businessId, extra = {}) =>
  invokeWithRetry(supabase, "jd-automation", { action, businessId, ...extra });

// "active" -> "Active" for the header's meta line.
const statusLabel = (status) => (status ? String(status).charAt(0).toUpperCase() + String(status).slice(1) : "");
// A saved note's category in plain words: "operations_decision" → "operations decision".
const memoryLabel = (memory) => `${String(memory?.category || "business context").replace(/[._-]+/g, " ")}${memory?.confidence && memory.confidence !== "confirmed" ? ` · ${memory.confidence}` : ""}`;

export function businessInitials(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "JD";
  return words.slice(0, 2).map((word) => (word[0] || "").toUpperCase()).join("");
}

function effectiveSettings(raw) {
  return {
    defaultMode: "plan",
    responseStyle: "balanced",
    approvalMode: "standard",
    memoryEnabled: true,
    tone: "",
    brandVoice: "",
    model: "",
    ...(raw && typeof raw === "object" ? raw : {}),
  };
}

export function BusinessWorkspace({
  business,
  user,
  notify,
  onBack,
  onOpenProject,
  onCreateProject,
  onOpenChats,
}) {
  const confirmAction = useConfirm();
  const [current, setCurrent] = useState(() => ({ ...business, settings: effectiveSettings(business?.settings) }));
  const [backendReady, setBackendReady] = useState(true);
  const [backendNotice, setBackendNotice] = useState("");

  const [threads, setThreads] = useState([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState("");
  const [activeConversation, setActiveConversation] = useState(null);
  const [showAllThreads, setShowAllThreads] = useState(false);
  const [showAllProjects, setShowAllProjects] = useState(false);

  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState("");

  const [memoryOpen, setMemoryOpen] = useState(false);
  // "work" shows the chats; "cloud" shows the business's JD Cloud data instead.
  const [view, setView] = useState("work");
  const [memories, setMemories] = useState([]);
  // Notes saved outside any business that this business's chats also use.
  const [workspaceNotes, setWorkspaceNotes] = useState([]);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [memoriesError, setMemoriesError] = useState("");
  const [memoriesLoadFailed, setMemoriesLoadFailed] = useState(false);
  const [factDraft, setFactDraft] = useState("");
  const [factSaving, setFactSaving] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(() => effectiveSettings(business?.settings));
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");

  // Each list keeps only its newest answer: a slow reply to an earlier
  // request can neither overwrite a newer list nor end its loading early.
  const mounted = useRef(true);
  const threadsRun = useRef(0);
  const projectsRun = useRef(0);
  const memoriesRun = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const isReadyError = (data, error) => {
    const code = data?.code;
    const message = String(data?.error || error?.message || "");
    return code === "backend_not_applied" || /not enabled on this server yet|backend_not_applied|does not exist/i.test(message);
  };

  const noteBackendGap = useCallback(() => {
    setBackendReady(false);
    setBackendNotice(BACKEND_NOTE);
  }, []);

  // A failed refresh keeps whatever list is already on screen.
  const refreshThreads = useCallback(async () => {
    const run = ++threadsRun.current;
    setThreadsLoading(true);
    setThreadsError("");
    const { data, error } = await readList("history.list", business.id);
    if (!mounted.current || run !== threadsRun.current) return;
    setThreadsLoading(false);
    if (error || data?.error) {
      if (isReadyError(data, error)) { noteBackendGap(); setThreads([]); return; }
      setThreadsError(error?.timedOut ? slowNote("Chats") : data?.error || "Chats could not be loaded");
      return;
    }
    setThreads(Array.isArray(data?.conversations) ? data.conversations : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id]);

  // The chat beside the list reads the same chats (and reads them again after
  // each message), so its list is taken as the newest: starting a chat shows
  // it here at once, and the panel is filled even if its own request stalls.
  const takeThreads = useCallback((list) => {
    if (!Array.isArray(list)) return;
    threadsRun.current += 1;
    setThreads(list.filter((thread) => thread && typeof thread.id === "string"));
    setThreadsLoading(false);
    setThreadsError("");
  }, []);

  const refreshProjects = useCallback(async () => {
    const run = ++projectsRun.current;
    setProjectsLoading(true);
    setProjectsError("");
    const { data, error } = await readList("projects.list", business.id, { filter: "active" });
    if (!mounted.current || run !== projectsRun.current) return;
    setProjectsLoading(false);
    if (error || data?.error) {
      if (isReadyError(data, error)) { noteBackendGap(); setProjects([]); return; }
      setProjectsError(error?.timedOut ? slowNote("Initiatives") : data?.error || "Initiatives could not be loaded");
      return;
    }
    setProjects(Array.isArray(data?.projects) ? data.projects : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id]);

  const loadMemories = useCallback(async () => {
    const run = ++memoriesRun.current;
    setMemoriesLoading(true);
    setMemoriesError("");
    setMemoriesLoadFailed(false);
    const { data, error } = await readList("businesses.memory.list", business.id);
    if (!mounted.current || run !== memoriesRun.current) return;
    setMemoriesLoading(false);
    if (error || data?.error) {
      if (isReadyError(data, error)) { noteBackendGap(); setMemories([]); setWorkspaceNotes([]); return; }
      setMemoriesError(error?.timedOut ? "Memory is taking too long to load. Check your connection, then retry." : data?.error || "Memory could not be loaded");
      setMemoriesLoadFailed(true);
      return;
    }
    setMemories(Array.isArray(data?.memories) ? data.memories : []);
    setWorkspaceNotes(Array.isArray(data?.workspaceMemories) ? data.workspaceMemories : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id]);

  useEffect(() => { void refreshThreads(); void refreshProjects(); }, [refreshThreads, refreshProjects]);
  useEffect(() => { if (memoryOpen) void loadMemories(); }, [memoryOpen, loadMemories]);

  const openSettings = useCallback(() => {
    setSettingsDraft(effectiveSettings(current?.settings));
    setSettingsError("");
    setSettingsOpen(true);
  }, [current?.settings]);

  const saveSettings = useCallback(async () => {
    setSettingsSaving(true);
    setSettingsError("");
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "businesses.settings.update", businessId: business.id, settings: settingsDraft },
      });
      if (error || data?.error) {
        if (isReadyError(data, error)) { noteBackendGap(); setSettingsOpen(false); return; }
        setSettingsError(data?.error || "Settings could not be saved");
        return;
      }
      const saved = effectiveSettings(data?.settings || settingsDraft);
      setCurrent((prev) => ({ ...prev, settings: saved }));
      setSettingsOpen(false);
      notify?.("Business settings saved", "success");
    } catch {
      setSettingsError("Settings could not be saved");
    } finally {
      setSettingsSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id, settingsDraft]);

  const saveFact = useCallback(async () => {
    const content = factDraft.trim();
    if (content.length < 2) return;
    setFactSaving(true);
    setMemoriesError("");
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "businesses.memory.save", businessId: business.id, content, category: "business_context" },
      });
      if (error || data?.error) {
        if (isReadyError(data, error)) { noteBackendGap(); return; }
        setMemoriesError(data?.error || "This could not be remembered");
        return;
      }
      setFactDraft("");
      if (data?.memory) setMemories((prev) => [data.memory, ...prev.filter((m) => m.id !== data.memory.id)]);
      notify?.("Saved to business memory", "success");
    } catch {
      setMemoriesError("This could not be remembered");
    } finally {
      setFactSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id, factDraft]);

  const forgetFact = useCallback(async (memory, workspace = false) => {
    const ok = await confirmAction?.({
      title: workspace ? "Forget this workspace note?" : "Forget this fact?",
      message: workspace
        ? "It was saved outside any business, so JD will stop using it in every chat, for all your businesses. This cannot be undone."
        : `JD will no longer use this in chats for ${current?.name || "this business"}. This cannot be undone.`,
      confirmLabel: "Forget",
      danger: true,
    });
    if (!ok) return;
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "businesses.memory.forget", businessId: business.id, memoryId: memory.id, ...(workspace ? { scope: "workspace" } : {}) },
      });
      if (error || data?.error) {
        if (isReadyError(data, error)) { noteBackendGap(); return; }
        setMemoriesError(data?.error || "Could not forget this fact");
        return;
      }
      (workspace ? setWorkspaceNotes : setMemories)((prev) => prev.filter((m) => m.id !== memory.id));
      notify?.("Forgotten", "success");
    } catch {
      setMemoriesError("Could not forget this fact");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business?.id, current?.name, confirmAction]);

  const settings = current?.settings || effectiveSettings();
  const memoryRow = (memory, workspace) => (
    <li key={memory.id || memory.memory_key} className="business-memory-row">
      <div style={{ minWidth: 0 }}>
        <span className="business-memory-cat">{memoryLabel(memory)}</span>
        <p>{memory.content}</p>
      </div>
      <button type="button" className="jd-icon-circle" aria-label={workspace ? "Forget this workspace note everywhere" : "Forget this fact"} title="Forget" onClick={() => void forgetFact(memory, workspace)}>
        <Trash2 size={15} />
      </button>
    </li>
  );

  return (
    <section className="jd-hub business-workspace" aria-labelledby="jd-business-workspace-title">
      <div className="jd-hub-inner">
        {/* The shell's bar above this page is the one way back (to the
            businesses list), so the header carries identity and actions only. */}
        <header className="jd-hub-header business-workspace-header">
          <div className="business-workspace-identity">
            <span className="business-workspace-avatar" aria-hidden="true">{businessInitials(current?.name)}</span>
            <div className="business-workspace-heading">
              <p className="jd-hub-eyebrow">BUSINESS</p>
              <h1 className="jd-hub-title" id="jd-business-workspace-title">{current?.name || "Business"}</h1>
              <p className="business-workspace-meta">
                {[current?.industry, statusLabel(current?.status)].filter(Boolean).join(" · ") || "Workspace venture"}
              </p>
            </div>
          </div>
          <div className="jd-hub-actions business-workspace-actions">
            <button type="button" className={"jd-chip business-workspace-action" + (view === "cloud" ? " is-active" : "")} aria-label="JD Cloud: this business's data"
              aria-pressed={view === "cloud"} title="Contacts and tables this business keeps in JD Cloud" onClick={() => setView((current) => (current === "cloud" ? "work" : "cloud"))} disabled={!backendReady}>
              <Database size={15} aria-hidden="true" />
              <span>Cloud</span>
            </button>
            <button type="button" className="jd-chip business-workspace-action" aria-label="Business memory" title="What JD remembers about this business" onClick={() => setMemoryOpen(true)}>
              <Brain size={15} aria-hidden="true" />
              <span>Memory</span>
            </button>
            <button type="button" className="jd-chip business-workspace-action" aria-label="Business settings" title="Business settings" onClick={openSettings}>
              <Settings2 size={15} aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </header>

        {backendNotice && (
          <div role="status" style={{ fontSize: 12, lineHeight: 1.6, color: "var(--jd-muted)", border: "1px dashed var(--jd-border)", borderRadius: 12, padding: "10px 12px" }}>
            {backendNotice}
          </div>
        )}

        {view === "cloud" && current && (
          <Suspense fallback={<p role="status" style={{ fontSize: 13, color: "var(--jd-ink-muted, #62636b)" }}>Opening JD Cloud…</p>}>
            <CloudPanel business={current} role={user?.role || null} onClose={() => setView("work")} />
          </Suspense>
        )}
        {/* Hidden, not unmounted, while JD Cloud is open: the chat keeps its place. */}
        <div className="business-workspace-grid" style={view === "cloud" ? { display: "none" } : undefined}>
          <aside className="business-workspace-side" aria-label="Business threads and initiatives">
            <div className="business-workspace-side-head">
              <h2>Chats</h2>
              <button type="button" className="jd-hub-primary-btn" style={{ padding: "8px 12px" }} onClick={() => setActiveConversation(null)}>
                <Plus size={14} /> New chat
              </button>
            </div>
            {threadsError && (
              <p role="alert" style={{ fontSize: 12, color: "var(--jd-red, #8d2f26)", margin: "8px 0 0" }}>
                {threadsError}
                <button type="button" onClick={() => void refreshThreads()} style={RETRY_LINK}>Retry</button>
              </p>
            )}
            {!backendReady ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)", lineHeight: 1.6 }}>Business-scoped chats will appear here once the pending migration is applied. General chats still work from the Home tab.</p>
            ) : threadsLoading && !threads.length ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)" }}>Loading chats…</p>
            ) : threads.length === 0 && !threadsError ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)", lineHeight: 1.6 }}>No chats in this business yet. Everything you ask JD here is scoped to {current?.name || "this business"} and its memory.</p>
            ) : (
              <ul className="business-thread-list">
                {(showAllThreads ? threads : threads.filter((thread, index) => index < LIST_PREVIEW || thread.id === activeConversation)).map((thread) => (
                  <li key={thread.id}>
                    <button
                      type="button"
                      className={"business-thread" + (activeConversation === thread.id ? " is-active" : "")}
                      aria-current={activeConversation === thread.id ? "true" : undefined}
                      onClick={() => setActiveConversation(thread.id)}
                    >
                      <span className="business-thread-title">{thread.title || "Untitled conversation"}</span>
                      <small>{thread.updated_at ? new Date(thread.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {threads.length > LIST_PREVIEW && (
              <button type="button" className="business-workspace-more" aria-expanded={showAllThreads} onClick={() => setShowAllThreads((value) => !value)}>
                {showAllThreads ? "Show fewer chats" : `Show all ${threads.length} chats`}
              </button>
            )}
            {onOpenChats && (
              <button type="button" className="business-workspace-link" onClick={onOpenChats}>
                View every chat <ChevronRight size={13} />
              </button>
            )}

            <div className="business-workspace-side-head" style={{ marginTop: 18 }}>
              <h2>Initiatives</h2>
              {onCreateProject && (
                <button type="button" className="jd-icon-circle" aria-label="New initiative in this business" title="New initiative" onClick={() => onCreateProject(current.id)}>
                  <Plus size={16} />
                </button>
              )}
            </div>
            {projectsError && (
              <p role="alert" style={{ fontSize: 12, color: "var(--jd-red, #8d2f26)", margin: "8px 0 0" }}>
                {projectsError}
                <button type="button" onClick={() => void refreshProjects()} style={RETRY_LINK}>Retry</button>
              </p>
            )}
            {projectsLoading && !projects.length ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)" }}>Loading initiatives…</p>
            ) : projects.length === 0 && !projectsError ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)", lineHeight: 1.6 }}>No initiatives in this business yet.</p>
            ) : (
              <ul className="business-initiative-list">
                {(showAllProjects ? projects : projects.slice(0, LIST_PREVIEW)).map((project) => (
                  <li key={project.id}>
                    <button type="button" className="business-initiative" onClick={() => onOpenProject?.(project, "chat")}>
                      <FolderKanban size={14} aria-hidden="true" />
                      <span>{project.name}</span>
                      {project.pinned && <span aria-hidden="true">📌</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {projects.length > LIST_PREVIEW && (
              <button type="button" className="business-workspace-more" aria-expanded={showAllProjects} onClick={() => setShowAllProjects((value) => !value)}>
                {showAllProjects ? "Show fewer initiatives" : `Show all ${projects.length} initiatives`}
              </button>
            )}
          </aside>

          <div className="business-workspace-chat">
            {backendReady ? (
              <ChatHome
                key={`${current.id}:${activeConversation || "new"}`}
                user={user}
                organizationId={user?.school_id}
                organizationName={current?.name || "Your organisation"}
                businessId={current.id}
                businesses={[current]}
                compactWelcome
                initialConversationId={activeConversation || undefined}
                initialExecutionMode={settings.defaultMode}
                initialResponseStyle={settings.responseStyle}
                onCreateProject={onCreateProject ? () => onCreateProject(current.id) : null}
                onConversationsChange={takeThreads}
              />
            ) : (
              <div className="jd-hub-empty" style={{ margin: "auto" }}>
                <Building2 size={28} aria-hidden="true" />
                <h2>Business backend not applied</h2>
                <p style={{ maxWidth: 420 }}>{BACKEND_NOTE}</p>
                <button type="button" className="jd-hub-primary-btn" onClick={onBack}>
                  <ChevronLeft size={15} /> Back to businesses
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Business memory sheet ─────────────────────────────────────────── */}
      {memoryOpen && (
        <div className="jd-sheet-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setMemoryOpen(false); }}>
          <div className="jd-sheet" role="dialog" aria-modal="true" aria-label="Business memory" style={{ maxWidth: 520 }}>
            <div className="jd-sheet-head">
              <div>
                <p className="jd-hub-eyebrow" style={{ marginBottom: 2 }}>BUSINESS MEMORY</p>
                <h2 className="jd-sheet-title">What JD remembers about {current?.name || "this business"}</h2>
              </div>
              <button type="button" className="jd-icon-circle" aria-label="Close memory panel" onClick={() => setMemoryOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: 12, color: "var(--jd-muted)", lineHeight: 1.6, margin: 0 }}>
              Every chat in this business sees these facts. JD also learns them as you work — forget anything that is
              wrong or stale.
            </p>
            {memoriesError && (
              <p role="alert" style={{ fontSize: 12, color: "var(--jd-red, #8d2f26)", margin: 0 }}>
                {memoriesError}
                {memoriesLoadFailed && <button type="button" onClick={() => void loadMemories()} style={RETRY_LINK}>Retry</button>}
              </p>
            )}
            {memoriesLoading && !memories.length ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)", margin: 0 }}>Loading memory…</p>
            ) : memories.length === 0 && !memoriesError ? (
              <p style={{ fontSize: 12, color: "var(--jd-muted)", margin: 0 }}>Nothing remembered yet. Save a fact below, or tell JD to remember something in chat.</p>
            ) : (
              <ul className="business-memory-list">
                {memories.map((memory) => memoryRow(memory, false))}
              </ul>
            )}
            {workspaceNotes.length > 0 && (
              <section className="business-memory-workspace" aria-labelledby="business-memory-workspace-title">
                <h3 id="business-memory-workspace-title" className="business-memory-subhead">Workspace notes JD also uses here</h3>
                <p style={{ fontSize: 12, color: "var(--jd-muted)", lineHeight: 1.6, margin: 0 }}>
                  Saved outside any business. Notes that name another business stay out of this business&apos;s chats.
                </p>
                <ul className="business-memory-list">
                  {workspaceNotes.map((memory) => memoryRow(memory, true))}
                </ul>
              </section>
            )}
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <textarea
                className="jd-sheet-field"
                rows={2}
                maxLength={4000}
                aria-label="Save a fact about this business"
                placeholder="Save a fact JD should remember…"
                value={factDraft}
                onChange={(e) => setFactDraft(e.target.value)}
                style={{ flex: 1, resize: "vertical" }}
              />
              <button type="button" className="jd-hub-primary-btn" disabled={factSaving || factDraft.trim().length < 2} onClick={() => void saveFact()}>
                {factSaving ? "Saving…" : "Save fact"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Per-business settings sheet ───────────────────────────────────── */}
      {settingsOpen && (
        <div className="jd-sheet-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setSettingsOpen(false); }}>
          <form
            className="jd-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Business settings"
            style={{ maxWidth: 520 }}
            onSubmit={(e) => { e.preventDefault(); void saveSettings(); }}
          >
            <div className="jd-sheet-head">
              <div>
                <p className="jd-hub-eyebrow" style={{ marginBottom: 2 }}>BUSINESS SETTINGS</p>
                <h2 className="jd-sheet-title">How JD works in {current?.name || "this business"}</h2>
              </div>
              <button type="button" className="jd-icon-circle" aria-label="Close settings" onClick={() => setSettingsOpen(false)}>
                <X size={18} />
              </button>
            </div>
            {settingsError && <p role="alert" style={{ fontSize: 12, color: "var(--jd-red, #8d2f26)", margin: 0 }}>{settingsError}</p>}

            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontSize: 11, fontWeight: 700, color: "var(--jd-muted)", marginBottom: 6 }}>Default execution mode</legend>
              <div className="jd-exec-modes" role="radiogroup" aria-label="Default execution mode">
                {["ask", "plan", "execute"].map((mode) => (
                  <button key={mode} type="button" className={settingsDraft.defaultMode === mode ? "is-active" : ""} aria-pressed={settingsDraft.defaultMode === mode}
                    onClick={() => setSettingsDraft((prev) => ({ ...prev, defaultMode: mode }))}>
                    {mode[0].toUpperCase() + mode.slice(1)}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontSize: 11, fontWeight: 700, color: "var(--jd-muted)", marginBottom: 6 }}>Response style</legend>
              <div className="jd-exec-modes" role="radiogroup" aria-label="Response style">
                {[["concise", "A · Concise"], ["balanced", "B · Balanced"], ["detailed", "C · Detailed"]].map(([value, label]) => (
                  <button key={value} type="button" className={settingsDraft.responseStyle === value ? "is-active" : ""} aria-pressed={settingsDraft.responseStyle === value}
                    onClick={() => setSettingsDraft((prev) => ({ ...prev, responseStyle: value }))}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontSize: 11, fontWeight: 700, color: "var(--jd-muted)", marginBottom: 6 }}>Approvals</legend>
              <div className="jd-exec-modes" role="radiogroup" aria-label="Approval behaviour">
                {[["standard", "Standard"], ["always_review", "Always review"]].map(([value, label]) => (
                  <button key={value} type="button" className={settingsDraft.approvalMode === value ? "is-active" : ""} aria-pressed={settingsDraft.approvalMode === value}
                    onClick={() => setSettingsDraft((prev) => ({ ...prev, approvalMode: value }))}>
                    {label}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 11, color: "var(--jd-muted)", margin: "6px 0 0", lineHeight: 1.5 }}>
                “Always review” routes this business's high-impact actions through the Review Centre even when they'd normally run routine.
              </p>
            </fieldset>

            <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={Boolean(settingsDraft.memoryEnabled)}
                onChange={(e) => setSettingsDraft((prev) => ({ ...prev, memoryEnabled: e.target.checked }))}
              />
              Remember this business — keep a running memory JD can reference and save facts to
            </label>

            <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 600 }}>
              Tone of voice (optional)
              <input className="jd-sheet-field" value={settingsDraft.tone} maxLength={120} placeholder="e.g. warm, direct, Nigerian market register" onChange={(e) => setSettingsDraft((prev) => ({ ...prev, tone: e.target.value }))} />
            </label>
            <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 600 }}>
              Brand voice & guardrails (optional)
              <textarea className="jd-sheet-field" rows={2} maxLength={600} placeholder="e.g. Always British spelling. Never mention pricing in public copy. Sign off as Kaine." value={settingsDraft.brandVoice} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, brandVoice: e.target.value }))} style={{ resize: "vertical" }} />
            </label>
            <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 600 }}>
              Preferred model (optional — empty uses the workspace default)
              <input className="jd-sheet-field" value={settingsDraft.model} maxLength={80} placeholder="e.g. gemini-2.5-pro" onChange={(e) => setSettingsDraft((prev) => ({ ...prev, model: e.target.value }))} />
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="jd-sheet-action-btn" onClick={() => setSettingsOpen(false)}>Cancel</button>
              <button type="submit" className="jd-hub-primary-btn" disabled={settingsSaving}>
                {settingsSaving ? "Saving…" : "Save settings"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

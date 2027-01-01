import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, ArrowUp, AtSign, Copy, GitBranch, Mic, MicOff, Paperclip, Pause, Play, RotateCcw, Square, X, FileDown } from "lucide-react";
import { useAction, useApp, useQuery } from "../../data/context";
import { newRequestId, UnavailableError } from "../../data/client";
import { Button, Confirm, IconButton, Notice, Status, UncertainBanner, humanise, when } from "../../ui/kit";
import { Select } from "../../ui/Select";
import { textPdf } from "../../utils/pdf";
import { cn } from "../../utils/cn";
import { Blocks, VisualWorkspace } from "./Blocks";
import { RichText } from "./RichText";
import { LaunchCards } from "./LaunchCards";
import { CodeEditorHint } from "./CodeStudio";
import { hideRawHtml, saveLatestWebsite } from "../../utils/website-preview";
import { splitRecommendations } from "./suggestions";
import { describeControlPrompt, isBuildButtonMessage, LAUNCH_CARD_TOOLS } from "./launch-cards";

const TERMINAL = ["completed", "partially_completed", "failed", "cancelled"];
const ACTIVE = ["queued", "planning", "running", "retry_wait"];
type Job = { status: string; activity?: string[]; streamedText?: string };
type Attachment = { key: string; name: string; state: "uploading" | "ready" | "failed"; id?: string; note?: string };
type Outgoing = { requestId: string; text: string; answerTo?: string; attachments: string[]; alongside?: boolean; executionMode?: "ask" | "plan" | "execute"; websiteEditor?: { title: string; html: string } };

// Mirror the server's streamed-text guard: an interactive response envelope is
// only shown after the worker has validated and committed the final message.
function visibleStreamText(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  return /^\s*(?:\{|`)/.test(text) ? "" : text;
}

function messageJobStatus(message: any): string | undefined {
  const json = message?.content_json;
  return json?.job_status ?? json?.status ?? json?.job?.status ?? json?.run?.status;
}

/** Activity line for Phase 7: shows current job progress with live timer. */
function ActivityLine({ label, details, seconds }: { label: string; details?: string; seconds: number }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="flex items-center gap-2 text-[14px] text-muted">
      <Activity size={14} className="text-muted" />
      <span className="font-medium">{label}</span>
      <span className="font-mono">{seconds}s</span>
      <button type="button" onClick={() => setExpanded(!expanded)} className="text-muted hover:text-ink" aria-label={expanded ? "Collapse details" : "Show details"}>
        {expanded ? "▲" : "▾"}
      </button>
      {expanded && details && (
        <pre className="mt-1 max-h-[240px] overflow-auto rounded-lg border border-line bg-sunken p-2 font-mono text-[11px]">{details}</pre>
      )}
    </div>
  );
}

function ChatJobCard({ jobId, job, active, onStop, onCheckAgain }: {
  jobId: string;
  job: Job;
  active: boolean;
  onStop: () => void;
  onCheckAgain: () => void;
}) {
  const failed = job.status === "failed";
  const unknown = job.status === "unknown";
  const activity = job.activity ?? [];
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);

  const isBuildTask = activity.some((line) =>
    /build|website|company|business|launch|store/i.test(line)
  );

  return (
    <div className="jd-job-row" data-job={jobId} role="status" aria-label={active ? "JD is thinking" : `JD: ${humanise(job.status)}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {active ? (
          <>
            <span className="inline-flex items-center gap-2">
              <span className="flex gap-1" aria-hidden="true">
                {[0, 1, 2].map((i) => <span key={i} className="jd-job-dot-pulse size-1.5 rounded-full bg-ink/70" style={{ animationDelay: `${i * 160}ms` }} />)}
              </span>
              Thinking
              {seconds >= 2 && <span className="text-xs font-normal">{seconds}s</span>}
            </span>
            <ActivityLine
              label={activity.length === 0
                ? (isBuildTask ? "We are currently working on your site. Please exercise patience." : "Reading your request and planning the answer…")
                : activity[activity.length - 1]}
              details={activity.length ? activity.join("\n") : undefined}
              seconds={seconds}
            />
            <Button size="sm" variant="danger" icon={Square} className="ml-auto" onClick={onStop}>Stop</Button>
          </>
        ) : <Status value={job.status} />}
        {unknown && <Button size="sm" className="ml-auto" onClick={onCheckAgain}>Check again</Button>}
      </div>
      {failed && (
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-bad/15 bg-surface/75 px-3 py-2.5 text-xs leading-relaxed text-muted">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
          <p>The run failed. Nothing is assumed to have happened; retry the prompt as a new request.</p>
        </div>
      )}
      {unknown && (
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-warn/20 bg-surface/75 px-3 py-2.5 text-xs leading-relaxed text-muted">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
          <p>We couldn’t confirm this run. Check again without resending your prompt.</p>
        </div>
      )}
    </div>
  );
}

export function ChatPanel({ conversationId, onConversation, onSettled, onMissingConversation, scope = "workspace", scopeId, suggestions, initialPrompt, initialWebsiteEditor, initialMode, onOpenCodeEditor, onOpenSiteProject, conversations, onSwitchConversation, onNewConversation }:
  { conversationId?: string; onConversation: (id: string) => void; onSettled?: () => void; onMissingConversation?: () => void; scope?: string; scopeId?: string; suggestions?: string[]; initialPrompt?: string; initialWebsiteEditor?: { title: string; html: string }; initialMode?: "ask" | "plan" | "execute"; onOpenCodeEditor?: () => void; onOpenSiteProject?: (id: string) => void; conversations?: Array<{ id: string; title: string }>; currentConversationId?: string | null; onSwitchConversation?: (id: string | null) => void; onNewConversation?: () => void }) {
  const { invoke, preview, go, role } = useApp();
  const act = useAction();
  const [messages, setMessages] = useState<any[]>([]);
  const [loadError, setLoadError] = useState<string>();
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [queue, setQueue] = useState<Outgoing[]>([]);
  const [paused, setPaused] = useState(false);
  const [draft, setDraft] = useState(initialPrompt ?? "");
  const [mode, setMode] = useState<"ask" | "plan" | "execute">(initialMode === "ask" || initialMode === "plan" ? initialMode : "execute");
  const [style, setStyle] = useState("balanced");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [stopping, setStopping] = useState<string>();
  const [listening, setListening] = useState(false);
  const [sendError, setSendError] = useState<string>();
  const [activitySeconds, setActivitySeconds] = useState(0);
  // Launch-card payloads recovered from job steps for messages saved before
  // toolOutput was persisted (keyed by job id).
  const [recovered, setRecovered] = useState<Record<string, any[]>>({});
  const end = useRef<HTMLDivElement>(null);
  const convo = useRef(conversationId);
  const recog = useRef<any>(null);
  const dispatching = useRef(false);
  const missingRef = useRef(onMissingConversation);
  missingRef.current = onMissingConversation;

  const load = useCallback(async (cid: string) => {
    try {
      const r = await invoke("history", { conversationId: cid });
      if (convo.current !== cid) return;
      const rows = r.messages ?? [];
      setMessages(rows);
      setLoadError(undefined);
      // Reopening or refreshing during a run must resume live status/streaming
      // for any active job already present in history.
      const discovered: Record<string, Job> = {};
      for (const m of rows) {
        if (m.role !== "assistant" || !m.content_json?.job_id) continue;
        const status = messageJobStatus(m);
        if (!status || !ACTIVE.includes(status)) continue;
        discovered[String(m.content_json.job_id)] = {
          status,
          streamedText: (m.content_json.streaming === true ? visibleStreamText(m.text ?? m.content) : "") || undefined,
        };
      }
      if (r.pendingJobId && !discovered[r.pendingJobId]) discovered[r.pendingJobId] = { status: "queued" };
      if (Object.keys(discovered).length) {
        setJobs((j) => {
          const next = { ...j };
          for (const [jobId, info] of Object.entries(discovered)) {
            const existing = next[jobId];
            next[jobId] = existing
              ? { ...info, ...existing, streamedText: existing.streamedText || info.streamedText }
              : info;
          }
          return next;
        });
      }
    } catch (e) {
      if (convo.current !== cid) return;
      // A stale or deleted conversation id (for example left in a bookmarked
      // URL) is not a transient failure: drop it and return to a fresh chat
      // instead of dead-ending on a Retry notice.
      if (e instanceof UnavailableError && /conversation not found/i.test(e.message)) {
        setMessages([]);
        setLoadError(undefined);
        missingRef.current?.();
        return;
      }
      setLoadError((e as Error).message);
    }
  }, [invoke]);

  useEffect(() => {
    const switched = convo.current !== conversationId;
    convo.current = conversationId;
    if (switched) { setMessages([]); setJobs({}); setQueue([]); setSendError(undefined); }
    if (conversationId) void load(conversationId);
  }, [conversationId, load]);

  // Poll persisted job status until each job reaches a terminal state.
  const active = Object.entries(jobs).filter(([, j]) => !TERMINAL.includes(j.status) && j.status !== "unknown").map(([k]) => k);
  const activeKey = active.join(",");
  useEffect(() => {
    if (!activeKey) return;
    let failures = 0, stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      for (const jobId of activeKey.split(",")) {
        try {
          const r = await invoke("jobStatus", { jobId });
          if (stopped) return;
          failures = 0;
          const terminal = TERMINAL.includes(r.status);
          const streamingMessage = r.assistantMessage?.content_json?.streaming === true;
          const partial = streamingMessage ? visibleStreamText(r.assistantMessage?.content) : "";
          if (terminal && convo.current) await load(convo.current);
          if (terminal) onSettled?.();
          if (stopped) return;
          setJobs((j) => ({
            ...j,
            [jobId]: {
              ...r,
              streamedText: terminal ? undefined : streamingMessage ? partial || undefined : j[jobId]?.streamedText,
            },
          }));
        } catch {
          if (++failures >= 4) { setJobs((j) => ({ ...j, [jobId]: { status: "unknown" } })); return; }
        }
      }
      if (!stopped) timer = setTimeout(poll, 650);
    };
    timer = setTimeout(poll, 300);
    return () => { stopped = true; clearTimeout(timer); };
  }, [activeKey, invoke, load, onSettled]);

  // Live activity timer: increments while any job is active, stops when idle.
  useEffect(() => {
    if (activeKey === "") return;
    const t = setInterval(() => setActivitySeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [activeKey]);

  // Map persisted automation steps into tool events so launch-card payloads
  // (toolOutput) can be recovered for messages saved before toolOutput was
  // persisted, or for messages reloaded after a job finished.
  const stepsToToolEvents = useCallback((steps: any[]): any[] => (steps || []).map((s: any) => {
    const status = s.status === "completed" ? "completed" : s.status === "failed" ? "failed" : s.status === "outcome_unknown" ? "outcome_unknown" : "started";
    const out: any = { name: s.tool_key, status };
    if (status === "completed" && LAUNCH_CARD_TOOLS.includes(String(s.tool_key)) && typeof s.output_json?.tool_output === "string") {
      out.toolOutput = String(s.output_json.tool_output).slice(0, 80000);
    }
    if (s.error_message) out.error = s.error_message;
    return out;
  }), [LAUNCH_CARD_TOOLS]);

  const mergeToolEvents = useCallback((existing: any[], recovered: any[]): any[] => {
    const merged = existing.map((e: any) => ({ ...e }));
    const byName = new Map(merged.map((e: any) => [e.name, e]));
    for (const r of recovered) {
      const cur = byName.get(r.name);
      if (!cur) {
        const entry = { ...r };
        merged.push(entry);
        byName.set(entry.name, entry);
        continue;
      }
      if (cur.status !== "completed" && r.status === "completed") cur.status = "completed";
      if (!cur.toolOutput && r.toolOutput) cur.toolOutput = r.toolOutput;
      if (r.error) cur.error = r.error;
    }
    return merged;
  }, []);

  // Recover missing launch-card payloads from finished jobs (best effort).
  useEffect(() => {
    const pending = messages.filter((m: any) => m.role === "assistant" && m.content_json?.job_id && !recovered[m.content_json.job_id]);
    for (const m of pending) {
      const jobId = m.content_json.job_id;
      void (async () => {
        try {
          const r = await invoke("jobStatus", { jobId });
          const events = stepsToToolEvents(r?.steps);
          if (events.length) setRecovered((prev) => ({ ...prev, [jobId]: events }));
        } catch { /* best effort: the reply may simply have no card payload */ }
      })();
    }
  }, [messages, invoke, stepsToToolEvents, recovered]);

  const dispatch = useCallback(async (o: Outgoing) => {
    dispatching.current = true;
    setSendError(undefined);
    const r = await act.run("submit", { request_id: o.requestId, conversationId: convo.current ?? null, text: o.text, mode: o.executionMode ?? mode, style, scope, scopeId: scopeId ?? null, answerTo: o.answerTo ?? null, attachments: o.attachments, ...(o.websiteEditor ? { websiteEditor: o.websiteEditor } : {}) });
    dispatching.current = false;
    if (!r) { setSendError(o.text); return; }
    setQueue((q) => q.filter((x) => x.requestId !== o.requestId));
    const isNew = !convo.current;
    convo.current = r.conversationId;
    if (r.jobId) setJobs((j) => ({ ...j, [r.jobId]: { status: "queued" } }));
    await load(r.conversationId);
    if (isNew) onConversation(r.conversationId);
  }, [act, mode, style, scope, scopeId, load, onConversation]);

  const enqueue = (text: string, extra: Partial<Outgoing> = {}) =>
    setQueue((q) => [...q, { requestId: newRequestId(), text, attachments: [], ...extra }]);

  // Queue: one at a time unless sent alongside. A failed item stays at the head, never auto-replayed.
  useEffect(() => {
    const next = queue[0];
    if (next && !paused && !sendError && !act.uncertain && !act.busy && !dispatching.current && (!active.length || next.alongside)) void dispatch(next);
  }, [queue, paused, sendError, act.uncertain, act.busy, active.length, dispatch]);

  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages.length, activeKey, queue.length]);

  // A prompt sent from the code editor goes to JD straight away.
  const editorSent = useRef(false);
  useEffect(() => {
    if (editorSent.current || !initialPrompt || !initialWebsiteEditor) return;
    editorSent.current = true;
    enqueue(initialPrompt, { executionMode: "execute", websiteEditor: initialWebsiteEditor });
    setDraft("");
  }, [initialPrompt, initialWebsiteEditor]);
  const liveTextLength = Object.values(jobs).reduce((total, job) => total + (job.streamedText?.length ?? 0), 0);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [liveTextLength]);


  const send = (alongside = false) => {
    const text = draft.trim();
    if (!text || files.some((f) => f.state === "uploading")) return;
    enqueue(text, { attachments: files.filter((f) => f.state === "ready").map((f) => f.id!), alongside });
    setDraft(""); setFiles([]);
  };

  const answered = useMemo(() => new Set<string>([...messages.map((m) => m.answerTo), ...queue.map((q) => q.answerTo)].filter(Boolean)), [messages, queue]);
  const onAnswer = (blockId: string, text: string) => { if (!answered.has(blockId)) enqueue(text, { answerTo: blockId, requestId: `answer-${blockId}` }); };

  // Build taps always run in Execute mode so launch_business can create the business.
  const onBuild = useCallback((text: string) => {
    enqueue(text, { executionMode: "execute" });
  }, [enqueue]);

  const addFiles = async (selected: FileList | null) => {
    for (const file of Array.from(selected ?? []).slice(0, 8)) {
      const key = newRequestId();
      const set = (p: Partial<Attachment>) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f)));
      setFiles((fs) => [...fs, { key, name: file.name, state: "uploading" }]);
      if (file.size > 20 * 1024 * 1024) { set({ state: "failed", note: "Larger than 20 MB" }); continue; }
      if (!/\.(pdf|png|jpe?g|webp|txt|md|csv|json|docx|xlsx)$/i.test(file.name)) { set({ state: "failed", note: "Unsupported type" }); continue; }
      try {
        const p = await invoke("attachPrepare", { filename: file.name, size: file.size, mime: file.type });
        if (p.uploadUrl) {
          const res = await fetch(p.uploadUrl, { method: "PUT", body: file, headers: { "content-type": file.type || "application/octet-stream" } });
          if (!res.ok) throw new Error(`Upload failed (${res.status})`);
        } else if (!preview) throw new Error("No upload URL returned");
        await invoke("attachConfirm", { attachmentId: p.attachmentId });
        set({ state: "ready", id: p.attachmentId, note: preview ? "Name only in preview" : undefined });
      } catch (e) { set({ state: "failed", note: (e as Error).message }); }
    }
  };

  const Speech = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  const dictate = () => {
    if (listening) return recog.current?.stop();
    const r = new Speech();
    r.lang = "en-NG"; r.interimResults = false;
    r.onresult = (e: any) => setDraft((d) => `${d} ${Array.from(e.results).map((x: any) => x[0].transcript).join(" ")}`.trim());
    r.onend = () => setListening(false);
    recog.current = r; r.start(); setListening(true);
  };
  useEffect(() => () => recog.current?.stop(), []);

  const mention = draft.match(/@([\w-]*)$/);
  const tools = useQuery("connectors");
  const toolHits = mention ? (tools.data?.items ?? []).filter((c: any) => c.status === "connected" && c.name.toLowerCase().startsWith(mention[1].toLowerCase())) : [];

  const report = (m: any) => textPdf("jd-report.pdf", "JD report", `${preview ? "DESIGN PREVIEW - SAMPLE CONTENT\n\n" : ""}${m.text ?? ""}`);
  const streamingMessageJobIds = useMemo(() => new Set(messages
    .filter((m: any) => m.role === "assistant" && m.content_json?.streaming === true && m.content_json?.job_id
      && !TERMINAL.includes(messageJobStatus(m) ?? ""))
    .map((m: any) => String(m.content_json.job_id))), [messages]);
  const pendingJobs = Object.entries(jobs).filter(([jobId, j]) =>
    j.status !== "completed" && !(ACTIVE.includes(j.status) && streamingMessageJobIds.has(jobId)));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
          {loadError && <Notice tone="bad" title="Conversation could not be loaded" action={<Button size="sm" onClick={() => convo.current && load(convo.current)}>Retry</Button>}>{loadError}</Notice>}
          {!messages.length && !loadError && !queue.length && (
            <div className="rise pt-[8vh] text-center">
              <h2 className="font-display text-5xl sm:text-6xl">What should be <em className="text-accent">true</em> next?</h2>
              <p className="mx-auto mt-3 max-w-md text-sm text-muted">Describe the outcome. JD checks your records, plans, and asks before anything consequential.</p>
              <div className="mx-auto mt-6 flex max-w-xl flex-wrap justify-center gap-2">
                {(suggestions ?? ["Give me business ideas I can start", "Draft a launch plan", "Hire research on my market", "Send an email to the waitlist"]).map((s) => <Button key={s} className="suggestion-pill" onClick={() => enqueue(s)}>{s}</Button>)}
              </div>
              {onOpenCodeEditor && <CodeEditorHint onOpen={onOpenCodeEditor} />}
            </div>
          )}
          {messages.map((m, i) => {
            if (m.role === "user") return (
              <div key={m.id} className="group flex flex-col items-end">
                {isBuildButtonMessage(m.text) ? (
                  <div className="max-w-[80%] rounded-[16px] rounded-br-md bg-sunken px-3 py-4 text-[14px] text-ink">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted mb-2">
                      <ArrowRight size={12} aria-hidden /> Build: {describeControlPrompt(m.text)?.name ?? "this business"}
                    </div>
                  </div>
                ) : (
                  <div className="max-w-[80%] whitespace-pre-wrap break-words rounded-[16px] bg-sunken px-3 py-4 text-[14px] text-ink">{m.text}</div>
                )}
                <div className="flex items-center opacity-70 transition focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                  <span className="mr-1 text-[11px] text-muted">{when(m.createdAt)}</span>
                  <IconButton icon={Copy} size={13} label="Copy prompt" onClick={() => navigator.clipboard?.writeText(m.text)} />
                  <IconButton icon={RotateCcw} size={13} label="Retry as a new request" onClick={() => enqueue(m.text)} />
                </div>
              </div>
            );
            const jobId = m.content_json?.job_id ? String(m.content_json.job_id) : undefined;
            const liveJob = jobId ? jobs[jobId] : undefined;
            const liveActive = Boolean(liveJob && ACTIVE.includes(liveJob.status));
            const messageStatus = messageJobStatus(m);
            // The history envelope may include an empty synthetic row for an
            // active job; the live job card below carries its status/Stop UI.
            if (jobId && !m.text && !(m.content_json?.blocks?.length) && (m.content_json?.streaming === true || ACTIVE.includes(messageStatus ?? ""))) return null;
            const streaming = m.content_json?.streaming === true && !TERMINAL.includes(messageStatus ?? "");
            const partial = streaming ? visibleStreamText(liveJob ? liveJob.streamedText : m.text) : "";
            const status = liveActive ? liveJob!.status : (messageStatus && (liveActive || streaming) ? messageStatus : m.status);
            return (
              <article key={m.id} className="rise space-y-3">
                <header className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="grid size-6 place-items-center rounded-md bg-ink font-display italic text-bg">J</span>
                  <strong>JD</strong>
                  {status && <Status value={status} />}
                  {streaming && liveActive && jobId && (
                    <Button size="sm" variant="danger" icon={Square} className="ml-auto" onClick={() => setStopping(jobId)}>Stop</Button>
                  )}
                </header>
                {streaming ? (
                  <>
                    {partial && <div className="whitespace-pre-wrap break-words text-[16px] leading-[1.55] max-w-[70ch]">{hideRawHtml(partial)}</div>}
                    {liveJob && liveJob.activity && liveJob.activity.length > 0 ? (
                      <ActivityLine
                        label={liveJob.activity[liveJob.activity.length - 1]}
                        details={liveJob.activity.join("\n")}
                        seconds={activitySeconds}
                      />
                    ) : (
                      <p className="text-xs text-muted">JD is still writing…</p>
                    )}
                  </>
                ) : (
                  <>
                    {m.text && (() => {
                      const rec = splitRecommendations(m.text, m.content_json?.nextSteps);
                      return (
                        <>
                          {rec.body && <RichText text={rec.body} />}
                          {rec.steps.length > 0 && (
                            <div className="pt-0.5">
                              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">Suggested next steps</p>
                              <div className="flex flex-wrap gap-2">
                                {rec.steps.map((step) => (
                                  <button key={step} type="button" onClick={() => enqueue(step, { executionMode: "execute" })}
                                    className="rounded-full border border-line bg-surface px-3 py-1.5 text-left text-sm text-ink transition hover:border-ink hover:bg-sunken">
                                    {step}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    <Blocks blocks={m.content_json?.blocks} onAnswer={onAnswer} answered={answered} busy={active.length > 0} />
                    <VisualWorkspace data={m.content_json?.visual_workspace ?? m.content_json?.ui} />
                    {(() => {
                      const savedEvents = m.content_json?.toolEvents || [];
                      const mergedEvents = jobId && recovered[jobId] ? mergeToolEvents(savedEvents, recovered[jobId]) : savedEvents;
                      return mergedEvents.length ? <LaunchCards events={mergedEvents} role={role} onBuild={onBuild} onEditWebsite={(title, instruction, html) => enqueue(`Update the website code: ${instruction}`, { executionMode: "execute", websiteEditor: { title, html } })}
                      onWebsiteResult={(title, html) => saveLatestWebsite({ title, html })} onOpenSiteProject={onOpenSiteProject} onOpenBusiness={(businessId) => void go("businesses", { id: businessId })} conversations={conversations} currentConversationId={conversationId} onSwitchConversation={onSwitchConversation} onNewConversation={onNewConversation} /> : null;
                    })()}
                    <div className="flex gap-1">
                      <IconButton icon={Copy} size={13} label="Copy reply" onClick={() => navigator.clipboard?.writeText(m.text ?? "")} />
                      <IconButton icon={FileDown} size={13} label="Download as PDF" onClick={() => report(m)} />
                      <IconButton icon={GitBranch} size={13} label="Branch from here" disabled={act.busy} onClick={async () => { const r = await act.run("branch", { conversationId: convo.current, messageId: m.id ?? messages[i].id }, "Branched into a new conversation"); if (r?.conversationId) onConversation(r.conversationId); }} />
                    </div>
                  </>
                )}
              </article>
            );
          })}
          {pendingJobs.length > 0 && (
            <div className="space-y-3">
              {pendingJobs.map(([jobId, j]) => {
                const isActive = active.includes(jobId);
                const partial = isActive ? visibleStreamText(j.streamedText) : "";
                if (partial) return (
                  <article key={`live-${jobId}`} className="rise space-y-3">
                    <header className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="grid size-6 place-items-center rounded-md bg-ink font-display italic text-bg">J</span>
                      <strong>JD</strong>
                      <Status value={j.status} />
                      <Button size="sm" variant="danger" icon={Square} className="ml-auto" onClick={() => setStopping(jobId)}>Stop</Button>
                    </header>
                    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{hideRawHtml(partial)}</div>
                    <p className="text-xs text-muted">
                      {j.activity?.some((line: string) => /build|website|company|business|launch|store/i.test(line))
                        ? "We are currently working on your site. Please exercise patience."
                        : "JD is still writing…"}
                    </p>
                  </article>
                );
                return (
                  <ChatJobCard
                    key={jobId}
                    jobId={jobId}
                    job={j}
                    active={isActive}
                    onStop={() => setStopping(jobId)}
                    onCheckAgain={() => setJobs((x) => ({ ...x, [jobId]: { status: "queued" } }))}
                  />
                );
              })}
            </div>
          )}
          {queue.map((o) => (
            <div key={o.requestId} className="ml-auto flex max-w-[85%] items-start gap-2 rounded-2xl border border-dashed border-line px-3 py-2 text-sm">
              <div className="min-w-0"><p className="truncate">{o.text}</p><p className="text-[11px] text-muted">{sendError === o.text ? "Not confirmed" : act.busy ? "Sending…" : "Waiting in queue"}</p></div>
              <IconButton icon={X} size={13} label="Remove from queue" disabled={act.busy} onClick={() => { setQueue((q) => q.filter((x) => x !== o)); setSendError(undefined); }} />
            </div>
          ))}
          {sendError && !act.uncertain && <Notice tone="bad" title="Message not sent" action={<Button size="sm" onClick={() => setSendError(undefined)}>Retry same request</Button>}>{act.error}</Notice>}
          <UncertainBanner show={act.uncertain} onReadBack={async () => { if (convo.current) await load(convo.current); act.clearUncertain(); setSendError(queue[0]?.text); }} />
          <div ref={end} />
        </div>
      </div>

      <div className="relative mx-auto w-full max-w-3xl px-3 pb-3">
        {toolHits.length > 0 && (
          <ul className="absolute bottom-full left-4 z-10 mb-1 w-60 rounded-xl border border-line bg-surface p-1 shadow-xl">
            {toolHits.map((c: any) => <li key={c.id}><button className="w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-sunken" onClick={() => setDraft(draft.replace(/@[\w-]*$/, `@${c.name} `))}>{c.name} <span className="text-xs text-muted">{humanise(c.grant)}</span></button></li>)}
          </ul>
        )}
        <div className="rounded-[20px] border border-line bg-surface p-3 shadow-lg focus-within:border-ink">
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-1 px-2 pt-1">
              {files.map((f) => <li key={f.key} className={cn("flex items-center gap-1 rounded-full py-0.5 pl-3 text-xs", f.state === "failed" ? "bg-bad-soft text-bad" : "bg-sunken")}>{f.name} · {f.note ?? f.state}<IconButton icon={X} size={12} className="size-6" label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.key !== f.key))} /></li>)}
            </ul>
          )}
          <textarea aria-label="Message JD" value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            placeholder="Describe the outcome you want… (@ for connected tools)" className="w-full resize-none bg-transparent px-3 py-1.5 text-[14px] outline-none prompt-box"
            style={{ minHeight: "28px", maxHeight: "160px", overflowY: "auto" }}
          />
          <div className="flex flex-wrap items-center gap-1">
            <label className="grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:bg-sunken focus-within:outline-2" title="Attach files">
              <Paperclip size={16} /><span className="sr-only">Attach files</span>
              <input type="file" multiple className="sr-only" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
            </label>
            <IconButton icon={AtSign} label="Mention a tool" onClick={() => setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}@`)} />
            {Speech && <IconButton icon={listening ? MicOff : Mic} label={listening ? "Stop dictation" : "Dictate"} className={listening ? "bg-bad-soft text-bad" : ""} onClick={dictate} />}
            <div role="radiogroup" aria-label="Execution mode" className="ml-1 flex rounded-full bg-sunken p-0.5 text-xs">
              {["ask", "plan", "execute"].map((m) => <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m as "ask" | "plan" | "execute")} className={cn("rounded-full px-2.5 py-1 capitalize", mode === m ? "bg-surface font-semibold shadow-sm" : "text-muted")}>{m}</button>)}
            </div>
            <Select aria-label="Response style" title="Response style" value={style} onChange={setStyle} variant="plain" triggerClassName="h-8 gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-medium text-muted transition hover:border-ink/20 hover:bg-sunken hover:text-ink" options={[{ value: "concise", label: "Concise" }, { value: "balanced", label: "Balanced" }, { value: "detailed", label: "Detailed" }]} />
            <div className="ml-auto flex items-center gap-1">
              <IconButton icon={paused ? Play : Pause} label={paused ? "Resume queue" : "Pause queue"} className={paused ? "bg-warn-soft text-warn" : ""} onClick={() => setPaused(!paused)} />
              {active.length > 0 && draft.trim() && <Button size="sm" onClick={() => send(true)}>Send alongside</Button>}
              <button aria-label={active.length || paused ? "Add to queue" : "Send"} disabled={!draft.trim()} onClick={() => send()} className="grid size-9 place-items-center rounded-full bg-ink text-bg disabled:opacity-35"><ArrowUp size={17} /></button>
            </div>
          </div>
        </div>
        <p className="mt-1 text-center text-[11px] text-muted">{paused ? "Queue paused — new requests wait." : mode === "execute" ? "Execute mode still stops for approval on consequential actions." : "A reply is not proof of an outcome."}</p>
      </div>

      {stopping && (
        <Confirm title="Stop this run?" danger confirmLabel="Request cancellation" busy={act.busy} onClose={() => setStopping(undefined)}
          body="Queued or waiting work will be cancelled. Steps already performed are not undone."
          onConfirm={async () => { const r = await act.run("jobCancel", { jobId: stopping }); if (r) setJobs((j) => ({ ...j, [stopping]: { status: r.status === "cancelled" ? "cancelled" : "requested" } })); setStopping(undefined); }} />
      )}
    </div>
  );
}

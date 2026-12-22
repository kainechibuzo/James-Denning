import {newRequestId} from "./conversation-state.mjs";
import {extractAgentDeliverables,describeControlPrompt,resolveSpecialistOffer,specialistRetryOffer,specialistQuoteTask,friendlyQuoteError,SPECIALIST_TASK_MIN,SPECIALIST_WORK_SECONDS_MAX,toolEventsFromSteps,needsSpecialistReport,specialistLiveLine,specialistSpendText} from "./agent-recommendations.mjs";
import { SpecialistReport } from "./SpecialistReport.jsx";
import {friendlyRunFailure} from "./run-history.mjs";
import { SpecialistSelectorCard } from "./SpecialistSelectorCard.jsx";
import { StructuredResponse } from "./StructuredResponse.jsx";
import { validateResponse, contextualWorkspace, streamText, answerText, decodeResponse } from "../../supabase/functions/_shared/jd-response.mjs";
import {renderMessageContent, friendlyActivityLabel} from "./chat-renderers.jsx";
import {ComposerTools} from "./ComposerTools.jsx";
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, Pause, Play, History, Menu, PanelLeftClose, Copy, RotateCcw, GitBranch, Square, ChevronDown, ChevronUp, Mic, Paperclip, X as XIcon, FileText, FileImage, FileSpreadsheet, FileArchive, File, Briefcase, Check, Plus } from "lucide-react";
import { EXECUTION_MODES } from "../shell/shell-state.mjs";
import { validateAttachmentFile, attachmentKind, formatBytes, buildAttachmentIds, attachmentsBlocking, isBackendUnavailableError, MAX_ATTACHMENTS, ATTACHMENTS_BACKEND_NOTE } from "./chat-attachments.mjs";
import { ModeSheet } from "../shell/ModeSheet.jsx";
import "../styles/reference-design.css";
import "./chat-home.css";
import { supabase } from "../supabaseClient.js";
import { invokeWithRetry } from "../lib/edge-invoke.mjs";
import { JDVisualWorkspace } from "./JDVisualWorkspace.jsx";
import {savedTaskKey} from "./operational-task-records.mjs";
import {useOperationalTaskRecords} from "./use-operational-task-records.jsx";
import { GLASS, MOTION, RADIUS, glass } from "../config/theme.js";

const lazyChatModule = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const ConnectorDirectory = lazyChatModule(() => import("../connectors/ConnectorDirectory.jsx"), "ConnectorDirectory");
const ConversationHistory = lazyChatModule(() => import("./ConversationHistory.jsx"), "ConversationHistory");
const ReviewCentre = lazyChatModule(() => import("./ReviewCentre.jsx"), "ReviewCentre");
const AgentUsage = lazyChatModule(() => import("./AgentUsage.jsx"), "AgentUsage");
const RunMonitor = lazyChatModule(() => import("./RunMonitor.jsx"), "RunMonitor");
const WorkforceControlCentre = lazyChatModule(() => import("./WorkforceControlCentre.jsx"), "WorkforceControlCentre");
const JDDepartments = lazyChatModule(() => import("./JDDepartments.jsx"), "JDDepartments");
const LaunchCards = lazyChatModule(() => import("./LaunchCards.jsx"), "LaunchCards");
// Replies from these tools carry cards (ideas, a business set up, a JD Cloud
// plan quote): equal to LAUNCH_CARD_TOOLS in jd-launch-control.mjs.
const LAUNCH_CARD_TOOLS = ["suggest_business_ideas", "launch_business", "quote_jd_cloud_plan"];
const hasLaunchCards = (item) => (item?.toolEvents || []).some((event) => LAUNCH_CARD_TOOLS.includes(event?.name) && event?.status === "completed");
// A reopened chat keeps only each step's name and status, so its cards are
// fetched back from the run, as specialist reports are.
const needsLaunchCards = (item) => item?.role === "assistant" && Boolean(item.jobId)
  && (item.toolEvents || []).some((event) => LAUNCH_CARD_TOOLS.includes(event?.name) && event?.status === "completed" && !event?.toolOutput);
const builtLaunch = (item) => (item?.toolEvents || []).some((event) => (event?.name === "suggest_business_ideas" || event?.name === "launch_business") && event?.status === "completed");


export function ChatHome({navigationRequest, user, organizationName = "Your organisation", organizationId = user?.school_id, project = null, recentProjects = [], initialExecutionMode = "execute", initialDraft = "", initialConversationId = null, businessId = null, businesses = null, businessBlueprints = null, onAdoptBlueprint = null, onBusinessChange = null, onManageBusinesses = null, initialResponseStyle = null, onOpenPreview = null, onOpenProject = null, onCreateProject = null, onReturnHome = null, onSubviewChange = null, compactWelcome = false, onConversationsChange = null, onOpenBusiness = null, onOpenSpecialists = null, onBusinessesChanged = null}) {
  const [draft, setDraft] = useState(initialDraft || "");
  const [responseStyle, setResponseStyle] = useState(["concise","balanced","detailed"].includes(initialResponseStyle) ? initialResponseStyle : "balanced");
  const [executionMode, setExecutionMode] = useState(["ask","plan","execute"].includes(initialExecutionMode) ? initialExecutionMode : "execute");
  const [showModeSheet, setShowModeSheet] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [showUsage, setShowUsage] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const [showWorkforce, setShowWorkforce] = useState(false);
  const [showDepartments, setShowDepartments] = useState(false);
  const [showConnectors,setShowConnectors] = useState(false);
  const [selectedConnectorId, setSelectedConnectorId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [agentProposals,setAgentProposals]=useState({});
  const [conversations, setConversations] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError,setHistoryError] = useState("");
  const [openingId,setOpeningId] = useState(null);
  const [historyCursor,setHistoryCursor]=useState(null);
  const [earlierLoading,setEarlierLoading]=useState(false);
  const historySequence = useRef(0), conversationSequence = useRef(0), historyAlive = useRef(false);
  const [conversationId, setConversationId] = useState(null);
  const [activeSends, setActiveSends] = useState(0);
  const [queuePaused, setQueuePaused] = useState(false);
  const conversationIdRef = useRef(null);
  const conversationCreationRef = useRef(null);
  const [businessPickerOpen, setBusinessPickerOpen] = useState(false);
  // Planned businesses (Operations blueprints without a business profile yet).
  // Choosing one sets its profile up and scopes the chat to it in one tap.
  const [adoptingBlueprintId, setAdoptingBlueprintId] = useState(null);
  const plannedBusinesses = onAdoptBlueprint && Array.isArray(businessBlueprints) ? businessBlueprints.filter((bp) => bp && bp.id && bp.title) : [];
  const activeBusiness = Array.isArray(businesses) ? businesses.find((b) => b && b.id === businessId) || null : null;
  const businessPickerRef = useRef(null);
  const scrollRef = useRef(null);
  const composeWrapRef = useRef(null);
  const stickToBottomRef = useRef(true);
  const sending = activeSends > 0;
  const submissions=useRef(new Set());
  const agentProposalRequests=useRef(new Map());
  const resumeKey=JSON.stringify([organizationId,user?._authUserId||user?.id,project?.id||(businessId?"business:"+businessId:"root")]);
  const pendingKey=(message,id)=>"jd:request:"+resumeKey+":"+(id||"new")+":"+message;
  const rememberConversation=id=>{try{if(id)sessionStorage.setItem("jd:active:"+resumeKey,id);else sessionStorage.removeItem("jd:active:"+resumeKey);}catch{}};
  const [error, setError] = useState("");
  const g = glass();
  const taskKey = savedTaskKey(messages);
  const taskScope = JSON.stringify([organizationId,user?._authUserId||user?.id,user?.role,conversationId]);
  const taskRecords = useOperationalTaskRecords({client:supabase,role:user?.role,scopeKey:taskScope,taskKey});
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  }, []);
  const firstName = (user?.name || "").trim().split(/\s+/)[0];
  const styleOptions = [{value:"concise",label:"A · Concise"},{value:"balanced",label:"B · Balanced"},{value:"detailed",label:"C · Detailed"}];
  const styleIndex = styleOptions.findIndex((option) => option.value === responseStyle);
  const styleRefs = useRef({});
  const [focusedStyleIndex, setFocusedStyleIndex] = useState(() => styleIndex);
  const mode = EXECUTION_MODES.find((m) => m.id === executionMode);
  const jdBorder = "1px solid var(--jd-border)";
  const jdPill = "var(--jd-radius-pill)";
  const jdSurface = "var(--jd-surface)";
  const jdSurfaceHover = "var(--jd-surface-hover)";
  const jdTextPrimary = "var(--jd-text-primary)";
  const jdTextSecondary = "var(--jd-text-secondary)";
  const jdTextTertiary = "var(--jd-text-tertiary)";
  const jdAccent = "var(--jd-accent)";
  const jdShadowSm = "var(--jd-shadow-sm)";
  const iconButton = {border:jdBorder,borderRadius:jdPill,width:44,height:44,display:"grid",placeItems:"center",cursor:"pointer"};
  const segmentButton = {flex:1,border:"none",borderRadius:jdPill,padding:"8px 14px",fontSize:"var(--jd-text-sm)",fontWeight:600,textAlign:"center",cursor:"pointer",transition:"background 150ms ease-out, color 150ms ease-out, box-shadow 150ms ease-out"};
  const composeCard = {background:jdSurface,border:jdBorder,borderRadius:jdPill,transition:`all ${MOTION.fast} ${MOTION.easeOut}`};
  const welcomeQuestion = project ? project.name : activeBusiness ? `What should we work on for ${activeBusiness.name}?` : "What should we work on today?";
  const activeJobCount = messages.filter((item) => item.role === "assistant" && !item.pollUnavailable && item.jobId && ["queued", "running", "retry_wait", "planning"].includes(item.jobStatus || item.run?.status)).length;
  const backgroundWorking = activeJobCount > 0;
  const isWorking = sending || backgroundWorking;
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const speechRecognitionSupported = typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const stopDictation = useCallback(() => {
    try { recognitionRef.current?.stop(); } catch { /* already stopped */ }
    recognitionRef.current = null;
    setListening(false);
  }, []);
  const toggleDictation = useCallback(() => {
    if (!speechRecognitionSupported || isWorking) return;
    if (listening) { stopDictation(); return; }
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Ctor();
    recognition.lang = (typeof navigator !== "undefined" && navigator.language) || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result?.[0]?.transcript || "").join(" ").replace(/\s+/g, " ").trim();
      if (transcript) setDraft((current) => (current.trim() ? current.replace(/\s+$/, "") + " " : "") + transcript);
    };
    recognition.onerror = (event) => {
      const reason = event?.error || "unknown";
      setError(reason === "not-allowed" || reason === "service-not-allowed"
        ? "Microphone access was blocked. Allow microphone permission in this browser to dictate."
        : `Voice dictation ended (${String(reason).replaceAll("_", " ")}).`);
      stopDictation();
    };
    recognition.onend = () => { recognitionRef.current = null; setListening(false); };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError("Voice dictation could not start in this browser.");
    }
  }, [speechRecognitionSupported, isWorking, listening, stopDictation]);
  useEffect(() => () => { try { recognitionRef.current?.stop(); } catch { /* unmount cleanup */ } }, []);
  const [attachments, setAttachments] = useState([]);
  const attachmentInputRef = useRef(null);

  const removeAttachment = useCallback((id) => setAttachments((list) => list.filter((item) => item.id !== id)), []);
  const markAttachment = useCallback((id, patch) => setAttachments((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item))), []);

  const uploadAttachment = useCallback(async (file) => {
    const localId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : newRequestId();
    const validation = validateAttachmentFile({ name: file.name, size: file.size, type: file.type });
    if (!validation.ok) {
      setAttachments((list) => [...list, { id: localId, name: file.name, size: file.size, mimeType: file.type || "", kind: "file", status: "error", error: validation.reason }]);
      return;
    }
    setAttachments((list) => [...list, { id: localId, name: file.name, size: file.size, mimeType: file.type || "", kind: validation.kind, status: "uploading" }]);
    try {
      const prepare = await supabase.functions.invoke("jd-automation", { body: { action: "chat.attachment.prepare", fileName: file.name, mimeType: file.type || "application/octet-stream", byteSize: file.size } });
      const ready = prepare?.data;
      if (prepare?.error || ready?.error || !ready?.bucket || !ready?.path || !ready?.token) {
        const reason = ready?.error || prepare?.error?.message || "";
        const unavailable = isBackendUnavailableError(prepare?.error) || isBackendUnavailableError(reason) || isBackendUnavailableError(prepare?.data);
        markAttachment(localId, { status: "error", error: unavailable ? ATTACHMENTS_BACKEND_NOTE : (reason || "The attachment couldn't be prepared for upload.") });
        return;
      }
      const { error: uploadError } = await supabase.storage.from(ready.bucket).uploadToSignedUrl(ready.path, ready.token, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (uploadError) { markAttachment(localId, { status: "error", error: "Upload failed. Check your connection and retry." }); return; }
      const confirmed = await supabase.functions.invoke("jd-automation", { body: { action: "chat.attachment.confirm", path: ready.path, fileName: file.name, mimeType: file.type || "application/octet-stream", byteSize: file.size } });
      const cdata = confirmed?.data;
      const attachmentId = cdata?.attachment?.id || cdata?.attachmentId;
      if (confirmed?.error || cdata?.error || !attachmentId) {
        const unavailable = isBackendUnavailableError(confirmed?.error) || isBackendUnavailableError(cdata?.error);
        markAttachment(localId, { status: "error", error: unavailable ? ATTACHMENTS_BACKEND_NOTE : (cdata?.error || "The attachment couldn't be confirmed.") });
        return;
      }
      markAttachment(localId, { status: "ready", attachmentId });
    } catch (err) {
      markAttachment(localId, { status: "error", error: isBackendUnavailableError(err) ? ATTACHMENTS_BACKEND_NOTE : "The attachment couldn't be uploaded. Please retry." });
    }
  }, [markAttachment]);

  const handleFilesSelected = useCallback((event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    const room = Math.max(0, MAX_ATTACHMENTS - attachments.length);
    for (const file of files.slice(0, room)) void uploadAttachment(file);
  }, [uploadAttachment, attachments.length]);

  const attachmentIcons = { image: FileImage, pdf: FileText, sheet: FileSpreadsheet, doc: FileText, text: FileText, archive: FileArchive, file: File };
  const visibleRequestCount = activeSends + activeJobCount;
  const waitingForAnswer=item=>!item.streaming&&validateResponse(item.response)?.blocks.some(b=>["choice","form"].includes(b.type)&&!messages.some(m=>m.role==="user"&&m.interaction?.messageId===item.id&&m.interaction?.blockId===b.id));
  const currentConversationIndex = conversationId ? conversations.findIndex((item) => item.id === conversationId) : -1;
  const canGoNewerConversation = currentConversationIndex > 0;
  const canGoOlderConversation = currentConversationIndex >= 0 && currentConversationIndex < conversations.length - 1;
  const stepConversation = (delta) => {
    const target = conversations[currentConversationIndex + delta];
    if (target) void loadConversation(target.id);
  };

  // The chat list, for the history drawer and for a page that lists the same
  // chats beside this one (a business). It never waits for good: a stalled
  // read is retried once, then reported.
  const conversationsListener = useRef(onConversationsChange);
  conversationsListener.current = onConversationsChange;
  const readConversations = () => invokeWithRetry(supabase,"jd-automation",{action:"history.list",...(project?.id?{projectId:project.id}:{}),...(businessId?{businessId}:{})});
  const showConversations = (list) => { const chats=list.filter(chat=>chat&&typeof chat.id==="string"); setConversations(chats); conversationsListener.current?.(chats); };
  const loadHistory = useCallback(async () => {
    const version=++historySequence.current;
    setHistoryLoading(true);setHistoryError("");
    try {
      const {data,error}=await readConversations();
      if(error||data?.error||!Array.isArray(data?.conversations))throw Error("history unavailable");
      if(historyAlive.current&&historySequence.current===version)showConversations(data.conversations);
    } catch {
      if(historyAlive.current&&historySequence.current===version){setConversations([]);setHistoryError("Conversation history could not be loaded. Please refresh to try again.");}
    } finally {if(historyAlive.current&&historySequence.current===version)setHistoryLoading(false);}
  },[project?.id, businessId]);
  useEffect(()=>{historyAlive.current=true;void loadHistory();return()=>{historyAlive.current=false;historySequence.current++;conversationSequence.current++;};},[loadHistory]);

  // Sticky-to-bottom scroll: while the reader sits at the tail the view follows
  // runs and streaming; once they scroll up to read, the scroll is theirs again.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const onScroll = () => { stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96; };
    el.addEventListener("scroll", onScroll, { passive: true });
    stickToBottomRef.current = true;
    el.scrollTop = el.scrollHeight;
    return () => el.removeEventListener("scroll", onScroll);
  }, [showConnectors, historyOpen]);
  useEffect(() => {
    const el = scrollRef.current;
    // An embedded empty welcome reads from its question down; a thread
    // follows its newest message.
    if (el && stickToBottomRef.current) el.scrollTop = compactWelcome && messages.length === 0 ? 0 : el.scrollHeight;
  }, [messages, sending, taskRecords, compactWelcome]);

  useEffect(() => {
    if (!businessPickerOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setBusinessPickerOpen(false); };
    const onPointer = (e) => { if (!businessPickerRef.current?.contains(e.target)) setBusinessPickerOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onPointer, true); };
  }, [businessPickerOpen]);

  useEffect(() => {
    const element = styleRefs.current[responseStyle];
    if (element) element.focus();
  }, [responseStyle]);

  const onStyleSegmentKeyDown = (event, index) => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = (index + 1) % styleOptions.length;
      setFocusedStyleIndex(next);
      styleRefs.current[styleOptions[next].value]?.focus();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      const previous = (index - 1 + styleOptions.length) % styleOptions.length;
      setFocusedStyleIndex(previous);
      styleRefs.current[styleOptions[previous].value]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setResponseStyle(styleOptions[index].value);
    }
  };

  // A specialist's full report is saved with its run, not on the chat
  // message, so reopening a chat fetches it back for each finished specialist
  // run. Without this the report vanished on reload, leaving only JD's reply.
  const restoreSpecialistReports = async (pending, version) => {
    await Promise.all(pending.slice(-6).map(async (message) => {
      try {
        const { data, error: statusError } = await supabase.functions.invoke("jd-automation", { body: { action: "execution.job.status", jobId: message.jobId } });
        if (statusError || data?.error || !Array.isArray(data?.steps)) return;
        if (!historyAlive.current || conversationSequence.current !== version) return;
        const toolEvents = toolEventsFromSteps(data.steps);
        if (!extractAgentDeliverables(toolEvents).length && !toolEvents.some((event) => LAUNCH_CARD_TOOLS.includes(event?.name) && event?.toolOutput)) return;
        setMessages((current) => current.map((item) => (item.jobId === message.jobId
          ? { ...item, toolEvents, specialistUsage: data.specialistUsage || item.specialistUsage || null }
          : item)));
      } catch { /* JD's reply still reads without the full report */ }
    }));
  };

  const loadConversation = async (id, before = null) => {
    // While a message is still being sent, opening a *different* chat goes
    // ahead (the send finishes in the background and only updates the chat it
    // came from); reloading the same chat or paging back waits for the send.
    // Before, any tap on another chat during a send was silently ignored.
    if (!id || (sending && (before || id === (conversationIdRef.current || conversationId)))) return;
    setError("");
    const version=before?conversationSequence.current:++conversationSequence.current;
    if(before)setEarlierLoading(true);
    else setOpeningId(id);setHistoryError("");
    let data;
    try {
      const result=await supabase.functions.invoke("jd-automation",{body:{action:"history",conversationId:id,...(before?{before}:{})}});
      if(result.error||result.data?.error||!Array.isArray(result.data?.messages))throw Error("conversation unavailable");
      data=result.data;
    } catch {
      if(historyAlive.current&&conversationSequence.current===version){setHistoryError("This conversation could not be opened. Please try again.");setOpeningId(null);setEarlierLoading(false);if(before)setError("Earlier messages could not be loaded. Please try again.");}
      return;
    }
    if(!historyAlive.current||conversationSequence.current!==version)return;
    setOpeningId(null);setEarlierLoading(false);setHistoryCursor(data.nextCursor||null);
    if(!before)setDraft("");
    setConversationId(id);rememberConversation(id);
    conversationIdRef.current = id;
    const loadedMessages=(data.messages || []).map((item) => ({
      id:item.id, role: item.role, content: friendlyRunFailure(item.content_json?.error_code, item.content || ""),
      errorCode: item.content_json?.error_code || null,
      response:validateResponse(item.content_json?.response),
      interaction:item.content_json?.interaction||null,
      streaming:item.content_json?.streaming===true && !["completed","partially_completed","failed","cancelled"].includes(item.content_json?.job_status||item.content_json?.status),
      visualWorkspace: contextualWorkspace(item.content_json?.visual_workspace || item.content_json?.ui),
      toolEvents: item.content_json?.toolEvents || [],
      run: item.content_json?.run || (item.content_json?.run_id ? { id: item.content_json.run_id, status: item.content_json?.status } : null),
      jobId: item.content_json?.job_id || null,
      jobStatus: item.content_json?.job_status || item.content_json?.status || null,
      job: item.content_json?.job || null
    })).filter((item) => item.role === "user" || item.role === "assistant");
    setMessages(current=>before?[...loadedMessages.filter(m=>!current.some(existing=>existing.id===m.id)),...current]:loadedMessages);
    void restoreSpecialistReports(loadedMessages.filter((item) => needsSpecialistReport(item) || needsLaunchCards(item)), version);
    setHistoryOpen(false);
    setShowReview(false);
    onReturnHome?.();
  };

  useEffect(()=>{if(initialConversationId){void loadConversation(initialConversationId);return;}let id;try{id=sessionStorage.getItem("jd:active:"+resumeKey);}catch{}if(id)void loadConversation(id);},[resumeKey,initialConversationId]);
  useEffect(()=>{if(initialDraft)setDraft(initialDraft);},[initialDraft]);

  // Poll durable jobs with bounded backoff. Job execution is server-side and
  // continues independently of this view; this loop only refreshes the UI.
  const pendingJobKey = messages
    .filter((item) => item.role === "assistant" && !item.pollUnavailable && item.jobId && item.run?.id && ["queued", "running", "retry_wait", "planning"].includes(item.jobStatus || item.run?.status))
    .map((item) => item.jobId)
    .filter(Boolean)
    .join(",");

  useEffect(() => {
    if (!pendingJobKey) return undefined;
    const jobIds = [...new Set(pendingJobKey.split(",").filter(Boolean))];
    let stopped = false;
    let timer = null;
    let inFlight = false;
    let delay = 2500;
    let failures = 0;
    const poll = async () => {
      if (stopped || inFlight) return;
      if (document.visibilityState === "hidden") {
        timer = setTimeout(poll, 8000);
        return;
      }
      inFlight = true;
      let hadError = false;
      try {
        const results = await Promise.all(jobIds.map(async (jobId) => {
          const { data, error: pollError } = await supabase.functions.invoke("jd-automation", {
            body: { action: "execution.job.status", jobId },
          });
          if (pollError || !data?.run) { hadError = true; return null; }
          return { jobId, ...data };
        }));
        if (stopped) return;
        const updates = results.filter(Boolean);
        if (!updates.length) hadError = true;
        setMessages((currentMessages) => currentMessages.map((message) => {
          const update = updates.find((item) => item.jobId === message.jobId);
          if (!update) return message;
          const status = update.job?.status || update.run.status || message.jobStatus || message.run?.status;
          const terminal = ["completed", "partially_completed", "failed", "cancelled"].includes(status);
          const finalMessage = update.assistantMessage;
          const fallback = status === "failed"
            ? "JD couldn't complete this request. Open Automation runs for the error details."
            : status === "cancelled" ? "This request was cancelled." : message.content;
          return {
            ...message,
            content: (finalMessage?.content ? friendlyRunFailure(finalMessage?.content_json?.error_code, finalMessage.content) : "") || (terminal ? fallback : message.content),
            errorCode: finalMessage?.content_json?.error_code || message.errorCode || null,
            streaming: !terminal && finalMessage?.content_json?.streaming === true,
            toolEvents: update.steps?.length ? toolEventsFromSteps(update.steps) : (finalMessage?.content_json?.toolEvents || message.toolEvents || []),
            id: finalMessage?.id || message.id,
            response: validateResponse(finalMessage?.content_json?.response),
            visualWorkspace: contextualWorkspace(finalMessage?.content_json?.visual_workspace || finalMessage?.content_json?.ui),
            run: { ...message.run, ...update.run, status },
            jobStatus: update.job?.status || status,
            job: update.job,
            specialistUsage: update.specialistUsage || message.specialistUsage || null,
          };
        }));
        delay = hadError ? Math.min(15000, Math.round(delay * 1.8)) : 2500;
      } catch { hadError=true;delay = Math.min(15000, Math.round(delay * 1.8)); } finally {
        inFlight = false;
        failures=hadError?failures+1:0;
        if(!stopped&&failures>=5){setMessages(current=>current.map(m=>jobIds.includes(m.jobId)?{...m,pollUnavailable:true}:m));}
        else if (!stopped) timer = setTimeout(poll, delay);
      }
    };
    void poll();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [pendingJobKey]);

  const send = async (override, targetConversationId = null, interaction = null, requestId = null, agentApprovalId = null, options = null) => {
    const confirmedAttachmentIds = options?.withoutAttachments ? [] : buildAttachmentIds(attachments);
    const message = (override ?? draft).trim();
    if (!message || queuePaused) return false;
    const storageKey=pendingKey(message,targetConversationId||conversationIdRef.current);
    if(submissions.current.has(storageKey))return false;
    submissions.current.add(storageKey);
    let previous;try{previous=sessionStorage.getItem(storageKey);}catch{}
    const idempotencyKey=requestId || previous || newRequestId();
    try{sessionStorage.setItem(storageKey,idempotencyKey);}catch{}
    const version=conversationSequence.current;
    const visible=()=>historyAlive.current&&conversationSequence.current===version;
    setDraft("");
    setError("");
    setMessages((current) => current.some(m=>m.clientRequestId===idempotencyKey)?current:[...current, { id:"user-"+idempotencyKey,clientRequestId:idempotencyKey, role: "user", content: message },{id:"request-"+idempotencyKey,clientRequestId:idempotencyKey,role:"assistant",content:"",submitting:true}]);
    setActiveSends((count) => count + 1);
    try {
      let requestConversationId = targetConversationId || conversationIdRef.current || conversationId;
      if (!requestConversationId && conversationCreationRef.current) {
        await conversationCreationRef.current;
        requestConversationId = conversationIdRef.current;
      }
      if (!requestConversationId && !targetConversationId) {
        let unlock;
        conversationCreationRef.current = new Promise((resolve) => { unlock = resolve; });
        conversationCreationRef.current.unlock = unlock;
      }
      const { data, error: invokeError } = await supabase.functions.invoke("jd-automation", {
        body: { action: "submit", message, responseStyle, executionMode: options?.executionMode || executionMode, ...(project?.id ? { projectId: project.id } : {}), ...(businessId ? { businessId } : {}), conversationId: requestConversationId || conversationIdRef.current || conversationId, idempotencyKey, ...(interaction?{interaction}:{}), ...(agentApprovalId?{agentApprovalId}:{}), ...(confirmedAttachmentIds.length ? { attachmentIds: confirmedAttachmentIds } : {}) },
      });
      if (invokeError) throw invokeError;
      if (!data || data.error) throw new Error(data?.error||"JD returned an empty response.");
      if(!visible())return true;
      setAttachments([]);
      if (data.conversationId) { conversationIdRef.current = data.conversationId; setConversationId(data.conversationId);rememberConversation(data.conversationId); }
      if (conversationCreationRef.current?.unlock) { conversationCreationRef.current.unlock(); conversationCreationRef.current = null; }
      // The chat list is read again (a new chat, title or order) without
      // holding up the reply: it used to wait for that read first.
      void readConversations().then(({ data: historyData }) => { if (historyAlive.current && Array.isArray(historyData?.conversations)) showConversations(historyData.conversations); });
      const queued = data.queued === true && Boolean(data.job?.id);
      if(!visible())return true;
      setMessages((current) => current.map(m=>m.clientRequestId!==idempotencyKey?m:m.role==="user"?{...m,id:data.userMessageId||m.id,interaction}: { ...m, submitting:false,id:data.assistantMessage?.id||m.id, role: "assistant", content: queued ? "" : data.reply || data.message || "The request was recorded.", run: data.run, jobId: data.job?.id || null, jobStatus: data.job?.status || (queued ? "queued" : null), job: data.job || null, toolEvents: data.toolEvents || [], response:validateResponse(data.response||data.assistantMessage?.content_json?.response), visualWorkspace: contextualWorkspace(data.visual_workspace || data.ui || data.assistantMessage?.content_json?.visual_workspace) }));
      try{sessionStorage.removeItem(storageKey);}catch{}
      return true;
    } catch (err) {
      if(!visible())return false;
      const status = err?.context?.status || err?.status;
      setError(status === 404 ? "JD is temporarily unavailable. Please try again later." : status === 401 ? "Your session has expired. Sign in again, then retry." : status === 403 ? "Your account does not have permission to do that." : status === 503 ? "JD is not fully set up yet. Please contact your workspace administrator." : "JD could not confirm this request. Retry safely or check conversation history; work may already be queued.");
      setMessages((current) => current.filter((item) => item.clientRequestId!==idempotencyKey));
      if(!interaction)setDraft(message);
      return false;
    } finally {
      if (conversationCreationRef.current?.unlock) { conversationCreationRef.current.unlock(); conversationCreationRef.current = null; }
      submissions.current.delete(storageKey);
      setActiveSends((count) => Math.max(0, count - 1));
    }
  };



  const prepareAgentProposal = async (item,target) => {
    const seconds=SPECIALIST_WORK_SECONDS_MAX;
    // The server only quotes a brief of 20+ characters; anything shorter is
    // turned into a full brief instead of being sent to fail.
    const givenTask=String(target.task||"").trim();
    const recommendation={...target,task:givenTask.length>=SPECIALIST_TASK_MIN?givenTask:specialistQuoteTask(target.id,target)};
    const quoteKey=item.id+":"+recommendation.id+":"+seconds+":"+String(recommendation.task||"").trim();
    if(!agentProposalRequests.current.has(quoteKey)){
      const id = typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : newRequestId();
      agentProposalRequests.current.set(quoteKey, id);
    }
    setAgentProposals(current=>({...current,[item.id]:{loading:true}}));
    try{
      const {data,error}=await supabase.functions.invoke("jd-automation",{body:{action:"agent.proposal.create",confirm:true,requestId:agentProposalRequests.current.get(quoteKey),specialist:recommendation.id,task:recommendation.task,seconds,spendCapSeconds:seconds}});
      if(error||data?.error||!data?.proposal?.proposal_id){let message=data?.error||error?.message||"JD could not verify the specialist quote.";try{const detail=await error?.context?.json?.();if(detail?.error)message=detail.error;}catch{}throw new Error(message);}
      setAgentProposals(current=>({...current,[item.id]:{...data.proposal,task:String(recommendation.task||"").trim()}}));
    }catch(error){setAgentProposals(current=>({...current,[item.id]:{error:friendlyQuoteError(error?.message)}}));}
  };
  const launchApprovedAgent = async (item,proposal) => {
    setAgentProposals(current=>({...current,[item.id]:{...proposal,launching:true,error:null}}));
    try{
      const task=String(proposal.task||"").trim();
      if(task.length<20)throw new Error("The exact task attached to this approved quote is unavailable. No run was queued.");
      const approvedText="[JD APPROVED SPECIALIST RUN] Execute the exact approved task below. Do not reinterpret it, add another approval request, or ask the user to repeat it.\n\nSpecialist: "+proposal.role+"\nApproved allocation: "+SPECIALIST_WORK_SECONDS_MAX+" seconds\n\nApproved task:\n"+task;
      const launchKey="run:"+proposal.proposal_id;
      if(!agentProposalRequests.current.has(launchKey))agentProposalRequests.current.set(launchKey,newRequestId());
      const queued=await send(approvedText,null,null,agentProposalRequests.current.get(launchKey),proposal.proposal_id);
      if(!queued)throw new Error("Approval is saved, but JD could not confirm the specialist run was queued. You can retry this approved assignment.");
      setAgentProposals(current=>({...current,[item.id]:{...proposal,status:"submitted",launching:false,error:null}}));
    }catch(error){setAgentProposals(current=>({...current,[item.id]:{...proposal,status:"approved",launching:false,error:error?.message||"Could not queue approved agent"}}));}
  };
  const decideAgentProposal = async (item,proposal,decision) => {
    setAgentProposals(current=>({...current,[item.id]:{...proposal,decisionLoading:true}}));
    const decisionKey="decision:"+proposal.proposal_id+":"+decision;
    if(!agentProposalRequests.current.has(decisionKey))agentProposalRequests.current.set(decisionKey,newRequestId());
    try{
      const {data,error}=await supabase.functions.invoke("jd-automation",{body:{action:decision==="approve"?"agent.proposal.approve":"agent.proposal.decline",confirm:true,requestId:agentProposalRequests.current.get(decisionKey),proposalId:proposal.proposal_id}});
      if(error||data?.error){let message=data?.error||error?.message||"The approval decision was not confirmed.";try{const detail=await error?.context?.json?.();if(detail?.error)message=detail.error;}catch{}throw new Error(message);}
      if(decision==="decline"){setAgentProposals(current=>({...current,[item.id]:{...proposal,status:"declined"}}));return;}
      if(data?.receipt?.status!=="approved")throw new Error("Approval was not confirmed by the database.");
      setAgentProposals(current=>({...current,[item.id]:{...proposal,status:"approved"}}));
      await launchApprovedAgent(item,{...proposal,status:"approved"});
    }catch(error){setAgentProposals(current=>({...current,[item.id]:{...proposal,error:friendlyQuoteError(error?.message,"decision")}}));}
  };

  // The company builder: a Build tap sends the idea in Execute mode (a
  // business's chat may default to Plan, which cannot create anything), and
  // a finished launch refreshes the business list once.
  const buildingNames = useMemo(() => messages
    .filter((m) => m.role === "user")
    .map((m) => describeControlPrompt(m.content))
    .filter((control) => control?.kind === "build_business" && control.name)
    .map((control) => control.name.toLowerCase()), [messages]);
  const buildIdea = (text) => send(text, null, null, newRequestId(), null, { executionMode: "execute", withoutAttachments: true });
  const launchesSeen = useRef(new Set());
  const noteLaunched = useCallback((id) => {
    if (!id || launchesSeen.current.has(id)) return;
    launchesSeen.current.add(id);
    onBusinessesChanged?.(id);
  }, [onBusinessesChanged]);

  const cancelExecution = async (item) => {
    if(!item?.jobId)return;
    setMessages(current=>current.map(m=>m.jobId===item.jobId?{...m,cancelling:true}:m));
    try{
      const {data,error}=await supabase.functions.invoke("jd-automation",{body:{action:"execution.job.cancel",jobId:item.jobId}});
      if(error||data?.error||data?.job?.status!=="cancelled")throw new Error(data?.error||"Cancellation was not confirmed");
      setMessages(current=>current.map(m=>m.jobId===item.jobId?{...m,cancelling:false,jobStatus:"cancelled",run:{...(m.run||{}),status:"cancelled"}}:m));
      if(conversationId)void loadConversation(conversationId);
    }catch{
      setMessages(current=>current.map(m=>m.jobId===item.jobId?{...m,cancelling:false}:m));
      setError("JD could not confirm that this run stopped. Refresh its execution status before assuming it was cancelled.");
    }
  };
  const copyPrompt = async (value) => {
    try{await navigator.clipboard.writeText(String(value||""));}catch{setError("Prompt could not be copied. Check clipboard permissions.");}
  };
  const retryPrompt = (item) => {
    const prompt=String(item?.content||"").trim();
    if(!prompt)return;
    send(prompt,conversationId,null,newRequestId());
  };
  const branchConversation = async () => {
    if(!conversationId)return;
    try{
      const {data,error}=await supabase.functions.invoke("jd-automation",{body:{action:"conversation.branch",conversationId}});
      if(error||!data?.conversationId)throw new Error(data?.error||"Branch creation failed");
      await loadConversation(data.conversationId);
      await loadHistory();
    }catch{setError("Could not create a separate conversation branch. The original conversation is unchanged.");}
  };

  const newConversation = () => {
    if (sending) return;
    conversationSequence.current++;setOpeningId(null);setHistoryError("");
    rememberConversation(null);setHistoryCursor(null);setEarlierLoading(false);
    setConversationId(null); conversationIdRef.current = null; conversationCreationRef.current = null; setMessages([]); setDraft(""); setError(""); setHistoryOpen(false);setShowConnectors(false);setSelectedConnectorId(null);onReturnHome?.();
  };
  const handledNavigation = useRef(null);
  const subviewOpen = Boolean(showConnectors || historyOpen || showRuns || showWorkforce || showUsage || showDepartments || showReview);
  useEffect(() => {
    onSubviewChange?.(subviewOpen);
  }, [subviewOpen, onSubviewChange]);
  useEffect(() => () => { onSubviewChange?.(false); }, [onSubviewChange]);
  useEffect(() => {
    if (!navigationRequest || handledNavigation.current === navigationRequest) return;
    handledNavigation.current = navigationRequest;
    const view = navigationRequest.view;
    setShowReview(view === "review"); setShowUsage(view === "usage");
    setShowRuns(view === "runs"); setShowWorkforce(view === "workforce"); setShowDepartments(view === "departments");
    if(view !== "connectors")setSelectedConnectorId(null);
    setShowConnectors(view === "connectors");
    conversationSequence.current++;setOpeningId(null);
    setHistoryOpen(view === "history");
    if(view === "history")void loadHistory();
    if (view === "new") newConversation();
  }, [navigationRequest]);


  return (
    <div className={`jd-command reference-command jd-conversation${messages.length===0 ? " is-empty" : ""}`} style={{background:g.surface,borderRadius:RADIUS.card,transition:`all ${MOTION.fast} ${MOTION.easeOut}`}}>
      {showConnectors ? <Suspense fallback={<div className="jd-hub"><div className="jd-muted">Loading connectors...</div></div>}><ConnectorDirectory key={selectedConnectorId||"all"} initialConnectorId={selectedConnectorId} organizationName={organizationName} role={user?.role} onBack={()=>{setShowConnectors(false);setSelectedConnectorId(null);onReturnHome?.();}}/></Suspense> : historyOpen ? <Suspense fallback={<div className="jd-hub"><div className="jd-muted">Loading conversations...</div></div>}><ConversationHistory conversations={conversations} loading={historyLoading} error={historyError} openingId={openingId} currentId={conversationId}
        onOpen={loadConversation} onRefresh={loadHistory} onNew={newConversation} onBack={()=>{conversationSequence.current++;setOpeningId(null);setHistoryOpen(false);onReturnHome?.();}}/></Suspense> : (
      <section className="jd-main">
        <header className="jd-top" style={{background:g.surfaceStrong,backdropFilter:g.blur,WebkitBackdropFilter:g.blur,borderBottom:"1px solid var(--jd-hairline)"}}>
          <div className="jd-top-left">
            <button className="jd-icon-btn" type="button" aria-label="Toggle sidebar" onClick={()=>setHistoryOpen(v=>!v)}>{historyOpen?<PanelLeftClose size={17}/>:<Menu size={18}/>}</button>
            <div><div className="jd-top-title">James-Denning</div><div className="jd-top-sub">{organizationName}</div></div>
          </div>
          <div className="jd-status"><span className="jd-dot"/>{sending?"Working through your request":"Workspace connected"}</div>
        </header>
        <div className="jd-utility">
          <div className="jd-conversation-nav" role="group" aria-label="Navigate conversations">
            <button className="jd-history-trigger" type="button" aria-label="Open menu and conversation history" title="Conversation history" onClick={()=>{setHistoryOpen(true);void loadHistory();}}><History size={16}/></button>
            <button className="jd-history-trigger" type="button" aria-label="Newer conversation" title="Newer conversation" disabled={!canGoNewerConversation} onClick={()=>stepConversation(-1)}><ChevronUp size={15}/></button>
            <button className="jd-history-trigger" type="button" aria-label="Older conversation" title="Older conversation" disabled={!canGoOlderConversation} onClick={()=>stepConversation(1)}><ChevronDown size={15}/></button>
          </div>
          {onBusinessChange && ((Array.isArray(businesses) && businesses.length > 0) || plannedBusinesses.length > 0 || onManageBusinesses) ? (
            <div className="jd-business-picker" ref={businessPickerRef}>
              <button type="button" className="jd-chip jd-business-picker-chip" aria-haspopup="menu" aria-expanded={businessPickerOpen}
                title="Scope this chat and its memory to a business" onClick={()=>setBusinessPickerOpen(v=>!v)}>
                <Briefcase size={13} aria-hidden="true" />
                <span>{activeBusiness?.name || "No business"}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>
              {businessPickerOpen && (
                <div className="jd-business-menu jd-business-picker-menu" role="menu" aria-label="Scope chats to a business">
                  <button type="button" role="menuitem" onClick={()=>{onBusinessChange(null);setBusinessPickerOpen(false);}}>
                    {businessId ? <span style={{width:14}} aria-hidden="true"/> : <Check size={14} aria-hidden="true"/>}
                    <span>Workspace — no business</span>
                  </button>
                  {Array.isArray(businesses) && businesses.length > 0 && <div className="jd-business-menu-rule" role="separator" />}
                  {(Array.isArray(businesses) ? businesses : []).map(b=>(
                    <button key={b.id} type="button" role="menuitem" onClick={()=>{onBusinessChange(b.id);setBusinessPickerOpen(false);}}>
                      {b.id===businessId ? <Check size={14} aria-hidden="true"/> : <span style={{width:14}} aria-hidden="true"/>}
                      <span>{b.name}</span>
                    </button>
                  ))}
                  {plannedBusinesses.length > 0 && (
                    <div className="jd-business-menu-group" role="group" aria-label="Planned businesses from Operations blueprints">
                      <div className="jd-business-menu-rule" role="separator" />
                      <div className="jd-business-menu-label" aria-hidden="true">Planned businesses</div>
                      {plannedBusinesses.map(bp=>(
                        <button key={`blueprint:${bp.id}`} type="button" role="menuitem" className="jd-business-menu-planned"
                          aria-label={`Set up ${bp.title} and scope this chat to it`} aria-busy={adoptingBlueprintId===bp.id || undefined}
                          disabled={Boolean(adoptingBlueprintId)}
                          onClick={async()=>{
                            setAdoptingBlueprintId(bp.id);
                            let created = null;
                            try { created = await onAdoptBlueprint(bp, { select: true }); } finally { setAdoptingBlueprintId(null); }
                            if (created) setBusinessPickerOpen(false);
                          }}>
                          <Plus size={14} aria-hidden="true"/>
                          <span>{bp.title}</span>
                          {adoptingBlueprintId===bp.id && <small className="jd-business-menu-hint">Setting up…</small>}
                        </button>
                      ))}
                    </div>
                  )}
                  {onManageBusinesses && <>
                    <div className="jd-business-menu-rule" role="separator" />
                    <button type="button" role="menuitem" onClick={()=>{setBusinessPickerOpen(false);onManageBusinesses();}}>
                      <span style={{width:14}} aria-hidden="true"/>
                      <span>{(Array.isArray(businesses) && businesses.length > 0) || plannedBusinesses.length > 0 ? "Add or manage businesses" : "Add a business"}</span>
                    </button>
                  </>}
                </div>
              )}
            </div>
          ) : activeBusiness ? (
            // A chat opened inside a business (the business workspace) cannot
            // switch business; it shows which business it is scoped to.
            <div className="jd-business-picker">
              <span className="jd-chip jd-business-picker-chip is-static" title={`This chat and its memory are scoped to ${activeBusiness.name}`}>
                <Briefcase size={13} aria-hidden="true" />
                <span>{activeBusiness.name}</span>
              </span>
            </div>
          ) : null}
          <span className={"jd-utility-status" + (isWorking ? " is-working" : "")} role="status">{isWorking ? (activeJobCount > 0 ? `Working · ${activeJobCount} run${activeJobCount===1?"":"s"} active` : "Working on your request") : activeBusiness ? "Ready" : "Workspace Active"}</span>
        </div><div className="jd-scroll" ref={scrollRef}>
          {historyCursor&&<button className="jd-load-earlier" type="button" disabled={earlierLoading||sending} onClick={()=>loadConversation(conversationId,historyCursor)}>{earlierLoading?"Loading earlier messages…":"Load earlier messages"}</button>}
          {messages.length===0 ? <div className="jd-welcome">
            {/* Embedded in a page that already has its own title (a business
                workspace), the welcome skips the greeting and asks its question. */}
            {compactWelcome
              ? <h2 className="jd-heading" style={{letterSpacing:"-0.02em"}}>{welcomeQuestion}</h2>
              : <><h1 className="jd-heading" style={{letterSpacing:"-0.02em",fontSize:"var(--jd-text-3xl)",fontWeight:400,lineHeight:1.1,color:jdTextPrimary}}>{greeting}{firstName ? `, ${firstName}` : ""}.</h1>
                <p className="jd-subtitle" style={{color:jdTextSecondary,fontSize:"var(--jd-text-md)",lineHeight:1.6,maxWidth:"60ch"}}>{welcomeQuestion}</p></>}
            <p className="jd-welcome-description" style={{color:jdTextSecondary,lineHeight:1.6}}>{project ? (project.description || "Plan tasks, inspect previews, and ship deliverables inside this project.") : "Ask for research, a business plan, prices or marketing copy. JD writes it right here, and nothing is spent or sent without your OK."}</p>
            <div className="jd-starter-chips" aria-label="Quick prompts">
              {(project?.kind === "software"
                ? [
                    { label: "Plan architecture & screens", mode: "plan", prompt: `Design the architecture, data model, and user screens for ${project.name}.` },
                    { label: "Review auth & security", mode: "ask", prompt: `Audit the authentication and tenant isolation requirements for ${project.name}.` },
                    { label: "Generate feature checklist", mode: "plan", prompt: `Create a step-by-step build checklist for ${project.name}.` },
                  ]
                : project
                ? [
                    { label: "Draft launch checklist", mode: "plan", prompt: `Create an operational launch checklist with owners for ${project.name}.` },
                    { label: "Summarise risks & blockers", mode: "ask", prompt: `Review current records and list risks or missing approvals for ${project.name}.` },
                    { label: "Assign specialist review", mode: "execute", prompt: `Recommend the right specialist analysis for ${project.name}.` },
                  ]
                : activeBusiness
                ? [
                    { label: "Research my market", mode: "ask", prompt: `Research the market for ${activeBusiness.name}${activeBusiness.industry ? ` (${activeBusiness.industry})` : ""}: who the customers are, the main competitors, typical prices and the best opportunity to focus on first.` },
                    { label: "Write a business plan", mode: "plan", prompt: `Write a one-page business plan for ${activeBusiness.name}: offer, target customers, pricing, sales channels, startup costs and the first 90 days.` },
                    { label: "Set my prices", mode: "ask", prompt: `Suggest pricing for ${activeBusiness.name}: two or three price tiers, what each includes, and why they fit local prices.` },
                    { label: "Draft marketing posts", mode: "ask", prompt: `Draft five social media posts that promote ${activeBusiness.name} this week, each with a caption and a call to action.` },
                  ]
                : [
                    { label: "Research a business idea", mode: "ask", prompt: "Research this business idea for me (customers, competitors, typical prices and whether it's worth starting): " },
                    { label: "Write a business plan", mode: "plan", prompt: "Write a one-page business plan for: " },
                    { label: "Price my product", mode: "ask", prompt: "Suggest prices for my product or service, with two or three tiers and the reasoning: " },
                    { label: "Draft marketing posts", mode: "ask", prompt: "Draft five social media posts with captions and a call to action that promote: " },
                  ]
              ).map((chip) => (
                <button key={chip.label} type="button" className="jd-starter-chip" onClick={() => { setExecutionMode(chip.mode); setDraft(chip.prompt); requestAnimationFrame(() => { const input = composeWrapRef.current?.querySelector("textarea"); if (input) { input.focus(); const end = input.value.length; try { input.setSelectionRange(end, end); } catch { /* non-text inputs */ } } }); }}>
                  {chip.label}
                </button>
              ))}
              {!project && onCreateProject && (
                <button type="button" className="jd-starter-chip is-project-cta" onClick={() => onCreateProject(draft)}>
                  New project
                </button>
              )}
              {!project && onOpenProject && recentProjects.slice(0, 2).map((rp) => (
                <button key={rp.id} type="button" className="jd-starter-chip" onClick={() => onOpenProject(rp, "chat")}>
                  Open: {rp.name}
                </button>
              ))}
            </div>
          </div> : <div className="jd-thread">
            {messages.map((item,index)=>{const controlPrompt=item.role==="user"?describeControlPrompt(item.content):null;return <div className={`jd-message ${item.role}${controlPrompt?" is-control":""}`} key={item.id||item.jobId||index}>
              {item.role==="assistant"&&<div className="jd-message-head"><span className="jd-mini-mark">JD</span> <span className="jd-message-sender">James-Denning</span> {item.pollUnavailable?<span className="jd-job-state is-unavailable">Status unavailable</span>:waitingForAnswer(item)?<span className="jd-job-state is-awaiting">Waiting for your answer</span>:item.jobId&&<span className={"jd-job-state "+String(item.jobStatus||item.run?.status||"queued")}>{({queued:"Queued",planning:"Preparing",running:"Running",retry_wait:"Retrying",completed:"Run complete",partially_completed:"Run complete with notes",failed:"Failed",cancelled:"Cancelled"})[item.jobStatus||item.run?.status]||"Queued"}</span>}</div>}
              {/* The specialist's report first; JD's take on it follows and ends with JD's question. */}
              {item.role==="assistant" && extractAgentDeliverables(item.toolEvents).map((agent,agentIndex)=><SpecialistReport key={agent.id+"-"+agentIndex} agent={agent} usage={item.specialistUsage} onOpenPreview={onOpenPreview} businessId={businessId} businesses={businesses}/>)}
              {item.role==="assistant" && item.streaming ? <div className="jd-stream-text">{streamText(item.content)}</div> : item.role==="assistant"&&validateResponse(item.response) ? <StructuredResponse response={item.response} messageId={item.id} scope={taskScope} role={user?.role} answers={messages.filter(m=>m.role==="user"&&m.interaction).map(m=>m.interaction)} disabled={sending||queuePaused} renderMarkdown={renderMessageContent} onReview={()=>setShowReview(true)} onConnectService={entry=>{setSelectedConnectorId(entry?.id||null);setShowConnectors(true);}} onAnswer={(interaction,requestId)=>{const block=item.response.blocks.find(b=>b.id===interaction.blockId);return send(answerText(block,interaction.values),conversationId,interaction,requestId);}}/> : controlPrompt ? <div className="jd-control-chip" role="note" title={controlPrompt.detail||undefined}><Check size={13} aria-hidden="true"/><span>{controlPrompt.label}</span></div> : item.content ? renderMessageContent(item.role==="assistant"?decodeResponse(item.content).content:item.content) : null}
              {item.role==="assistant" && !item.streaming && hasLaunchCards(item) && <Suspense fallback={null}><LaunchCards events={item.toolEvents} role={user?.role} building={buildingNames} onBuild={buildIdea} onOpenBusiness={onOpenBusiness} onOpenSpecialists={onOpenSpecialists} onLaunched={noteLaunched}/></Suspense>}
              {item.role==="assistant" && index===messages.map(m=>m.role).lastIndexOf("assistant") && !extractAgentDeliverables(item.toolEvents).length && !builtLaunch(item) && !item.agentRecommendationDismissed && !(validateResponse(item.response)?.blocks?.some(b=>b.type==="choice"&&b.variant==="specialist_teams")) && (()=>{const userTexts=messages.slice(0,index).filter(m=>m.role==="user").map(m=>m.content);const recommendation=resolveSpecialistOffer(userTexts)||((item.jobStatus||item.run?.status)==="failed"&&!item.streaming?specialistRetryOffer(userTexts[userTexts.length-1]):null);return recommendation?<SpecialistSelectorCard item={item} recommendation={recommendation} proposal={agentProposals[item.id]} disabled={sending||queuePaused} onRequestQuote={target=>prepareAgentProposal(item,target||recommendation)} onDecideProposal={(proposal,decision)=>decideAgentProposal(item,proposal,decision)} onLaunchApproved={proposal=>launchApprovedAgent(item,proposal)} onCoordinateTeam={team=>send(`[JD TEAM PLANNING PREVIEW] Write the actual work plan for my request above for the ${team.title} (${team.agentCount} proposed specialists: ${team.deliverables.join(", ")}): who owns what, in what order, the deliverables, dependencies and decision points. Each specialist runs separately after its own approval, so do not claim the team is approved, deployed or running.`)} onDismiss={()=>setMessages(current=>current.map(m=>m.id===item.id?{...m,agentRecommendationDismissed:true}:m))}/>:null})()}
              {item.role === "assistant" && !item.streaming && item.toolEvents?.length > 0 && !contextualWorkspace(item.visualWorkspace)?.blocks?.some(b=>b.type==="timeline") && (
                <div className="jd-execution-drawers">
                  <details className="jd-execution-drawer">
                    <summary><span>Activity details</span><span className="jd-execution-drawer-meta">{item.toolEvents.length} {item.toolEvents.length===1?"step":"steps"}</span></summary>
                    <div className="jd-execution-drawer-body">
                      {item.toolEvents.map((ev,ei)=><div key={ei} className="jd-execution-drawer-row"><strong>{friendlyActivityLabel(ev.name)}</strong><span>{String(ev.status||"completed").replaceAll("_"," ")}</span></div>)}
                    </div>
                  </details>
                  {item.run?.id && (
                    <details className="jd-execution-drawer">
                      <summary><span>Execution records</span><span className="jd-execution-drawer-meta">{String(item.jobStatus||item.run?.status||"recorded").replaceAll("_"," ")}</span></summary>
                      <div className="jd-execution-drawer-body">
                        <div className="jd-execution-drawer-row"><strong>Run status</strong><span>{String(item.jobStatus||item.run?.status||"recorded").replaceAll("_"," ")}</span></div>
                        {item.specialistUsage && <div className="jd-execution-drawer-row"><strong>Specialist time</strong><span>{specialistSpendText({seconds:item.specialistUsage.elapsed_seconds,amountMinor:item.specialistUsage.actual_amount_minor,currency:item.specialistUsage.currency,...(typeof item.specialistUsage.charging_enabled==="boolean"?{chargingEnabled:item.specialistUsage.charging_enabled}:{})})}</span></div>}
                        <button type="button" className="jd-execution-drawer-link" onClick={()=>setShowRuns(true)}>Inspect full execution monitor</button>
                      </div>
                    </details>
                  )}
                </div>
              )}
              {item.role === "assistant" && !item.streaming && contextualWorkspace(item.visualWorkspace) && <JDVisualWorkspace key={taskScope+":"+index} ui={item.visualWorkspace} onAnswer={(answer) => send("For the decision above, I choose: " + answer + ". Continue using this choice.")} onTaskToggle={taskRecords.transition} taskRecords={taskRecords.state} taskRole={user?.role} onRefreshTasks={taskRecords.refresh} onViewRuns={()=>setShowRuns(true)} onTaskWork={task=>send(`Review saved operational task ${task.id} (${JSON.stringify(task.title)}). Check its current status, dependencies, inputs and required approvals. Work on the next supported, authorised step using the available tools; if blocked, explain exactly what is needed. Do not treat changing a checklist status as executing the task, do not bypass approval, and do not claim completion without evidence.`)}/>}
              {item.role === "assistant" && !item.pollUnavailable && !item.content && (item.submitting || ["queued", "planning", "running", "retry_wait"].includes(item.run?.status)) && (
                <div className="jd-activity" role="status" aria-live="polite">
                  <div className="jd-activity-title"><span className="jd-activity-dot"/>{item.run?.status === "queued" ? "Getting things ready" : item.run?.status === "retry_wait" ? "Picking up where I left off" : item.toolEvents?.length ? "Working through the details" : "Thinking through your request"}</div>
                  {item.specialistUsage&&<div className="jd-agent-live-usage">{specialistLiveLine(item.specialistUsage)}</div>}
                  {item.toolEvents?.length ? <div className="jd-activity-steps">{[...new Map(item.toolEvents.map((event,i) => [String(event.name||"step")+"-"+String(event.status||"running"),{...event,_key:String(event.name||"step")+"-"+String(event.status||"running")+"-"+i}])).values()].slice(-5).map((event) => {
                    const status = String(event.status || "running");
                    const failed = ["failed","outcome_unknown"].includes(status);
                    const done = status === "completed";
                    const detail = failed && event.error ? String(event.error).slice(0,180) : null;
                    return <div className={"jd-activity-step" + (done ? " done" : "") + (failed ? " failed" : "")} key={event._key}><span>{done ? "✓" : failed ? "!" : "·"}</span><span><strong>{friendlyActivityLabel(event.name)}</strong>{detail && <small className="jd-activity-error">{detail}</small>}</span></div>;
                  })}</div> : <div className="jd-activity-detail">{item.run?.status === "queued" ? "Your original request is saved and waiting for a worker." : item.run?.status === "retry_wait" ? "The worker is retrying this saved request. Your original prompt remains attached." : item.specialistUsage ? "Specialist reports usually arrive within a couple of minutes. You can leave this chat; the report will be here." : "JD is working on your request. The answer will appear here."}</div>}
                </div>
              )}
              {item.pollUnavailable&&<div className="jd-response-result" role="status">Live status could not be refreshed. The job may still be running; no new execution was requested.<button type="button" onClick={()=>loadConversation(conversationId)}>Refresh conversation</button><button type="button" onClick={()=>setShowRuns(true)}>View execution runs</button></div>}
              {item.streaming&&!item.pollUnavailable&&<div className="jd-run">JD is writing its response…</div>}
              <div className="jd-message-actions">
                {item.role==="user"&&!controlPrompt&&<><button type="button" title="Copy prompt" aria-label="Copy prompt" onClick={()=>copyPrompt(item.content)}><Copy size={13}/>Copy</button><button type="button" title="Retry prompt as a new request" aria-label="Retry prompt" onClick={()=>retryPrompt(item)} disabled={sending||queuePaused}><RotateCcw size={13}/>Retry</button></>}
                {item.role==="assistant"&&["owner","admin"].includes(user?.role)&&item.jobId&&["queued","retry_wait"].includes(item.jobStatus||item.run?.status)&&<button type="button" title="Stop this queued or waiting execution" aria-label="Stop queued execution" onClick={()=>cancelExecution(item)} disabled={item.cancelling}><Square size={12}/>{item.cancelling?"Stopping…":"Stop"}</button>}
                {item.role==="assistant"&&item.id===messages.filter(m=>m.role==="assistant").slice(-1)[0]?.id&&conversationId&&<button type="button" title="Branch this conversation" aria-label="Branch conversation" onClick={branchConversation}><GitBranch size={13}/>Branch</button>}
              </div>
            </div>;})}

          </div>}
        </div>
        <div className="jd-compose-wrap" ref={composeWrapRef} style={{...composeCard,boxShadow:jdShadowSm}}>
          {error&&<div className="jd-error">{error}</div>}
          <div className="jd-compose" style={{background:"transparent",border:"none",boxShadow:"none",padding:"12px 13px 10px"}}>
            {attachments.length > 0 && (
              <ul className="jd-attachment-chips" aria-label="Attachments">
                {attachments.map((item) => {
                  const AttachmentIcon = attachmentIcons[item.kind] || attachmentIcons.file;
                  return (
                    <li key={item.id} className={`jd-attachment-chip is-${item.status}`}>
                      <AttachmentIcon size={15} aria-hidden="true" />
                      <span className="jd-attachment-chip-copy">
                        <strong title={item.name}>{item.name.length > 42 ? item.name.slice(0, 40) + "…" : item.name}</strong>
                        <small>{formatBytes(item.size)}{item.status === "uploading" ? " · Uploading…" : item.status === "error" ? ` · ${item.error}` : ""}</small>
                      </span>
                      <button type="button" className="jd-attachment-chip-remove" aria-label={`Remove ${item.name}`} onClick={() => removeAttachment(item.id)}><XIcon size={13} /></button>
                    </li>
                  );
                })}
              </ul>
            )}
            <ComposerTools draft={draft} setDraft={setDraft} onSend={()=>send()} isWorking={isWorking} role={user?.role} actions={[]}
              attachControl={(
                <>
                  <input ref={attachmentInputRef} type="file" hidden multiple aria-hidden="true" tabIndex={-1}
                    accept="image/*,.pdf,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.log,.doc,.docx,.odt,.rtf,.xls,.xlsx,.ods,.ppt,.pptx,.odp,.zip,.tar,.gz"
                    onChange={handleFilesSelected} />
                  <button type="button" className="jd-add-tool" aria-label="Attach files" title="Attach files" onClick={() => attachmentInputRef.current?.click()} style={{...iconButton,background:jdSurfaceHover,color:jdTextPrimary}}><Paperclip size={17} /></button>
                </>
              )}
              toolbarExtra={
                <div role="group" aria-label="Execution mode" style={{display:"flex",gap:6}}>
                  <button type="button" className="jd-exec-modes--trigger" aria-haspopup="dialog" aria-label={`Use ${mode?.label || executionMode} mode`} title={mode?.hint || "Execution mode"} onClick={() => setShowModeSheet(true)} style={{background:jdSurface,color:jdTextPrimary,fontSize:"var(--jd-text-sm)",fontWeight:600,border:jdBorder,boxShadow:"var(--jd-shadow-xs)"}}>
                    <span className="jd-mode-trigger-dot" aria-hidden="true" style={{width:8,height:8,borderRadius:"50%",background:jdAccent,display:"inline-block"}} />
                    {mode?.label || executionMode}
                  </button>
                  <button type="button" aria-label="Change execution mode" title={mode?.hint || "Execution mode"} onClick={() => setShowModeSheet(true)} style={{...iconButton,background:jdSurfaceHover,color:jdTextPrimary}}>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                </div>
              }
              onNavigate={view=>{setShowConnectors(view==="connectors");setShowReview(view==="review");setShowRuns(view==="runs");setShowWorkforce(view==="workforce");setShowUsage(false);setShowDepartments(false);}}>
              <div style={{display:"flex",alignItems:"center",gap:10}}>{speechRecognitionSupported && <button className={"jd-mic"+(listening?" is-listening":"")} type="button" aria-pressed={listening} aria-label={listening?"Stop dictation":"Dictate prompt with microphone"} title={listening?"Stop dictation":"Dictate with microphone"} disabled={isWorking} onClick={toggleDictation} style={{...iconButton,background:listening?`var(--jd-accent-surface)`:jdSurfaceHover,color:listening?jdAccent:jdTextPrimary,opacity:isWorking?0.5:1}}><Mic size={16} aria-hidden="true"/></button>}{isWorking && draft.trim() && <button className="jd-pause" type="button" disabled={queuePaused} onClick={()=>send()} style={{border:jdBorder,borderRadius:jdPill,background:jdSurfaceHover,color:jdTextPrimary,fontSize:"var(--jd-text-sm)",fontWeight:600,padding:"8px 16px",opacity:queuePaused?0.5:1}}>Send alongside</button>}<button className="jd-send" type="button" disabled={isWorking ? false : (!draft.trim() || queuePaused || attachmentsBlocking(attachments))} title={attachmentsBlocking(attachments) ? "Wait for uploads to finish, or remove failed attachments, to send" : undefined} onClick={()=>isWorking ? setQueuePaused(value=>!value) : send()} aria-label={isWorking ? (queuePaused ? "Resume new requests" : "Pause new requests") : "Send message"} style={{...iconButton,border:"none",background:jdAccent,color:"#fff",opacity:(isWorking ? false : (!draft.trim() || queuePaused || attachmentsBlocking(attachments))) ? 0.35 : 1}}>{isWorking ? (queuePaused ? <Play size={15}/> : <Pause size={15}/>) : <Send size={17}/>}</button></div>
            </ComposerTools>
          </div>
          <div className="jd-composer-footer-row" style={{display:"flex",flexDirection:"column",gap:10,width:"100%",justifyContent:"flex-start"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",width:"100%",gap:12}}>
              <div className="jd-response-style" role="group" aria-label="Preferred response style" style={{width:"auto",margin:0}}>
                <span style={{fontSize:"var(--jd-text-xs)",color:jdTextTertiary,marginRight:6}}>Style</span>
                <div className="jd-style-segmented" style={{position:"relative",display:"inline-flex",borderRadius:jdPill,background:jdSurfaceHover,border:jdBorder}}>
                  {styleOptions.map((option,index)=>{
                    const active = responseStyle === option.value;
                    return (
                      <button
                        ref={element => { styleRefs.current[option.value] = element; }}
                        key={option.value}
                        type="button"
                        tabIndex={focusedStyleIndex === index ? 0 : -1}
                        aria-pressed={active}
                        onClick={() => setResponseStyle(option.value)}
                        onKeyDown={(event) => onStyleSegmentKeyDown(event, index)}
                        style={{...segmentButton,color:active?jdTextPrimary:jdTextSecondary,background:active?jdSurface:"transparent",boxShadow:active?jdShadowSm:"none"}}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                  <div className="jd-style-slide" aria-hidden="true" style={{position:"absolute",top:2,bottom:2,background:jdSurface,boxShadow:jdShadowSm,borderRadius:jdPill,pointerEvents:"none",width:"33.33%",transform:`translateX(${styleIndex * 33.33}%)`,transition:"transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1)"}} />
                </div>
              </div>
              {!project && onCreateProject && draft.trim().length >= 4 && (
                <button type="button" className="jd-save-project-link" onClick={()=>onCreateProject(draft)} style={{fontSize:"var(--jd-text-xs)",color:jdTextSecondary,border:"none",background:"none",padding:"6px 12px",cursor:"pointer",borderRadius:"var(--jd-radius-sm)"}}>Save as project</button>
              )}
            </div>
            <div className="jd-status-footer" role="status" style={{display:"flex",alignItems:"center",gap:8,width:"100%",color:jdTextTertiary,fontSize:"var(--jd-text-xs)"}}>
              <span className="jd-footer-dot" aria-hidden="true" style={{width:6,height:6,borderRadius:"50%",background:jdAccent,flexShrink:0,animation:"jd-pulse 1.25s ease-in-out infinite"}} />
              <span>{activeSends > 0 ? `${activeSends} request${activeSends === 1 ? "" : "s"} submitting${queuePaused ? " · new requests paused" : ""}` : "Runs continue in the background — safe to close this tab."}</span>
            </div>
          </div>
        </div>
      </section>)}
      <Suspense fallback={null}>
        <ModeSheet open={showModeSheet} value={executionMode} onSelect={setExecutionMode} onClose={()=>setShowModeSheet(false)}/>
        {showRuns && <div className="jd-tool-overlay" role="dialog" aria-modal="true" aria-label="Automation runs"><RunMonitor onClose={()=>{setShowRuns(false);onReturnHome?.();}}/></div>}
        {showWorkforce && <div className="jd-tool-overlay" role="dialog" aria-modal="true" aria-label="Workforce control centre"><WorkforceControlCentre onClose={()=>{setShowWorkforce(false);onReturnHome?.();}} onHireRequest={(message)=>{setShowWorkforce(false);onReturnHome?.(); setDraft(message);}}/></div>}
        {showUsage && <div className="jd-tool-overlay" role="dialog" aria-modal="true" aria-label="AI usage"><AgentUsage onClose={()=>{setShowUsage(false);onReturnHome?.();}}/></div>}
        {showDepartments && <div className="jd-tool-overlay" role="dialog" aria-modal="true" aria-label="Departments"><JDDepartments onClose={()=>{setShowDepartments(false);onReturnHome?.();}}/></div>}
        {showReview && <ReviewCentre onClose={()=>{setShowReview(false);onReturnHome?.();}} onDecision={(decision,item,data,note)=>{
          if(item.action_key==="settings.apply"&&decision==="approve")return; // Keep the reviewed diff and explicit Apply action visible.
          setShowReview(false);
          const targetConversationId=data?.conversationId||conversationId;
          if(targetConversationId){
            setConversationId(targetConversationId);
            const feedback=note?.trim()? " My feedback: "+note.trim() : "";
            const followup=decision==="approve"
              ? data?.execution?.status==="completed"
                ? "I accepted the proposed business departments and JD completed the approved setup. Please check what now exists and explain the result in plain English."
                : "I accepted this request, but the system has not confirmed that the change was completed. Check what is available and tell me honestly what happened. Do not claim anything changed without confirmation."
              : "I rejected the proposed change."+feedback+" Please respond to my feedback, revise the proposal if appropriate, and send the revised version for review.";
            void send(followup,targetConversationId);
          }
        }}/>}
      </Suspense>
    </div>
  );
}

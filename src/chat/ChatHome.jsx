import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BriefcaseBusiness,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Wrench,
  X
} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '../supabaseClient';
import {
  type as modelType,
  selectedModel,
  setSelectedModel,
  supportsCapabilities,
  vision
} from '../config/models';
import {WorkspaceSidebar, WorkspaceTopbar} from '../components/workspace-chrome.jsx';
import {AttachmentMeta, getWorkspaceDocuments} from '../utils/attachments';
import {SkillLaunchModal} from '../components/SkillLaunchModal';
import {ResearchBriefModal} from '../components/ResearchBriefModal';
import {ResearchResults} from '../components/ResearchResults';
import {getEnabledSkills} from '../skills/registry';
import {OPERATING_SKILL} from '../skills/operating-skill';
import {createClientResearchJob} from '../research/jobs';
import {businessCreate} from '../shell/businesses';
import {WorkspaceActivationRequired} from '../shell/WorkspaceActivationRequired';
import {
  AdaptivePlan,
  AttachmentList,
  ExecutionPanel,
  Markdown,
  ProcessingStatus,
  SpecialistManifest,
  ToolActivityCard
} from './conversation-blocks.jsx';
import {clearWorkspaceNotification, useWorkspaceNotifications} from './workspace-notifications.js';
import {MessageRouting, isBusiness, routeMessage} from './message-routing.js';
import {uploadWorkspaceAttachments} from './attachment-upload.js';
import './workspace-shared.css';
import './conversation-heritage.css';
import './workforce-control-centre.css';
import './planning.css';

const viewOptions = ['Chat', 'Chat and plan', 'Plan only'];
const welcomeSuggestions = [
  {title: 'Lead follow-up', description: 'Work out what is stalling and what should happen next', prompt: 'Help me identify which leads need follow-up, why they are stalling, and what to do next.', icon: MessageSquare},
  {title: 'Operations', description: 'Bring the workflows, systems and ownership into focus', prompt: 'Help me organise this workflow, assign ownership, and show what needs approval.', icon: FolderOpen},
  {title: 'Business planning', description: 'Turn an objective into a practical operating plan', prompt: 'Help me turn this business objective into a practical plan with clear owners and approval gates.', icon: Sparkles},
  {title: 'Team capacity', description: 'See where specialist capacity would be useful', prompt: 'Review our current workload and recommend specialist support for the highest-priority tasks.', icon: BriefcaseBusiness}
];
const actionLabel = type => ({create: 'Create', 'bulk-create': 'Add in bulk', update: 'Edit', delete: 'Remove', read: 'View', custom: 'Use'})[type] || 'Run';
const previewState = source => {
  if (!source) return;
  return {
    id: String(source.id), name: source.name || 'Attachment', contentType: source.contentType,
    size: source.size || 0, status: 'ready', bucket: source.bucket,
    storagePath: source.storagePath || source.storage_path,
    publicUrl: source.publicUrl || source.public_url,
    messageId: source.messageId || source.message_id
  };
};
const copyText = async text => {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const input = document.createElement('textarea');
  input.value = text; input.style.position = 'fixed'; input.style.opacity = '0';
  document.body.appendChild(input); input.select();
  const copied = document.execCommand('copy'); input.remove();
  if (!copied) throw new Error('Copy failed');
};

function ChatHome({onNavigate, onLogout, businessName, activeBusiness, session, workspace, onOpenTask, onOpenAttachment, initialMessage, initialAttachments, initialSpecialist, initialBusinessContext, initialResearch, initialSkill, initialConversationId, unreadCount = 0, onNotificationsOpen, onMessagesRead, onMobileMenu, mobileMenuOpen = false, modelPreference = null, onModelPreferenceChange = null}) {
  const [activeNav, setActiveNav] = useState('chat');
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [input, setInput] = useState('');
  const [selectedView, setSelectedView] = useState('Chat and plan');
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [attachmentProgress, setAttachmentProgress] = useState({completed: 0, total: 0, name: ''});
  const [attachmentError, setAttachmentError] = useState('');
  const [docsCount, setDocsCount] = useState(0);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [copiedMessageId, setCopiedMessageId] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [feedbackState, setFeedbackState] = useState({});
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [selectedSpecialist, setSelectedSpecialist] = useState(null);
  const [skillLaunchRequest, setSkillLaunchRequest] = useState(null);
  const [activePlanId, setActivePlanId] = useState(null);
  const [activeBusinessRoute, setActiveBusinessRoute] = useState(() => isBusiness(activeBusiness) ? activeBusiness : null);
  const [localBusinesses, setLocalBusinesses] = useState([]);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [conversationId, setConversationId] = useState(initialConversationId || null);
  const [conversationMissing, setConversationMissing] = useState(false);
  const [researchLaunchRequest, setResearchLaunchRequest] = useState(null);
  const [creatingResearch, setCreatingResearch] = useState(false);
  const [exportingConversation, setExportingConversation] = useState(false);
  const [creatingBusiness, setCreatingBusiness] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState([]);
  const [unreadMarkerDismissed, setUnreadMarkerDismissed] = useState(false);
  const [compactAttachmentTrigger, setCompactAttachmentTrigger] = useState(null);
  const [compactAttachmentOpen, setCompactAttachmentOpen] = useState(false);
  const [conversationRevision, setConversationRevision] = useState(0);
  const enabledSkills = useMemo(() => getEnabledSkills(), []);
  const [localModel, setLocalModel] = useState(selectedModel.value);
  const currentModel = modelPreference || localModel;
  const currentModelOption = modelType.options.find(o => o.value === currentModel) || modelType.options[0];
  const CurrentModelIcon = currentModelOption.icon;
  const activeSkill = skillLaunchRequest?.skill;
  const activeSkillAttachments = skillLaunchRequest?.attachments || [];
  const activeSpecialist = selectedSpecialist;
  const [multiAgentMode, setMultiAgentMode] = useState(true);
  const unreadNotificationState = useWorkspaceNotifications(workspace?.id);
  const visibleUnreadCount = unreadNotificationState.count;
  const handleNotificationsOpen = () => {
    onNotificationsOpen?.();
    clearWorkspaceNotification();
  };
  const messagesRef = useRef(messages);
  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const editTextareaRef = useRef(null);
  const viewMenuRef = useRef(null);
  const modelMenuRef = useRef(null);
  const contextMenuRef = useRef(null);
  const initialMessageSentRef = useRef(false);
  const sendMessageRef = useRef(null);
  const inputRef = useRef(input);
  const sendingRef = useRef(sending);
  const workspaceMissingRef = useRef(false);
  const conversationIdRef = useRef(conversationId);
  const seenUnreadIdsRef = useRef(new Set());
  const unreadIdsRef = useRef(new Set());
  const unreadMarkerRef = useRef(null);
  const markReadTimerRef = useRef(null);
  const inputTimerRef = useRef(null);
  const initialConversationHandledRef = useRef(false);
  const messageListRef = useRef(null);
  const requestRefresh = useCallback(() => setConversationRevision(value => value + 1), []);
  const touchConversation = useCallback(async id => {
    if (!id || workspaceMissingRef.current) return;
    const {error} = await supabase.from('conversations').update({updated_at: new Date().toISOString()}).eq('id', id);
    if (error?.code === 'PGRST116' || error?.status === 406) {
      workspaceMissingRef.current = true;
      return;
    }
    if (error) toast.error('Conversation updated, but its recent-order timestamp could not be saved.');
  }, []);
  const activeBusinessRef = useRef(activeBusiness);
  useEffect(() => {activeBusinessRef.current = activeBusiness}, [activeBusiness]);
  useEffect(() => {
    messagesRef.current = messages;
    if (unreadMarkerRef.current) {
      const target = messageListRef.current?.querySelector(`[data-message-id="${unreadMarkerRef.current}"]`);
      target?.classList.add('unread-divider-anchor');
    }
  }, [messages]);
  useEffect(() => {
    const id = window.setTimeout(() => {
      const stored = window.localStorage.getItem('jd-multi-agent-mode');
      if (stored !== null) setMultiAgentMode(stored !== 'false');
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!initialConversationId || initialConversationHandledRef.current === initialConversationId) return;
    initialConversationHandledRef.current = initialConversationId;
    const timer = window.setTimeout(() => {
      setConversationId(initialConversationId);
      setConversationMissing(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialConversationId]);

  const isNearBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }, []);
  useEffect(() => {
    if (!messages.length || !visibleUnreadCount) return;
    if (isNearBottom()) handleMessagesRead();
  }, [messages.length, visibleUnreadCount, isNearBottom]);
  useEffect(() => {inputRef.current = input}, [input]);
  useEffect(() => {sendingRef.current = sending}, [sending]);
  useEffect(() => {conversationIdRef.current = conversationId}, [conversationId]);
  useEffect(() => {workspaceMissingRef.current = false}, [workspace?.id]);
  useEffect(() => {
    const count = [...unreadIdsRef.current].filter(id => !seenUnreadIdsRef.current.has(id)).length;
    if (count) onUnreadMessagesChange?.(count);
  });
  const clearUnreadMessages = useCallback(() => {
    unreadIdsRef.current.forEach(id => seenUnreadIdsRef.current.add(id));
    setUnreadMessages([]);
    onUnreadMessagesChange?.(0);
  }, [onUnreadMessagesChange]);
  const onConversationOpen = useCallback(() => {
    if (window.localStorage.getItem('jd-unread-cleared') === '1') {
      clearUnreadMessages();
      window.localStorage.removeItem('jd-unread-cleared');
    }
  }, [clearUnreadMessages]);
  const showToast = useCallback(message => {setToastMessage(message); window.setTimeout(() => setToastMessage(null), 2400)}, []);
  const changeModel = useCallback(value => {
    if (onModelPreferenceChange) onModelPreferenceChange(value);
    else {setSelectedModel(value); setLocalModel(value)}
  }, [onModelPreferenceChange]);

  useEffect(() => {
    let active = true;
    const businessId = isBusiness(activeBusiness) ? activeBusiness.id : null;
    setLoadingDocs(true);
    getWorkspaceDocuments({limit: 100, businessId}).then(({data}) => {
      if (active) {setDocsCount(data?.length || 0); setLoadingDocs(false)}
    }).catch(() => {if (active) setLoadingDocs(false)});
    return () => {active = false};
  }, [activeBusiness?.id]);

  useEffect(() => {
    const workspaceId = workspace?.id;
    if (!workspaceId || !conversationId) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }
    let active = true;
    setMessagesLoading(true);
    setConversationMissing(false);
    const loadMessages = async () => {
      const [{data: ownedConversation, error: conversationError}, {data, error}] = await Promise.all([
        supabase.from('conversations').select('id').eq('id', conversationId).eq('workspace_id', workspaceId).maybeSingle(),
        supabase.from('messages').select('*').eq('conversation_id', conversationId).order('created_at', {ascending: true})
      ]);
      if (!active) return;
      if (conversationError || error) {
        setMessages([]);
        setConversationMissing(true);
        setMessagesLoading(false);
        toast.error('Unable to load this conversation.');
        return;
      }
      if (!ownedConversation) {
        setMessages([]);
        setConversationMissing(true);
        setMessagesLoading(false);
        return;
      }
      const nextMessages = data || [];
      const previous = messagesRef.current;
      const previousIds = new Set(previous.map(message => message.id));
      if (previous.length && isNearBottom()) {
        nextMessages.filter(message => !previousIds.has(message.id) && message.role === 'assistant').forEach(message => {
          if (!seenUnreadIdsRef.current.has(message.id)) unreadIdsRef.current.add(message.id);
        });
        setUnreadMessages(nextMessages.filter(message => unreadIdsRef.current.has(message.id) && !seenUnreadIdsRef.current.has(message.id)).map(message => message.id));
      }
      setMessages(nextMessages);
      setMessagesLoading(false);
    };
    loadMessages().catch(() => {
      if (!active) return;
      setMessages([]);
      setConversationMissing(true);
      setMessagesLoading(false);
      toast.error('Unable to load this conversation.');
    });
    const channel = supabase.channel(`messages:${conversationId}`)
      .on('postgres_changes', {event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}`}, payload => {
        if (payload.eventType === 'UPDATE') {
          const updated = payload.new;
          setMessages(previous => previous.map(message => message.id === updated.id ? {...message, ...updated} : message));
          return;
        }
        loadMessages();
      })
      .subscribe();
    return () => {active = false; supabase.removeChannel(channel)};
  }, [workspace?.id, conversationId, isNearBottom, onConversationOpen]);

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    if (scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const start = container.scrollTop;
      const target = container.scrollHeight - container.clientHeight;
      if (behavior === 'instant' || target <= start) {container.scrollTop = target; return}
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {container.scrollTop = target; return}
      const distance = target - start;
      const duration = Math.min(700, Math.max(300, Math.abs(distance) * 0.4));
      const startTime = performance.now();
      const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const step = now => {
        const elapsed = Math.min((now - startTime) / duration, 1);
        container.scrollTop = start + distance * ease(elapsed);
        if (elapsed < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }, []);
  const handleScroll = useCallback(() => {
    const nearBottom = isNearBottom();
    setShowScrollButton(!nearBottom);
    if (nearBottom && unreadIdsRef.current.size) handleMessagesRead();
  }, [isNearBottom]);

  const handleMessagesRead = useCallback(() => {
    if (markReadTimerRef.current) window.clearTimeout(markReadTimerRef.current);
    markReadTimerRef.current = window.setTimeout(() => {
      unreadIdsRef.current.forEach(id => seenUnreadIdsRef.current.add(id));
      setUnreadMessages([]);
      onMessagesRead?.();
    }, 150);
  }, [onMessagesRead]);

  useEffect(() => {
    const handleMouseMove = event => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const nearBottom = rect.bottom - event.clientY < 140;
      if (nearBottom && event.clientY >= rect.top && event.clientY <= rect.bottom && unreadIdsRef.current.size) handleMessagesRead();
    };
    window.addEventListener('mousemove', handleMouseMove, {passive: true});
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [handleMessagesRead]);

  useEffect(() => {
    if (isNearBottom()) {
      scrollToBottom('instant');
      if (unreadIdsRef.current.size) handleMessagesRead();
    }
  }, [messages, isNearBottom, scrollToBottom, handleMessagesRead]);

  useEffect(() => {if (toastMessage) toast(toastMessage)}, [toastMessage]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const computed = window.getComputedStyle(el);
    const maxHeight = Number.parseFloat(computed.maxHeight) || 152;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [input]);
  useEffect(() => {
    const handler = event => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(event.target)) setViewMenuOpen(false);
      if (modelMenuRef.current && !modelMenuRef.current.contains(event.target)) setModelMenuOpen(false);
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target)) setContextMenuOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  useEffect(() => () => {
    if (markReadTimerRef.current) window.clearTimeout(markReadTimerRef.current);
    if (inputTimerRef.current) window.clearTimeout(inputTimerRef.current);
  }, []);

  const visibleMessages = useMemo(() => selectedView === 'Plan only' ? messages.filter(m => m.role === 'assistant' && (m.metadata?.executionPlan || m.metadata?.execution?.planId)) : messages, [messages, selectedView]);
  const hasMessages = visibleMessages.length > 0;
  const latestExecutionMessage = useMemo(() => [...messages].reverse().find(m => m.metadata?.execution), [messages]);
  const activeExecutionMessage = useMemo(() => {
    if (activePlanId) return messages.find(m => m.metadata?.execution?.planId === activePlanId) || latestExecutionMessage;
    return latestExecutionMessage;
  }, [activePlanId, messages, latestExecutionMessage]);
  const activeExecution = activeExecutionMessage?.metadata?.execution;
  const activeExecutionPlanId = activeExecution?.planId;
  const activeExecutionSteps = activeExecution?.steps;
  const handlePlanUpdate = useCallback((planId, stepId, status, actualSteps) => {
    const steps = actualSteps || activeExecutionSteps;
    if (!steps) return;
    setMessages(prev => prev.map(message => {
      if (message.metadata?.execution?.planId !== planId) return message;
      return {...message, metadata: {...message.metadata, execution: {...message.metadata.execution, steps: steps.map(s => s.id === stepId ? {...s, status} : s)}}};
    }));
  }, [activeExecutionSteps]);
  const handleCompletePlan = useCallback(async planId => {
    let conversationId = null;
    setMessages(prev => prev.map(message => {
      if (message.metadata?.execution?.planId !== planId) return message;
      conversationId = message.conversation_id;
      return {...message, metadata: {...message.metadata, execution: {...message.metadata.execution, status: 'completed'}}};
    }));
    if (!conversationId || workspaceMissingRef.current) return;
    const {data: message} = await supabase.from('messages').select('id, metadata').eq('conversation_id', conversationId).contains('metadata', {execution: {planId}}).maybeSingle();
    if (message) await supabase.from('messages').update({metadata: {...message.metadata, execution: {...message.metadata.execution, status: 'completed'}}}).eq('id', message.id);
  }, []);
  const handleExportPlan = useCallback(async execution => {
    if (!execution) return;
    const date = new Date().toISOString().slice(0, 10);
    const safeName = (value, fallback) => String(value || fallback).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || fallback;
    const business = safeName(activeBusinessRef.current?.name || workspace?.name, 'james-denning');
    const prefix = `${business}-plan-${date}-${String(execution.planId).slice(0, 8)}`;
    const printFallback = (content, title) => {
      const popup = window.open('', '_blank');
      if (!popup) {toast.error('Allow pop-ups to export this plan.'); return}
      popup.document.write(`<pre style="font:14px/1.6 system-ui;padding:24px;white-space:pre-wrap">${content.replace(/[&<>]/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[character]))}</pre>`);
      popup.document.title = title;
      popup.document.close(); popup.focus(); popup.print();
    };
    try {
      const markdown = `# ${execution.objective || 'Workforce plan'}\n\n` +
        `Exported: ${new Date().toLocaleString()}\n\n` +
        (execution.steps || []).map((step, index) => {
          const specialist = step.specialistName || step.specialist?.name || step.agent || 'Unassigned';
          const status = step.status || 'pending';
          const dependencies = (step.dependsOn || step.dependencies || []).join(', ') || 'None';
          return `## ${index + 1}. ${step.name || step.title || 'Step'}\n\n- **Status:** ${status}\n- **Owner:** ${specialist}\n- **Depends on:** ${dependencies}\n\n${step.description || ''}`;
        }).join('\n\n');
      const {data: blob, error} = await supabase.storage.from('exports').download(`${prefix}.md`);
      if (error || !blob) {printFallback(markdown, `${prefix}.md`); return}
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = `${prefix}.md`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {toast.error('Unable to export this plan right now.')}
  }, [workspace?.name]);
  const handleExportConversation = useCallback(async () => {
    if (!messagesRef.current.length || exportingConversation) return;
    setExportingConversation(true);
    setContextMenuOpen(false);
    try {
      const safeName = (value, fallback) => String(value || fallback).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || fallback;
      const date = new Date().toISOString().slice(0, 10);
      const filename = `${safeName(activeBusiness?.name || workspace?.name, 'james-denning')}-conversation-${date}.md`;
      const markdown = messagesRef.current.map(message => `## ${message.role === 'user' ? 'You' : 'James-Denning'}\n\n${message.content || ''}\n`).join('\n');
      const {data: blob, error} = await supabase.storage.from('exports').download(filename);
      if (error || !blob) {toast.error('Conversation export is not available in the exports bucket yet.'); return}
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {toast.error('Unable to export this conversation right now.')}
    finally {setExportingConversation(false)}
  }, [activeBusiness?.name, exportingConversation, workspace?.name]);

  const handleFileSelect = async event => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (workspaceMissingRef.current) {setAttachmentError('This workspace is no longer available.'); return}
    if (attachments.length + files.length > AttachmentMeta.MAX_FILES_PER_MESSAGE) {
      setAttachmentError(`You can attach up to ${AttachmentMeta.MAX_FILES_PER_MESSAGE} files per message.`);
      return;
    }
    setAttachmentError('');
    setUploadingAttachments(true);
    setAttachmentProgress({completed: 0, total: files.length, name: files[0]?.name || ''});
    try {
      const uploaded = await uploadWorkspaceAttachments({
        files,
        existingCount: attachments.length,
        workspaceId: workspace?.id,
        businessId: isBusiness(activeBusinessRef.current) ? activeBusinessRef.current.id : null,
        onProgress: setAttachmentProgress
      });
      setAttachments(previous => [...previous, ...uploaded]);
      if (files.some(file => file.type.startsWith('image/') || AttachmentMeta.extensionFor(file.name) === 'pdf') && !vision.enabledFor(currentModel)) {
        toast('Images and PDFs need a vision-capable model. Other supported files will still use their extracted text.');
      }
    } catch (error) {
      setAttachmentError(error?.message || 'The selected files could not be uploaded.');
    } finally {
      setUploadingAttachments(false);
      setAttachmentProgress({completed: 0, total: 0, name: ''});
    }
  };
  const removeAttachment = index => {setAttachments(prev => prev.filter((_, i) => i !== index)); setAttachmentError('')};

  const sendMessage = useCallback(async (messageText, overrideAttachments, specialistOverride, businessOverride) => {
    const currentInput = inputRef.current;
    const text = (typeof messageText === 'string' ? messageText : currentInput).trim();
    const files = overrideAttachments || attachments;
    const activeSpecialist = specialistOverride || selectedSpecialist;
    const activeBusiness = businessOverride !== undefined ? businessOverride : activeBusinessRoute;
    if ((!text && !files.length) || sendingRef.current || uploadingAttachments || workspaceMissingRef.current) return;
    const readyFiles = files.filter(file => file.status === 'ready');
    if (files.some(file => file.status === 'uploading') || readyFiles.length !== files.length) {
      setAttachmentError('Wait for attachments to finish uploading, or remove failed attachments before sending.');
      return;
    }
    setSending(true);
    setInput('');
    setAttachments([]);
    setAttachmentError('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    const business = isBusiness(activeBusiness) ? activeBusiness : null;
    let activeConversationId = conversationId;
    let createdConversation = false;
    try {
      if (!activeConversationId) {
        const title = text ? text.slice(0, 60) : files.length === 1 ? files[0].name : `${files.length} attachments`;
        const {data: conversation, error: conversationError} = await supabase.from('conversations').insert({
          title,
          workspace_id: workspace?.id,
          business_id: business?.id || null,
          ...(activeSpecialist?.id ? {specialist_id: activeSpecialist.id} : {})
        }).select('id').single();
        if (conversationError) {
          if (conversationError.code === 'PGRST116' || conversationError.status === 406) {
            workspaceMissingRef.current = true;
            setInput(text); setAttachments(files);
            setAttachmentError('This workspace is no longer available. Refresh and sign in again.');
            return;
          }
          throw conversationError;
        }
        activeConversationId = conversation.id;
        createdConversation = true;
        setConversationId(activeConversationId);
        conversationIdRef.current = activeConversationId;
      }
      const userAttachments = readyFiles.map(file => AttachmentMeta.toDatabase(file, {messageId: null}));
      const {data: savedUserMessage, error: userMessageError} = await supabase.from('messages').insert({
        conversation_id: activeConversationId,
        role: 'user',
        content: text,
        attachments: userAttachments,
        ...(business?.id ? {business_id: business.id} : {})
      }).select('*').single();
      if (userMessageError) throw userMessageError;
      if (savedUserMessage?.id && userAttachments.length) {
        const linkedAttachments = userAttachments.map(file => ({...file, message_id: savedUserMessage.id, messageId: savedUserMessage.id}));
        const {error: linkError} = await supabase.from('messages').update({attachments: linkedAttachments}).eq('id', savedUserMessage.id);
        if (linkError) toast.error('Message sent, but attachment links could not be updated.');
        savedUserMessage.attachments = linkedAttachments;
      }
      const userMessage = savedUserMessage || {
        id: `user-${Date.now()}`,
        role: 'user',
        content: text,
        attachments: userAttachments,
        created_at: new Date().toISOString(),
        conversation_id: activeConversationId
      };
      setMessages(prev => [...prev, userMessage]);
      window.setTimeout(() => scrollToBottom(), 50);

      const routing = routeMessage({text, specialist: activeSpecialist, business});
      const skill = routing.skill;
      const skillId = skill?.skillId || skill?.id || 'operating';
      const skillConfig = skill || OPERATING_SKILL;
      const endpoint = skillConfig.endpoint;
      if (!endpoint) {
        const errorMessage = {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: skillConfig.disabledReason || 'This capability is not available. Your message and attachments are saved; choose an available specialist or try again.',
          metadata: {error: true, errorCode: 'skill_unavailable', retryable: false, capability: skillConfig.type},
          created_at: new Date().toISOString()
        };
        await supabase.from('messages').insert({conversation_id: activeConversationId, role: 'assistant', content: errorMessage.content, metadata: errorMessage.metadata});
        setMessages(prev => [...prev, errorMessage]);
        return;
      }

      let token = session?.access_token;
      if (!token) {
        const {data: sessionData} = await supabase.auth.getSession();
        token = sessionData?.session?.access_token;
      }
      if (!token) throw new Error('Your session has expired. Please sign in again before sending another message.');

      const placeholderId = `assistant-${Date.now()}`;
      setMessages(prev => [...prev, {
        id: placeholderId,
        role: 'assistant',
        content: '',
        created_at: new Date().toISOString(),
        metadata: {processing: true, capability: routing.mode}
      }]);
      const history = messagesRef.current
        .filter(message => message.id !== placeholderId && message.content && !message.metadata?.error)
        .slice(-20)
        .map(message => ({role: message.role, content: message.content}));
      const {data: {user}} = await supabase.auth.getUser();
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({
          message: text || (files.length ? `Review the attached ${files.length === 1 ? 'file' : 'files'}.` : ''),
          history,
          conversationId: activeConversationId,
          workspaceId: workspace?.id,
          businessId: business?.id || null,
          specialistId: activeSpecialist?.id || null,
          userId: user?.id,
          model: currentModel,
          skill: skillConfig,
          attachments: readyFiles.map(file => AttachmentMeta.toPayload(file)),
          multiAgent: multiAgentMode,
          specialists: activeSpecialist ? [activeSpecialist] : [],
          businessContext: business || null
        })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const error = new Error(result?.error || result?.message || `James-Denning could not answer (HTTP ${response.status}).`);
        error.code = result?.code || `http_${response.status}`;
        error.retryable = result?.retryable ?? response.status >= 500;
        error.metadata = result?.metadata;
        throw error;
      }
      if (result?.error || result?.success === false) {
        const error = new Error(result.error || result.message || 'James-Denning could not complete this request.');
        error.code = result.code || 'request_failed';
        error.retryable = result.retryable ?? false;
        error.metadata = result.metadata;
        throw error;
      }

      const assistantContent = result?.content || result?.response || 'I could not generate a response. Please try again.';
      const assistantMetadata = {...(result?.metadata || {})};
      delete assistantMetadata.processing;
      const assistantMessage = {
        id: result?.messageId || placeholderId,
        role: 'assistant',
        content: assistantContent,
        metadata: assistantMetadata,
        created_at: new Date().toISOString()
      };
      setMessages(prev => prev.map(message => message.id === placeholderId ? assistantMessage : message));
      if (!result?.messageId) {
        const {data: persisted, error: persistError} = await supabase.from('messages').insert({
          conversation_id: activeConversationId,
          role: 'assistant',
          content: assistantContent,
          metadata: assistantMetadata,
          ...(business?.id ? {business_id: business.id} : {})
        }).select('*').single();
        if (persistError) toast.error('The response arrived, but it could not be saved to this conversation.');
        else if (persisted) setMessages(prev => prev.map(message => message.id === placeholderId ? persisted : message));
      }
      if (result?.execution?.planId) setActivePlanId(result.execution.planId);
      if (createdConversation || text) await touchConversation(activeConversationId);
    } catch (error) {
      const isWorkspaceMissing = error?.code === 'PGRST116' || error?.status === 406;
      if (isWorkspaceMissing) workspaceMissingRef.current = true;
      const content = isWorkspaceMissing
        ? 'This workspace is no longer available. Refresh and sign in again. Your message and attachments were not sent.'
        : error?.message || 'The response could not be completed. Your conversation is saved; please try again.';
      const metadata = {
        error: true,
        errorCode: error?.code || 'request_failed',
        retryable: isWorkspaceMissing ? false : error?.retryable ?? true,
        originalMessage: text,
        originalAttachments: readyFiles.map(file => AttachmentMeta.toDatabase(file, {messageId: null})),
        ...(error?.metadata || {})
      };
      setMessages(prev => {
        const withoutPlaceholder = prev.filter(message => !message.metadata?.processing);
        return [...withoutPlaceholder, {
          id: `error-${Date.now()}`,
          role: 'assistant',
          content,
          metadata,
          created_at: new Date().toISOString()
        }];
      });
      if (activeConversationId) {
        const {error: persistError} = await supabase.from('messages').insert({conversation_id: activeConversationId, role: 'assistant', content, metadata});
        if (persistError) toast.error('The error could not be saved to this conversation.');
        await touchConversation(activeConversationId);
      }
    } finally {
      setSending(false);
      setTimeout(() => scrollToBottom(), 100);
    }
  }, [attachments, conversationId, currentModel, multiAgentMode, scrollToBottom, selectedSpecialist, activeBusinessRoute, session?.access_token, uploadingAttachments, workspace?.id, touchConversation]);
  sendMessageRef.current = sendMessage;

  useEffect(() => {
    if (initialMessage && !initialMessageSentRef.current && !initialConversationId) {
      initialMessageSentRef.current = true;
      setInput(initialMessage);
      if (initialSpecialist) setSelectedSpecialist(initialSpecialist);
      if (initialBusinessContext) setActiveBusinessRoute(initialBusinessContext);
      if (initialSkill) setSkillLaunchRequest({skill: initialSkill, attachments: initialAttachments || []});
      else if (initialAttachments?.length) setAttachments(initialAttachments);
      if (initialResearch) setResearchLaunchRequest(initialResearch);
      if (initialMessage && !initialAttachments?.length && !initialSkill && !initialResearch) {
        setTimeout(() => sendMessageRef.current?.(initialMessage, [], initialSpecialist, initialBusinessContext), 120);
      }
    }
  }, [initialMessage, initialAttachments, initialSpecialist, initialBusinessContext, initialSkill, initialResearch, initialConversationId]);
  useEffect(() => {
    if (isBusiness(activeBusiness) && activeBusiness.id !== activeBusinessRoute?.id) setActiveBusinessRoute(activeBusiness);
  }, [activeBusiness?.id]);

  const handleSubmit = event => {
    event?.preventDefault();
    const specialist = selectedSpecialist;
    if (specialist && !isBusiness(activeBusinessRoute)) {
      setActiveBusinessRoute(null);
    }
    sendMessage();
  };
  const handleKeyDown = event => {
    if (event.key === 'Enter' && !event.shiftKey) {event.preventDefault(); handleSubmit()}
  };
  const handleSuggestion = suggestion => {
    setInput(suggestion.prompt);
    textareaRef.current?.focus();
  };
  const handleCopyMessage = async message => {
    try {
      await copyText(message.content);
      setCopiedMessageId(message.id);
      window.setTimeout(() => setCopiedMessageId(null), 1800);
    } catch {toast.error('Unable to copy this response.')}
  };
  const handleFeedback = async (message, value) => {
    if (String(message.id).startsWith('assistant-') || String(message.id).startsWith('error-')) return;
    const previous = feedbackState[message.id];
    const next = previous === value ? null : value;
    setFeedbackState(state => ({...state, [message.id]: next}));
    const metadata = {...(message.metadata || {}), feedback: next};
    const {error} = await supabase.from('messages').update({metadata}).eq('id', message.id);
    if (error) {
      setFeedbackState(state => ({...state, [message.id]: previous}));
      toast.error('Feedback could not be saved.');
    } else {
      setMessages(prev => prev.map(item => item.id === message.id ? {...item, metadata} : item));
      toast(next ? 'Feedback saved.' : 'Feedback removed.');
    }
  };
  const startEdit = message => {setEditingMessageId(message.id); setEditDraft(message.content)};
  useLayoutEffect(() => {
    if (!editingMessageId || !editTextareaRef.current) return;
    const field = editTextareaRef.current;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 240)}px`;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [editingMessageId]);
  useEffect(() => {
    if (!editingMessageId || !editTextareaRef.current) return;
    const field = editTextareaRef.current;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 240)}px`;
  }, [editDraft, editingMessageId]);
  const saveEdit = async message => {
    const content = editDraft.trim();
    if (!content || content === message.content) {setEditingMessageId(null); return}
    const {error} = await supabase.from('messages').update({content}).eq('id', message.id);
    if (error) {toast.error('Your edit could not be saved.'); return}
    setMessages(prev => prev.map(item => item.id === message.id ? {...item, content} : item));
    setEditingMessageId(null);
    setEditDraft('');
    toast('Message updated.');
  };
  const cancelEdit = () => {setEditingMessageId(null); setEditDraft('')};
  const handleRegenerate = message => {
    const index = messages.findIndex(item => item.id === message.id);
    const previousUser = [...messages.slice(0, index)].reverse().find(item => item.role === 'user');
    if (!previousUser) {toast.error('There is no earlier request to regenerate.'); return}
    sendMessage(previousUser.content, (previousUser.attachments || []).map(previewState).filter(Boolean));
  };
  const handleRetry = message => {
    const metadata = message.metadata || {};
    const files = (metadata.originalAttachments || []).map(previewState).filter(Boolean);
    sendMessage(metadata.originalMessage || '', files);
  };
  const removeSpecialist = () => {setSelectedSpecialist(null); setSkillLaunchRequest(null)};
  const removeBusiness = () => setActiveBusinessRoute(null);
  const handleSkillLaunch = ({message, attachments: files, skill}) => {
    setSkillLaunchRequest(null);
    sendMessage(message, files || [], null, activeBusinessRoute);
  };
  const handleResearchLaunch = async brief => {
    if (creatingResearch) return;
    setCreatingResearch(true);
    try {
      const {jobId} = await createClientResearchJob({brief, workspaceId: workspace?.id, businessId: isBusiness(activeBusinessRoute) ? activeBusinessRoute.id : null});
      const launchMessage = brief || 'Research this topic and return a sourced briefing with findings, evidence and recommendations.';
      await sendMessage(launchMessage, [], null, activeBusinessRoute);
      setResearchLaunchRequest(null);
      onOpenTask?.(jobId, 'research');
    } catch (error) {toast.error(error?.message || 'Research could not be started. Your brief is still here.')}
    finally {setCreatingResearch(false)}
  };
  const handleCreateBusiness = async () => {
    if (creatingBusiness) return;
    const name = window.prompt('Business name');
    if (!name?.trim()) return;
    setCreatingBusiness(true);
    try {
      const business = await businessCreate({name: name.trim(), workspaceId: workspace?.id});
      setLocalBusinesses(previous => [...previous, business]);
      setActiveBusinessRoute(business);
      setContextMenuOpen(false);
      toast('Business created and selected for this conversation.');
    } catch (error) {toast.error(error?.message || 'Business could not be created.')}
    finally {setCreatingBusiness(false)}
  };
  const handleNav = nav => {
    setActiveNav(nav);
    if (nav === 'documents') onNavigate?.('documents');
    else if (nav === 'businesses') onNavigate?.('businesses');
    else if (nav === 'team') onNavigate?.('workforce');
    else if (nav === 'chat') onNavigate?.('chat');
  };
  const handleNewChat = () => {
    setMessages([]);
    setConversationId(null);
    conversationIdRef.current = null;
    setConversationMissing(false);
    setInput('');
    setAttachments([]);
    setActivePlanId(null);
    setSelectedSpecialist(null);
    setSkillLaunchRequest(null);
    setResearchLaunchRequest(null);
    setActiveBusinessRoute(isBusiness(activeBusinessRef.current) ? activeBusinessRef.current : null);
    initialMessageSentRef.current = true;
    onNavigate?.('chat');
  };

  const composerDisabled = sending || uploadingAttachments || workspaceMissingRef.current;
  const businessOptions = useMemo(() => {
    const all = [...(Array.isArray(workspace?.businesses) ? workspace.businesses : []), ...localBusinesses];
    if (isBusiness(activeBusiness) && !all.some(item => item.id === activeBusiness.id)) all.push(activeBusiness);
    return all.filter((item, index) => item && all.findIndex(other => other.id === item.id) === index);
  }, [workspace?.businesses, localBusinesses, activeBusiness]);
  const documentCountLabel = loadingDocs ? 'Loading…' : `${docsCount} ${docsCount === 1 ? 'document' : 'documents'}`;

  return (
    <div className="workspace-shell">
      <WorkspaceSidebar activeNav={activeNav} onNavigate={handleNav} documentsCount={docsCount} workspace={workspace} session={session} onLogout={onLogout} mobileMenuOpen={mobileMenuOpen} onMobileMenu={onMobileMenu} />
      <div className="workspace-main">
        <WorkspaceTopbar title="Workspace" workspace={workspace} session={session} onNavigate={onNavigate} onLogout={onLogout} onMobileMenu={onMobileMenu} unreadCount={visibleUnreadCount} onNotificationsOpen={handleNotificationsOpen} />
        <main className="conversation-page">
          <div className="conversation-topline">
            <div>
              <div className="workspace-eyebrow">WORKSPACE / CONVERSATION</div>
              <h1>{activeBusinessRoute?.name || workspace?.name || businessName || 'Your workspace'}</h1>
            </div>
            <div className="conversation-top-actions">
              <button type="button" className="workspace-button workspace-button-secondary" onClick={handleNewChat}><Plus size={15} /> New conversation</button>
              <div className="conversation-context-menu" ref={contextMenuRef}>
                <button type="button" className="workspace-icon-button" aria-label="Conversation options" aria-expanded={contextMenuOpen} onClick={() => setContextMenuOpen(open => !open)}><Wrench size={16} /></button>
                {contextMenuOpen && <div className="conversation-context-dropdown" role="menu">
                  <button type="button" role="menuitem" disabled={!messages.length || exportingConversation} onClick={handleExportConversation}><FileText size={14} />{exportingConversation ? 'Exporting…' : 'Export conversation'}</button>
                  <button type="button" role="menuitem" disabled={creatingBusiness} onClick={handleCreateBusiness}><BriefcaseBusiness size={14} />{creatingBusiness ? 'Creating…' : 'Create business'}</button>
                </div>}
              </div>
            </div>
          </div>
          <div className={`conversation-layout ${hasMessages ? 'has-messages' : 'is-empty'}`}>
            <section className="conversation-column" aria-label="Conversation">
              {conversationMissing && <WorkspaceActivationRequired title="Conversation unavailable" message="This conversation does not belong to the active workspace or could not be loaded. Start a new conversation to continue." onNavigate={onNavigate} />}
              <div className={`conversation-scroll ${!hasMessages ? 'conversation-scroll-empty' : ''}`} ref={scrollContainerRef} onScroll={handleScroll}>
                {!hasMessages && !messagesLoading ? (
                  <div className="conversation-welcome">
                    <div className="conversation-welcome-mark"><Sparkles size={24} strokeWidth={1.5} /></div>
                    <div className="workspace-eyebrow">A WORKFORCE AT YOUR SERVICE</div>
                    <h2>What are we working on?</h2>
                    <p>Bring a question, a document, or a business objective.<br />James-Denning will organise the right work around it.</p>
                    <div className="conversation-suggestions">
                      {welcomeSuggestions.map(suggestion => {
                        const Icon = suggestion.icon;
                        return <button type="button" className="conversation-suggestion" key={suggestion.title} onClick={() => handleSuggestion(suggestion)}><span className="conversation-suggestion-icon"><Icon size={17} strokeWidth={1.5} /></span><span><strong>{suggestion.title}</strong><small>{suggestion.description}</small></span><ChevronRight size={15} /></button>;
                      })}
                    </div>
                    <div className="conversation-welcome-note"><ShieldCheck size={14} /><span>Your workspace is private. Actions stay within your permissions.</span></div>
                  </div>
                ) : (
                  <div className="conversation-messages" ref={messageListRef}>
                    {messagesLoading && <div className="conversation-loading"><Loader2 size={20} className="spin" /><span>Loading conversation…</span></div>}
                    {visibleMessages.map((message, index) => {
                      const isUser = message.role === 'user';
                      const execution = message.metadata?.execution;
                      const isEditing = editingMessageId === message.id;
                      const previousMessage = visibleMessages[index - 1];
                      const nextMessage = visibleMessages[index + 1];
                      const feedback = feedbackState[message.id] ?? message.metadata?.feedback;
                      return (
                        <React.Fragment key={message.id}>
                          {message.id === unreadMessages[0] && <div className="conversation-unread-marker" data-unread-marker="true"><span>New responses</span></div>}
                          <article className={`conversation-message ${isUser ? 'is-user' : 'is-assistant'} ${message.metadata?.error ? 'is-error' : ''}`} data-message-id={message.id}>
                            {!isUser && <div className="conversation-avatar"><Sparkles size={15} strokeWidth={1.6} /></div>}
                            <div className="conversation-message-content">
                              <div className="conversation-message-meta">
                                <span>{isUser ? 'You' : activeSpecialist?.name || 'James-Denning'}</span>
                                <time dateTime={message.created_at}>{message.created_at ? new Date(message.created_at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) : ''}</time>
                              </div>
                              {isEditing ? (
                                <div className="conversation-edit-form">
                                  <textarea ref={editTextareaRef} value={editDraft} onChange={event => setEditDraft(event.target.value)} onKeyDown={event => {if (event.key === 'Escape') cancelEdit(); if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') saveEdit(message)}} aria-label="Edit message" rows={1} />
                                  <div><button type="button" className="workspace-button workspace-button-secondary" onClick={cancelEdit}>Cancel</button><button type="button" className="workspace-button workspace-button-primary" disabled={!editDraft.trim()} onClick={() => saveEdit(message)}>Save</button></div>
                                </div>
                              ) : (
                                <div className={`conversation-bubble ${isUser ? 'conversation-bubble-user' : ''}`}>
                                  {isUser ? <p className="conversation-user-text">{message.content}</p> : message.metadata?.processing ? <ProcessingStatus specialist={activeSpecialist} status="Working on your request" /> : message.content ? <Markdown content={message.content} /> : null}
                                  <AttachmentList attachments={message.attachments || []} onPreview={preview => onOpenAttachment?.(preview)} />
                                  {message.metadata?.researchJobId && <ResearchResults jobId={message.metadata.researchJobId} workspaceId={workspace?.id} businessId={activeBusinessRoute?.id} onOpenJob={() => onOpenTask?.(message.metadata.researchJobId, 'research')} />}
                                  {execution && <ExecutionPanel execution={execution} expanded={selectedView !== 'Plan only'} onPlanUpdate={handlePlanUpdate} onComplete={handleCompletePlan} onExport={handleExportPlan} onOpenTask={onOpenTask} />}
                                  {message.metadata?.toolActivity && <ToolActivityCard activity={message.metadata.toolActivity} />}
                                  {message.metadata?.manifest && <SpecialistManifest manifest={message.metadata.manifest} />}
                                </div>
                              )}
                              {!message.metadata?.processing && !isEditing && (
                                <div className={`conversation-message-actions ${isUser ? 'conversation-message-actions-user' : ''}`}>
                                  {message.metadata?.error ? (
                                    <button type="button" className="conversation-text-action" disabled={message.metadata.retryable === false || sending} onClick={() => handleRetry(message)}><RotateCcw size={13} /> Retry</button>
                                  ) : isUser ? (
                                    <>
                                      <button type="button" className="conversation-icon-action" aria-label="Copy message" title="Copy message" onClick={() => handleCopyMessage(message)}>{copiedMessageId === message.id ? <CheckCheck size={14} /> : <Copy size={14} />}</button>
                                      <button type="button" className="conversation-icon-action" aria-label="Edit message" title="Edit message" onClick={() => startEdit(message)}><Pencil size={14} /></button>
                                    </>
                                  ) : (
                                    <>
                                      <button type="button" className="conversation-icon-action" aria-label="Copy response" title="Copy response" onClick={() => handleCopyMessage(message)}>{copiedMessageId === message.id ? <CheckCheck size={14} /> : <Copy size={14} />}</button>
                                      <button type="button" className={`conversation-icon-action ${feedback === 'up' ? 'is-selected' : ''}`} aria-label="Good response" aria-pressed={feedback === 'up'} onClick={() => handleFeedback(message, 'up')}><ThumbsUp size={14} /></button>
                                      <button type="button" className={`conversation-icon-action ${feedback === 'down' ? 'is-selected' : ''}`} aria-label="Poor response" aria-pressed={feedback === 'down'} onClick={() => handleFeedback(message, 'down')}><ThumbsDown size={14} /></button>
                                      <button type="button" className="conversation-icon-action" aria-label="Regenerate response" title="Regenerate response" disabled={sending} onClick={() => handleRegenerate(message)}><RotateCcw size={14} /></button>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </article>
                        </React.Fragment>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                )}
                {showScrollButton && <button type="button" className="conversation-scroll-bottom" aria-label="Scroll to latest message" onClick={() => {scrollToBottom(); handleMessagesRead()}}><ArrowDown size={16} /></button>}
              </div>
              <div className={`conversation-composer-wrap ${hasMessages ? 'is-docked' : 'is-centered'}`}>
                {(activeSpecialist || activeBusinessRoute || attachments.length > 0) && (
                  <div className="conversation-context-row">
                    {activeSpecialist && <div className="conversation-context-chip"><Sparkles size={13} /><span>{activeSpecialist.name}</span><button type="button" aria-label={`Remove ${activeSpecialist.name}`} onClick={removeSpecialist}><X size={13} /></button></div>}
                    {activeBusinessRoute && <div className="conversation-context-chip"><BriefcaseBusiness size={13} /><span>{activeBusinessRoute.name}</span><button type="button" aria-label={`Remove ${activeBusinessRoute.name}`} onClick={removeBusiness}><X size={13} /></button></div>}
                    {attachments.map((file, index) => <div className="conversation-attachment-chip" key={`${file.id || file.name}-${index}`}><span className="conversation-attachment-chip-icon">{file.contentType?.startsWith('image/') ? <ImageIcon size={13} /> : <FileText size={13} />}</span><span title={file.name}>{file.name}</span><small>{file.status === 'uploading' ? 'Uploading…' : AttachmentMeta.formatSize(file.size)}</small><button type="button" aria-label={`Remove ${file.name}`} onClick={() => removeAttachment(index)} disabled={file.status === 'uploading'}><X size={13} /></button></div>)}
                  </div>
                )}
                {uploadingAttachments && <div className="conversation-upload-progress" role="status"><Loader2 size={13} className="spin" /><span>Uploading {attachmentProgress.completed + 1} of {attachmentProgress.total}: {attachmentProgress.name}</span></div>}
                {attachmentError && <div className="conversation-attachment-error" role="alert"><span>{attachmentError}</span><button type="button" aria-label="Dismiss attachment error" onClick={() => setAttachmentError('')}><X size={13} /></button></div>}
                <form className={`conversation-composer ${sending ? 'is-sending' : ''}`} onSubmit={handleSubmit}>
                  <div className="conversation-composer-main">
                    <textarea ref={textareaRef} value={input} onChange={event => setInput(event.target.value)} onKeyDown={handleKeyDown} placeholder={activeSpecialist ? `Ask ${activeSpecialist.name}…` : 'Ask James-Denning anything…'} aria-label="Message James-Denning" rows={1} disabled={composerDisabled} />
                  </div>
                  <div className="conversation-composer-bottom">
                    <div className="conversation-composer-tools">
                      <button ref={setCompactAttachmentTrigger} type="button" className="conversation-tool-button" aria-label="Attach files" title="Attach files" disabled={composerDisabled || attachments.length >= AttachmentMeta.MAX_FILES_PER_MESSAGE} onClick={() => fileInputRef.current?.click()}><Paperclip size={16} /><span className="conversation-tool-label">Attach</span></button>
                      <input ref={fileInputRef} type="file" hidden multiple onChange={handleFileSelect} accept={AttachmentMeta.accept} />
                      <div className="conversation-menu-anchor" ref={modelMenuRef}>
                        <button type="button" className={`conversation-tool-button ${modelMenuOpen ? 'is-active' : ''}`} aria-expanded={modelMenuOpen} aria-haspopup="listbox" onClick={() => setModelMenuOpen(open => !open)}><CurrentModelIcon size={15} /><span>{currentModelOption.label}</span><ChevronDown size={12} /></button>
                        {modelMenuOpen && <div className="conversation-model-menu" role="listbox" aria-label="Choose model">{modelType.options.map(option => {const Icon = option.icon; const selected = option.value === currentModel; return <button type="button" role="option" aria-selected={selected} key={option.value} className={selected ? 'is-selected' : ''} onClick={() => {changeModel(option.value); setModelMenuOpen(false)}}><Icon size={15} /><span>{option.label}</span>{selected && <Check size={14} />}</button>})}</div>}
                      </div>
                      <div className="conversation-menu-anchor conversation-view-menu" ref={viewMenuRef}>
                        <button type="button" className={`conversation-tool-button ${viewMenuOpen ? 'is-active' : ''}`} aria-expanded={viewMenuOpen} aria-haspopup="listbox" onClick={() => setViewMenuOpen(open => !open)}><Activity size={15} /><span>{selectedView}</span><ChevronDown size={12} /></button>
                        {viewMenuOpen && <div className="conversation-view-options" role="listbox" aria-label="Conversation view">{viewOptions.map(option => <button type="button" role="option" aria-selected={selectedView === option} className={selectedView === option ? 'is-selected' : ''} key={option} onClick={() => {setSelectedView(option); setViewMenuOpen(false)}}>{option}{selectedView === option && <Check size={14} />}</button>)}</div>}
                      </div>
                    </div>
                    <div className="conversation-composer-submit">
                      <span className="conversation-character-count">{input.length > 0 ? `${input.length.toLocaleString()} / 12,000` : 'Enter to send'}</span>
                      {sending ? <button type="button" className="conversation-send-button is-stop" aria-label="Stop response" onClick={() => toast('The current request will finish before you can send another.')}><Square size={14} fill="currentColor" /></button> : <button type="submit" className="conversation-send-button" aria-label="Send message" disabled={composerDisabled || (!input.trim() && !attachments.length)}><ArrowUp size={17} strokeWidth={1.8} /></button>}
                    </div>
                  </div>
                </form>
                <div className="conversation-composer-note"><span>James-Denning can make mistakes. Review important work before acting.</span><span className="conversation-document-note">{documentCountLabel}</span></div>
              </div>
            </section>
            {selectedView !== 'Chat' && hasMessages && (
              <aside className="conversation-context-panel" aria-label="Work plan and context">
                <div className="conversation-context-panel-header"><div><div className="workspace-eyebrow">WORKFORCE CONTROL CENTRE</div><h2>Work in motion</h2></div><span className="conversation-live-indicator"><i />{multiAgentMode ? 'Coordinated' : 'Direct'}</span></div>
                <div className="conversation-context-panel-body">
                  {activeExecution ? <ExecutionPanel execution={activeExecution} expanded onPlanUpdate={handlePlanUpdate} onComplete={handleCompletePlan} onExport={handleExportPlan} onOpenTask={onOpenTask} /> : <div className="conversation-context-empty"><div className="conversation-context-empty-icon"><Activity size={20} strokeWidth={1.5} /></div><h3>A clear view of the work</h3><p>When a request needs coordination, the plan, owners and progress will appear here.</p></div>}
                  {activeSpecialist && <div className="conversation-context-section"><div className="workspace-eyebrow">ACTIVE SPECIALIST</div><div className="conversation-specialist-card"><div className="conversation-specialist-avatar"><Sparkles size={16} /></div><div><strong>{activeSpecialist.name}</strong><p>{activeSpecialist.role || activeSpecialist.description || 'Specialist support for this workspace.'}</p></div></div></div>}
                  {activeBusinessRoute && <div className="conversation-context-section"><div className="workspace-eyebrow">BUSINESS CONTEXT</div><div className="conversation-business-card"><BriefcaseBusiness size={16} /><div><strong>{activeBusinessRoute.name}</strong><p>{activeBusinessRoute.description || 'Requests and documents stay connected to this business.'}</p></div></div></div>}
                  <div className="conversation-context-section conversation-permission-note"><ShieldCheck size={15} /><div><strong>Permission-aware by default</strong><p>Specialists only work within the access you give them. Important actions remain reviewable.</p></div></div>
                </div>
              </aside>
            )}
          </div>
        </main>
      </div>
      {skillLaunchRequest && <SkillLaunchModal skill={activeSkill} initialMessage={initialMessage} initialAttachments={activeSkillAttachments} workspace={workspace} business={activeBusinessRoute} specialist={selectedSpecialist} enabledSkills={enabledSkills} onLaunch={handleSkillLaunch} onClose={() => setSkillLaunchRequest(null)} />}
      {researchLaunchRequest && <ResearchBriefModal initialBrief={typeof researchLaunchRequest === 'string' ? researchLaunchRequest : researchLaunchRequest?.brief} workspace={workspace} business={activeBusinessRoute} submitting={creatingResearch} onSubmit={handleResearchLaunch} onClose={() => setResearchLaunchRequest(null)} />}
    </div>
  );
}

export default ChatHome;

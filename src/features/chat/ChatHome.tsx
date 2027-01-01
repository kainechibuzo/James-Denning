import { useCallback, useEffect, useState } from "react";
import { Archive, Code2, Gauge, History, PanelRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useAction, useApp, useQuery } from "../../data/context";
import { Button, Confirm, Form, IconButton, Load, Modal, Status, Tabs, when } from "../../ui/kit";
import { cn } from "../../utils/cn";
import { ChatPanel } from "./ChatPanel";
import { CodeStudioPanel } from "./CodeStudio";

export function ConversationList({ current, onPick, scope, scopeId, bump, onOpenCodeEditor }: { current?: string; onPick: (id?: string) => void; scope?: string; scopeId?: string; bump?: unknown; onOpenCodeEditor?: () => void }) {
  const { invoke } = useApp();
  const act = useAction();
  const [items, setItems] = useState<any[]>([]);
  const [cursor, setCursor] = useState<any>(null);
  const [error, setError] = useState<string>();
  const [edit, setEdit] = useState<{ c: any; kind: "rename" | "delete" }>();
  const load = useCallback(async (from?: any) => {
    try {
      const r = await invoke("historyList", { cursor: from ?? null, scope: scope ?? null, scopeId: scopeId ?? null });
      setItems((prev) => (from ? [...prev, ...(r.items ?? [])] : (r.items ?? []))); setCursor(r.nextCursor); setError(undefined);
    } catch (e) { setError((e as Error).message); }
  }, [invoke, scope, scopeId]);
  useEffect(() => { void load(); }, [load, bump, current]);
  return (
    <div className="flex h-full flex-col">
      <div className="p-2"><Button variant="dark" icon={Plus} className="w-full" onClick={() => onPick(undefined)}>New conversation</Button></div>
      <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2">
        {items.map((c) => (
          <li key={c.id} className={cn("group flex items-center rounded-xl", current === c.id ? "bg-sunken" : "hover:bg-sunken/60")}>
            <button className="min-w-0 flex-1 px-3 py-2 text-left" onClick={() => onPick(c.id)} aria-current={current === c.id}>
              <span className="block truncate text-sm font-medium">{c.title}</span>
              <span className="block text-[11px] text-muted">{c.scope ?? "workspace"} · {when(c.updatedAt)}</span>
            </button>
            <span className="hidden group-focus-within:flex group-hover:flex">
              <IconButton icon={Pencil} size={13} label="Rename" onClick={() => setEdit({ c, kind: "rename" })} />
              <IconButton icon={Archive} size={13} label="Archive" onClick={async () => { if (await act.run("convArchive", { conversationId: c.id, archive: true }, "Archived")) { if (current === c.id) onPick(); void load(); } }} />
              <IconButton icon={Trash2} size={13} label="Delete" onClick={() => setEdit({ c, kind: "delete" })} />
            </span>
          </li>
        ))}
        {error && <li className="p-3 text-xs text-bad">{error}</li>}
        {!error && !items.length && <li className="p-3 text-xs text-muted">No conversations yet.</li>}
        {cursor != null && <li><Button size="sm" variant="ghost" className="w-full" onClick={() => load(cursor)}>Load older</Button></li>}
        {onOpenCodeEditor && (
          <li className="mt-3 border-t border-line pt-2">
            <button type="button" onClick={onOpenCodeEditor} className="flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-sunken/60">
              <Code2 size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <span className="min-w-0">
                <span className="block font-medium">Code editor</span>
                <span className="block text-[11px] text-muted">Edit your website code and preview it live.</span>
              </span>
            </button>
          </li>
        )}
      </ul>
      {edit?.kind === "rename" && (
        <Modal title="Rename" onClose={() => setEdit(undefined)}>
          <Form fields={[{ name: "title", label: "Title", required: true, initial: edit.c.title }]} busy={act.busy}
            onSubmit={async (v) => { if (await act.run("convRename", { conversationId: edit.c.id, title: v.title })) { setEdit(undefined); void load(); } }} />
        </Modal>
      )}
      {edit?.kind === "delete" && (
        <Confirm title="Delete conversation?" danger confirmLabel="Delete" busy={act.busy} body={`“${edit.c.title}” will be removed.`} onClose={() => setEdit(undefined)}
          onConfirm={async () => { if (await act.run("convDelete", { conversationId: edit.c.id, delete: true }, "Deleted")) { if (current === edit.c.id) onPick(); setEdit(undefined); void load(); } }} />
      )}
    </div>
  );
}

export function ChatHome() {
  const { nav, toast } = useApp();
  const [current, setCurrent] = useState<string | undefined>(nav.params.conversationId);
  const [conversationBump, setConversationBump] = useState(0);
  const refreshConversations = useCallback(() => setConversationBump((n) => n + 1), []);
  const [panelKey, setPanelKey] = useState(0);
  const [history, setHistory] = useState(false);
  const [tools, setTools] = useState(false);
  const [codeEditor, setCodeEditor] = useState(false);
  const [siteId, setSiteId] = useState<string | undefined>(undefined);
  // Keep ?conversationId in step with the conversation on screen so a refresh
  // reopens it, and a stale id never survives in the address bar.
  const syncConversationUrl = useCallback((id?: string) => {
    const url = new URL(location.href);
    if (id) url.searchParams.set("conversationId", id); else url.searchParams.delete("conversationId");
    window.history.replaceState({}, "", url.pathname + url.search);
  }, []);
  const selectConversation = useCallback((id?: string) => { setCurrent(id); syncConversationUrl(id); }, [syncConversationUrl]);
  const missingConversation = useCallback(() => {
    selectConversation(undefined);
    toast("That conversation is no longer available. Started a new one.", "info");
  }, [selectConversation, toast]);
  const pick = (id?: string) => { selectConversation(id); setPanelKey((k) => k + 1); setHistory(false); };
  const openStudio = (id?: string) => { setSiteId(id); setCodeEditor(true); };
  return (
    <div className="flex h-full min-h-0">
      <aside className="hidden w-60 shrink-0 border-r border-line xl:block"><ConversationList current={current} onPick={pick} bump={conversationBump} onOpenCodeEditor={() => openStudio()} /></aside>
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-between px-2">
          <Button size="sm" icon={History} className="pointer-events-auto xl:invisible" onClick={() => setHistory(true)}>History</Button>
          <div className="pointer-events-auto flex gap-1">
            <Button size="sm" icon={Code2} onClick={() => setCodeEditor(true)}>Code</Button>
            <Button size="sm" icon={PanelRight} onClick={() => setTools(true)}>Tools</Button>
          </div>
        </div>
        <div className="h-full pt-10"><ChatPanel key={panelKey} conversationId={current} onConversation={selectConversation} onMissingConversation={missingConversation} onSettled={refreshConversations} initialPrompt={nav.params.prompt} initialWebsiteEditor={nav.params.websiteEditor} initialMode={nav.params.executionMode} onOpenCodeEditor={() => openStudio()} onOpenSiteProject={(id) => openStudio(id)} /></div>
      </div>
      {history && <Modal title="History" drawer onClose={() => setHistory(false)}><div className="h-[75vh]"><ConversationList current={current} onPick={pick} bump={conversationBump} onOpenCodeEditor={() => { setHistory(false); setCodeEditor(true); }} /></div></Modal>}
      {tools && <Tools onClose={() => setTools(false)} />}
      {codeEditor && <CodeStudioPanel siteId={siteId} onClose={() => { setCodeEditor(false); setSiteId(undefined); }} />}
    </div>
  );
}

function Tools({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState("runs");
  return (
    <Modal title="Conversation tools" drawer onClose={onClose}>
      <Tabs value={tab} onChange={setTab} tabs={[["runs", "Runs"], ["review", "Review"], ["connectors", "Connectors"], ["team", "Workforce"], ["depts", "Departments"], ["usage", "Usage"]]} />
      {tab === "runs" && <RunsTool />}
      {tab === "review" && <ReviewTool />}
      {tab === "connectors" && <ConnectorsTool onClose={onClose} />}
      {tab === "team" && <TeamTool />}
      {tab === "depts" && <DeptTool />}
      {tab === "usage" && <UsageTool />}
    </Modal>
  );
}
const Row = ({ title, sub, status }: { title: string; sub?: string; status?: string }) => (
  <div className="flex items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm"><div className="min-w-0"><p className="truncate font-medium">{title}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</div>{status && <Status value={status} />}</div>
);
function RunsTool() {
  const q = useQuery("execRuns");
  return <Load q={q}>{(d: any) => <div className="space-y-2">{d.items.map((r: any) => <Row key={r.id} title={r.title} sub={`${r.steps?.join(" → ")}`} status={r.status} />)}</div>}</Load>;
}
function ReviewTool() {
  const q = useQuery("approvals");
  return <Load q={q}>{(d: any) => <div className="space-y-2">{d.items.map((a: any) => <Row key={a.id} title={`${a.provider} · ${a.tool}`} sub={JSON.stringify(a.args)} status={a.status} />)}</div>}</Load>;
}
function ConnectorsTool({ onClose }: { onClose: () => void }) {
  const q = useQuery("connectors");
  const { go, role } = useApp();
  return <Load q={q}>{(d: any) => (
    <div className="space-y-2">
      {d.items.filter((c: any) => c.status === "connected").map((c: any) => <Row key={c.id} title={c.name} sub={c.grant.replace("_", " ")} status={c.status} />)}
      {!d.items.some((c: any) => c.status === "connected") && <p className="text-sm text-muted">No connections confirmed.</p>}
      {(role === "admin" || role === "owner") && <Button onClick={() => { onClose(); go("settings", { tab: "connect" }); }}>Manage in JD Connect</Button>}
    </div>
  )}</Load>;
}
function TeamTool() {
  const q = useQuery("workforce");
  return <Load q={q}>{(d: any) => <div className="space-y-2">{d.items.map((w: any) => <Row key={w.id} title={w.name} sub={w.team} status={w.status} />)}</div>}</Load>;
}
function DeptTool() {
  const q = useQuery("tasks");
  return <Load q={q}>{(d: any) => {
    const by: Record<string, number> = {};
    d.items.filter((t: any) => t.status !== "completed").forEach((t: any) => (by[t.department] = (by[t.department] ?? 0) + 1));
    return <div className="space-y-2">{Object.entries(by).map(([k, n]) => <Row key={k} title={k} sub={`${n} open task${n > 1 ? "s" : ""}`} />)}</div>;
  }}</Load>;
}
function UsageTool() {
  const q = useQuery("usage");
  return <Load q={q}>{(d: any) => (
    <div className="space-y-2">
      <Row title={`${d.credits} work credits`} sub="Available for specialist rounds" />
      <Row title={`${d.rounds} rounds delivered`} />
      <Row title={`${d.shadowMinutes} active minutes`} sub="Shadow ledger — not payable" />
      <p className="flex items-center gap-1 text-xs text-muted"><Gauge size={13} />Platform subscription is billed separately.</p>
    </div>
  )}</Load>;
}

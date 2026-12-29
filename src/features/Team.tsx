// Team room: invites with roles, small team chat, memos and the workspace's own agent key.
import { useCallback, useEffect, useState } from "react";
import { Info, KeyRound, NotebookPen, Send, Trash2, UserPlus } from "lucide-react";
import { useAction, useApp } from "../data/context";
import { Button, Card, Empty, Field, Notice, Page, Tabs } from "../ui/kit";
import { cn } from "../utils/cn";

const ROLE_OPTIONS = ["admin", "manager", "staff", "finance", "hr", "contractor", "viewer"];
const PROVIDERS: [string, string][] = [["openrouter", "OpenRouter"], ["nvidia_nim", "NVIDIA NIM"], ["wekoya", "Wekoya"]];

const when = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return d.toLocaleDateString();
};

type TeamData = {
  canManage: boolean;
  you: { id: string; name: string; role: string };
  members: { id: string; name: string; email: string; role: string; isYou: boolean }[];
  messages: { id: string; authorId: string; authorName: string; body: string; at?: string; mine: boolean }[];
  memos: { id: string; title: string; body: string; authorName: string; updatedAt?: string }[];
  invites: { id: string; email: string; role: string; status: string; createdAt?: string }[];
  key: { provider: string; masked: string; model: string; baseUrl: string; updatedAt?: string } | null;
};

export function Team() {
  const { invoke } = useApp();
  const act = useAction();
  const [tab, setTab] = useState("chat");
  const [data, setData] = useState<TeamData>();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState("");
  const [memoTitle, setMemoTitle] = useState("");
  const [memoBody, setMemoBody] = useState("");
  const [editingMemo, setEditingMemo] = useState<string>();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("staff");
  const [inviteNote, setInviteNote] = useState<{ text: string; link?: string; bad?: boolean }>();
  const [keyProvider, setKeyProvider] = useState("openrouter");
  const [keyValue, setKeyValue] = useState("");
  const [keyModel, setKeyModel] = useState("");
  const [keyBase, setKeyBase] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await invoke("teamGet", {});
      if (r?.ok === false) { setError(String(r.error || "Could not load the team room.")); return; }
      setData(r as TeamData); setError(undefined);
      if (r?.key) { setKeyProvider(r.key.provider || "openrouter"); setKeyModel(r.key.model || ""); setKeyBase(r.key.baseUrl || ""); }
    } catch (e) { setError((e as Error).message || "Could not load the team room."); }
  }, [invoke]);

  useEffect(() => { void load(); }, [load]);

  const sendMessage = async () => {
    const body = draft.trim(); if (!body) return;
    if (await act.run("teamMessage", { body }, "Message sent")) { setDraft(""); await load(); }
  };
  const saveMemo = async () => {
    if (!memoTitle.trim()) return;
    if (await act.run("teamMemoSave", { id: editingMemo, title: memoTitle, body: memoBody }, editingMemo ? "Memo updated" : "Memo saved")) {
      setMemoTitle(""); setMemoBody(""); setEditingMemo(undefined); await load();
    }
  };
  const deleteMemo = async (id: string) => { if (await act.run("teamMemoDelete", { id }, "Memo deleted")) await load(); };
  const invite = async () => {
    setInviteNote(undefined);
    const r = await act.run("teamInvite", { email: inviteEmail, role: inviteRole });
    if (r) {
      setInviteNote({ text: String(r.message || "Invite saved."), link: r.link ? String(r.link) : undefined, bad: r.ok === false });
      if (r.ok !== false) { setInviteEmail(""); await load(); }
    }
  };
  const cancelInvite = async (id: string) => { if (await act.run("teamInviteCancel", { id }, "Invite removed")) await load(); };
  const saveKey = async () => {
    if (await act.run("teamKeySave", { provider: keyProvider, apiKey: keyValue, model: keyModel, baseUrl: keyBase }, "Agent key saved")) {
      setKeyValue(""); await load();
    }
  };
  const removeKey = async () => { if (await act.run("teamKeyDelete", {}, "Agent key removed")) await load(); };

  return (
    <Page eyebrow="Team" title="Team room" intro="Invite people with a role, talk in a small chat, keep memos and plug in your own agent key." wide>
      <Tabs value={tab} onChange={setTab} tabs={[["chat", "Chat"], ["memos", "Memos"], ["team", "People & invites"], ["keys", "Agent key"]]} />
      {error && <Notice tone="bad">{error}</Notice>}
      {!data && !error && <p className="text-sm text-muted">Loading the team room…</p>}

      {data && tab === "chat" && (
        <div className="space-y-3">
          <div className="scroll-thin max-h-[52vh] space-y-3 overflow-y-auto rounded-2xl border border-line bg-surface p-4">
            {data.messages.length === 0 && <Empty icon={Send} title="No messages yet">Say hello. Only people in this workspace can see this chat.</Empty>}
            {data.messages.map((m) => (
              <div key={m.id} className={cn("flex", m.mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[85%] rounded-2xl px-3.5 py-2 text-sm", m.mine ? "bg-ink text-bg" : "bg-sunken")}>
                  <p className={cn("text-[11px] font-semibold", m.mine ? "text-bg/70" : "text-muted")}>{m.mine ? "You" : m.authorName} · {when(m.at)}</p>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-end gap-2">
            <label className="sr-only" htmlFor="team-msg">Message</label>
            <textarea id="team-msg" rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write a message to the team…"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }}
              className="field min-h-11 flex-1 resize-y" />
            <Button variant="primary" icon={Send} busy={act.busy} onClick={() => void sendMessage()} disabled={!draft.trim()}>Send</Button>
          </div>
        </div>
      )}

      {data && tab === "memos" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="space-y-3">
            {data.memos.length === 0 && <Empty icon={NotebookPen} title="No memos yet">Write a short note for the team: a decision, a supplier, a reminder.</Empty>}
            {data.memos.map((m) => (
              <Card key={m.id} title={m.title} hint={`${m.authorName} · ${when(m.updatedAt)}`}
                actions={<div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => { setEditingMemo(m.id); setMemoTitle(m.title); setMemoBody(m.body); }}>Edit</Button>
                  <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void deleteMemo(m.id)}>Delete</Button>
                </div>}>
                <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
              </Card>
            ))}
          </div>
          <Card title={editingMemo ? "Edit memo" : "New memo"}>
            <div className="space-y-3">
              <Field label="Title"><input className="field" value={memoTitle} onChange={(e) => setMemoTitle(e.target.value)} placeholder="Supplier prices for December" /></Field>
              <Field label="Memo"><textarea rows={7} className="field" value={memoBody} onChange={(e) => setMemoBody(e.target.value)} placeholder="Write the details the team should know." /></Field>
              <div className="flex gap-2">
                <Button variant="primary" busy={act.busy} onClick={() => void saveMemo()} disabled={!memoTitle.trim() || !memoBody.trim()}>{editingMemo ? "Save changes" : "Save memo"}</Button>
                {editingMemo && <Button variant="ghost" onClick={() => { setEditingMemo(undefined); setMemoTitle(""); setMemoBody(""); }}>Cancel</Button>}
              </div>
            </div>
          </Card>
        </div>
      )}

      {data && tab === "team" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="People in this workspace" hint={`${data.members.length} member${data.members.length === 1 ? "" : "s"}`}>
            <ul className="divide-y divide-line">
              {data.members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{m.name}{m.isYou ? " (you)" : ""}</p>
                    <p className="truncate text-xs text-muted">{m.email || "No email"}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-sunken px-2.5 py-1 text-xs capitalize">{m.role}</span>
                </li>
              ))}
            </ul>
          </Card>
          <div className="space-y-4">
            <Card title="Invite someone" hint="They get a role in this workspace.">
              {!data.canManage ? <Notice tone="info">Only an owner or admin can invite people.</Notice> : (
                <div className="space-y-3">
                  <Field label="Email"><input type="email" className="field" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="name@example.com" /></Field>
                  <Field label="Role">
                    <select className="field" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                      {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r.charAt(0).toUpperCase() + r.slice(1)}</option>)}
                    </select>
                  </Field>
                  <Button variant="primary" icon={UserPlus} busy={act.busy} onClick={() => void invite()} disabled={!inviteEmail.trim()}>Send invite</Button>
                  {inviteNote && (
                    <Notice tone={inviteNote.bad ? "bad" : "ok"}>{inviteNote.text}
                      {inviteNote.link && <span className="mt-2 block break-all rounded-lg bg-sunken p-2 font-mono text-[11px]">{inviteNote.link}</span>}
                    </Notice>
                  )}
                </div>
              )}
            </Card>
            <Card title="Invites" hint={`${data.invites.length} recorded`}>
              {data.invites.length === 0 ? <p className="text-sm text-muted">No invites yet.</p> : (
                <ul className="divide-y divide-line">
                  {data.invites.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0"><span className="block truncate">{i.email}</span><span className="text-xs text-muted capitalize">{i.role} · {i.status} · {when(i.createdAt)}</span></span>
                      {data.canManage && <Button size="sm" variant="ghost" onClick={() => void cancelInvite(i.id)}>Remove</Button>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {data && tab === "keys" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <Card title="Your own agent key" hint="Bring your own model account for JD runs.">
            <div className="flex items-start gap-2 rounded-xl bg-sunken p-3 text-sm">
              <Info size={15} className="mt-0.5 shrink-0" aria-hidden />
              <p className="text-muted">The key is kept only for this workspace and is never shown again in full. When JD runs a task here and the provider matches, JD uses your key instead of the shared one. If your plan needs an OpenRouter, NVIDIA NIM or Wekoya key, add it here.</p>
            </div>
            {data.key ? (
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
                <dt className="text-muted">Provider</dt><dd className="capitalize">{data.key.provider.replace("_", " ")}</dd>
                <dt className="text-muted">Key</dt><dd className="font-mono">{data.key.masked}</dd>
                {data.key.model && <><dt className="text-muted">Model</dt><dd>{data.key.model}</dd></>}
                {data.key.baseUrl && <><dt className="text-muted">Base URL</dt><dd className="break-all">{data.key.baseUrl}</dd></>}
                <dt className="text-muted">Updated</dt><dd>{when(data.key.updatedAt)}</dd>
              </dl>
            ) : <p className="mt-4 text-sm text-muted">No agent key saved yet.</p>}
            {data.key && data.canManage && <div className="mt-4"><Button variant="danger" icon={Trash2} busy={act.busy} onClick={() => void removeKey()}>Remove key</Button></div>}
          </Card>
          <Card title={data.key ? "Replace key" : "Add key"}>
            {!data.canManage ? <Notice tone="info">Only an owner or admin can change the agent key.</Notice> : (
              <div className="space-y-3">
                <Field label="Provider">
                  <select className="field" value={keyProvider} onChange={(e) => setKeyProvider(e.target.value)}>
                    {PROVIDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </Field>
                <Field label="API key"><input type="password" autoComplete="off" className="field" value={keyValue} onChange={(e) => setKeyValue(e.target.value)} placeholder="Paste your key" /></Field>
                <Field label="Model (optional)"><input className="field" value={keyModel} onChange={(e) => setKeyModel(e.target.value)} placeholder="e.g. google/gemini-3.1-flash-lite" /></Field>
                <Field label="Base URL (optional)"><input className="field" value={keyBase} onChange={(e) => setKeyBase(e.target.value)} placeholder="https://openrouter.ai/api/v1" /></Field>
                <Button variant="primary" icon={KeyRound} busy={act.busy} onClick={() => void saveKey()} disabled={keyValue.trim().length < 12}>Save key</Button>
              </div>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}

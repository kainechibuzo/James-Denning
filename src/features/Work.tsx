import { useState } from "react";
import { Archive, ArrowLeft, Columns2, Eye, FolderKanban, MessageSquare, Pencil, Pin, PinOff, Plus, Share2 } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { Button, Card, Confirm, Empty, Form, IconButton, Load, Modal, Page, Status, Tabs, UncertainBanner, when } from "../ui/kit";
import { cn } from "../utils/cn";
import EdgeGlow from "../ui/EdgeGlow";
import { ScopedChat } from "./chat/ScopedChat";

export function Chats() {
  const { go } = useApp();
  const q = useQuery("historyList", { includeArchived: true });
  const [filter, setFilter] = useState("all");
  return (
    <Page eyebrow="Overview" title="Conversations" intro="Everything you have asked JD, across the workspace, projects and businesses." actions={<Button variant="primary" icon={Plus} onClick={() => go("jd-chat")}>New</Button>}>
      <Tabs value={filter} onChange={setFilter} tabs={[["all", "Active"], ["workspace", "Workspace"], ["project", "Projects"], ["business", "Businesses"], ["archived", "Archived"]]} />
      <Load q={q}>{(d: any) => {
        const items = d.items.filter((c: any) => (filter === "archived" ? c.archived : !c.archived && (filter === "all" || c.scope === filter)));
        if (!items.length) return <Empty icon={MessageSquare} title="No conversations here" />;
        return <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{items.map((c: any) => (
          <button key={c.id} className="flex w-full items-center gap-3 p-4 text-left hover:bg-sunken/60" onClick={() => go("jd-chat", { conversationId: c.id })}>
            <MessageSquare size={16} className="text-muted" /><span className="min-w-0 flex-1 truncate font-medium">{c.title}</span><span className="text-xs text-muted">{c.scope} · {when(c.updatedAt)}</span>
          </button>
        ))}</div>;
      }}</Load>
    </Page>
  );
}

export function Projects({ businessId, embedded }: { businessId?: string; embedded?: boolean }) {
  const { nav } = useApp();
  const q = useQuery("projList", businessId ? { businessId } : {});
  const act = useAction();
  const [open, setOpen] = useState<string | undefined>(embedded ? undefined : nav.params.id);
  const [creating, setCreating] = useState(false);
  const [rename, setRename] = useState<any>();
  const [archive, setArchive] = useState<any>();
  const project = q.data?.items.find((p: any) => p.id === open);
  const update = async (id: string, patch: object, msg?: string) => { const r = await act.run("projUpdate", { id, patch }, msg); if (r) await q.reload(); return r; };

  if (project) return <ProjectWorkspace project={project} onBack={() => setOpen(undefined)} update={update} />;

  const body = (
    <>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => {
        const items = d.items.filter((p: any) => !p.archived).sort((a: any, b: any) => Number(b.pinned) - Number(a.pinned));
        if (!items.length) return <Empty icon={FolderKanban} title="No projects yet">Describe what you want to build and start from a prompt.</Empty>;
        return <div className="grid gap-3 sm:grid-cols-2">{items.map((p: any) => (
          <EdgeGlow key={p.id}>
            <Card className="transition hover:border-ink">
            <div className="flex items-start gap-2">
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(p.id)}><h3 className="truncate font-display text-2xl">{p.name}</h3><p className="text-sm text-muted">{p.summary || "No summary"}</p><p className="mt-2 text-xs text-muted">Updated {when(p.updatedAt)}{p.published && " · published"}</p></button>
              <IconButton icon={p.pinned ? PinOff : Pin} label={p.pinned ? "Unpin" : "Pin"} onClick={() => update(p.id, { pinned: !p.pinned })} />
              <IconButton icon={Pencil} label="Rename" onClick={() => setRename(p)} />
              <IconButton icon={Archive} label="Archive" onClick={() => setArchive(p)} />
            </div>
          </Card>
          </EdgeGlow>
        ))}</div>;
      }}</Load>
      {creating && (
        <Modal title="New project" onClose={() => setCreating(false)}>
          <Form submitLabel="Create project" busy={act.busy} disabled={act.uncertain} fields={[{ name: "name", label: "Name", required: true }, { name: "summary", label: "What should it achieve?", type: "textarea" }]}
            onSubmit={async (v) => { const r = await act.run("projCreate", { ...v, businessId: businessId ?? null }, "Project created"); if (r) { setCreating(false); await q.reload(); setOpen(r.id); } }} />
        </Modal>
      )}
      {rename && <Modal title="Rename project" onClose={() => setRename(undefined)}><Form fields={[{ name: "name", label: "Name", required: true, initial: rename.name }]} busy={act.busy} onSubmit={async (v) => { if (await update(rename.id, v, "Renamed")) setRename(undefined); }} /></Modal>}
      {archive && <Confirm title="Archive project?" confirmLabel="Archive" busy={act.busy} body={`“${archive.name}” will be hidden from the list.`} onClose={() => setArchive(undefined)} onConfirm={async () => { if (await update(archive.id, { archived: true }, "Archived")) setArchive(undefined); }} />}
    </>
  );
  const add = <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New project</Button>;
  return embedded ? <div className="space-y-3"><div className="flex justify-end">{add}</div>{body}</div> : <Page eyebrow="Initiatives" title="Projects" actions={add}>{body}</Page>;
}

const PROMPTS = ["Propose an architecture", "Review authentication", "Feature checklist", "Launch checklist", "What are the risks?", "Request a specialist review"];

function ProjectWorkspace({ project, onBack, update }: { project: any; onBack: () => void; update: (id: string, patch: object, m?: string) => Promise<any> }) {
  const { go } = useApp();
  const [view, setView] = useState<"chat" | "both" | "preview">("chat");
  const [publish, setPublish] = useState(false);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <IconButton icon={ArrowLeft} label="All projects" onClick={onBack} />
        <h1 className="font-display text-2xl">{project.name}</h1>
        <Status value={project.published ? "published" : "draft"} />
        <div className="ml-auto flex flex-wrap gap-1">
          {([["chat", MessageSquare, "Chat"], ["both", Columns2, "Split"], ["preview", Eye, "Preview"]] as const).map(([k, I, l]) => <Button key={k} size="sm" variant={view === k ? "dark" : "ghost"} icon={I} onClick={() => setView(k)}>{l}</Button>)}
          <Button size="sm" icon={Share2} onClick={() => setPublish(true)}>{project.published ? "Unpublish" : "Publish"}</Button>
          <Button size="sm" onClick={() => go("jd-operations", { tab: "tasks" })}>Operations</Button>
        </div>
      </div>
      <div className={cn("grid min-h-0 flex-1", view === "both" && "lg:grid-cols-2")}>
        {view !== "preview" && <ScopedChat scope="project" scopeId={project.id} suggestions={PROMPTS} />}
        {view !== "chat" && (
          <div className="min-h-0 overflow-y-auto border-l border-line bg-sunken/50 p-5">
            <Card title="Project detail" hint={project.summary || "No summary yet."}><dl className="text-sm"><dt className="text-muted">Last update</dt><dd>{when(project.updatedAt)}</dd></dl></Card>
            <div className="mt-3"><Empty icon={Eye} title="No preview artefact">A preview appears here only when the server returns a build for this project.</Empty></div>
          </div>
        )}
      </div>
      {publish && <Confirm title={project.published ? "Unpublish project?" : "Publish project?"} confirmLabel={project.published ? "Unpublish" : "Approve publication"} body="Publication is a human-approved action. It changes who can see this project." onClose={() => setPublish(false)} onConfirm={async () => { if (await update(project.id, { published: !project.published }, "Saved")) setPublish(false); }} />}
    </div>
  );
}

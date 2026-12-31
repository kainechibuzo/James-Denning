import { lazy, Suspense, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Activity, BadgeCheck, Bell, BriefcaseBusiness, Building2, CheckCircle2, ChevronDown, CreditCard, FlaskConical, FolderKanban, Gauge, KeyRound, Lock, LogOut, Mail, Menu, MessageSquare, MessagesSquare, Moon, NotebookPen, Puzzle, ScrollText, Search, Settings, SlidersHorizontal, Sun, UserRound, Users, Wrench, type LucideIcon } from "lucide-react";
import { useApp, useAction, useQuery } from "../data/context";
import { routeAllowed, type Role, type RouteId } from "../config/access";
import { Button, Empty, Form, IconButton, Modal, when } from "../ui/kit";
import { Select } from "../ui/Select";
import { cn } from "../utils/cn";

const named = <T extends Record<string, any>>(load: () => Promise<T>, key: keyof T) => lazy(() => load().then((m) => ({ default: m[key] })));
const chat = () => import("../features/chat/ChatHome");
const work = () => import("../features/Work");
const admin = () => import("../features/Admin");
const ReviewCentre = () => import("../features/ReviewCentre").then((m) => ({ default: m.ReviewCentre }));

const VIEWS: Record<RouteId, React.ComponentType> = {
  "jd-chat": named(chat, "ChatHome"),
  chats: named(work, "Chats"),
  projects: named(work, "Projects"),
  businesses: named(() => import("../features/Businesses"), "Businesses"),
  specialists: named(() => import("../features/Specialists"), "Specialists"),
  organization: named(() => import("../features/Organization"), "Organization"),
  team: named(() => import("../features/Team"), "Team"),
  "jd-operations": named(() => import("../features/Operations"), "Operations"),
  "jd-skills": named(() => import("../features/Skills"), "Skills"),
  billing: named(() => import("../features/Billing"), "Billing"),
  hiring: named(() => import("../features/Hiring"), "Hiring"),
  "mail-logs": named(admin, "MailLogs"),
  notifications: named(admin, "Notifications"),
  permissions: named(admin, "Permissions"),
  "admin-tools": named(admin, "AdminTools"),
  "audit-log": named(admin, "AuditLog"),
  "admin-dashboard": named(admin, "AdminDashboard"),
  settings: named(() => import("../features/Settings"), "SettingsView"),
  "org-create": named(() => import("../features/Settings"), "OrgCreate"),
  "org-create-details": named(() => import("../features/Settings"), "OrgCreate"),
  "review-centre": lazy(ReviewCentre),
};

type Item = [RouteId, string, LucideIcon];
export const NAV: [string, Item[]][] = [
  ["Work", [["jd-chat", "JD Assistant", MessageSquare], ["chats", "Conversations", MessagesSquare], ["projects", "Projects", FolderKanban], ["businesses", "Businesses", Building2], ["specialists", "Specialists", Users], ["team", "Team room", NotebookPen], ["organization", "Organization", Building2], ["jd-operations", "Operations", Activity]]],
  ["Administration", [["admin-dashboard", "Overview", Gauge], ["review-centre", "Review Centre", CheckCircle2], ["hiring", "Hiring", BriefcaseBusiness], ["jd-skills", "Skills", Puzzle], ["mail-logs", "Email logs", Mail], ["notifications", "Notifications", SlidersHorizontal], ["permissions", "Permissions", KeyRound], ["audit-log", "Audit trail", ScrollText], ["admin-tools", "Admin tools", Wrench]]],
  ["Workspace", [["billing", "Billing", CreditCard], ["settings", "Settings", Settings]]],
];

export function Shell({ allowed }: { allowed: boolean }) {
  const app = useApp();
  const { nav, go, role, can } = app;
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [account, setAccount] = useState(false);
  const [inbox, setInbox] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");
  const [collapsedGroups, setCollapsedGroups] = useState(new Set(["Administration"]));
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; }, [dark]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []);
  useEffect(() => setMenu(false), [nav]);

  const groups = NAV.map(([g, items]) => [g, items.filter(([id]) => routeAllowed(id, role, can))] as const).filter(([, i]) => i.length);
  const current = NAV.flatMap((g) => g[1]).find((i) => i[0] === nav.route)?.[1] ?? "Register organisation";
  const notes = useQuery("inbox");
  const unread = notes.data?.items.filter((n: any) => !n.read).length ?? 0;
  const View = VIEWS[nav.route];

  const sidebar = (
    <div className="flex h-full w-60 flex-col border-r border-line bg-surface text-ink">
      <div className="p-3">
        <div className="mb-3 flex items-center gap-2 px-2 pt-1 font-semibold"><span className="grid size-7 place-items-center rounded-lg bg-ink font-display text-lg italic text-bg">J</span>JAMES-DENNING</div>
        <label className="sr-only" htmlFor="ws">Workspace</label>
        <Select id="ws" className="w-full" variant="plain" value={app.workspace.id}
          onChange={(value) => value === "_new" ? go("org-create") : app.switchWorkspace(value)}
          triggerClassName="w-full rounded-lg border border-line bg-bg py-2 pl-2.5 pr-2 text-sm font-medium text-ink transition hover:border-ink/20"
          options={[
            ...app.workspaces.map((w) => ({ value: w.id, label: w.name })),
            ...(role === "admin" || role === "owner" ? [{ value: "_new", label: "Register another organisation…" }] : []),
          ]} />
        {app.workspace.plan && <p className="mt-1 px-2 font-mono text-[10px] uppercase tracking-wider text-muted">{app.workspace.plan}</p>}
      </div>
      <nav aria-label="Main" className="scroll-thin flex-1 overflow-y-auto px-3 pb-3">
        {groups.map(([g, items]) => {
          const isCollapsed = collapsedGroups.has(g);
          return (
            <div key={g} className="mt-3">
              <button onClick={() => setCollapsedGroups(prev => {
                const next = new Set(prev);
                if (next.has(g)) next.delete(g); else next.add(g);
                return next;
              })}
                className="flex items-center justify-between px-2 pb-1"
              >
                <p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted">{g}</p>
                <ChevronDown size={12} className={`text-muted ${isCollapsed ? '-rotate-90' : ''}`} />
              </button>
              {!isCollapsed && items.map(([id, label, Icon]) => (
                <button key={id} onClick={() => go(id)} aria-current={nav.route === id ? "page" : undefined}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition", nav.route === id ? "bg-surface/50 font-medium text-ink" : "text-muted hover:bg-sunken/70 hover:text-ink")}>
                  <Icon size={15} aria-hidden />{label}
                </button>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="flex items-center gap-2 border-t border-line p-3">
        <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setAccount(true)}>
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-ink"><UserRound size={15} /></span>
          <span className="min-w-0"><span className="block truncate text-sm">{app.user.name}</span><span className="block text-xs capitalize text-muted">{role}</span></span>
        </button>
        <IconButton icon={LogOut} label="Sign out" onClick={app.signOut} />
      </div>
    </div>
  );

  const mobile: Item[] = ([["jd-chat", "JD", MessageSquare], ["businesses", "Business", Building2], ["specialists", "Team", Users], ["organization", "Org", Building2], ["jd-operations", "Ops", Activity]] as Item[]).filter(([id]) => routeAllowed(id, role, can));

  return (
    <div className="flex h-full overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[80] focus:m-2 focus:rounded focus:bg-ink focus:p-2 focus:text-bg">Skip to content</a>
      <aside className="hidden shrink-0 lg:block">{sidebar}</aside>
      {menu && <div className="fixed inset-0 z-40 flex bg-black/50 lg:hidden" onClick={(e) => e.target === e.currentTarget && setMenu(false)}>{sidebar}</div>}
      <div className="flex min-w-0 flex-1 flex-col">
        {app.preview && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warn-soft px-3 py-1 text-xs text-warn">
            <span className="flex items-center gap-1.5 font-semibold"><FlaskConical size={13} />Design preview — sample data, nothing is sent or charged</span>
            <span className="flex items-center gap-1">View as
              <Select aria-label="View as" variant="plain" triggerClassName="ml-1 rounded-md border border-warn/30 bg-surface py-0.5 pl-1.5 pr-1.5 text-ink transition hover:border-warn/60" value={role} onChange={(value) => app.setRole?.(value as Role)} options={[{ value: "admin", label: "Admin" }, { value: "owner", label: "Owner" }, { value: "manager", label: "Manager" }]} />
            </span>
          </div>
        )}
        <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-3">
          <IconButton icon={Menu} label="Open menu" className="lg:hidden" onClick={() => setMenu(true)} />
          <p className="truncate text-sm font-semibold">{current}</p>
          <button onClick={() => setPalette(true)} className="ml-auto flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-muted hover:bg-sunken">
            <Search size={13} /><span className="hidden sm:inline">Jump to…</span><kbd className="hidden font-mono sm:inline">Ctrl K</kbd>
          </button>
          <IconButton icon={dark ? Sun : Moon} label="Toggle theme" onClick={() => setDark(!dark)} />
          <div className="relative">
            <IconButton icon={Bell} label={`Notifications, ${unread} unread`} onClick={() => setInbox(true)} />
            {unread > 0 && <span className="pointer-events-none absolute right-0.5 top-0.5 grid size-4 place-items-center rounded-full bg-accent text-[9px] font-bold text-accent-ink">{unread}</span>}
          </div>
        </header>
        <main id="main" className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {allowed ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={nav.route + app.workspace.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <Suspense fallback={<div className="p-8"><div className="blink h-24 rounded-2xl bg-sunken" /></div>}><View /></Suspense>
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="mx-auto max-w-md p-6 pt-20"><Empty icon={Lock} title="Access not granted"><p>Your role does not include this area. An administrator can grant it under Permissions.</p></Empty></div>
          )}
        </main>
        <nav aria-label="Quick" className="flex shrink-0 justify-around border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
          {mobile.map(([id, label, Icon]) => (
            <button key={id} onClick={() => go(id)} className={cn("flex flex-col items-center gap-0.5 px-4 py-2 text-[11px]", nav.route === id ? "text-ink" : "text-muted")}><Icon size={18} />{label}</button>
          ))}
          <button onClick={() => setMenu(true)} className="flex flex-col items-center gap-0.5 px-4 py-2 text-[11px] text-muted"><Menu size={18} />More</button>
        </nav>
      </div>
      {palette && <Palette items={groups.flatMap((g) => g[1])} onClose={() => setPalette(false)} />}
      {account && <Account onClose={() => setAccount(false)} />}
      {inbox && <Inbox q={notes} onClose={() => setInbox(false)} />}
    </div>
  );
}

function Palette({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const { go } = useApp();
  const [q, setQ] = useState("");
  const hits = items.filter((i) => i[1].toLowerCase().includes(q.toLowerCase()));
  const pick = (id: RouteId) => { go(id); onClose(); };
  return (
    <Modal title="Jump to" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (hits[0]) pick(hits[0][0]); }}><input data-autofocus className="field" aria-label="Search areas" placeholder="Type an area, then Enter" value={q} onChange={(e) => setQ(e.target.value)} /></form>
      <div className="max-h-72 overflow-y-auto">
        {hits.map(([id, label, Icon]) => <button key={id} onClick={() => pick(id)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-sunken"><Icon size={15} />{label}</button>)}
        {!hits.length && <p className="p-3 text-sm text-muted">No matching area.</p>}
      </div>
    </Modal>
  );
}

function Account({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const act = useAction();
  return (
    <Modal title="Your account" onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Email</dt><dd>{app.user.email}</dd>
        <dt className="text-muted">Role</dt><dd className="capitalize">{app.role}</dd>
        <dt className="text-muted">Workspace</dt><dd>{app.workspace.name}</dd>
      </dl>
      <Form fields={[{ name: "name", label: "Display name", required: true, initial: app.user.name }]} busy={act.busy} disabled={act.uncertain}
        onSubmit={async (v) => { if (await act.run("accountSave", v, "Profile saved")) { app.updateUserName?.(String(v.name ?? "")); onClose(); } }} />
      <Button variant="danger" icon={LogOut} onClick={app.signOut}>Sign out</Button>
    </Modal>
  );
}

function Inbox({ q, onClose }: { q: ReturnType<typeof useQuery<any>>; onClose: () => void }) {
  const { go, role, can } = useApp();
  const act = useAction();
  const read = async (id?: string) => { if (await act.run("inboxRead", { id: id ?? null })) void q.reload(); };
  return (
    <Modal title="Notifications" drawer onClose={onClose}>
      {q.error ? <p className="text-sm text-muted">{q.error.message}</p> : (
        <>
          <Button size="sm" icon={BadgeCheck} onClick={() => read()}>Mark all read</Button>
          {q.data?.items.map((n: any) => (
            <button key={n.id} className={cn("block w-full rounded-xl border border-line p-3 text-left text-sm", !n.read && "border-l-4 border-l-accent")}
              onClick={() => { void read(n.id); if (routeAllowed(n.route, role, can)) { go(n.route); onClose(); } }}>
              {n.text}<span className="block text-xs text-muted">{when(n.at)}</span>
            </button>
          ))}
          {!q.data?.items.length && <p className="text-sm text-muted">Nothing new.</p>}
        </>
      )}
    </Modal>
  );
}

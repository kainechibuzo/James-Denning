import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDot, Loader2 } from "lucide-react";
import { CONFIGURED, liveInvoke, supabase, type Invoke } from "./data/client";
import { createPreviewInvoke } from "./data/preview";
import { AppContext, makeCan, type NavState, type Session, type Workspace } from "./data/context";
import { isFullAccess, routeAllowed, VALID_ROLES, type Role, type RouteId } from "./config/access";
import { Shell } from "./shell/Shell";
import { AuthScreen, Landing, Consent, ResetPassword } from "./public/Entry";
import { ApplyPage } from "./public/Apply";
import { PublishedSite } from "./public/PublishedSite";
import { PreviewFrame } from "./features/chat/PreviewFrame";
import { Button, Empty, Field, Modal, Notice } from "./ui/kit";
import { INDUSTRY_PRESETS } from "./config/catalogues";

const previewInvoke = createPreviewInvoke();
const PREVIEW_WS: Workspace[] = [{ id: "ws_preview", name: "Harbour Lane Studio", industry: "food", plan: "Sample workspace" }];
const previewSession = (role: Role): Session => ({
  preview: true, role, workspace: PREVIEW_WS[0], workspaces: PREVIEW_WS,
  user: { id: "u_preview", name: "Ada Okafor", email: "ada@example.com" },
  grants: { userOverrides: {}, rolePermissions: {} },
});

/** Live boot: verify session → profile → workspace → role → grants. Fails closed at every step. */
async function loadSession(): Promise<Session | null> {
  const sb = supabase!;
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return null;
  const { data: u, error: ue } = await sb.auth.getUser();
  if (ue || !u.user) throw new Error("Your session could not be verified. Sign in again.");
  const { data: profile, error: pe } = await sb.from("profiles").select("*").eq("id", u.user.id).single();
  if (pe || !profile) {
    const noProfileErr = new Error("No profile is linked to this account.");
    (noProfileErr as any).missingProfile = { userId: u.user.id, email: u.user.email ?? "" };
    throw noProfileErr;
  }
  if (profile.id !== u.user.id) throw new Error("Profile identity mismatch.");
  const role = profile.role as Role;
  if (!VALID_ROLES.includes(role)) throw new Error("This account has an unrecognised role.");
  const { data: workspaceRows, error: workspaceErr } = await sb.rpc("list_my_workspaces");
  if (workspaceErr) throw new Error("Your workspaces could not be loaded.");
  const workspaces: Workspace[] = (Array.isArray(workspaceRows) ? workspaceRows : []).map((w: any) => ({
    id: String(w.id), name: String(w.name ?? "Untitled workspace"), industry: String(w.industry ?? "general"),
  }));
  const workspace = workspaces.find((w) => w.id === profile.school_id);
  if (!workspace) throw new Error("The workspace for this profile could not be loaded.");
  const grants = { userOverrides: {} as Record<string, boolean>, rolePermissions: {} as Record<string, boolean> };
  if (!isFullAccess(role)) {
    // role_permissions is tenant-scoped (school_id, role, page_id, allowed);
    // user_permissions has no school_id column — rows are keyed by
    // (user_type, user_id, page_id) and RLS already scopes reads to the
    // caller. Permission ids use the "page:<route>" / "action:<name>" form.
    const [rp, up] = await Promise.all([
      sb.from("role_permissions").select("page_id,allowed").eq("school_id", workspace.id).eq("role", role),
      sb.from("user_permissions").select("page_id,allowed").eq("user_id", u.user.id),
    ]);
    if (rp.error || up.error) throw new Error("Your permissions could not be confirmed, so the workspace was not opened.");
    for (const r of rp.data) grants.rolePermissions[r.page_id] = Boolean(r.allowed);
    for (const r of up.data) grants.userOverrides[r.page_id] = Boolean(r.allowed);
  }
  return { preview: false, role, grants, workspace, workspaces, user: { id: u.user.id, name: profile.full_name || u.user.email || "Account", email: u.user.email ?? "" } };
}

const routeFromPath = (): { route: RouteId; params: Record<string, any> } => {
  const search = new URLSearchParams(location.search);
  const conversationId = search.get("conversationId") || undefined;
  const prompt = search.get("prompt") || undefined;
  const websiteEditor = search.get("websiteEditor") || undefined;
  const executionMode = search.get("executionMode") || undefined;
  const params: Record<string, any> = {};
  if (conversationId) params.conversationId = conversationId;
  if (prompt) params.prompt = prompt;
  if (websiteEditor) params.websiteEditor = websiteEditor;
  if (executionMode) params.executionMode = executionMode;
  const route = location.pathname === "/admin" ? "admin-dashboard" : search.get("billing") === "paystack" ? "billing" : "jd-chat";
  return { route, params };
};

export default function App() {
  const [path, setPath] = useState(location.pathname);
  const [session, setSession] = useState<Session | null>(null);
  const [boot, setBoot] = useState<"loading" | "ready" | "error" | "no-profile">(CONFIGURED ? "loading" : "ready");
  const [bootError, setBootError] = useState("");
  const [authView, setAuthView] = useState<"signin" | "signup" | "reset" | null>(location.pathname === "/admin" ? "signin" : null);
  const [needsProfile, setNeedsProfile] = useState<{ userId: string; email: string } | null>(null);
  const [recovery, setRecovery] = useState(() => new URLSearchParams(location.hash.slice(1)).get("type") === "recovery");
  const { route: initialRoute, params: initialParams } = routeFromPath();
  const [nav, setNav] = useState<NavState>({ route: initialRoute, params: initialParams });
  const [toasts, setToasts] = useState<{ id: number; message: string; tone: string }[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((message: string, tone: "ok" | "bad" | "info" = "info") => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    const pop = () => { const { route, params } = routeFromPath(); setPath(location.pathname); setNav({ route, params }); };
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, []);

  useEffect(() => {
    if (!CONFIGURED) return;
    let alive = true;
    const run = () => loadSession()
      .then((s) => { if (alive) { setSession(s); setBoot("ready"); } })
      .catch((e) => {
        if (!alive) return;
        if ((e as any).missingProfile) {
          setNeedsProfile((e as any).missingProfile);
          setBoot("no-profile");
        } else {
          setSession(null);
          setBootError(e.message);
          setBoot("error");
        }
      });
    void run();
    const { data } = supabase!.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") { setRecovery(true); return; }
      if (event === "SIGNED_IN") setTimeout(run, 0);
      if (event === "SIGNED_OUT") { setSession(null); setBoot("ready"); }
    });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, []);

  const invoke: Invoke = useMemo(
    () => (session?.preview ? previewInvoke : liveInvoke(session?.workspace.id ?? null)),
    [session?.preview, session?.workspace.id],
  );

  const refreshSession = useCallback(async () => {
    if (!session?.preview && CONFIGURED) {
      const next = await loadSession();
      if (!next) throw new Error("Your session ended. Sign in again.");
      setSession(next);
    }
  }, [session?.preview]);

  const navigate = useCallback((url: string) => { history.pushState({}, "", url); setPath(new URL(url, location.href).pathname); }, []);
  const go = useCallback((route: RouteId, params: Record<string, any> = {}) => {
    const url = route === "admin-dashboard" ? "/admin" : "/";
    const search = new URLSearchParams(location.search);
    // Persist conversation-scoped params in the URL so a page refresh
    // does not lose the active conversation.
    if (params.conversationId) search.set("conversationId", params.conversationId);
    else search.delete("conversationId");
    if (params.prompt) search.set("prompt", params.prompt);
    else search.delete("prompt");
    if (params.websiteEditor) search.set("websiteEditor", params.websiteEditor);
    else search.delete("websiteEditor");
    if (params.executionMode) search.set("executionMode", params.executionMode);
    else search.delete("executionMode");
    const newUrl = url + (search.toString() ? "?" + search.toString() : "");
    const target = new URL(newUrl, location.href);
    if (location.href !== target.href) history.pushState({}, "", target.pathname + target.search);
    setPath(target.pathname);
    setNav({ route, params });
    document.querySelector("main")?.scrollTo(0, 0);
  }, []);

  const switchWorkspace = useCallback(async (wid: string) => {
    if (!session || wid === session.workspace.id) return;
    if (session.preview) {
      const w = session.workspaces.find((x) => x.id === wid);
      if (w) { setSession({ ...session, workspace: w }); go("jd-chat"); }
      return;
    }
    try {
      await invoke("workspaceSwitch", { workspaceId: wid });
      const next = await loadSession();
      if (!next) throw new Error("Your session ended. Sign in again.");
      setSession(next);
      go("jd-chat");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not switch workspace.", "bad");
    }
  }, [session, invoke, go, toast]);

  const signOut = useCallback(async () => {
    if (!session?.preview) await supabase?.auth.signOut();
    setSession(null); setAuthView(null); history.pushState({}, "", "/"); setPath("/"); setNav({ route: "jd-chat", params: {} });
  }, [session?.preview]);

  const openPreview = () => { setSession(previewSession("admin")); setAuthView(null); };

  const toaster = (
    <div className="pointer-events-none fixed inset-x-3 bottom-20 z-[70] flex flex-col items-end gap-2 sm:bottom-5 sm:right-5" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="rise pointer-events-auto flex max-w-sm items-start gap-2 rounded-2xl bg-ink px-4 py-3 text-sm text-bg shadow-xl">
          {t.tone === "bad" ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : t.tone === "ok" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <CircleDot size={16} className="mt-0.5 shrink-0" />}
          {t.message}
        </div>
      ))}
    </div>
  );

  let view;
  const publishedSite = path.match(/^\/sites\/([^/]+)\/?$/);
  const apply = path.match(/^\/apply\/([^/]+)\/?$/);
  const previewFrame = path === "/preview-frame";
  if (previewFrame) view = <PreviewFrame />;
  else if (publishedSite) view = <PublishedSite slug={decodeURIComponent(publishedSite[1])} invoke={CONFIGURED ? liveInvoke(null) : previewInvoke} />;
  else if (apply) view = <ApplyPage slug={decodeURIComponent(apply[1])} invoke={CONFIGURED ? liveInvoke(null) : previewInvoke} preview={!CONFIGURED} onHome={() => navigate("/")} />;
  else if (path === "/oauth/consent") view = <Consent />;
  else if (recovery) view = <ResetPassword onDone={() => { history.replaceState({}, "", location.pathname); location.reload(); }} onBack={async () => { await supabase?.auth.signOut(); history.replaceState({}, "", location.pathname); setRecovery(false); setSession(null); setBoot("ready"); }} />;
  else if (boot === "loading") view = (
    <div className="grid h-full place-items-center" role="status"><div className="flex items-center gap-3 text-muted"><Loader2 className="animate-spin" size={20} />Verifying your session and workspace…</div></div>
  );
  else if (boot === "error") view = (
    <div className="mx-auto max-w-md p-6 pt-24"><Empty icon={AlertTriangle} title="Workspace could not be opened"><p>{bootError}</p><div className="mt-3 flex justify-center gap-2"><Button onClick={() => location.reload()}>Retry</Button><Button variant="dark" onClick={async () => { await supabase?.auth.signOut(); setBoot("ready"); }}>Sign out</Button></div></Empty></div>
  );
  else if (boot === "no-profile" && needsProfile) view = <FirstTimeSetup invoke={invoke} onComplete={async () => {
    setBoot("loading");
    try {
      setSession(await loadSession());
      setNeedsProfile(null);
      setBoot("ready");
    } catch (e) {
      setSession(null);
      setBootError(e instanceof Error ? e.message : "The workspace could not be loaded.");
      setBoot("error");
    }
  }} onSignOut={async () => { await supabase?.auth.signOut(); setBoot("ready"); setNeedsProfile(null); }} />;
  else if (!session) view = authView
    ? <AuthScreen mode={authView} onMode={setAuthView} onBack={() => setAuthView(null)} onPreview={openPreview} />
    : <Landing onAuth={setAuthView} onPreview={CONFIGURED ? undefined : openPreview} />;
  else {
    const can = makeCan(session.role, session.grants);
    const allowed = routeAllowed(nav.route, session.role, can);
    view = (
      <AppContext.Provider value={{
        ...session, invoke, can, nav, go, signOut, toast, switchWorkspace, refreshSession,
        updateUserName: session.preview ? (name: string) => { if (name.trim()) setSession({ ...session, user: { ...session.user, name: name.trim() } }); } : undefined,
        setRole: session.preview ? (r) => { setSession(previewSession(r)); go("jd-chat"); } : undefined,
      }}>
        <Shell allowed={allowed} />
        <Inactivity exempt={isFullAccess(session.role)} invoke={invoke} preview={session.preview} onExpire={signOut} />
      </AppContext.Provider>
    );
  }
  return <RootErrorBoundary>{view}{toaster}</RootErrorBoundary>;
}

/** Last-resort boundary: a render crash must never leave a blank page. */
class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: { componentStack?: string }) {
    console.error("[JD] render crash:", error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: "100%", display: "grid", placeItems: "center", background: "#f4f2ec", color: "#17191c", fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <div style={{ maxWidth: 420, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, marginBottom: 8 }}>Something went wrong</h1>
          <p style={{ color: "#666a70", fontSize: 14, marginBottom: 16 }}>{String(this.state.error.message || this.state.error)}</p>
          <button onClick={() => location.reload()} style={{ padding: "8px 18px", borderRadius: 10, border: "1px solid #ddd8cb", background: "#fffefb", cursor: "pointer" }}>Reload</button>
        </div>
      </div>
    );
  }
}

function Inactivity({ exempt, invoke, preview, onExpire }: { exempt: boolean; invoke: Invoke; preview: boolean; onExpire: () => void }) {
  const [minutes, setMinutes] = useState(5);
  const [left, setLeft] = useState<number | null>(null);
  const last = useRef(Date.now());
  useEffect(() => {
    if (preview) invoke("settings").then((s) => setMinutes(s.inactivity)).catch(() => {});
  }, [invoke, preview]);
  useEffect(() => {
    if (exempt || !minutes) return;
    last.current = Date.now();
    const touch = () => { last.current = Date.now(); };
    const events = ["pointerdown", "keydown", "pointermove", "scroll"];
    events.forEach((e) => addEventListener(e, touch, { passive: true, capture: true }));
    const t = setInterval(() => {
      const remaining = minutes * 60 - (Date.now() - last.current) / 1000;
      if (remaining <= 0) onExpire();
      setLeft(remaining <= 60 ? Math.max(0, Math.ceil(remaining)) : null);
    }, 1000);
    return () => { clearInterval(t); events.forEach((e) => removeEventListener(e, touch, { capture: true })); };
  }, [exempt, minutes, onExpire]);
  if (exempt || left === null) return null;
  return (
    <Modal title="Still there?" onClose={() => { last.current = Date.now(); setLeft(null); }}>
      <p className="text-sm text-muted">For your security you will be signed out in <strong className="font-mono text-ink">{left}s</strong>.</p>
      <div className="flex justify-end gap-2"><Button onClick={onExpire}>Sign out now</Button><Button variant="primary" data-autofocus onClick={() => { last.current = Date.now(); setLeft(null); }}>Stay signed in</Button></div>
    </Modal>
  );
}

/** First-run: create a business + profile for a newly confirmed user. */
function FirstTimeSetup({ invoke, onComplete, onSignOut }: { invoke: Invoke; onComplete: () => void | Promise<void>; onSignOut: () => void }) {
  const [preset, setPreset] = useState("");
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "bad" | "ok"; text: string } | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await invoke("workspaceCreate", { name, industry: preset || "general", address, phone });
      setBusy(false);
      await onComplete();
    } catch (error) {
      setBusy(false);
      setMsg({ tone: "bad", text: error instanceof Error ? error.message : "Failed to create workspace." });
    }
  };

  return (
    <div className="grid h-full lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r border-line bg-surface p-10 text-ink lg:flex">
        <div className="font-display text-2xl italic tracking-tight">JAMES-DENNING</div>
        <blockquote className="font-display text-5xl leading-tight">A proposal is not an execution.<br /><span className="text-muted">A finished run is not proof.</span></blockquote>
        <p className="text-sm text-muted">Your account is confirmed. Create your first workspace to begin.</p>
      </aside>
      <main className="flex flex-col overflow-y-auto p-6">
        <Button variant="ghost" size="sm" onClick={onSignOut}>Sign out</Button>
        <div className="m-auto w-full max-w-sm space-y-4">
          <h1 className="font-display text-5xl">Create your workspace</h1>
          {!details ? (
            <>
              <p className="text-sm text-muted">Choose a preset for your workspace, or leave it as general.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {INDUSTRY_PRESETS.map(([k, l]) => (
                  <button key={k} aria-pressed={preset === k} onClick={() => setPreset(k)} className={`rounded-2xl border p-4 text-left font-display text-xl ${preset === k ? "border-ink bg-sunken" : "border-line bg-surface"}`}>{l}</button>
                ))}
              </div>
              <Button variant="primary" disabled={!preset} onClick={() => setDetails(true)}>Continue</Button>
            </>
          ) : (
            <>
              <form className="space-y-3" onSubmit={submit}>
                <Field label="Workspace name"><input className="field" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <Field label="Address"><input className="field" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
                <Field label="Phone"><input className="field" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
                {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
                <Button type="submit" variant="primary" busy={busy}>Create workspace</Button>
              </form>
              <Button variant="ghost" onClick={() => setDetails(false)}>Back</Button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

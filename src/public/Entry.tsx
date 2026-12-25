import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FlaskConical, ShieldCheck } from "lucide-react";
import { CONFIGURED, supabase } from "../data/client";
import { Button, Field, Notice, StateRail } from "../ui/kit";

export const Mark = ({ className = "" }: { className?: string }) => (
  <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
    <span className="grid size-7 place-items-center rounded-lg bg-accent font-display text-lg italic text-accent-ink">J</span>
    JAMES-DENNING
  </span>
);

export function Landing({ onAuth, onPreview }: { onAuth: (m: "signin" | "signup") => void; onPreview?: () => void }) {
  const [stage, setStage] = useState(0);
  const stages = ["proposed", "saved", "approved", "executing", "completed", "verified"];
  useEffect(() => { const t = setInterval(() => setStage((s) => (s + 1) % 6), 1800); return () => clearInterval(t); }, []);
  const captions = [
    "JD drafts a plan from your records. Nothing has happened yet.",
    "You keep it. It is now on file, still not running.",
    "An owner or admin signs off on the exact action.",
    "Specialists do the work, step by step, on the record.",
    "The run finished. That alone proves nothing outside.",
    "Evidence confirms the outcome in the real world.",
  ];
  return (
    <div className="h-full overflow-y-auto">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Mark />
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => onAuth("signin")}>Sign in</Button>
          <Button variant="dark" onClick={() => onAuth("signup")}>Create account</Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 pb-20">
        <section className="grid items-center gap-10 py-10 lg:grid-cols-[1.15fr_.85fr] lg:py-20">
          <div className="rise">
            <p className="font-mono text-xs uppercase tracking-[.2em] text-accent">Idea-to-business platform</p>
            <h1 className="mt-4 font-display text-6xl leading-[.95] sm:text-7xl xl:text-[5.25rem]">Say the outcome.<br /><em className="text-accent">Approve</em> the moves.</h1>
            <p className="mt-6 max-w-lg text-lg text-muted">JD is your AI operations assistant. It reads your workspace, plans the work, briefs specialist agents and stops for your signature before anything that matters.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" variant="primary" onClick={() => onAuth("signup")}>Start a workspace <ArrowRight size={17} /></Button>
              {onPreview && <Button size="lg" icon={FlaskConical} onClick={onPreview}>Explore with sample data</Button>}
            </div>
          </div>
          <div className="rounded-3xl border border-line bg-surface p-6 shadow-[8px_8px_0_var(--ink)]">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted">Illustration · how every action is tracked</p>
            <p className="my-6 min-h-20 font-display text-3xl leading-tight">{captions[stage]}</p>
            <StateRail stage={stages[stage]} />
          </div>
        </section>
        <section className="grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-3">
          {[
            ["A conversation that works", "Ask, plan or execute. Answers come back as choices, forms, checklists and approvals you can act on."],
            ["Nine specialists", "Research, finance, design, security, quality, outreach and more. Quoted before they start."],
            ["A business you can run", "Contacts and custom tables, tasks and schedules, connectors, billing and a full audit trail."],
          ].map(([t, d]) => (
            <div key={t} className="bg-surface p-6"><h2 className="font-display text-2xl">{t}</h2><p className="mt-2 text-sm text-muted">{d}</p></div>
          ))}
        </section>
        <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-2 text-sm text-muted">
          {["Human approval for consequential actions", "Tenant-isolated data", "Read-only connectors by default", "3-day trial, started when you choose"].map((x) => <li key={x} className="flex items-center gap-2"><Check size={15} className="text-ok" />{x}</li>)}
        </ul>
      </main>
    </div>
  );
}

export function AuthScreen({ mode, onMode, onBack, onPreview }: { mode: "signin" | "signup"; onMode: (m: "signin" | "signup") => void; onBack: () => void; onPreview: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "bad" | "ok"; text: string } | null>(() => {
    const q = new URLSearchParams(location.search + "&" + location.hash.slice(1));
    const e = q.get("error_description");
    return e ? { tone: "bad", text: `Google sign-in failed: ${e}` } : null;
  });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { data, error } = mode === "signin"
      ? await supabase!.auth.signInWithPassword({ email, password })
      : await supabase!.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
    if (error) setMsg({ tone: "bad", text: error.message });
    else if (!data.session) setMsg({ tone: "ok", text: "Check your email to confirm the account." });
    setBusy(false);
  };
  const google = async () => {
    const { error } = await supabase!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname + location.search } });
    if (error) setMsg({ tone: "bad", text: error.message });
  };
  return (
    <div className="grid h-full lg:grid-cols-2">
      <aside className="hidden flex-col justify-between bg-rail p-10 text-rail-ink lg:flex">
        <Mark />
        <blockquote className="font-display text-5xl leading-tight">A proposal is not an execution.<br /><span className="text-rail-muted">A finished run is not proof.</span></blockquote>
        <p className="flex items-center gap-2 text-sm text-rail-muted"><ShieldCheck size={16} />Permissions, pricing and approvals are decided on the server.</p>
      </aside>
      <main className="flex flex-col overflow-y-auto p-6">
        <Button variant="ghost" size="sm" icon={ArrowLeft} className="self-start" onClick={onBack}>Back</Button>
        <div className="rise m-auto w-full max-w-sm space-y-4">
          <h1 className="font-display text-5xl">{mode === "signin" ? "Welcome back" : "Create account"}</h1>
          {!CONFIGURED ? (
            <>
              <Notice tone="warn" title="Sign-in is not configured">Set <code className="font-mono text-xs">VITE_SUPABASE_URL</code> and <code className="font-mono text-xs">VITE_SUPABASE_ANON_KEY</code>, then rebuild. No account can be created until then.</Notice>
              <Button variant="primary" size="lg" className="w-full" icon={FlaskConical} onClick={onPreview}>Open design preview</Button>
              <p className="text-center text-xs text-muted">Sample data held in this tab only. Nothing is sent or charged.</p>
            </>
          ) : (
            <>
              <Button size="lg" className="w-full" onClick={google}>Continue with Google</Button>
              <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              <form className="space-y-3" onSubmit={submit}>
                <Field label="Email"><input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
                <Field label="Password"><input className="field" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={mode === "signup" ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
                {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
                <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>{mode === "signin" ? "Sign in" : "Create account"}</Button>
              </form>
              <button className="w-full text-sm text-muted underline underline-offset-4" onClick={() => onMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "New here? Create an account" : "Already registered? Sign in"}</button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/** OAuth 2.1 consent for the inbound MCP server. */
export function Consent() {
  const authorizationId = new URLSearchParams(location.search).get("authorization_id");
  const [state, set] = useState<{ details?: any; error?: string; busy?: boolean; signedOut?: boolean }>({});
  useEffect(() => {
    if (!supabase) return set({ error: "Authorisation is unavailable because Supabase is not configured." });
    if (!authorizationId) return set({ error: "This link is missing its authorisation id." });
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) return set({ signedOut: true });
      const { data, error } = await (supabase.auth as any).oauth.getAuthorizationDetails(authorizationId);
      if (error) set({ error: error.message });
      else if (data?.redirect_url && !data.client) location.assign(data.redirect_url);
      else set({ details: data });
    })().catch((e) => set({ error: e.message }));
  }, [authorizationId]);
  const decide = async (approve: boolean) => {
    set((s) => ({ ...s, busy: true }));
    const oauth = (supabase!.auth as any).oauth;
    const { data, error } = await oauth[approve ? "approveAuthorization" : "denyAuthorization"](authorizationId);
    if (error) set({ error: error.message }); else location.assign(data.redirect_url);
  };
  return (
    <div className="grid min-h-full place-items-center p-5">
      <div className="w-full max-w-md space-y-4 rounded-3xl border border-line bg-surface p-7">
        <Mark />
        <h1 className="font-display text-4xl">Authorise an app</h1>
        {state.error && <Notice tone="bad">{state.error}</Notice>}
        {state.signedOut && <Notice tone="warn" action={<Button size="sm" onClick={() => supabase!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.href } })}>Sign in with Google</Button>}>Sign in to JAMES-DENNING to review this request.</Notice>}
        {state.details && (
          <>
            <p className="text-sm"><strong>{state.details.client?.name ?? "An MCP client"}</strong> wants to use JD tools as you.</p>
            <dl className="space-y-1 rounded-xl bg-sunken p-3 text-xs">
              <div><dt className="inline font-semibold">Redirects to: </dt><dd className="inline break-all font-mono">{state.details.redirect_uri}</dd></div>
              <div><dt className="inline font-semibold">Scopes: </dt><dd className="inline font-mono">{state.details.scope || "none listed"}</dd></div>
            </dl>
            <p className="text-sm text-muted">Consequential tools still require approval inside your workspace.</p>
            <div className="flex justify-end gap-2"><Button disabled={state.busy} onClick={() => decide(false)}>Deny</Button><Button variant="primary" busy={state.busy} onClick={() => decide(true)}>Approve access</Button></div>
          </>
        )}
        {!state.error && !state.signedOut && !state.details && <p className="text-sm text-muted" role="status">Loading request…</p>}
      </div>
    </div>
  );
}

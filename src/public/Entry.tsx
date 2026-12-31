import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, Check, FlaskConical, MessageSquare, ShieldCheck, Users } from "lucide-react";
import { CONFIGURED, supabase } from "../data/client";
import { Button, Field, Notice, StateRail } from "../ui/kit";
import PatternWaves from "../components/PatternWaves.jsx";
import SideRays from "../ui/SideRays";
import DitherVeil from "../ui/DitherVeil";

export const Mark = ({ className = "" }: { className?: string }) => (
  <span className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-semibold tracking-tight ${className}`}>
    <span className="grid size-7 place-items-center rounded-lg bg-ink font-display text-lg italic text-bg">J</span>
    JAMES-DENNING
  </span>
);

const FEATURES = [
  { icon: MessageSquare, title: "A conversation that works", body: "Ask, plan or execute. Answers come back as choices, forms, checklists and approvals you can act on." },
  { icon: Users, title: "Nine specialists", body: "Research, finance, design, security, quality, outreach and more. Quoted before they start." },
  { icon: Building2, title: "A business you can run", body: "Contacts and custom tables, tasks and schedules, connectors, billing and a full audit trail." },
];

const PLANS = [
  ["1 month", "₦9,900", "20 specialist rounds included"],
  ["3 months", "₦27,900", "60 specialist rounds included"],
  ["12 months", "₦99,900", "240 specialist rounds included"],
] as const;

const STEPS = [
  ["01", "Say the outcome", "Describe what should be true. JD checks your records and drafts a plan."],
  ["02", "Give the signature", "An owner or admin approves the exact action before anything consequential runs."],
  ["03", "Verify the result", "Specialists execute on the record, and the outcome is confirmed with evidence."],
] as const;

export function Landing({ onAuth, onPreview }: { onAuth: (m: "signin" | "signup") => void; onPreview?: () => void }) {
  const [stage, setStage] = useState(0);
  const stages = ["proposed", "saved", "approved", "executing", "completed", "verified"];
  useEffect(() => { const t = setInterval(() => setStage((s) => (s + 1) % 6), 1800); return () => clearInterval(t); }, []);

  // Inject JSON-LD structured data for SEO (CSP-compliant: added via JS, not inline HTML)
  useEffect(() => {
    const ld = [
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": "JAMES-DENNING",
        "legalName": "JAMES-DENNING",
        "url": "https://james-denning.com.ng/",
        "logo": "https://james-denning.com.ng/jd-mark.svg",
        "contactPoint": {
          "@type": "ContactPoint",
          "contactType": "customer service",
          "availableLanguage": ["en"],
        },
        "description": "JAMES-DENNING is an organization operations platform powered by JD, an autonomous AI operations assistant. JD turns ideas into businesses—planning work, briefing specialist AI agents, and stopping for your signature before anything consequential runs.",
        "address": {
          "@type": "PostalAddress",
          "addressCountry": "NG",
        },
        "foundingDate": "2026",
        "industry": "Software Development / Business Operations",
        "serviceType": ["Business Operations", "AI Operations Assistant", "Workspace Management", "E-commerce Store Builder", "Customer Relationship Management"],
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "JAMES-DENNING",
        "url": "https://james-denning.com.ng/",
        "potentialAction": {
          "@type": "SearchAction",
          "target": "https://james-denning.com.ng/?search={search_term}",
          "query-input": "required name=search_term",
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "JAMES-DENNING",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Web",
        "offers": {
          "@type": "Offer",
          "price": "9900",
          "priceCurrency": "NGN",
          "availability": "https://schema.org/InStock",
        },
      },
    ];
    ld.forEach((data) => {
      const el = document.createElement("script");
      el.type = "application/ld+json";
      el.textContent = JSON.stringify(data);
      document.head.appendChild(el);
    });
    return () => {
      document.querySelectorAll('script[type="application/ld+json"]').forEach((el) => el.remove());
    };
  }, []);
  const captions = [
    "JD drafts a plan from your records. Nothing has happened yet.",
    "You keep it. It is now on file, still not running.",
    "An owner or admin signs off on the exact action.",
    "Specialists do the work, step by step, on the record.",
    "The run finished. That alone proves nothing outside.",
    "Evidence confirms the outcome in the real world.",
  ];
  const eyebrow = "flex items-center gap-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted";
  return (
    <div className="h-full overflow-y-auto bg-bg text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-8">
          <Mark />
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" size="sm" className="hidden text-ink sm:inline-flex" onClick={() => onAuth("signin")}>Sign in</Button>
            <Button variant="dark" size="sm" onClick={() => onAuth("signup")}>Create account</Button>
          </div>
        </div>
      </header>
      <main className="pb-16">
        <section className="relative isolate overflow-hidden py-10 lg:py-16">
          <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
            <PatternWaves
              preset="silk"
              color="#e4e7ec"
              backgroundColor="#0a0b0d"
              fade="edges"
              fadeSize={0.7}
              spacing={9}
              speed={0.3}
              opacity={0.8}
              interactive
              cursorSize={60}
              cursorStrength={0.6}
            />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_58%_52%_at_24%_46%,rgba(10,11,13,.92)_0%,rgba(10,11,13,.62)_46%,transparent_88%)]" />
            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-bg" />
          </div>
          <div className="mx-auto max-w-6xl px-4 sm:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_.9fr]">
            <div className="rise">
              <p className={eyebrow}><span className="h-px w-4 bg-accent" aria-hidden />Organization Operations Platform</p>
              <h1 className="mt-4 font-display text-6xl leading-[.95] sm:text-7xl xl:text-[5.25rem]">Turn your idea into a business.<br /><em className="text-accent">Operated by JD.</em></h1>
              <p className="mt-6 max-w-lg text-lg text-muted">JAMES-DENNING turns ideas into businesses. JD reads your workspace, plans the work, briefs specialist agents, and stops for your signature before anything consequential runs.</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button size="lg" variant="dark" onClick={() => onAuth("signup")}>Start a workspace <ArrowRight size={17} /></Button>
                {onPreview && <Button size="lg" icon={FlaskConical} onClick={onPreview}>Explore with sample data</Button>}
              </div>
            </div>
            <div className="rounded-3xl border border-line bg-surface p-6">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted">How every action is tracked</p>
                <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                  <span className="size-1.5 animate-pulse rounded-full bg-ok" aria-hidden />Live state
                </span>
              </div>
              <p className="my-6 min-h-24 font-display text-3xl leading-tight">{captions[stage]}</p>
              <StateRail stage={stages[stage]} />
              <div className="mt-5 flex items-center gap-3 rounded-2xl border border-line bg-bg p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sunken text-ink"><ShieldCheck size={17} /></span>
                <p className="text-sm text-muted"><strong className="font-medium text-ink">Nothing runs without a signature.</strong> Every step is written to the audit trail.</p>
              </div>
            </div>
          </div>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <section className="mt-4">
          <p className={eyebrow}><span className="h-px w-4 bg-accent" aria-hidden />What you get</p>
          <h2 className="mt-2 max-w-xl font-display text-4xl leading-tight">Everything a small team needs to operate.</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="rounded-2xl border border-line bg-surface p-6 transition hover:-translate-y-0.5 hover:border-ink">
                  <span className="grid size-10 place-items-center rounded-xl bg-sunken text-ink"><Icon size={18} aria-hidden /></span>
                  <h3 className="mt-4 font-display text-2xl">{f.title}</h3>
                  <p className="mt-2 text-sm text-muted">{f.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mt-12 grid gap-8 rounded-2xl border border-line bg-surface p-6 sm:grid-cols-3 sm:p-8">
          {STEPS.map(([n, t, d]) => (
            <div key={n}>
              <span className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">{n}</span>
              <h3 className="mt-2 font-display text-2xl">{t}</h3>
              <p className="mt-1 text-sm text-muted">{d}</p>
            </div>
          ))}
        </section>

        <section className="mt-16">
          <p className={eyebrow}><span className="h-px w-4 bg-accent" aria-hidden />Pricing</p>
          <h2 className="mt-2 max-w-xl font-display text-4xl leading-tight">Prepaid. No card kept. Nothing renews itself.</h2>
          <p className="mt-3 max-w-xl text-muted">Every Builder plan includes 20 specialist rounds per month, billed once in Naira through Paystack. Start with a 3-day trial — no payment taken.</p>
          <p className="mt-2 max-w-xl text-muted">Specialist work is metered per active hour at your workspace's rate — <strong className="font-medium text-ink">₦1,500 / active hour</strong> by default. A round is 30 minutes, so the quote covers the time that will actually run, and you approve it before anything starts.</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {PLANS.map(([period, price, rounds], i) => (
              <div key={period} className={`rounded-2xl border bg-surface p-6 ${i === 1 ? "border-ink shadow-[6px_6px_0_var(--ink)]" : "border-line"}`}>
                <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">{period}</p>
                <p className="mt-2 font-display text-5xl">{price}</p>
                <p className="mt-2 text-sm text-muted">{rounds}</p>
                <Button className="mt-6 w-full" variant={i === 1 ? "primary" : "ghost"} onClick={() => onAuth("signup")}>Start free trial</Button>
              </div>
            ))}
          </div>
        </section>

        <ul className="mt-10 grid gap-3 border-t border-line pt-6 text-sm text-muted sm:grid-cols-2 lg:grid-cols-4">
          {["Human approval for consequential actions", "Tenant-isolated data", "Read-only connectors by default", "3-day trial, started when you choose"].map((x) => (
            <li key={x} className="flex items-center gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-ok-soft text-ok"><Check size={12} aria-hidden /></span>{x}</li>
          ))}
        </ul>
        </div>
      </main>
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-muted sm:px-8">
          <Mark className="text-sm" />
          <p>Idea to business, operated by JD.</p>
        </div>
      </footer>
    </div>
  );
}

export function AuthScreen({ mode, onMode, onBack, onPreview }: { mode: "signin" | "signup" | "reset"; onMode: (m: "signin" | "signup" | "reset") => void; onBack: () => void; onPreview: () => void }) {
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
    const unavailable = "Sign-in is unavailable because Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild.";
    if (!supabase) { setBusy(false); setMsg({ tone: "bad", text: unavailable }); return; }
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
        setBusy(false);
        setMsg(error
          ? { tone: "bad", text: error.message }
          : { tone: "ok", text: "If that address has an account, a password reset link is on its way. Check your inbox and spam folder." });
        return;
      }
      const { data, error } = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
      await settle(data, error);
    } catch (err) {
      setBusy(false);
      setMsg({ tone: "bad", text: err instanceof Error ? err.message : unavailable });
    }
  };
  const settle = async (data: any, error: any) => {
    if (error) setMsg({ tone: "bad", text: error.message });
    else if (!data.session) setMsg({
      tone: "ok",
      text: data.user?.identities?.length === 0
        ? "An account already exists for that address. Sign in, or reset your password if you have forgotten it."
        : "Check your email to confirm the account.",
    });
    setBusy(false);
  };
  const google = async () => {
    if (!supabase) return setMsg({ tone: "bad", text: "Google sign-in is unavailable because Supabase is not configured." });
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname + location.search } });
      if (error) setMsg({ tone: "bad", text: error.message });
    } catch (err) {
      setMsg({ tone: "bad", text: err instanceof Error ? err.message : "Google sign-in failed." });
    }
  };
  return (
    <div className="grid h-full lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r border-line bg-surface p-10 text-ink lg:flex">
        <Mark />
        <blockquote className="font-display text-5xl leading-tight">A proposal is not an execution.<br /><span className="text-muted">A finished run is not proof.</span></blockquote>
        <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck size={16} />Permissions, pricing and approvals are decided on the server.</p>
      </aside>
      <main className="relative flex flex-col overflow-y-auto p-6">
        <div className="absolute inset-0 -z-10" style={{ position: 'absolute', inset: 0, zIndex: -1 }}>
          <SideRays rayColor1="#c2471c" rayColor2="#bea4ff" origin="top-right" intensity={1.5} speed={1.5} followMouse={false} opacity={0.2} density={4} />
        </div>
        <Button variant="ghost" size="sm" icon={ArrowLeft} className="self-start" onClick={onBack}>Back</Button>
        <div className="grid w-full lg:grid-cols-2 lg:gap-8 gap-6 lg:items-start">
          {/* DitherVeil: on top on mobile, beside the form on desktop */}
          <div className="lg:min-w-0">
            <div className="h-64 w-full lg:h-full lg:w-full">
              <DitherVeil
                src="/design/jd-tile.png"
                pattern="floyd"
                pixelSize={2}
                revealRadius={160}
                softness={0.6}
                linger={1}
                inkColor="#0a0b0d"
                paperColor="#e4e7ec"
              />
            </div>
          </div>
          <div className="rise m-auto w-full max-w-sm space-y-4 lg:m-0 lg:max-w-none">
            <h1 className="font-display text-5xl">{mode === "signin" ? "Welcome back" : mode === "signup" ? "Create account" : "Reset password"}</h1>
            {!CONFIGURED ? (
              <>
                <Notice tone="warn" title="Sign-in is not configured">Set <code className="font-mono text-xs">VITE_SUPABASE_URL</code> and <code className="font-mono text-xs">VITE_SUPABASE_ANON_KEY</code>, then rebuild. No account can be created until then.</Notice>
                <Button variant="primary" size="lg" className="w-full" icon={FlaskConical} onClick={onPreview}>Open design preview</Button>
                <p className="text-center text-xs text-muted">Sample data held in this tab only. Nothing is sent or charged.</p>
              </>
            ) : (
              <>
                {mode !== "reset" && <>
                  <Button size="lg" className="w-full" onClick={google}>Continue with Google</Button>
                  <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
                </>}
                <form className="space-y-3" onSubmit={submit}>
                  <Field label="Email"><input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
                  {mode !== "reset" && <Field label="Password"><input className="field" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={mode === "signup" ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
                  {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
                  <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>{mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}</Button>
                </form>
                {mode === "signin" && <button className="w-full text-sm text-muted underline underline-offset-4" onClick={() => onMode("reset")}>Forgot password?</button>}
                <button className="w-full text-sm text-muted underline underline-offset-4" onClick={() => onMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "New here? Create an account" : mode === "signup" ? "Already registered? Sign in" : "Back to sign in"}</button>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/** Completes a Supabase password-recovery link (type=recovery). */
export function ResetPassword({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "bad" | "ok"; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setMsg({ tone: "bad", text: "The passwords do not match." });
    if (!supabase) return setMsg({ tone: "bad", text: "Password recovery is unavailable because Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild." });
    setBusy(true); setMsg(null);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      setBusy(false);
      if (error) setMsg({ tone: "bad", text: error.message });
      else { setMsg({ tone: "ok", text: "Password updated. Opening your workspace…" }); onDone(); }
    } catch (err) {
      setBusy(false);
      setMsg({ tone: "bad", text: err instanceof Error ? err.message : "The password could not be updated. Try again." });
    }
  };
  return (
    <div className="grid h-full place-items-center overflow-y-auto p-6">
      <div className="rise w-full max-w-sm space-y-4">
        <Mark />
        <h1 className="font-display text-5xl">Choose a new password</h1>
        <form className="space-y-3" onSubmit={submit}>
          <Field label="New password"><input className="field" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="Confirm new password"><input className="field" type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>Update password</Button>
        </form>
        <button className="w-full text-sm text-muted underline underline-offset-4" onClick={onBack}>Back to sign in</button>
      </div>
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

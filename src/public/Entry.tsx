import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FlaskConical, MessageSquare, ShieldCheck } from "lucide-react";
import { CONFIGURED, supabase } from "../data/client";
import { Button, Field, Notice } from "../ui/kit";
import SplitText from "../ui/SplitText";
import Reveal from "../ui/Reveal";
import SmoothScroll from "../ui/SmoothScroll";
import PatternWaves from "../components/PatternWaves.jsx";
import SideRays from "../ui/SideRays";

export const Mark = ({ className = "" }: { className?: string }) => (
  <span className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-semibold tracking-tight ${className}`}>
    <span className="grid size-7 place-items-center rounded-lg bg-ink font-display text-lg italic text-bg">J</span>
    JAMES-DENNING
  </span>
);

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

export function Landing({ onAuth }: { onAuth: (m: "signin" | "signup") => void }) {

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
  const eyebrow = "flex items-center gap-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted";
  return (
    <div className="h-full overflow-y-auto bg-bg text-ink">
      <SmoothScroll />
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
        <section className="relative isolate overflow-hidden py-40">
          <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
            <PatternWaves
              preset="silk"
              color="#ede8df"
              backgroundColor="#0c0b0a"
              fade="edges"
              fadeSize={0.7}
              spacing={9}
              speed={0.3}
              opacity={0.15}
              interactive
              cursorSize={60}
              cursorStrength={0.6}
            />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_58%_52%_at_24%_46%,rgba(10,11,13,.92)_0%,rgba(10,11,13,.62)_46%,transparent_88%)]" />
            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-bg" />
          </div>
          <div className="mx-auto max-w-6xl px-4 sm:px-8">
            <div className="flex flex-col items-start gap-8">
              <Reveal trigger="mount" distance={24} stagger={0.08} className="rise">
                <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted">
                  <span className="h-px w-4 bg-accent" aria-hidden />JAMES-DENNING
                </p>
                <SplitText tag="h1" className="mt-4 font-display text-[5rem] sm:text-[6rem] lg:text-[7rem] leading-[0.96] tracking-[-0.025em] text-wrap-balance max-w-[14ch]" stagger={0.05} duration={0.55} delay={0.1} reveal="words" segments={[
                  { text: "Turn your idea into a " },
                  { text: "business.", accent: true }
                ]} />
                <p className="mt-6 text-[19px] leading-relaxed text-muted max-w-[52ch]">JAMES-DENNING turns ideas into businesses. JD reads your workspace, plans the work, briefs specialist agents, and stops for your signature before anything consequential runs.</p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Button size="lg" variant="primary" className="h-12" onClick={() => onAuth("signup")}>Start a workspace <ArrowRight size={17} /></Button>
                  <a href="#what-you-get" className="text-muted hover:text-accent transition-colors">See how it works<span className="ml-1">→</span></a>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        <div id="what-you-get" className="mx-auto max-w-6xl px-4 sm:px-8">
        <Reveal className="mt-4">
          <p className={eyebrow}><span className="h-px w-4 bg-accent" aria-hidden />WHAT YOU GET</p>
          <h2 className="mt-2 font-display text-[5rem] sm:text-[6rem] lg:text-[6.5rem] leading-[0.96] tracking-[-0.025em] text-wrap-balance max-w-[14ch]">Everything a small team needs to <em className="text-accent italic">operate.</em></h2>

          {/* Row 1 */}
          <div className="mt-12 flex flex-col lg:flex-row gap-8 lg:gap-12">
            <div className="flex-1 lg:flex-4">
              <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">Conversation</p>
              <h3 className="mt-2 font-display text-3xl sm:text-4xl leading-tight">A conversation that works</h3>
              <p className="mt-4 text-sm text-muted max-w-[45ch]">Ask, plan or execute. Answers come back as choices, forms, checklists and approvals you can act on.</p>
            </div>
            <div className="flex-1 lg:flex-8 mt-8 lg:mt-0">
              <div className="rounded-[16px] border border-line bg-surface p-6">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-sunken text-ink"><MessageSquare size={18} aria-hidden /></span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">Inbox</p>
                    <p className="mt-0.5 text-sm text-muted">Message from research agent</p>
                  </div>
                </div>
                <div className="mt-4 rounded-xl border border-line bg-sunken p-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={14} className="text-ink" />
                    <span className="text-sm text-ink">Approve data export</span>
                  </div>
                  <div className="flex items-end justify-between mt-2">
                    <span className="text-xs text-muted">Quoted: ₦1,500 / hr</span>
                    <Button variant="primary" size="sm" className="text-ink hover:opacity-90">Approve and sign</Button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2 */}
          <div className="mt-12 grid gap-8 lg:grid-cols-2">
            <div className="rounded-[16px] border border-line bg-surface p-6">
              <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">Team</p>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="mt-2 font-display text-[28px] leading-tight">Nine specialists</h3>
                <span className="font-mono text-[11px] text-muted">9 specialists</span>
              </div>
              <p className="mt-4 text-sm text-muted">Research, finance, design, security, quality, outreach and more. Quoted before they start.</p>
            </div>
            <div className="rounded-[16px] border border-line bg-surface p-6">
              <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">Operations</p>
              <h3 className="mt-2 font-display text-3xl leading-tight">A business you can run</h3>
              <p className="mt-4 text-sm text-muted">Contacts and custom tables, tasks and schedules, connectors, billing and a full audit trail.</p>
            </div>
          </div>

          {/* Row 3: Steps timeline */}
          <div className="mt-12 relative">
            <div className="absolute left-[24px] top-0 bottom-[80px] w-[1px] bg-accent/50" />
            {STEPS.map(([n, t, d]) => (
              <div key={n} className="relative pl-[40px] mb-8">
                <div className="absolute left-0 top-[4px] w-[9px] h-[9px] rounded-full bg-accent" />
                <span className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">{n}</span>
                <h3 className="mt-1 font-display text-[40px] leading-tight">{t}</h3>
                <p className="mt-2 text-sm text-muted">{d}</p>
              </div>
            ))}
          </div>
        </Reveal>
        </div>

        <Reveal className="mt-16">
          <p className={eyebrow}><span className="h-px w-4 bg-accent" aria-hidden />Pricing</p>
          <h2 className="mt-2 max-w-xl font-display text-4xl leading-tight">Prepaid. No card kept. Nothing renews itself.</h2>
          <p className="mt-3 max-w-xl text-muted">Every Builder plan includes 20 specialist rounds per month, billed once in Naira through Paystack. Start with a 3-day trial — no payment taken.</p>
          <p className="mt-2 max-w-xl text-muted">Specialist work is metered per active hour at your workspace's rate — <strong className="font-medium text-ink">₦1,500 / active hour</strong> by default. A round is 30 minutes, so the quote covers the time that will actually run, and you approve it before anything starts.</p>
          <Reveal trigger="view" stagger={0.07} className="mt-6 grid gap-4 sm:grid-cols-3">
            {PLANS.map(([period, price, rounds], i) => (
              <div key={period} className={`rounded-2xl border bg-surface p-6 ${i === 1 ? "border-ink shadow-[6px_6px_0_var(--ink)]" : "border-line"}`}>
                <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted">{period}</p>
                <p className="mt-2 font-display text-5xl">{price}</p>
                <p className="mt-2 text-sm text-muted">{rounds}</p>
                <Button className="mt-6 w-full" variant={i === 1 ? "primary" : "ghost"} onClick={() => onAuth("signup")}>Start free trial</Button>
              </div>
            ))}
          </Reveal>
        </Reveal>

        <Reveal trigger="view" stagger={0.07} className="mt-10 grid gap-3 border-t border-line pt-6 text-sm text-muted sm:grid-cols-2 lg:grid-cols-4">
          {["Human approval for consequential actions", "Tenant-isolated data", "Read-only connectors by default", "3-day trial, started when you choose"].map((x) => (
            <li key={x} className="flex items-center gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-ok-soft text-ok"><Check size={12} aria-hidden /></span>{x}</li>
          ))}
        </Reveal>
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
        <Reveal trigger="mount" distance={20} duration={0.6} stagger={0.08} delay={0.25} className="rise m-auto w-full max-w-sm space-y-5">
          <Button variant="ghost" size="sm" icon={ArrowLeft} className="self-start mb-4" onClick={onBack}>Back</Button>
          <h1 className="font-display text-5xl">{mode === "signin" ? "Welcome back" : mode === "signup" ? "Create account" : "Reset password"}</h1>
          <p className="mt-2 text-sm text-muted">{mode === "signin" ? "Sign in to your workspace." : mode === "signup" ? "Create your account." : "Reset your password."}</p>
          {!CONFIGURED ? (
            <>
              <Notice tone="warn" title="Sign-in is not configured">Set <code className="font-mono text-xs">VITE_SUPABASE_URL</code> and <code className="font-mono text-xs">VITE_SUPABASE_ANON_KEY</code>, then rebuild. No account can be created until then.</Notice>
              <Button variant="primary" size="lg" className="w-full" icon={FlaskConical} onClick={onPreview}>Open design preview</Button>
              <p className="text-center text-xs text-muted">Sample data held in this tab only. Nothing is sent or charged.</p>
            </>
          ) : (
            <>
              {mode !== "reset" && <>
                <Button size="lg" className="w-full" onClick={google} variant="ghost">Continue with Google</Button>
                <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              </>}
              <form className="space-y-5" onSubmit={submit}>
                <Field label="Email"><input className="field h-12" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
                {mode !== "reset" && (
                  <div className="flex items-baseline justify-between mb-3">
                    <label className="block">
                      <span className="mb-1 block font-medium text-muted">Password</span>
                      <input className="field h-12" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={mode === "signup" ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />
                    </label>
                    <button className="text-sm text-accent underline-draw hover:text-accent/80 transition-colors" onClick={() => onMode("reset")}>Forgot password?</button>
                  </div>
                )}
                {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
                <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>{mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}</Button>
              </form>
              {mode === "signin" && <button className="w-full text-sm text-accent underline-draw hover:text-accent/80 transition-colors" onClick={() => onMode("reset")}>Forgot password?</button>}
              <button className="w-full text-sm text-accent underline-draw hover:text-accent/80 transition-colors" onClick={() => onMode(mode === "signin" ? "signup" : "signin")}>{mode === "signin" ? "New here? Create an account" : mode === "signup" ? "Already registered? Sign in" : "Back to sign in"}</button>
            </>
          )}
        </Reveal>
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
        <button className="w-full text-sm text-muted underline-draw" onClick={onBack}>Back to sign in</button>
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

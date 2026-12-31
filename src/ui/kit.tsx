import { useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, CircleDashed, CircleDot, CircleSlash, Clock, Loader2, PlugZap, RefreshCw, ShieldCheck, X, XCircle, HelpCircle, type LucideIcon } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "../utils/cn";
import { UnavailableError } from "../data/client";
import { Select } from "./Select";

export function Button({ variant = "secondary", size = "md", icon: Icon, busy, children, className, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" | "dark"; size?: "sm" | "md" | "lg"; icon?: LucideIcon; busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy}
      className={cn("inline-flex items-center justify-center gap-2 rounded-full font-medium transition duration-150 whitespace-nowrap disabled:opacity-45",
        size === "sm" ? "h-8 px-3 text-xs" : size === "lg" ? "h-12 px-6 text-base" : "h-9 px-4 text-sm",
        variant === "primary" && "bg-ink text-bg hover:opacity-90 hover:-translate-y-0.5",
        variant === "dark" && "bg-ink text-bg hover:opacity-90 hover:-translate-y-0.5",
        variant === "secondary" && "border border-line bg-surface text-ink hover:bg-sunken hover:-translate-y-0.5",
        variant === "ghost" && "text-muted hover:bg-sunken hover:text-ink hover:-translate-y-0.5",
        variant === "danger" && "border border-bad/40 text-bad hover:bg-bad-soft hover:-translate-y-0.5",
        className)}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : Icon && <Icon size={size === "sm" ? 13 : 15} aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, size = 16, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; size?: number }) {
  return (
    <button type="button" aria-label={label} title={label} {...p}
      className={cn("grid size-8 shrink-0 place-items-center rounded-full text-muted transition duration-150 hover:bg-sunken hover:text-ink hover:-translate-y-0.5 disabled:opacity-40", className)}>
      <Icon size={size} aria-hidden />
    </button>
  );
}

export function Card({ children, className, title, hint, actions }: { children?: ReactNode; className?: string; title?: ReactNode; hint?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-surface p-4 sm:p-5", className)}>
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold leading-tight">{title}</h3>
            {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES: Record<string, [string, LucideIcon]> = {
  ok: ["bg-ok-soft text-ok", CheckCircle2],
  warn: ["bg-warn-soft text-warn", Clock],
  bad: ["bg-bad-soft text-bad", XCircle],
  info: ["bg-info-soft text-info", CircleDot],
  idle: ["bg-sunken text-muted", CircleDashed],
};
const STATUS_TONE: Record<string, [keyof typeof TONES, LucideIcon?]> = {
  completed: ["ok"], verified: ["ok", ShieldCheck], published: ["ok"], connected: ["ok"], active: ["ok"], paid: ["ok"], sent: ["ok"], approved: ["info", CheckCircle2], hired: ["ok"], delivered: ["ok"],
  queued: ["idle", Clock], proposed: ["idle"], saved: ["idle", CircleDot], draft: ["idle"], paused: ["idle"], cancelled: ["idle", CircleSlash], archived: ["idle"], deprecated: ["idle"], not_connected: ["idle"], ended: ["idle"],
  running: ["info", Loader2], planning: ["info", Loader2], executing: ["info", Loader2], in_progress: ["info"], submitted: ["info"], new: ["info"],
  awaiting_approval: ["warn"], needs_review: ["warn"], pending: ["warn"], retry_wait: ["warn", RefreshCw], partially_completed: ["warn", AlertTriangle], blocked: ["warn", AlertTriangle], waiting: ["warn"], requested: ["warn"], standby: ["warn"], unknown: ["warn", HelpCircle],
  failed: ["bad"], rejected: ["bad"], revoked: ["bad"], declined: ["bad"], abandoned: ["bad"], reversed: ["bad"], expired: ["bad"],
};
export const humanise = (s: string) => { const t = String(s ?? "").replace(/[_-]+/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };

export function Status({ value, label }: { value: string; label?: string }) {
  const [tone, icon] = STATUS_TONE[value] ?? ["idle", HelpCircle];
  const [cls, fallback] = TONES[tone];
  const Icon = icon ?? fallback;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", cls)}>
      <Icon size={12} aria-hidden className={Icon === Loader2 ? "animate-spin" : ""} />{label ?? humanise(value)}
    </span>
  );
}

export const STAGES = ["proposed", "saved", "approved", "executing", "completed", "verified"] as const;

export type { StepperProps, StepperOrientation } from "./Stepper";
export { default as Stepper } from "./Stepper";

export function Page({ title, eyebrow, intro, actions, children, wide }: { title: ReactNode; eyebrow?: string; intro?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("mx-auto w-full px-4 py-6 sm:px-8 sm:py-9 rise", wide ? "max-w-7xl" : "max-w-5xl")}>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted"><span className="h-px w-4 bg-accent" aria-hidden />{eyebrow}</p>}
          <h1 className="font-display text-4xl leading-none sm:text-5xl">{title}</h1>
          {intro && <p className="mt-2 max-w-2xl text-sm text-muted">{intro}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: [string, string, number?][]; value: string; onChange: (v: string) => void }) {
  const reduce = useReducedMotion();
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tabsEl = tabsRef.current;
    if (!tabsEl) return;
    const activeIndex = tabs.findIndex(([id]) => id === value);
    if (activeIndex < 0) {
      setIndicator(null);
      return;
    }
    const activeTab = tabsEl.children[activeIndex] as HTMLElement;
    const rect = activeTab.getBoundingClientRect();
    const parentRect = tabsEl.getBoundingClientRect();
    setIndicator({
      left: rect.left - parentRect.left,
      width: rect.width
    });
  }, [value, tabs]);

  return (
    <div ref={tabsRef} role="tablist" className="scroll-thin flex gap-1 overflow-x-auto border-b border-line relative pb-2">
      {tabs.map(([id, label, count]) => {
        const isActive = value === id;
        return (
          <button key={id} role="tab" aria-selected={isActive} onClick={() => onChange(id)}
            className={cn("-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm", isActive ? "border-ink font-semibold" : "border-transparent text-muted hover:text-ink")}>
            {label}{!!count && <span className="rounded-full bg-sunken px-1.5 text-[11px] font-semibold text-muted">{count}</span>}
          </button>
        );
      })}
      {indicator && (
        <motion.div
          className="absolute bottom-[-1px] h-[2px] bg-ink rounded-full pointer-events-none"
          style={{ bottom: '-1px' }}
          initial={{ left: indicator.left, width: indicator.width }}
          animate={{ left: indicator.left, width: indicator.width }}
          transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 30 }}
        />
      )}
    </div>
  );
}

export function Empty({ icon: Icon = CircleDashed, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-2 rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      <Icon size={26} className="text-muted" aria-hidden />
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Notice({ tone = "info", title, children, action }: { tone?: "info" | "warn" | "bad" | "ok"; title?: string; children?: ReactNode; action?: ReactNode }) {
  const [cls] = TONES[tone];
  const Icon = tone === "ok" ? CheckCircle2 : tone === "info" ? CircleDot : AlertTriangle;
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("flex flex-wrap items-start gap-3 rounded-xl px-4 py-3 text-sm", cls)}>
      <Icon size={17} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{title && <p className="font-semibold">{title}</p>}<div className="text-ink/80">{children}</div></div>
      {action}
    </div>
  );
}

/** Loading, unavailable and error states. Children render only with real data. */
export function Load<T>({ q, children }: { q: { data?: T; error?: Error; loading: boolean; reload: () => void }; children: (data: T) => ReactNode }) {
  if (q.error) {
    const un = q.error instanceof UnavailableError;
    return (
      <Empty icon={un ? PlugZap : AlertTriangle} title={un ? "Backend not available" : "Could not load this"}>
        <p>{q.error.message}</p>
        {un && <p className="mt-1">Nothing is shown in its place.</p>}
        <Button size="sm" className="mt-3" icon={RefreshCw} onClick={q.reload}>Try again</Button>
      </Empty>
    );
  }
  if (q.data === undefined) return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => <div key={i} className="blink h-16 rounded-2xl bg-sunken" />)}
    </div>
  );
  return <>{children(q.data)}</>;
}

export function UncertainBanner({ show, onReadBack }: { show: boolean; onReadBack: () => void }) {
  if (!show) return null;
  return (
    <Notice tone="warn" title="We couldn't confirm that change" action={<Button size="sm" icon={RefreshCw} onClick={onReadBack}>Refresh and check</Button>}>
      The change may or may not have been saved. Refresh to check before you try again.
    </Notice>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full border transition duration-150 disabled:opacity-40", checked ? "border-ink bg-ink" : "border-line bg-sunken")}>
      <span className={cn("absolute top-0.5 size-4.5 rounded-full bg-surface shadow transition duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]", checked ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

export function Modal({ title, onClose, children, wide, drawer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; drawer?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const focusable = () => Array.from(el.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])'));
    (el.querySelector<HTMLElement>("[data-autofocus],input,textarea,select") ?? el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
      if (e.key === "Tab") {
        const f = focusable(); if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    el.addEventListener("keydown", key);
    return () => { el.removeEventListener("keydown", key); prev?.focus?.(); };
  }, []);
  return createPortal(
    <div className={cn("fixed inset-0 z-50 flex bg-black/45", drawer ? "justify-end" : "items-end justify-center sm:items-center sm:p-4")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        className={cn("rise scroll-thin flex flex-col overflow-y-auto border-line bg-surface text-ink shadow-2xl",
          drawer ? "h-full w-full max-w-md border-l" : cn("max-h-[90vh] w-full rounded-t-3xl border sm:rounded-3xl", wide ? "sm:max-w-3xl" : "sm:max-w-md"))}>
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
          <h2 id={id} className="font-display text-2xl">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="space-y-3 p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ title, body, confirmLabel = "Confirm", danger, busy, typed, onConfirm, onClose }:
  { title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean; typed?: string; onConfirm: () => void; onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <Modal title={title} onClose={onClose}>
      <div className="text-sm text-muted">{body}</div>
      {typed && <Field label={`Type “${typed}” to continue`}><input className="field" value={text} onChange={(e) => setText(e.target.value)} /></Field>}
      <div className="flex justify-end gap-2 pt-2">
        <Button onClick={onClose}>Keep as is</Button>
        <Button variant={danger ? "danger" : "primary"} busy={busy} disabled={!!typed && text !== typed} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

export type FieldSpec = { name: string; label: string; type?: "text" | "textarea" | "number" | "select" | "date" | "email" | "time" | "checkbox" | "password"; options?: (string | [string, string])[]; required?: boolean; initial?: any; hint?: string };

/** Schema-driven form used by dialogs across the product. */
export function Form({ fields, onSubmit, submitLabel = "Save", busy, disabled }: { fields: FieldSpec[]; onSubmit: (v: Record<string, any>) => void; submitLabel?: string; busy?: boolean; disabled?: boolean }) {
  const [v, set] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => [f.name, f.initial ?? (f.type === "checkbox" ? false : f.type === "select" && f.required ? pair(f.options?.[0] ?? "")[0] : "")])));
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
      {fields.map((f) => {
        const common = { className: "field", required: f.required, value: v[f.name] ?? "", onChange: (e: React.ChangeEvent<any>) => set({ ...v, [f.name]: e.target.value }) };
        if (f.type === "checkbox") return (
          <label key={f.name} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--accent)]" checked={!!v[f.name]} onChange={(e) => set({ ...v, [f.name]: e.target.checked })} />{f.label}</label>
        );
        return (
          <Field key={f.name} label={f.label + (f.required ? "" : " (optional)")} hint={f.hint}>
            {f.type === "textarea" ? <textarea rows={3} {...common} />
              : f.type === "select" ? <Select className="w-full" aria-label={f.label} value={String(v[f.name] ?? "")} onChange={(value) => set({ ...v, [f.name]: value })} options={[...(!f.required ? [{ value: "", label: "—" }] : []), ...(f.options ?? []).map((o) => { const [k, l] = pair(o); return { value: k, label: l }; })]} />
              : <input type={f.type ?? "text"} {...common} />}
          </Field>
        );
      })}
      <div className="flex justify-end pt-1"><Button type="submit" variant="primary" busy={busy} disabled={disabled}>{submitLabel}</Button></div>
    </form>
  );
}
const pair = (o: string | [string, string]): [string, string] => (Array.isArray(o) ? o : [o, humanise(o)]);

export function Table({ head, rows, empty = "Nothing here yet" }: { head: ReactNode[]; rows: { key: string; cells: ReactNode[]; detail?: ReactNode }[]; empty?: string }) {
  const [open, setOpen] = useState<string>();
  if (!rows.length) return <Empty title={empty} />;
  return (
    <div className="scroll-thin overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line font-mono text-[10px] uppercase tracking-wider text-muted">
          <tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-4 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <FragmentRow key={r.key} r={r} open={open === r.key} toggle={() => setOpen(open === r.key ? undefined : r.key)} span={head.length} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
function FragmentRow({ r, open, toggle, span }: { r: { cells: ReactNode[]; detail?: ReactNode }; open: boolean; toggle: () => void; span: number }) {
  return (
    <>
      <tr className={cn("border-b border-line last:border-0", r.detail && "cursor-pointer hover:bg-sunken/60")} onClick={r.detail ? toggle : undefined}>
        {r.cells.map((c, i) => (
          <td key={i} className="px-4 py-3 align-middle">
            {i === 0 && r.detail ? <button className="text-left font-medium" aria-expanded={open} onClick={(e) => { e.stopPropagation(); toggle(); }}>{c}</button> : c}
          </td>
        ))}
      </tr>
      {open && r.detail && <tr className="border-b border-line bg-sunken/40"><td colSpan={span} className="px-4 py-3">{r.detail}</td></tr>}
    </>
  );
}

export function Stat({ label, value, sub, onClick }: { label: string; value: ReactNode; sub?: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={cn("rounded-2xl border border-line bg-surface p-4 text-left", onClick && "transition hover:border-ink")}>
      <p className="font-mono text-[10px] uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 font-display text-4xl leading-none">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Tag>
  );
}

export function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs"><span>{label}</span><span className="font-mono text-muted">{used.toLocaleString()} / {max.toLocaleString()}</span></div>
      <div role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={max} className="h-1.5 overflow-hidden rounded-full bg-sunken">
        <div className={cn("h-full rounded-full", pct > 90 ? "bg-bad" : pct > 70 ? "bg-warn" : "bg-ink")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export const naira = (n: number) => "₦" + Number(n).toLocaleString("en-NG");
export const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

export function download(name: string, content: BlobPart, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const toCsv = (rows: (string | number | boolean | null | undefined)[][]) =>
  rows.map((r) => r.map((c) => {
    let s = String(c ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formulas
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(",")).join("\r\n");

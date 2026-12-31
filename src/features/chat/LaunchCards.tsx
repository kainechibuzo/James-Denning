// Company-builder cards shown under JD's reply: the ideas to choose from
// (each with a Build button), what Build set up, and a JD Cloud plan quote.
// Built with kit components and Tailwind; no backend-only imports.
import { useEffect, useMemo, useState } from "react";
import { Building2, Check, Code2, ExternalLink } from "lucide-react";
import { useAction, useApp } from "../../data/context";
import { WebsitePreview } from "./WebsitePreview";
import { Button, Card } from "../../ui/kit";
import { cn } from "../../utils/cn";
import EdgeGlow from "../../ui/EdgeGlow";
import {
  buildLaunchControlPrompt, extractLaunchCards,
  type LaunchCardIdeas, type LaunchCardLaunch,
} from "./launch-cards";

const BUILD_ROLES = ["owner", "admin", "manager"];
const HIRE_ROLES = ["owner", "admin"];

type LaunchCardsProps = {
  events: any[];
  role: string;
  onBuild?: (text: string, idea: Record<string, string>) => void;
  onEditWebsite?: (title: string, instruction: string, html: string) => void;
  onWebsiteResult?: (title: string, html: string) => void;
  onOpenSiteProject?: (id: string) => void;
  onOpenBusiness?: (businessId: string) => void;
  onOpenSpecialists?: () => void;
  onLaunched?: (businessId: string) => void;
  building?: string[];
  conversations?: Array<{ id: string; title: string }>;
  currentConversationId?: string | null;
  onSwitchConversation?: (id: string | null) => void;
  onNewConversation?: () => void;
};

const str = (v: unknown, max = 200) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "");

/** Three ideas, each with a Build button that sets it up. */
function IdeaCards({ cards, canBuild, onBuild, building }: {
  cards: LaunchCardIdeas; canBuild: boolean; onBuild: (text: string, idea: Record<string, string>) => void; building: string[];
}) {
  const [sending, setSending] = useState("");
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");

  const build = async (idea: Record<string, string>) => {
    if (sending || sent) return;
    setSending(idea.name); setError("");
    try {
      await onBuild(buildLaunchControlPrompt(idea), idea);
    } catch {
      setError(`Couldn't start building ${idea.name}. Tap Build again.`);
    } finally {
      setSending("");
      setSent(idea.name);
    }
  };

  const chosen = sent || building.find((name) => cards.ideas.some((idea) => idea.name.toLowerCase() === name)) || "";

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-label="Business ideas">
      <div className="mb-4">
        <h3 className="font-display text-2xl leading-none">Pick one and JD sets it up</h3>
        <p className="mt-1 text-sm text-muted">Build creates the business in JD with its plan, JD Cloud tables, launch checklist and first drafts. Nothing is spent and nothing leaves the app.</p>
      </div>
      <ol className="space-y-3" role="list">
        {cards.ideas.map((idea, index) => {
          const isPick = index === cards.recommended;
          const isChosen = Boolean(chosen) && chosen.toLowerCase() === idea.name.toLowerCase();
          const busy = sending === idea.name;
          return (
            <li key={idea.name}>
              <EdgeGlow className="rounded-xl border border-line p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <span className="shrink-0 font-mono text-xs text-muted">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h4 className="font-semibold text-ink">{str(idea.name, 100)}</h4>
                    {isPick && <span className="rounded-full bg-ink text-bg px-2 py-0.5 text-[10px] font-bold uppercase">JD's pick</span>}
                  </div>
                  {[idea.industry, idea.location].filter(Boolean).join(" · ") && (
                    <p className="mt-0.5 text-xs text-muted">{[idea.industry, idea.location].filter(Boolean).join(" · ")}</p>
                  )}
                  <p className="mt-1.5 text-sm">{str(idea.pitch, 300)}</p>
                </div>
              </div>
              {[idea.price, idea.startup_cost, idea.first_sale].some(Boolean) && (
                <ul className="flex gap-4 text-xs text-muted" aria-label="Key figures">
                  {idea.price && <li><span className="font-medium text-ink">Price</span> {str(idea.price)}</li>}
                  {idea.startup_cost && <li><span className="font-medium text-ink">To start</span> {str(idea.startup_cost)}</li>}
                  {idea.first_sale && <li><span className="font-medium text-ink">First sale</span> {str(idea.first_sale)}</li>}
                </ul>
              )}
              <div className="mt-2 space-y-1 text-sm">
                {idea.customers && <div className="flex gap-1"><span className="font-medium">Customers</span><span className="text-muted">{str(idea.customers)}</span></div>}
                {idea.revenue && <div className="flex gap-1"><span className="font-medium">How it makes money</span><span className="text-muted">{str(idea.revenue)}</span></div>}
                {idea.million && <div className="flex gap-1"><span className="font-medium">The maths to $1M a year</span><span className="text-muted">{str(idea.million)}</span></div>}
                {idea.risk && <div className="flex gap-1"><span className="font-medium">Biggest risk</span><span className="text-muted">{str(idea.risk)}</span></div>}
              </div>
              {canBuild && (
                <button
                  type="button"
                  disabled={busy || Boolean(chosen)}
                  aria-busy={busy ? "true" : undefined}
                  aria-label={`Build ${idea.name}`}
                  onClick={() => void build(idea)}
                  className={cn("w-full flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition",
                    busy || isChosen ? "border-line bg-sunken text-muted opacity-75" : "border-ink bg-ink text-bg hover:opacity-90")}
                >
                  {busy ? "Starting…" : isChosen ? "Building…" : `Build ${idea.name}`}
                </button>
              )}
              {!canBuild && <p className="text-xs text-muted">A workspace owner, admin or manager can build one of these.</p>}
              {error && <p className="mt-1 text-xs text-bad" role="alert">{error}</p>}
              </EdgeGlow>
            </li>
          );
        })}
      </ol>
      {cards.assumptions && <p className="mt-3 text-xs text-muted">Assumptions: {str(cards.assumptions)}</p>}
      {chosen && <p className="mt-2 text-xs text-ok" role="status">Building {chosen}: JD is setting it up below.</p>}
    </section>
  );
}

/** What Build set up, in one card. */
function LaunchSummary({ launch, onOpenBusiness }: { launch: LaunchCardLaunch; onOpenBusiness?: (businessId: string) => void }) {
  const tables = launch.tables.filter((t: any) => t.status !== "not_created");
  const failed = launch.tables.filter((t: any) => t.status === "not_created");
  return (
    <EdgeGlow>
      <Card title={`${launch.business.name} is set up`}
      actions={onOpenBusiness && launch.business.id ? (
        <Button size="sm" icon={Building2} onClick={() => onOpenBusiness(launch.business.id)}>Open {launch.business.name}</Button>
      ) : undefined}>
      <ul className="mt-3 space-y-2 text-sm" role="list">
        {launch.notesSaved > 0 && (
          <li className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-ok" /><span>{launch.notesSaved} key decision{launch.notesSaved === 1 ? "" : "s"} saved to its memory</span></li>
        )}
        {tables.length > 0 && (
          <li className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-ok" /><span>JD Cloud tables: {tables.map((t: any) => t.name + (t.status === "already_there" ? " (already there)" : "")).join(", ")}</span></li>
        )}
        {launch.cloudPlan && (
          <li className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-ok" /><span>JD Cloud {launch.cloudPlan.name} plan{launch.cloudPlan.limits ? ` · ${launch.cloudPlan.limits}` : ""}. Ask JD for a quote when it needs more room.</span></li>
        )}
        {failed.length > 0 && (
          <li className="flex items-start gap-2"><span className="shrink-0 text-warn">!</span><span>Not added to JD Cloud: {failed.map((t: any) => t.name).join("; ")}</span></li>
        )}
        {launch.cloudNote && (
          <li className="flex items-start gap-2"><span className="shrink-0 text-warn">!</span><span>{str(launch.cloudNote)}</span></li>
        )}
        {launch.tasksSaved > 0 && (
          <li className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-ok" /><span>Launch checklist: {launch.tasksSaved} task{launch.tasksSaved === 1 ? "" : "s"} saved</span></li>
        )}
        {launch.plan.length > 0 && (
          <li className="flex items-start gap-2"><Check size={14} className="mt-0.5 shrink-0 text-ok" /><span>Launch plan: {launch.plan.length} parts, written below</span></li>
        )}
      </ul>
    </Card>
    </EdgeGlow>
  );
}

/** "Keep it cooking": the Launch Manager hire offer. Minimal: quote + approve. */
function LaunchManagerOffer({ launch, role, onOpenSpecialists }: { launch: LaunchCardLaunch; role: string; onOpenSpecialists?: () => void }) {
  const canHire = HIRE_ROLES.includes(role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hired, setHired] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const act = useAction();

  if (dismissed || hired) return null;
  if (!launch.manager) return null;

  const approve = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const endsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const result = await act.run("hire", {
        specialist: launch.manager.role,
        brief: launch.manager.brief,
        businessId: launch.business.id,
        cadence: "continuous",
        roundSeconds: 300,
        dailyCapSeconds: 2400,
        endsAt,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        rateMinorPerHour: 150000,
      }, "Launch Manager approved");
      if (result?.hire?.hire_id || result?.status === "queued") setHired(true);
      else throw new Error("JD couldn't confirm the Launch Manager started.");
    } catch (e) {
      setError((e as Error).message || "JD couldn't start the Launch Manager. Nothing was charged.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Keep it cooking: hire a Launch Manager" className="border-warn/50">
      <p className="mt-1 text-sm">{launch.business.name}'s launch plan ({launch.plan.length} parts), one part per round, back to back.</p>
      <div className="mt-3 flex gap-2 text-xs text-muted">
        <span>30 min rounds</span><span>·</span><span>up to 4 h a day</span><span>·</span><span>7 days</span>
      </div>
      {!canHire && <p className="mt-2 text-xs text-muted">A workspace owner or admin can approve this.</p>}
      {canHire && !busy && !error && (
        <div className="mt-3 flex gap-2">
          <Button variant="primary" busy={busy} disabled={act.busy || busy} onClick={approve}>Approve Launch Manager</Button>
          <Button size="sm" onClick={() => setDismissed(true)}>Not now</Button>
          {onOpenSpecialists && <Button size="sm" variant="ghost" onClick={onOpenSpecialists}>Specialists</Button>}
        </div>
      )}
      {busy && <p className="mt-2 text-xs text-muted">Approving…</p>}
      {error && <p className="mt-1 text-xs text-bad" role="alert">{error}</p>}
    </Card>
  );
}

/** JD Cloud plan quote card: approve or decline. */
function CloudPlanQuote({ quote, onDecided }: { quote: any; onDecided?: (receipt: any) => void }) {
  const act = useAction();
  const { role } = useApp();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const open = quote.status === "awaiting_approval";
  const boss = role === "admin" || role === "owner";

  const decide = async (approve: boolean) => {
    setBusy(approve ? "approve" : "decline"); setError("");
    try {
      const result = await act.run("cloudDecide", { businessId: quote.business_id, quoteId: quote.quote_id, approve }, approve ? "Plan approved" : "Quote declined");
      const receipt = result && typeof result === "object" ? result : null;
      if (!receipt) throw new Error("JD couldn't confirm the result. Reload before trying again.");
      onDecided?.(receipt);
    } catch (e) {
      setError((e as Error).message || "JD couldn't record your decision. Nothing was changed.");
    } finally {
      setBusy("");
    }
  };

  if (!quote) return null;
  const name = quote.plan_name || quote.plan || "JD Cloud";

  return (
    <Card title={`JD Cloud ${name}: your quote`}
      className={cn(open ? "border-warn/50" : "border-line")}>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold">₦{(Number(quote.amount_minor ?? 0) / 100).toLocaleString("en-GB")} / month</span>
        {(quote.table_limit != null || quote.row_limit != null) && (
          <span className="text-muted">{quote.table_limit} tables · {quote.row_limit} rows</span>
        )}
        {open && quote.expires_at && <span className="text-muted text-xs">Valid until {new Date(quote.expires_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>}
      </div>
      <p className="mt-1 text-sm text-muted">
        Now on {str(quote.from_plan_name, 40) || "Free"}: {quote.usage?.tables ?? 0} tables and {quote.usage?.rows ?? 0} rows.
        {open && " Nothing is charged while charging is off."}
      </p>
      {open && quote.fits === false && <p className="mt-1 text-xs text-bad" role="status">This business keeps more than this plan holds, so it cannot switch to it.</p>}
      {open && boss && quote.can_decide !== false && (
        <div className="mt-3 flex gap-2">
          <Button variant="primary" busy={busy === "approve" || act.busy} disabled={busy !== "" || quote.fits === false} onClick={() => void decide(true)}>Approve {name}</Button>
          <Button busy={busy === "decline" || act.busy} disabled={busy !== ""} onClick={() => void decide(false)}>Decline</Button>
        </div>
      )}
      {open && !boss && <p className="mt-1 text-xs text-muted">A workspace owner or admin can approve this quote.</p>}
      {!open && (
        <p className="mt-1 text-xs text-ok" role="status">{quote.status === "approved" ? `Approved. ${str(quote.business_name || "This business")} is on JD Cloud ${name} now.` : "No problem. Nothing changed."}</p>
      )}
      {error && <p className="mt-1 text-xs text-bad" role="alert">{error}</p>}
    </Card>
  );
}

function SiteProjectCard({ site, onOpen }: { site: { id: string; title: string; slug: string; files: string[] }; onOpen?: (id: string) => void }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-label="Website project">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted">Website project</p>
          <h3 className="truncate font-display text-xl">{site.title}</h3>
          <p className="mt-1 text-xs text-muted">{site.files.join(" · ")}</p>
        </div>
        {onOpen && <Button size="sm" variant="dark" icon={Code2} onClick={() => onOpen(site.id)}>Open in Code editor</Button>}
      </div>
      <p className="mt-2 text-xs text-muted">Preview and edit the files, publish for a live link, or export the code in the Code editor.</p>
    </section>
  );
}

function SitePublishedCard({ site }: { site: { title: string; url: string } }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-label="Published website">
      <p className="text-xs font-medium uppercase tracking-wider text-muted">Website published</p>
      <h3 className="font-display text-xl">{site.title} is live</h3>
      <a href={site.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 break-all text-sm font-medium underline underline-offset-4">
        {site.url.replace(/^https?:\/\//, "")} <ExternalLink size={13} aria-hidden />
      </a>
    </section>
  );
}

export function LaunchCards({ events, role, onBuild, onEditWebsite, onWebsiteResult, onOpenSiteProject, onOpenBusiness, onOpenSpecialists, onLaunched, building = [], conversations, currentConversationId, onSwitchConversation, onNewConversation }: LaunchCardsProps) {
  const cards = useMemo(() => extractLaunchCards(events), [events]);
  const [dismissedQuote, setDismissedQuote] = useState(false);
  const launchedId = cards.launch?.business?.id || "";

  useEffect(() => {
    if (launchedId) onLaunched?.(launchedId);
  }, [launchedId, onLaunched]);

  const resultWebsiteHtml = cards.website?.html;
  const resultWebsiteTitle = cards.website?.title;
  useEffect(() => {
    if (resultWebsiteHtml && resultWebsiteTitle) onWebsiteResult?.(resultWebsiteTitle, resultWebsiteHtml);
  }, [resultWebsiteHtml, resultWebsiteTitle, onWebsiteResult]);

  const canBuild = BUILD_ROLES.includes(role) && Boolean(onBuild);

  if (!cards.ideas && !cards.launch && !cards.quote && !cards.website && !cards.site && !cards.sitePublished) return null;

  return (
    <div className="space-y-3" aria-label="JD results">
      {cards.website && <WebsitePreview website={cards.website} onAskJd={onEditWebsite ? (instruction, html) => onEditWebsite(cards.website!.title, instruction, html) : undefined} conversations={conversations} currentConversationId={currentConversationId} onSwitchConversation={onSwitchConversation} onNewConversation={onNewConversation} />}
      {cards.site && <SiteProjectCard site={cards.site} onOpen={onOpenSiteProject} />}
      {cards.sitePublished && <SitePublishedCard site={cards.sitePublished} />}
      {cards.ideas && <IdeaCards cards={cards.ideas} canBuild={canBuild} onBuild={(text, idea) => { void onBuild?.(text, idea); }} building={building} />}
      {cards.launch && <LaunchSummary launch={cards.launch} onOpenBusiness={onOpenBusiness} />}
      {cards.launch?.manager && <LaunchManagerOffer launch={cards.launch} role={role} onOpenSpecialists={onOpenSpecialists} />}
      {cards.quote && !dismissedQuote && (
        <CloudPlanQuote quote={cards.quote} onDecided={() => { setDismissedQuote(true); }} />
      )}
    </div>
  );
}

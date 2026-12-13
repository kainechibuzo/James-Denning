import React, { useEffect, useMemo, useState } from "react";
import { callJd } from "../cloud/cloud-client.mjs";
import { CloudPlanQuote } from "../cloud/CloudPlanQuote.jsx";
import { formatCloudNaira } from "../../supabase/functions/_shared/jd-cloud-plans.mjs";
import { buildLaunchControlPrompt } from "../../supabase/functions/_shared/jd-launch-control.mjs";
import {
  IDEA_FACTS, extractLaunchCards, launchManagerBlock, launchManagerRequest, launchManagerTerms,
} from "./launch-cards.mjs";
import { deviceTimezone } from "../specialists/hire-plan.mjs";
import "./launch-cards.css";

const BUILD_ROLES = ["owner", "admin", "manager"];
const HIRE_ROLES = ["owner", "admin"];
const PILL_FACTS = ["price", "startup_cost", "first_sale"];
const PILL_LABELS = { price: "Price", startup_cost: "To start", first_sale: "First sale" };

// The same card for the same business and plan always sends the same request
// id, so a second tap (or the same card after a reload) can never hire twice.
async function launchRequestId(businessId, brief) {
  try {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`jd-launch-manager:${businessId}:${brief}`))).slice(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } catch {
    return crypto.randomUUID();
  }
}

/** Three ideas, each with a Build button that sets it up. */
function IdeaCards({ cards, canBuild, onBuild, building }) {
  const [sending, setSending] = useState("");
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");
  const build = async (idea) => {
    if (sending || sent) return;
    setSending(idea.name); setError("");
    const text = buildLaunchControlPrompt(idea);
    const ok = text ? await onBuild?.(text, idea) : false;
    setSending("");
    if (ok) setSent(idea.name);
    else setError(`JD couldn't start building ${idea.name}. Check your connection and tap Build again.`);
  };
  const chosen = sent || building.find((name) => cards.ideas.some((idea) => idea.name.toLowerCase() === name)) || "";
  return (
    <section className="jd-launch-ideas" aria-label="Business ideas">
      <div className="jd-launch-head">
        <h3>Pick one and JD sets it up</h3>
        <p>Build creates the business in JD with its plan, JD Cloud tables, launch checklist and first marketing drafts. Nothing is spent and nothing leaves the app.</p>
      </div>
      <ol className="jd-launch-idea-list">
        {cards.ideas.map((idea, index) => {
          const pick = index === cards.recommended;
          const isChosen = chosen && chosen.toLowerCase() === idea.name.toLowerCase();
          return (
            <li key={idea.name} className={`jd-launch-idea${pick ? " is-pick" : ""}${isChosen ? " is-chosen" : ""}`}>
              <div className="jd-launch-idea-title">
                <span className="jd-launch-idea-number" aria-hidden="true">{index + 1}</span>
                <div className="jd-launch-idea-name">
                  <h4>{idea.name}</h4>
                  <p>{[idea.industry, idea.location].filter(Boolean).join(" · ")}</p>
                </div>
                {pick && <span className="jd-launch-tag">JD's pick</span>}
              </div>
              <p className="jd-launch-idea-pitch">{idea.pitch}</p>
              {PILL_FACTS.some((key) => idea[key]) && (
                <ul className="jd-launch-figures" aria-label="Key figures">
                  {PILL_FACTS.filter((key) => idea[key]).map((key) => <li key={key}><span>{PILL_LABELS[key]}</span> {idea[key]}</li>)}
                </ul>
              )}
              <dl className="jd-launch-facts">
                {IDEA_FACTS.filter(([key]) => idea[key] && !PILL_FACTS.includes(key)).map(([key, label]) => (
                  <div key={key}><dt>{label}</dt><dd>{idea[key]}</dd></div>
                ))}
              </dl>
              {canBuild && (
                <div className="jd-specialist-actions">
                  <button type="button" className={pick ? "jd-specialist-primary-btn" : "jd-specialist-secondary-btn"}
                    disabled={Boolean(sending) || Boolean(chosen)} aria-label={`Build ${idea.name}`}
                    aria-busy={sending === idea.name ? "true" : undefined} onClick={() => void build(idea)}>
                    {sending === idea.name ? "Starting…" : isChosen ? "Building…" : `Build ${idea.name}`}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {cards.assumptions && <p className="jd-launch-note">Assumptions: {cards.assumptions}</p>}
      {!canBuild && <p className="jd-launch-note">A workspace owner, admin or manager can build one of these.</p>}
      {chosen && <p className="jd-launch-note" role="status">Building {chosen}: JD is setting it up below.</p>}
      {error && <p className="jd-response-error" role="alert">{error}</p>}
    </section>
  );
}

const TABLE_STATUS = { created: "added", already_there: "already there", not_created: "not added" };

/** What Build set up, in one card. */
function LaunchSummary({ launch, onOpenBusiness }) {
  const tables = launch.tables.filter((table) => table.status !== "not_created");
  const failed = launch.tables.filter((table) => table.status === "not_created");
  return (
    <section className="jd-launch-summary" aria-label={`${launch.business.name} is set up`}>
      <div className="jd-launch-head">
        <h3>{launch.business.name} is set up</h3>
        <p>{launch.business.created ? "A new business in this workspace" : "Your existing business"}{launch.business.industry ? ` · ${launch.business.industry}` : ""}</p>
      </div>
      <ul className="jd-launch-done">
        {launch.notesSaved > 0 && <li><span aria-hidden="true">✓</span> {launch.notesSaved} key {launch.notesSaved === 1 ? "decision" : "decisions"} saved to its memory</li>}
        {tables.length > 0 && <li><span aria-hidden="true">✓</span> JD Cloud tables: Contacts, {tables.map((table) => `${table.name}${table.status === "already_there" ? ` (${TABLE_STATUS.already_there})` : ""}`).join(", ")}</li>}
        {launch.cloudPlan?.name && <li><span aria-hidden="true">✓</span> JD Cloud {launch.cloudPlan.name} plan{launch.cloudPlan.limits ? `: ${launch.cloudPlan.limits}` : ""}. Ask JD for a quote when it needs more room.</li>}
        {failed.length > 0 && <li className="is-warn"><span aria-hidden="true">!</span> Not added to JD Cloud: {failed.map((table) => `${table.name}${table.reason ? ` (${table.reason})` : ""}`).join("; ")}</li>}
        {launch.cloudNote && <li className="is-warn"><span aria-hidden="true">!</span> {launch.cloudNote}</li>}
        {launch.tasksSaved > 0 && <li><span aria-hidden="true">✓</span> Launch checklist: {launch.tasksSaved} {launch.tasksSaved === 1 ? "task" : "tasks"} saved</li>}
        {launch.plan.length > 0 && <li><span aria-hidden="true">✓</span> Launch plan: {launch.plan.length} parts, written below</li>}
      </ul>
      {onOpenBusiness && (
        <div className="jd-specialist-actions">
          <button type="button" className="jd-specialist-secondary-btn" onClick={() => onOpenBusiness(launch.business.id)}>Open {launch.business.name}</button>
        </div>
      )}
    </section>
  );
}

/** "Keep it cooking": the Launch Manager hire, quoted like specialist time. */
function LaunchManagerOffer({ launch, role, onOpenSpecialists }) {
  const canHire = HIRE_ROLES.includes(role);
  const [state, setState] = useState({ loading: canHire, hiring: null, error: "", unavailable: "" });
  const [busy, setBusy] = useState(false);
  const [hired, setHired] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState("");
  const timezone = useMemo(() => deviceTimezone(), []);

  useEffect(() => {
    if (!canHire) return undefined;
    let alive = true;
    callJd({ action: "agent.hire.list" }, { fallback: "Specialist hiring is unavailable right now." })
      .then((data) => { if (alive) setState({ loading: false, hiring: data.hiring || null, error: "", unavailable: "" }); })
      .catch((failure) => {
        if (!alive) return;
        const off = failure?.detail?.releaseEnabled === false || /unsupported action/i.test(String(failure?.message || ""));
        setState({ loading: false, hiring: null, error: off ? "" : failure?.message || "Specialist hiring is unavailable right now.", unavailable: off ? "Specialist hiring isn't switched on for this workspace yet." : "" });
      });
    return () => { alive = false; };
  }, [canHire]);

  if (dismissed) return null;
  const hiring = state.hiring;
  const existing = (hiring?.hires || []).find((hire) => hire?.business_id === launch.business.id && hire?.specialist_role === launch.manager.role
    && hire?.cadence === "continuous" && ["active", "paused"].includes(hire?.status));
  const parts = launch.plan.length;
  // Priced per report: one per plan part plus the final review.
  const terms = hiring ? launchManagerTerms({ hiring, timezone, parts }) : null;
  const block = hiring ? launchManagerBlock(hiring) : "";
  const charging = hiring?.charging_enabled === true;

  const approve = async () => {
    if (!terms || busy) return;
    setBusy(true); setError("");
    try {
      const requestId = await launchRequestId(launch.business.id, launch.manager.brief);
      const result = await callJd(launchManagerRequest({ launch, terms, requestId, timezone }), { fallback: "JD couldn't start the Launch Manager. Nothing was charged." });
      if (!result?.hire?.hire_id) throw new Error("JD couldn't confirm the Launch Manager started. Check the Specialists page before trying again.");
      setHired(result.hire);
    } catch (failure) {
      setError(failure?.message || "JD couldn't start the Launch Manager. Nothing was charged.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="jd-specialist-hub jd-specialist-offer jd-launch-manager" aria-label="Launch Manager offer">
      <div className="jd-specialist-offer-head">
        <span className="jd-specialist-offer-badge" aria-hidden="true">LM</span>
        <div className="jd-specialist-offer-copy">
          <h3>Keep it cooking: hire a Launch Manager</h3>
          <p>A Business Strategy Advisor that works through {launch.business.name}'s launch plan{parts ? ` (${parts} parts)` : ""} one part at a time, back to back, and writes a report for each. It stops at the caps you approve; pause or stop it any time on the Specialists page.</p>
        </div>
      </div>
      <div className="jd-agent-quote">
        {terms && (
          <div className="jd-agent-quote-figures">
            <span>{hiring?.work_credit ? "1 work credit a report" : `${formatCloudNaira(terms.price)} a report`}</span>
            <span>{terms.totalReports} reports: {parts} {parts === 1 ? "part" : "parts"}{parts >= 2 ? " and a final review" : ""}</span>
            <span>{hiring?.work_credit
              ? `Within ${terms.durationDays} days · at most ${terms.totalReports} work credits`
              : `Within ${terms.durationDays} days · at most ${formatCloudNaira(terms.totalAmountMinor)}`}</span>
          </div>
        )}
        {terms && !hired && !existing && (
          <p className="jd-agent-quote-note">
            {hiring?.work_credit
              ? (hiring.work_credit_charging_enabled === true
                ? `Each part uses 1 work credit, up to ${terms.reportsPerDay} a day, from your included monthly allowance then any extra rounds you have bought.`
                : `Each part uses 1 work credit, up to ${terms.reportsPerDay} a day. Builder includes 20 rounds each month. Nothing is charged while charging is off.`)
              : <>Each part is one report, up to {terms.reportsPerDay} a day; you pay only for reports delivered.
            {charging ? " Approving holds the total from your specialist credit, and anything not used is released." : " Nothing is charged while charging is off."}</>}
          </p>
        )}
        {state.loading && <p className="jd-specialist-status" role="status">Getting the quote…</p>}
        {!canHire && <p className="jd-specialist-status">A workspace owner or admin can approve this. They'll find it here, or on the Specialists page.</p>}
        {state.unavailable && <p className="jd-specialist-status">{state.unavailable}</p>}
        {state.error && <p className="jd-response-error" role="alert">{state.error}</p>}
        {block && !existing && !hired && <p className="jd-agent-quote-blocked">{block}</p>}
        {(hired || existing) ? (
          <p className="jd-specialist-status" role="status">
            {hired ? "Approved. The Launch Manager starts its first part within a minute; each report appears on the Specialists page." : `A Launch Manager is already working on ${launch.business.name}.`}
          </p>
        ) : null}
        <div className="jd-agent-recommendation-actions jd-specialist-actions">
          {terms && !block && !hired && !existing && (
            <button type="button" className="jd-specialist-primary-btn" disabled={busy} aria-busy={busy ? "true" : undefined} onClick={() => void approve()}>
              {busy ? "Approving…" : hiring?.work_credit ? `Approve up to ${terms.totalReports} work credits` : `Approve up to ${formatCloudNaira(terms.totalAmountMinor)}`}
            </button>
          )}
          {(hired || existing) && onOpenSpecialists && (
            <button type="button" className="jd-specialist-secondary-btn" onClick={onOpenSpecialists}>Open Specialists</button>
          )}
          {!hired && !existing && (
            <button type="button" className="jd-specialist-ghost-btn" disabled={busy} onClick={() => setDismissed(true)}>Not now</button>
          )}
        </div>
        {error && <p className="jd-response-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}

/**
 * The company builder's cards under JD's reply: the ideas to choose from,
 * what Build set up with its Launch Manager offer, and JD Cloud plan quotes.
 */
export function LaunchCards({ events, role, building = [], onBuild, onOpenBusiness, onOpenSpecialists, onLaunched }) {
  const cards = useMemo(() => extractLaunchCards(events), [events]);
  const launchedId = cards.launch?.business?.id || "";
  useEffect(() => { if (launchedId) onLaunched?.(launchedId); }, [launchedId]);
  if (!cards.ideas && !cards.launch && !cards.quote) return null;
  return (
    <div className="jd-launch-stack">
      {cards.ideas && <IdeaCards cards={cards.ideas} canBuild={BUILD_ROLES.includes(role) && Boolean(onBuild)} onBuild={onBuild} building={building} />}
      {cards.launch && <LaunchSummary launch={cards.launch} onOpenBusiness={onOpenBusiness} />}
      {cards.launch?.manager && <LaunchManagerOffer launch={cards.launch} role={role} onOpenSpecialists={onOpenSpecialists} />}
      {cards.quote && <CloudPlanQuote quote={cards.quote} />}
    </div>
  );
}

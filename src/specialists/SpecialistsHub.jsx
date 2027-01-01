import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ban, ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleHelp, Clock, Download, MessageSquare, Pause, Play, Plus, Square, TimerOff, Users, X } from "lucide-react";
import { supabase } from "../supabaseClient.js";
import { useConfirm } from "../contexts/confirm.jsx";
import {
  CONTINUOUS_COST_NOTE, CONTINUOUS_NOTE, DEFAULTS, DURATION_OPTIONS, HIRE_BRIEF_MAX, HIRE_ROSTER, ROUND_CAP_NOTE, SPECIALIST_WORK_SECONDS_MAX, WORK_MAX,
  DEFAULT_REPORTS_PER_DAY, addWorkRequest, cadenceOptions, choosesReportsPerDay, continuousPlanFor, dailyCapFor, defaultCadence, deviceTimezone, reportCount, reportsPerDay, reportsPerDayOptions, roundsPerDayFor,
  formatDate, formatDays, formatNaira, hireActions, hireMaximum, hireRecoveryAction, hireRequest, hireStatus,
  hiringUnavailableNotice, isWorking, limitsSummary, planPreview, planState, planSummary, rosterEntry, scheduleSummary, validateBrief, validateWork,
} from "./hire-plan.mjs";
import {
  RUNS_COLLAPSED, RUN_FILTERS, filterRuns, formatPast, hasReport, isActiveRun, isTeamRun, normaliseRuns, runCounts, runMembers,
  runMeta, runSource, runStatus, runTitle, runsSummary,
} from "./run-feed.mjs";
import { SPECIALIST_REPORT_PRICE_MINOR } from "../config/billing.mjs";
import { openBilling } from "../lib/navigation-events.mjs";
import "./specialists.css";

// While a round or run is working (or a first round is starting) the page
// refreshes itself.
const POLL_MS = 15000;
// Waiting reasons that clear themselves (a top-up, capacity, or the previous
// round ending). The page refreshes so the card can change without a reload.
const WAITING_CLEARS = new Set(["credit_low", "retry_after_error", "capacity_busy", "previous_round_running", "rate_limited"]);

const newRequestId = () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
  ? crypto.randomUUID()
  : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16)));

/** The server's plain-language error from a functions.invoke result. */
async function invokeFailure(error, data) {
  let body = data && typeof data === "object" ? data : null;
  if (error) {
    try {
      const detail = await error.context?.json?.();
      if (detail && typeof detail === "object") body = detail;
    } catch { /* keep the generic message */ }
  }
  const message = typeof body?.error === "string" ? body.error : error?.message || "Specialist hiring is unavailable right now.";
  // Hiring is switched off (releaseEnabled: false) until both halves of its
  // release are live; an older server answers "Unsupported action" instead.
  const unavailable = body?.releaseEnabled === false || /unsupported action/i.test(message);
  return { message, unavailable, notice: unavailable ? hiringUnavailableNotice(message) : "" };
}

async function callHires(body) {
  const { data, error } = await supabase.functions.invoke("jd-automation", { body });
  if (error || !data || data.error) throw await invokeFailure(error, data);
  return data;
}

// A run's report lives on its job, as the chat reads it back.
async function loadReportJob(jobId) {
  const { data, error } = await supabase.functions.invoke("jd-automation", { body: { action: "execution.job.status", jobId } });
  if (error || !data || data.error || !Array.isArray(data.steps)) {
    const { message } = await invokeFailure(error, data);
    throw new Error(/not found/i.test(message)
      ? "This report is no longer available. Its chat may have been deleted."
      : "The report couldn't be loaded. Check your connection and try again.");
  }
  return data;
}

function Avatar({ entry }) {
  return <span className="jd-specialist-avatar" aria-hidden="true">{entry?.shortCode || "JD"}</span>;
}

const PLAN_STATE_LABELS = Object.freeze({ done: "Done", working: "Working now", next: "Next" });

// A continuous hire's plan: every part, with which are done, which is being
// worked on and which is next, said in words.
function HirePlan({ hire }) {
  const plan = planState(hire);
  if (!plan?.items.length) return null;
  return (
    <details className="jd-hire-plan">
      <summary><ChevronRight className="jd-hire-plan-chevron" size={14} aria-hidden="true" />{planSummary(hire)}</summary>
      <ol className="jd-hire-plan-list">
        {plan.items.map((item) => (
          <li key={item.n} data-state={item.state}>
            <span className="jd-hire-plan-title">{item.title}</span>
            {PLAN_STATE_LABELS[item.state] && <span className="jd-hire-plan-state">{PLAN_STATE_LABELS[item.state]}</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

// More work for a continuous hire: one part, or several numbered ones.
function AddWorkForm({ hire, label, onSubmit, onCancel }) {
  const [work, setWork] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const fieldRef = useRef(null);
  const fieldId = `jd-hire-work-${hire.hire_id}`;
  useEffect(() => { fieldRef.current?.focus(); }, []);
  const when = hire.status === "paused" ? "It runs when you resume it."
    : hire.waiting_reason === "standby" ? "It starts again straight away."
      : "It goes after the parts still to do.";
  const submit = async (event) => {
    event.preventDefault();
    const problem = validateWork(work);
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError("");
    try {
      await onSubmit(work);
    } catch (failure) {
      setError(failure?.message || "That work couldn't be added. Nothing was changed.");
      setSaving(false);
    }
  };
  return (
    <form className="jd-hire-work" onSubmit={submit} noValidate aria-label={`Add work for ${label}`}>
      <label className="jd-hire-label" htmlFor={fieldId}>What should it work on next?</label>
      <textarea ref={fieldRef} id={fieldId} className="jd-sheet-field" rows={3} maxLength={WORK_MAX} value={work}
        onChange={(event) => setWork(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={`${fieldId}-help`} />
      <span className="jd-hire-hint" id={`${fieldId}-help`}>One part, or number several (1. …, 2. …). {when}</span>
      {error && <p className="jd-hire-error" role="alert">{error}</p>}
      <div className="jd-hire-work-actions">
        <button type="button" className="jd-hire-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="jd-hire-btn is-primary" disabled={saving}>{saving ? "Adding…" : "Add to plan"}</button>
      </div>
    </form>
  );
}

function HireCard({ hire, onOpenChat, onChange, onAddWork, busy }) {
  const entry = rosterEntry(hire.specialist_role);
  const status = hireStatus(hire);
  const limits = limitsSummary(hire);
  const actions = hireActions(hire);
  const recovery = hireRecoveryAction(hire);
  const label = entry?.label || hire.specialist_role;
  const [adding, setAdding] = useState(false);
  return (
    <li className="jd-hire-card" data-tone={status.tone}>
      <div className="jd-hire-top">
        <Avatar entry={entry} />
        <div className="jd-hire-heading">
          <h3>{label}</h3>
          <p className="jd-hire-status"><span className="jd-hire-dot" aria-hidden="true" />{status.label}</p>
        </div>
      </div>
      <p className="jd-hire-brief">{hire.brief}</p>
      <p className="jd-hire-meta">{scheduleSummary(hire)}{hire.business_name ? ` · ${hire.business_name}` : ""}</p>
      {status.detail && <p className="jd-hire-detail">{status.detail}</p>}
      {limits && <p className="jd-hire-detail">{limits}</p>}
      <HirePlan hire={hire} />
      {adding && actions.includes("add_work") && (
        <AddWorkForm hire={hire} label={label} onCancel={() => setAdding(false)}
          onSubmit={async (work) => { await onAddWork(hire, work); setAdding(false); }} />
      )}
      {(hire.conversation_id || actions.length > 0 || recovery) && (
        <div className="jd-hire-actions">
          {hire.conversation_id && (
            <button type="button" className={`jd-hire-btn${recovery ? "" : " is-primary"}`} onClick={() => onOpenChat?.({ id: hire.conversation_id, business_id: hire.business_id })}
              aria-label={`Open ${label}'s chat`}>
              <MessageSquare size={15} aria-hidden="true" /> <span>Open chat</span>
            </button>
          )}
          {recovery === "topup" && (
            <button type="button" className="jd-hire-btn is-primary" onClick={openBilling} aria-label={`Top up work credits for ${label}`}>
              Top up in Billing
            </button>
          )}
          {actions.includes("add_work") && !adding && (
            <button type="button" className="jd-hire-btn" disabled={busy} onClick={() => setAdding(true)} aria-label={`Add work for ${label}`}>
              <Plus size={15} aria-hidden="true" /> <span>Add work</span>
            </button>
          )}
          {actions.includes("pause") && (
            <button type="button" className="jd-hire-btn" disabled={busy} onClick={() => onChange(hire, "pause")} aria-label={`Pause ${label}`}>
              <Pause size={15} aria-hidden="true" /> <span>Pause</span>
            </button>
          )}
          {actions.includes("resume") && (
            <button type="button" className={`jd-hire-btn${recovery === "resume" ? " is-primary" : ""}`} disabled={busy} onClick={() => onChange(hire, "resume")} aria-label={`Resume ${label}`}>
              <Play size={15} aria-hidden="true" /> <span>Resume</span>
            </button>
          )}
          {actions.includes("stop") && (
            <button type="button" className="jd-hire-btn" disabled={busy} onClick={() => onChange(hire, "stop")} aria-label={`Stop ${label}`}>
              <Square size={14} aria-hidden="true" /> <span>Stop</span>
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// The palette is monochrome, so a run's status is told apart by shape: a
// pulsing dot while it works, then a glyph. The label always says it in words.
const RUN_GLYPHS = Object.freeze({
  queued: Clock, finished: CircleCheck, time_limit: TimerOff, partial: CircleDashed, failed: CircleAlert, cancelled: Ban, unknown: CircleHelp,
});

function RunCard({ run, onOpenChat, onDownload, downloading = false, downloadBusy = false }) {
  const team = isTeamRun(run);
  const entry = team ? null : rosterEntry(run.specialistRole);
  const status = runStatus(run);
  const title = runTitle(run);
  const members = runMembers(run);
  const Glyph = RUN_GLYPHS[run.status];
  const round = run.roundNumber ? `, round ${run.roundNumber}` : "";
  const report = hasReport(run);
  return (
    <li className="jd-run-card" data-tone={status.tone} data-status={run.status}>
      <div className="jd-run-top">
        {team
          ? <span className="jd-specialist-avatar is-team" aria-hidden="true"><Users size={18} /></span>
          : <Avatar entry={entry} />}
        <div className="jd-run-heading">
          <h3>
            <span>{title}</span>
            {/* The source line says "Team run" or "Team plan" in words. */}
            {team && <span className="jd-run-badge" aria-hidden="true">Team</span>}
          </h3>
          <p className="jd-run-source">{runSource(run)}</p>
        </div>
        <p className="jd-run-status">
          {Glyph ? <Glyph className="jd-run-glyph" size={15} strokeWidth={2.25} aria-hidden="true" /> : <span className="jd-hire-dot" aria-hidden="true" />}
          {status.label}
        </p>
      </div>
      {run.task && <p className="jd-run-task">{run.task}</p>}
      <p className="jd-run-meta">{runMeta(run)}</p>
      {status.detail && <p className="jd-run-detail">{status.detail}</p>}
      {members && <p className="jd-run-detail">{members}</p>}
      {(run.conversationId || report) && (
        <div className="jd-run-actions">
          {run.conversationId && (
            <button type="button" className="jd-hire-btn" onClick={() => onOpenChat?.({ id: run.conversationId, business_id: run.businessId })}
              aria-label={`Open chat for ${title}${round}, ${formatPast(run.createdAt)}`}>
              <MessageSquare size={15} aria-hidden="true" /> <span>Open chat</span>
            </button>
          )}
          {report && (
            <button type="button" className="jd-hire-btn" onClick={() => onDownload?.(run)} disabled={downloadBusy} aria-busy={downloading ? "true" : undefined}
              aria-label={`Download PDF of the report from ${title}${round}, ${formatPast(run.createdAt)}`}>
              <Download size={15} aria-hidden="true" /> <span>{downloading ? "Preparing PDF…" : "Download PDF"}</span>
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// Every specialist and team run: approved once in a chat, each round of a
// hire, team plans and team runs. Work in progress first, then the newest.
function RunsSection({ runs, total, loading, onOpenChat, onDownload, downloading = null }) {
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(false);
  const counts = runCounts(runs || []);
  const showFilter = counts.specialists > 0 && counts.teams > 0;
  const visible = filterRuns(runs || [], showFilter ? filter : "all");
  const shown = expanded ? visible : visible.slice(0, RUNS_COLLAPSED);
  return (
    <section className="jd-specialists-section jd-run-feed" aria-labelledby="jd-run-feed-title" aria-busy={loading && !runs ? "true" : undefined}>
      <div className="jd-run-feed-head">
        <div className="jd-run-feed-intro">
          <h2 className="jd-specialists-heading" id="jd-run-feed-title">Specialist and team runs</h2>
          {runs && runs.length > 0 && <p className="jd-run-feed-summary">{runsSummary(runs, total)}</p>}
        </div>
        {showFilter && (
          <div className="jd-run-filter" role="group" aria-label="Show runs">
            {RUN_FILTERS.map((option) => (
              <button key={option.id} type="button" aria-pressed={filter === option.id} className={filter === option.id ? "is-selected" : ""}
                onClick={() => setFilter(option.id)}>
                {option.label} <span className="jd-run-count">{counts[option.id]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {!runs && <p className="jd-specialists-foot" role="status">Loading runs…</p>}
      {runs && runs.length === 0 && (
        <p className="jd-run-feed-empty">No runs yet. When you approve a specialist in a chat, hire one here or plan work with a team, each run appears here with its status, its chat and its report.</p>
      )}
      {shown.length > 0 && (
        <ul className="jd-run-list" id="jd-run-list">
          {shown.map((run) => (
            <RunCard key={run.id} run={run} onOpenChat={onOpenChat} onDownload={onDownload} downloading={downloading === run.id} downloadBusy={downloading !== null} />
          ))}
        </ul>
      )}
      {visible.length > RUNS_COLLAPSED && (
        <button type="button" className="jd-hire-btn jd-run-feed-more" aria-expanded={expanded} aria-controls="jd-run-list"
          onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Show fewer" : `Show all ${visible.length} runs`}
        </button>
      )}
      {runs && total > runs.length && expanded && (
        <p className="jd-specialists-foot">Showing the latest {runs.length} of {total.toLocaleString("en-GB")} runs. Older runs stay in their chats.</p>
      )}
    </section>
  );
}

function ChoiceGroup({ legend, name, options, value, onChange, describe }) {
  return (
    <fieldset className="jd-hire-choice">
      <legend>{legend}</legend>
      <div className="jd-hire-options">
        {options.map((option) => (
          <label key={option.value} className={`jd-hire-pill${option.value === value ? " is-selected" : ""}`}>
            <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {describe && <p className="jd-hire-hint">{describe}</p>}
    </fieldset>
  );
}

function HireSheet({ specialistId, hiring, businesses, defaultBusinessId, onClose, onHired }) {
  const timezone = useMemo(() => deviceTimezone(), []);
  const [specialist, setSpecialist] = useState(specialistId);
  const [brief, setBrief] = useState("");
  const [businessId, setBusinessId] = useState(defaultBusinessId && businesses.some((b) => b.id === defaultBusinessId) ? defaultBusinessId : "");
  const schedules = cadenceOptions(hiring);
  const [cadence, setCadence] = useState(defaultCadence(hiring));
  const roundSeconds = DEFAULTS.roundSeconds;
  // Kept as reports a day: the daily cap is that many rounds' time.
  const [perDay, setPerDay] = useState(DEFAULT_REPORTS_PER_DAY);
  const [durationDays, setDurationDays] = useState(DEFAULTS.durationDays);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(newRequestId());
  const briefRef = useRef(null);
  const entry = rosterEntry(specialist);
  const repeating = cadence !== "once";
  const continuous = cadence === "continuous";
  const cap = dailyCapFor(roundSeconds, choosesReportsPerDay(cadence) ? Math.min(perDay, roundsPerDayFor(cadence)) : perDay);
  const perDayShown = reportsPerDay(roundSeconds, cap);
  const rate = Number(hiring?.rate_minor_per_hour || 0);
  // Priced per report (each round is one report), paid from prepaid credit.
  const price = Number(hiring?.price_per_report_minor) > 0 ? Number(hiring.price_per_report_minor) : SPECIALIST_REPORT_PRICE_MINOR;
  const planCount = continuous ? continuousPlanFor(brief, specialist).length : 0;
  const maximum = hireMaximum({ cadence, roundSeconds, dailyCapSeconds: cap, durationDays, priceMinor: price, planPartCount: planCount, timezone });
  const charging = hiring?.charging_enabled === true;
  const creditFree = Number(hiring?.credit?.available_minor);
  const creditShort = charging && Number.isFinite(creditFree) && creditFree < maximum.totalAmountMinor;
  const briefError = validateBrief(brief);
  const pricingReady = hiring?.pricing_policy === "specialist-report-v1" && Number(hiring?.price_per_report_minor) > 0;
  const canHire = hiring?.can_hire === true && pricingReady;

  // Every change to what is being approved is a new approval request; a retry
  // of the same form keeps its identifier so it can never create two hires.
  useEffect(() => { requestId.current = newRequestId(); }, [specialist, brief, businessId, cadence, roundSeconds, cap, durationDays]);
  useEffect(() => { briefRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape" && !submitting) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, submitting]);

  const approve = async (event) => {
    event.preventDefault();
    setTouched(true);
    if (briefError || !canHire || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await callHires(hireRequest({
        requestId: requestId.current, specialist, brief, businessId: businessId || null, cadence, roundSeconds,
        dailyCapSeconds: cap, durationDays, rateMinorPerHour: rate, timezone,
      }));
      onHired(result.hire, result.round);
    } catch (failure) {
      setError(failure?.message || "JD couldn't start this specialist. Nothing was changed.");
      setSubmitting(false);
    }
  };

  return (
    <div className="jd-sheet-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget && !submitting) onClose(); }}>
      <form className="jd-sheet jd-hire-sheet" role="dialog" aria-modal="true" aria-labelledby="jd-hire-title" onSubmit={approve} noValidate>
        <div className="jd-sheet-head">
          <div className="jd-hire-head">
            <Avatar entry={entry} />
            <div>
              <p className="jd-hub-eyebrow">Hire a specialist</p>
              <h2 className="jd-sheet-title" id="jd-hire-title">{entry?.label || "Specialist"}</h2>
            </div>
          </div>
          <button type="button" className="jd-icon-circle" aria-label="Close" onClick={onClose} disabled={submitting}><X size={18} /></button>
        </div>

        <label className="jd-hire-entry">
          <span className="jd-hire-label">Specialist</span>
          <select className="jd-sheet-field" value={specialist} onChange={(event) => setSpecialist(event.target.value)}>
            {HIRE_ROSTER.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
          <span className="jd-hire-hint">{entry?.summary}</span>
        </label>

        <label className="jd-hire-entry">
          <span className="jd-hire-label">What should it work on?</span>
          <textarea ref={briefRef} className="jd-sheet-field" rows={4} maxLength={HIRE_BRIEF_MAX} value={brief}
            placeholder={entry?.example} onChange={(event) => setBrief(event.target.value)} onBlur={() => setTouched(true)}
            aria-invalid={touched && Boolean(briefError)} aria-describedby="jd-hire-brief-help" />
          <span className="jd-hire-hint" id="jd-hire-brief-help">
            {touched && briefError ? briefError : continuous ? planPreview(specialist) : "Say what a good report looks like. Each round builds on the last one."}
            {" "}<span className="jd-hire-count">{brief.trim().length.toLocaleString("en-GB")} / {HIRE_BRIEF_MAX.toLocaleString("en-GB")}</span>
          </span>
        </label>
        {!brief.trim() && entry?.example && (
          <button type="button" className="jd-hire-link" onClick={() => setBrief(entry.example)}>Use the example brief</button>
        )}

        {businesses.length > 0 && (
          <label className="jd-hire-entry">
            <span className="jd-hire-label">For a business (optional)</span>
            <select className="jd-sheet-field" value={businessId} onChange={(event) => setBusinessId(event.target.value)}>
              <option value="">No business</option>
              {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select>
          </label>
        )}

        <ChoiceGroup legend="How often" name="jd-hire-cadence" value={cadence} onChange={setCadence}
          options={schedules.map((option) => ({ value: option.id, label: option.label }))}
          describe={continuous ? `${CONTINUOUS_NOTE} ${ROUND_CAP_NOTE}` : ROUND_CAP_NOTE} />
        {repeating && (
          <>
            {choosesReportsPerDay(cadence) && (
              <ChoiceGroup legend="Reports a day" name="jd-hire-cap" value={Math.min(perDayShown, roundsPerDayFor(cadence))} onChange={setPerDay}
                options={reportsPerDayOptions(roundSeconds).filter((count) => count <= roundsPerDayFor(cadence)).map((count) => ({ value: count, label: `Up to ${reportCount(count)}` }))}
                describe="Each round is one report. After that many in a day it waits, and picks up again after midnight." />
            )}
            <ChoiceGroup legend="Keep going for" name="jd-hire-duration" value={durationDays} onChange={setDurationDays}
              options={DURATION_OPTIONS.map((days) => ({ value: days, label: formatDays(days) }))} />
          </>
        )}

        <div className="jd-hire-cost" aria-live="polite">
          <p className="jd-hire-cost-lead">
            {continuous
              ? <>Most it can cost: <strong>{formatNaira(maximum.totalAmountMinor)}</strong>, for {reportCount(maximum.totalReports)} ({planCount} {planCount === 1 ? "part" : "parts"}{planCount >= 2 ? " and a final review" : ""}), up to {reportCount(maximum.reportsPerDay)} a day</>
              : repeating && choosesReportsPerDay(cadence)
                ? <>Most it can cost: <strong>{formatNaira(maximum.dailyAmountMinor)} a day</strong> (up to {reportCount(maximum.reportsPerDay)}) · <strong>{formatNaira(maximum.totalAmountMinor)}</strong> in total, until {formatDate(maximum.endsAt)}</>
                : repeating
                  ? <>Most it can cost: <strong>{formatNaira(maximum.totalAmountMinor)}</strong> in total ({reportCount(maximum.totalReports)}, one {cadence === "weekly" ? "a week" : "a day"}), until {formatDate(maximum.endsAt)}</>
                  : <>It costs <strong>{formatNaira(maximum.totalAmountMinor)}</strong> for one report</>}
          </p>
          <p>{(hiring?.work_credit_charging_enabled ?? hiring?.charging_enabled) === true
            ? "Each round uses 1 work credit from your included monthly allowance, then any extra rounds you have bought. Rounds are paced (2 an hour, 4 a day) so a month's work cannot run in one go."
            : "Each round uses 1 work credit. Builder includes 20 rounds each month. Rounds are paced (2 an hour, 4 a day). Specialist charging is switched off, so nothing is taken yet."}</p>
          {creditShort && (
            <p className="jd-hire-note">
              Your credit has {formatNaira(creditFree)} free, less than this cap.{" "}
              <button type="button" className="jd-hire-link is-inline" onClick={openBilling}>Top up in Billing</button>, or choose fewer reports.
            </p>
          )}
          <p>{continuous ? CONTINUOUS_COST_NOTE : repeating ? "Each round continues from the last report in its chat. Pause or stop it any time." : "One round, with its report in its own chat."}</p>
        </div>

        {!pricingReady ? <p className="jd-hire-note">The per-report billing update is not live yet. Please wait for it before approving a hire.</p> : !canHire && <p className="jd-hire-note">Only a workspace owner or admin can approve specialist time.</p>}
        {error && <p className="jd-hire-error" role="alert">{error}</p>}

        <div className="jd-hire-footer">
          <button type="button" className="jd-hire-btn" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="jd-hub-primary-btn" disabled={!canHire || submitting || (touched && Boolean(briefError))}>
            {submitting ? "Starting…" : repeating && !continuous ? "Approve schedule" : "Approve and start"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function SpecialistsHub({ businesses = [], activeBusinessId = null, onOpenChat, notify }) {
  const confirmAction = useConfirm();
  const [state, setState] = useState({ loading: true, error: "", unavailable: false, notice: "", hiring: null });
  const [sheet, setSheet] = useState(null);
  const [busyHire, setBusyHire] = useState(null);
  const [downloading, setDownloading] = useState(null);
  const changeRequests = useRef(new Map());
  const workRequests = useRef(new Map());
  const hires = state.hiring?.hires || [];
  // null until the server sends runs (before its database update, it doesn't).
  const runs = useMemo(() => normaliseRuns(state.hiring?.runs), [state.hiring]);
  const runsTotal = Number.isInteger(state.hiring?.runs_total) ? state.hiring.runs_total : runs?.length || 0;

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const data = await callHires({ action: "agent.hire.list" });
      setState({ loading: false, error: "", unavailable: false, notice: "", hiring: data.hiring || { hires: [] } });
    } catch (failure) {
      setState((current) => ({ ...current, loading: false, error: failure?.message || "Your specialists couldn't be loaded.",
        unavailable: Boolean(failure?.unavailable), notice: failure?.notice || "" }));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // A continuous hire between parts is moving too: its next part starts within a minute.
  const live = hires.some((hire) => isWorking(hire) || (hire.status === "active" && (!hire.last_round || WAITING_CLEARS.has(hire.waiting_reason) || (hire.cadence === "continuous" && !hire.waiting_reason))))
    || Boolean(runs?.some(isActiveRun));
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => { void load({ quiet: true }); }, POLL_MS);
    return () => clearInterval(timer);
  }, [live, load]);

  const hired = (hire, round) => {
    setSheet(null);
    if (hire) setState((current) => ({ ...current, hiring: { ...(current.hiring || {}), hires: [hire, ...(current.hiring?.hires || []).filter((h) => h.hire_id !== hire.hire_id)] } }));
    const label = rosterEntry(hire?.specialist_role)?.label || "Your specialist";
    notify?.(round?.outcome === "dispatched"
      ? `${label} has started. Its report will appear in its chat.`
      : `${label} is approved. Its first round will start shortly.`);
    void load({ quiet: true });
    // Show the new hire where it now lives, at the top of "Working for you".
    setTimeout(() => {
      const heading = document.getElementById("jd-hires-title");
      if (typeof heading?.scrollIntoView === "function") heading.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };

  const change = async (hire, action) => {
    const label = rosterEntry(hire.specialist_role)?.label || "this specialist";
    if (action === "stop" && confirmAction) {
      const ok = await confirmAction({ title: `Stop ${label}?`, message: "No more rounds will run. Its chat and reports stay where they are.", confirmLabel: "Stop", danger: true });
      if (!ok) return;
    }
    const key = `${hire.hire_id}:${action}:${hire.updated_at || ""}`;
    if (!changeRequests.current.has(key)) changeRequests.current.set(key, newRequestId());
    setBusyHire(hire.hire_id);
    try {
      const result = await callHires({ action: `agent.hire.${action}`, confirm: true, requestId: changeRequests.current.get(key), hireId: hire.hire_id });
      setState((current) => ({ ...current, hiring: { ...(current.hiring || {}), hires: (current.hiring?.hires || []).map((h) => (h.hire_id === hire.hire_id ? { ...h, ...result.hire } : h)) } }));
      notify?.(action === "pause" ? `${label} is paused.` : action === "resume" ? `${label} is working again.` : `${label} has stopped.`);
      void load({ quiet: true });
    } catch (failure) {
      notify?.(failure?.message || "That change couldn't be saved.", "error");
    } finally {
      setBusyHire(null);
    }
  };

  const addWork = async (hire, work) => {
    const label = rosterEntry(hire.specialist_role)?.label || "This specialist";
    // A retry of the same words reuses its request, so it can never add twice.
    const key = `${hire.hire_id}:${String(work).trim()}`;
    if (!workRequests.current.has(key)) workRequests.current.set(key, newRequestId());
    setBusyHire(hire.hire_id);
    try {
      const result = await callHires(addWorkRequest({ requestId: workRequests.current.get(key), hireId: hire.hire_id, work }));
      setState((current) => ({ ...current, hiring: { ...(current.hiring || {}), hires: (current.hiring?.hires || []).map((h) => (h.hire_id === hire.hire_id ? { ...h, ...result.hire } : h)) } }));
      notify?.(result.round?.outcome === "dispatched" ? `${label} is working on it now.`
        : result.hire?.status === "paused" ? `Added to ${label}'s plan. It runs when you resume it.` : `Added to ${label}'s plan.`);
      void load({ quiet: true });
    } finally {
      setBusyHire(null);
    }
  };

  // The report is fetched and the PDF written only when asked for; the PDF
  // writer loads with the first download.
  const downloadReport = async (run) => {
    if (!hasReport(run) || downloading) return;
    setDownloading(run.id);
    try {
      const [reports, status] = await Promise.all([import("./run-report-download.mjs"), loadReportJob(run.reportJobId)]);
      await reports.downloadRunReport(run, status, { title: runTitle(run), source: runSource(run), chargingEnabled: state.hiring?.charging_enabled === true });
      notify?.("Report downloaded as a PDF.");
    } catch (failure) {
      notify?.(failure?.message || "The report couldn't be downloaded. Try again.", "error");
    } finally {
      setDownloading(null);
    }
  };

  const canHire = state.hiring?.can_hire === true;
  return (
    <section className="jd-hub jd-specialists" aria-labelledby="jd-specialists-title">
      <div className="jd-hub-inner">
        <header className="jd-hub-header jd-specialists-header">
          <div>
            <p className="jd-hub-eyebrow">Specialists</p>
            <h1 className="jd-hub-title" id="jd-specialists-title">Hire a specialist</h1>
            <p className="jd-specialists-lede">
              {state.hiring?.continuous_available === true
                ? "Give a specialist a brief and it works in the background: continuously through a plan, once, or on a schedule you approve. Every report lands in its own chat."
                : "Give a specialist a brief and it works in the background, once or on a schedule you approve. Every report lands in its own chat."}
            </p>
          </div>
        </header>

        {state.unavailable && (
          <div className="jd-specialists-notice" role="status">
            <span>{state.notice || hiringUnavailableNotice(state.error)}</span>
            <button type="button" className="jd-hire-btn" disabled={state.loading} onClick={() => void load()}>
              {state.loading ? "Checking…" : "Check again"}
            </button>
          </div>
        )}
        {!state.unavailable && state.error && (
          <div className="jd-specialists-notice is-error" role="alert">
            <span>{state.error}</span>
            <button type="button" className="jd-hire-btn" onClick={() => void load()}>Try again</button>
          </div>
        )}

        {hires.length > 0 && (
          <section className="jd-specialists-section" aria-labelledby="jd-hires-title">
            <h2 className="jd-specialists-heading" id="jd-hires-title">Working for you</h2>
            <ul className="jd-hire-list">
              {hires.map((hire) => (
                <HireCard key={hire.hire_id} hire={hire} onOpenChat={onOpenChat} onChange={change} onAddWork={addWork} busy={busyHire === hire.hire_id} />
              ))}
            </ul>
          </section>
        )}

        {!state.unavailable && (runs || (state.loading && !state.hiring && !state.error)) && (
          <RunsSection runs={runs} total={runsTotal} loading={state.loading} onOpenChat={onOpenChat} onDownload={downloadReport} downloading={downloading} />
        )}

        <section className="jd-specialists-section" aria-labelledby="jd-roster-title">
          <h2 className="jd-specialists-heading" id="jd-roster-title">{hires.length ? "Hire another specialist" : "Choose a specialist"}</h2>
          <ul className="jd-specialist-roster">
            {HIRE_ROSTER.map((entry) => (
              <li key={entry.id} className="jd-specialist-card">
                <Avatar entry={entry} />
                <div className="jd-specialist-copy">
                  <h3>{entry.label}</h3>
                  <p>{entry.summary}</p>
                </div>
                <button type="button" className="jd-hub-primary-btn jd-specialist-hire" aria-label={`Hire ${entry.label}`}
                  disabled={state.loading || state.unavailable} onClick={() => setSheet({ specialist: entry.id })}>
                  Hire
                </button>
              </li>
            ))}
          </ul>
          {!state.loading && !state.unavailable && state.hiring && !canHire && (
            <p className="jd-specialists-foot">Only a workspace owner or admin can approve specialist time. You can see what's running here.</p>
          )}
        </section>

        <p className="jd-specialists-foot">
          Each round is a focused piece of analysis from your brief and the specialist's last report, and its work stops after about {SPECIALIST_WORK_SECONDS_MAX} seconds.
          Some specialists can search the web for current facts, but they don't contact anyone or change anything outside JD{state.hiring ? `. Each round uses 1 work credit. Builder includes 20 rounds each month, only for reports delivered and within the caps you approve` : ""}.
        </p>
      </div>

      {sheet && state.hiring && (
        <HireSheet specialistId={sheet.specialist} hiring={state.hiring} businesses={businesses}
          defaultBusinessId={activeBusinessId} onClose={() => setSheet(null)} onHired={hired} />
      )}
    </section>
  );
}

export default SpecialistsHub;

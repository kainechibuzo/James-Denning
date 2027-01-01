import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, CalendarClock, CalendarDays, Check, CircleAlert, CircleCheck, Coins, CreditCard, FileText, LoaderCircle, RefreshCw, ShieldCheck, Wallet, X } from "lucide-react";
import { supabase } from "../supabaseClient.js";
import { discoveryRequest } from "../software-factory/discovery-client.mjs";
import {
  BUILDER_DEFAULT_PLAN_KEY,
  BUILDER_PLANS,
  CREDIT_DEFAULT_PACK_KEY,
  CREDIT_PACKS,
  MONTHLY_INCLUDED_WORK_CREDITS,
  SPECIALIST_REPORT_PRICE_MINOR,
  WORK_CREDIT_DEFAULT_PACK_KEY,
  WORK_CREDIT_PACKS,
  findBuilderPlan,
  findCreditPack,
  findWorkCreditPack,
  formatNairaMinor,
  monthlyEquivalentMinor,
  reportsFor,
  savingsPercent,
} from "../config/billing.mjs";
import { computePurchasedPeriod } from "../../supabase/functions/_shared/jd-builder-checkout.mjs";
import "./billing.css";

/**
 * Format any billing amount. Builder prices are NGN; historical invoices may
 * still be USD, and are converted to a Naira display equivalent without mutating records.
 */
const DISPLAY_USD_NGN_RATE = 1357.12; // Reference rate for display only; never used for payment calculation.
const DAY_MS = 86_400_000;
const naira = (minor) => formatNairaMinor(minor);
const moneyInNaira = (minor, currency = "NGN") => {
  const code = String(currency || "NGN").toUpperCase();
  const nairaValue = code === "USD" ? ((Number(minor) || 0) / 100) * DISPLAY_USD_NGN_RATE : (Number(minor) || 0) / 100;
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(nairaValue);
};
const dateTime = (value) => value ? new Date(value).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" }) : "—";
const timeOfDay = (value) => value ? new Date(value).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" }) : "—";
const plural = (count, word) => `${count.toLocaleString("en-NG")} ${word}${count === 1 ? "" : "s"}`;
/** Time left until `value` in words ("3 days", "5 hours"), or null once it has passed. */
const timeLeft = (value) => {
  const ms = Date.parse(value || "") - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  if (ms < DAY_MS) return plural(Math.ceil(ms / 3_600_000), "hour");
  return plural(Math.ceil(ms / DAY_MS), "day");
};
/** Within a week of ending: the page says so in words, never only with colour. */
const endsSoon = (value) => {
  const ms = Date.parse(value || "") - Date.now();
  return Number.isFinite(ms) && ms > 0 && ms <= 7 * DAY_MS;
};
const reportWord = (count) => plural(Math.max(0, Math.round(Number(count) || 0)), "report");
/** A top-up's invoice (JDC-... or JDW-...) adds credit; it covers no plan period. */
const isCreditInvoice = (invoice) => /^(JDC-|JDW-)/.test(String(invoice?.invoice_number || ""));
const planLabel = (planKey, months) => {
  const plan = findBuilderPlan(planKey);
  if (plan) return `Builder · ${plan.label}`;
  if (months) return `Builder · ${months} month${months === 1 ? "" : "s"}`;
  return "Builder plan";
};
// The plan that saves the most is the one worth pointing out.
const BEST_VALUE_KEY = [...BUILDER_PLANS].sort((a, b) => savingsPercent(b) - savingsPercent(a))[0]?.planKey;

const INVOICE_WORDS = Object.freeze({ paid: "Paid", open: "Unpaid", past_due: "Overdue", void: "Cancelled", draft: "Draft", uncollectible: "Unpaid" });

/** A payment's state in words. A checkout that closed unconfirmed is "Not completed", never "pending" forever. */
function paymentState(payment) {
  if (payment.status === "succeeded") return { label: "Paid", detail: dateTime(payment.paid_at), done: true };
  if (payment.status === "pending") {
    const closesAt = Date.parse(payment.checkout_expires_at || "") || Date.parse(payment.created_at || "") + 30 * 60_000;
    return closesAt > Date.now()
      ? { label: "Waiting for Paystack", detail: `Checkout open until ${timeOfDay(closesAt)}` }
      : { label: "Not completed", detail: "No payment confirmation reached JD before the checkout closed." };
  }
  return { label: ({ failed: "Failed", refunded: "Refunded", reversed: "Reversed" })[payment.status] || "Unknown", detail: dateTime(payment.created_at) };
}

/** An inline message that eases in, can be dismissed, and eases out (an error also shakes once). */
function Flash({ tone = "info", children, onClose }) {
  const [leaving, setLeaving] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = () => {
    if (leaving) return;
    setLeaving(true);
    timer.current = setTimeout(onClose, 200);
  };
  const Icon = tone === "error" ? CircleAlert : tone === "progress" ? LoaderCircle : CircleCheck;
  return <div className={`jd-billing-flash is-${tone}${leaving ? " is-leaving" : ""}`} role={tone === "error" ? "alert" : "status"}>
    <Icon size={18} aria-hidden="true" className={tone === "progress" ? "jd-billing-spin" : undefined}/>
    <span className={tone === "progress" ? "jd-billing-shimmer" : undefined}>{children}</span>
    {tone !== "progress" && <button type="button" className="jd-billing-flash-close" onClick={close} aria-label={tone === "error" ? "Dismiss error" : "Dismiss message"}><X size={16} aria-hidden="true"/></button>}
  </div>;
}

function PlanOption({ plan, selected, onSelect, onKeyDown, buttonRef }) {
  const savings = savingsPercent(plan);
  const best = plan.planKey === BEST_VALUE_KEY && savings > 0;
  return <button
    type="button"
    role="radio"
    aria-checked={selected}
    tabIndex={selected ? 0 : -1}
    ref={buttonRef}
    className={`jd-billing-plan-option${selected ? " selected" : ""}`}
    onClick={() => onSelect(plan.planKey)}
    onKeyDown={onKeyDown}
  >
    {best && <span className="jd-billing-plan-option-tag">Best value</span>}
    <span className="jd-billing-plan-option-head">
      <span className="jd-billing-plan-option-radio" aria-hidden="true"><Check size={13} strokeWidth={3}/></span>
      <span className="jd-billing-plan-option-duration">{plan.label}</span>
    </span>
    <span className="jd-billing-plan-option-price">{naira(plan.amountMinor)}</span>
    <span className="jd-billing-plan-option-meta">{naira(monthlyEquivalentMinor(plan))} a month · {MONTHLY_INCLUDED_WORK_CREDITS} rounds included</span>
    <span className="jd-billing-plan-option-foot">
      {savings > 0 ? `Save ${naira(plan.savingsMinor)} (${savings}%)` : "Standard monthly price"}
    </span>
  </button>;
}

/**
 * Work credits: each Builder month includes 20 specialist rounds; extra
 * rounds are bought as prepaid packs. Charging is off, so nothing is taken
 * yet. Falls back to the earlier Naira-per-report card when the work-credit
 * ledger is not in this workspace's database.
 */
function SpecialistCredit({ agentic, credit, workCredit, snapshotState, snapshot, working, packKey, onPack, onTopUp }) {
  const packRefs = useRef({});
  // Work credits are the current product. Plans already include 20 rounds, so
  // this card matches that even when an older billing function has not started
  // sending work_credit_packs. Top-ups stay closed until the ledger is live.
  const usingWorkCredits = true;
  const pack = usingWorkCredits
    ? (findWorkCreditPack(packKey) || findWorkCreditPack(WORK_CREDIT_DEFAULT_PACK_KEY))
    : (findCreditPack(packKey) || findCreditPack(CREDIT_DEFAULT_PACK_KEY));
  const price = Number(credit?.price_per_report_minor || agentic?.price_per_report_minor || snapshot?.specialist_report_price_minor) || SPECIALIST_REPORT_PRICE_MINOR;
  // A summary from before per-report pricing measured chat time; it is not shown.
  const perReport = agentic?.pricing_policy === "specialist-report-v1";
  const charging = usingWorkCredits
    ? workCredit?.charging_enabled === true
    : credit ? credit.charging_enabled === true : agentic?.charging_enabled === true;
  const held = usingWorkCredits ? Number(workCredit?.held) || 0 : Number(credit?.reserved_minor) || 0;
  const undelivered = perReport ? Number(agentic.reports_undelivered) || 0 : 0;
  const ready = snapshotState === "ready";
  const topUpBlocked = snapshotState === "loading" ? " "
    : !ready ? "Your billing details didn't load, so top-ups are paused. Refresh to try again."
      : snapshot?.checkout_enabled !== true ? "Online payment isn't switched on for this workspace yet, so nothing can be charged."
        : usingWorkCredits
          ? (snapshot?.work_credit_checkout_available !== true || !workCredit ? "Top-ups open here once the latest billing update is live." : "")
          : (snapshot?.credit_checkout_available !== true || !credit ? "Top-ups open here once the latest billing update is live." : "");
  const onPackKeyDown = (event) => {
    const keys = (usingWorkCredits ? WORK_CREDIT_PACKS : CREDIT_PACKS).map((entry) => entry.packKey);
    const index = keys.indexOf(pack.packKey);
    const moves = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    let next = null;
    if (event.key in moves) next = keys[(index + moves[event.key] + keys.length) % keys.length];
    else if (event.key === "Home") next = keys[0];
    else if (event.key === "End") next = keys[keys.length - 1];
    if (!next) return;
    event.preventDefault();
    onPack(next);
    packRefs.current[next]?.focus();
  };

  const packList = usingWorkCredits ? WORK_CREDIT_PACKS : CREDIT_PACKS;
  return <section className="jd-billing-usage jd-billing-credit" aria-labelledby="jd-billing-usage-title">
    <div className="jd-billing-section-head">
      <div className="jd-billing-kicker"><Coins size={14} aria-hidden="true"/> Specialists</div>
      <h2 id="jd-billing-usage-title">{usingWorkCredits ? "Work credits" : "Specialist credit"}</h2>
      <p>{usingWorkCredits
        ? `Each specialist round uses 1 work credit. Builder includes ${MONTHLY_INCLUDED_WORK_CREDITS} rounds every month of your plan. Rounds are paced (2 an hour, 4 a day) so a month's work cannot run in one go. JD's own chat work is included and never uses a credit.`
        : `Each specialist report costs ${naira(price)}: a one-off report, a round of a hire or a part of a launch plan. Top up like airtime. JD's own chat work is included in your Builder plan.`}</p>
    </div>
    {snapshotState === "loading"
      ? <div className="jd-billing-figures is-loading" aria-busy="true"><span className="jd-billing-skeleton is-figure"/><span className="jd-billing-skeleton is-figure"/><span className="jd-billing-skeleton is-figure"/><span className="jd-billing-sr">Loading work credits…</span></div>
      : workCredit
        ? <dl className="jd-billing-figures">
          <div><dt>Included this month</dt><dd>{Number(workCredit.included_remaining || 0).toLocaleString("en-NG")}</dd></div>
          <div><dt>Extra rounds</dt><dd>{Number(workCredit.purchased_available || 0).toLocaleString("en-NG")}</dd></div>
          {held > 0 && <div><dt>Held for approved work</dt><dd>{held.toLocaleString("en-NG")}</dd></div>}
          {perReport && <div><dt>Reports delivered</dt><dd>{Number(agentic.reports_completed || 0).toLocaleString("en-NG")}</dd></div>}
        </dl>
        : <p className="jd-billing-muted">Included rounds show here once the latest billing update is live. This doesn't affect your plan.</p>}
    {undelivered > 0 && <p className="jd-billing-credit-caption">{plural(undelivered, "run")} didn't deliver a report, so {undelivered === 1 ? "it costs" : "they cost"} nothing.</p>}

    <div className="jd-billing-topup">
      <h3 className="jd-billing-kicker" id="jd-billing-topup-title">Top up</h3>
      <div className="jd-billing-pack-grid" role="radiogroup" aria-labelledby="jd-billing-topup-title">
        {packList.map((entry) => {
          const selected = entry.packKey === pack.packKey;
          return <button key={entry.packKey} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1}
            ref={(node) => { packRefs.current[entry.packKey] = node; }}
            className={`jd-billing-pack${selected ? " is-selected" : ""}`}
            onClick={() => onPack(entry.packKey)} onKeyDown={onPackKeyDown}>{usingWorkCredits ? `${entry.credits} rounds` : naira(entry.amountMinor)}</button>;
        })}
      </div>
      <p className="jd-billing-credit-caption">{usingWorkCredits
        ? `${naira(pack.amountMinor)} adds ${pack.credits} specialist rounds. One-time payment with Paystack; no card is kept.`
        : `${naira(pack.amountMinor)} pays for ${reportWord(reportsFor(pack.amountMinor, price))}. One-time payment with Paystack; no card is kept.`}</p>
      <button type="button" className="jd-billing-secondary" onClick={onTopUp} disabled={Boolean(topUpBlocked) || Boolean(working)}>
        <span className="jd-billing-swap" key={working === "topup" ? "busy" : "idle"}>
          {working === "topup"
            ? <><LoaderCircle size={16} className="jd-billing-spin" aria-hidden="true"/> Opening Paystack…</>
            : <><Wallet size={16} aria-hidden="true"/> Top up {naira(pack.amountMinor)}</>}
        </span>
      </button>
      {topUpBlocked.trim() && <p className="jd-billing-topup-reason"><CircleAlert size={15} aria-hidden="true"/><span>{topUpBlocked}</span></p>}
    </div>
    <p className="jd-billing-usage-note"><ShieldCheck size={15} aria-hidden="true"/><span>{charging
      ? "Approving work holds one credit per round; only delivered reports are taken, and the rest is released. Work that doesn't fit waits for a top-up, so you never owe anything."
      : "Nothing is taken yet: specialist charging is switched off. Credits you add stay on this ledger, and you'll see them here before that changes."}</span></p>
  </section>;
}

/** "Your plan": what the workspace has right now, and when it ends, in words. */
function CurrentPlan({ state, status, subscription, trialActive }) {
  if (state === "loading") {
    return <section className="jd-billing-current is-loading" aria-label="Your plan" aria-busy="true">
      <span className="jd-billing-skeleton is-kicker"/>
      <span className="jd-billing-skeleton is-title"/>
      <span className="jd-billing-skeleton is-line"/>
      <span className="jd-billing-sr">Loading your plan…</span>
    </section>;
  }
  const periodEnd = subscription?.current_period_end;
  const trialEnds = subscription?.trial_ends_at;
  const ended = ["checkout_required", "expired", "cancelled"].includes(status);
  let title;
  let chip;
  let facts = [];
  let note = "";
  let urgent = "";
  if (state === "unavailable") {
    title = "Plan details unavailable";
    chip = "Unknown";
    note = "This page couldn't read your plan, which doesn't change it. Refresh to try again.";
  } else if (status === "not_started") {
    title = "No plan yet";
    chip = "No plan";
    note = "Choose a plan below. Specialists can start working as soon as you have one.";
  } else if (trialActive) {
    title = "Free trial";
    chip = "Active";
    facts = [["Trial ends", dateTime(trialEnds)], ["Time left", timeLeft(trialEnds) || "Less than an hour"]];
    if (endsSoon(trialEnds)) urgent = `Your trial ends in ${timeLeft(trialEnds)}. You can buy a plan as soon as it ends.`;
    note = "No payment has been taken.";
  } else if (ended && trialEnds && !periodEnd) {
    title = "Your free trial has ended";
    chip = "Ended";
    facts = [["Trial ended", dateTime(trialEnds)]];
    note = "Choose a plan below to keep specialists working.";
  } else if (status === "active") {
    title = planLabel(subscription?.plan_key, subscription?.period_months);
    chip = "Active";
    facts = [["Access until", dateTime(periodEnd)], ["Time left", timeLeft(periodEnd) || "Ending now"]];
    if (endsSoon(periodEnd)) urgent = `Ends in ${timeLeft(periodEnd)}. Add more time below so work doesn't stop.`;
    else note = "Prepaid. It won't renew or charge you again.";
  } else if (ended) {
    title = "Your plan has ended";
    chip = "Ended";
    facts = periodEnd ? [["Ended", dateTime(periodEnd)]] : [];
    note = "Choose a plan below to keep specialists working. Nothing is charged automatically.";
  } else {
    title = planLabel(subscription?.plan_key, subscription?.period_months);
    chip = status === "past_due" ? "Payment overdue" : "Payment not finished";
    note = "Choose a plan below to continue.";
  }
  const on = chip === "Active";
  return <section className={`jd-billing-current${urgent ? " is-urgent" : ""}`} aria-labelledby="jd-billing-current-title">
    <div className="jd-billing-current-top">
      <div className="jd-billing-kicker">Your plan</div>
      <span className={`jd-billing-status${on ? " is-on" : ""}`}>
        {on ? <CircleCheck size={15} aria-hidden="true"/> : <CircleAlert size={15} aria-hidden="true"/>}
        {chip}
      </span>
    </div>
    <div className="jd-billing-current-main">
      <h2 id="jd-billing-current-title" className="jd-billing-current-title">{title}</h2>
      {facts.length > 0 && <dl className="jd-billing-facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {urgent && <p className="jd-billing-urgent"><CalendarClock size={16} aria-hidden="true"/><span>{urgent}</span></p>}
      {note && <p className="jd-billing-current-note">{note}</p>}
    </div>
  </section>;
}

export function BillingPage({ ctx }) {
  const [snapshot, setSnapshot] = useState(null);
  // True once a snapshot request has settled. Until then the page knows nothing
  // about the tenant's entitlement and must not assert any billing fact.
  const [snapshotSettled, setSnapshotSettled] = useState(false);
  // undefined while loading, null when it could not be read.
  const [agentic, setAgentic] = useState(undefined);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedPlanKey, setSelectedPlanKey] = useState(BUILDER_DEFAULT_PLAN_KEY);
  const [selectedPackKey, setSelectedPackKey] = useState(WORK_CREDIT_DEFAULT_PACK_KEY);
  const planRefs = useRef({});
  const tabRefs = useRef({});
  const workspaceName = ctx?.selectedSchool?.name || "Your organisation";

  const call = useCallback(async (body) => {
    const { data, error: invokeError } = await supabase.functions.invoke("jd-billing", { body });
    if (invokeError) {
      let message = invokeError.message || "Billing request failed";
      try {
        const payload = await invokeError.context?.json?.();
        if (payload?.error) message = payload.error;
      } catch {}
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await call({ action: "billing.snapshot" });
      setSnapshot(result);
      setLastUpdated(new Date());
    } catch (err) {
      // Keep whatever we already knew. A transient failure must not downgrade a
      // paid workspace to an empty "not started" state.
      setSnapshot(previous => previous);
      setError(err?.message || "Could not load billing details");
    } finally {
      setLoading(false);
      setSnapshotSettled(true);
    }
  }, [call]);

  const loadAgentic = useCallback(async () => {
    if (!ctx?.user?.role) { setAgentic(null); return; }
    try {
      const summary = await discoveryRequest(supabase, ctx.user.role, { action: "billing.summary" });
      setAgentic(summary);
    } catch {
      setAgentic(null); // agentic metering is informational; billing page stays usable without it
    }
  }, [ctx?.user?.role]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { loadAgentic(); }, [loadAgentic]);
  // The Paystack return reloads the summary without re-running its own effect.
  const loadAgenticRef = useRef(loadAgentic);
  loadAgenticRef.current = loadAgentic;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (params.get("billing") !== "paystack" || !reference) return;
    let active = true;
    setWorking("verify"); setNotice({ tone: "progress", text: "Confirming your payment with Paystack…" }); setError("");
    // Only the reference is sent: the browser's redirect is never payment proof,
    // the server verifies the transaction with Paystack itself.
    call({ action: "billing.checkout.verify", reference })
      .then(result => {
        if (!active) return;
        // A specialist credit top-up adds to the balance; a plan adds time.
        const workTopUp = result.purpose === "work_credit";
        const topUp = result.purpose === "specialist_credit";
        setNotice(!result.verified
          ? { tone: "info", text: "Paystack hasn't confirmed this payment yet. If you paid, refresh in a minute." }
          : workTopUp
            ? { tone: "success", text: `Payment confirmed. ${Number(result.work_credits) || 0} specialist rounds were added${Number.isFinite(Number(result.purchased_available)) ? `, so you have ${Number(result.purchased_available).toLocaleString("en-NG")} extra rounds` : ""}.` }
            : topUp
            ? { tone: "success", text: `Payment confirmed. ${naira(result.amount_minor)} was added to your specialist credit${Number.isFinite(Number(result.balance_minor)) ? `, so your balance is ${naira(result.balance_minor)}` : ""}.` }
            : { tone: "success", text: `Payment confirmed. Your Builder access now runs to ${dateTime(result.period_end || result.current_period_end)}. This plan does not renew automatically.` });
        const url = new URL(window.location.href);
        url.searchParams.delete("billing"); url.searchParams.delete("reference"); url.searchParams.delete("trxref"); url.searchParams.delete("plan"); url.searchParams.delete("credit");
        window.history.replaceState({}, "", url.toString());
        if (topUp || workTopUp) void loadAgenticRef.current();
        return refresh();
      })
      .catch(err => {
        if (!active) return;
        setNotice(null);
        setError(err?.message || "Payment verification failed");
      })
      .finally(() => { if (active) setWorking(""); });
    return () => { active = false; };
  }, [call, refresh]);

  const subscription = snapshot?.subscription;
  // Four render states. Only "ready" may assert billing facts; "loading" and
  // "unavailable" must render as unknown rather than as an empty subscription.
  const snapshotState = !snapshotSettled ? "loading" : snapshot ? "ready" : "unavailable";
  const snapshotReady = snapshotState === "ready";
  const status = subscription?.effective_status || subscription?.status || (snapshotReady ? "not_started" : null);
  const trialActive = Boolean(status === "trialing" && subscription?.trial_ends_at && Date.parse(subscription.trial_ends_at) > Date.now());
  // Only a settled snapshot can tell us whether checkout is enabled. While
  // unknown, the button stays disabled but no "provider not configured"
  // explanation is shown, because we do not know that to be true.
  const checkoutEnabled = Boolean(snapshotReady && snapshot?.checkout_enabled);
  const checkoutGateKnown = snapshotReady && snapshot?.checkout_enabled === false;
  // A disabled checkout always says why. The server refuses checkout while a trial runs.
  const checkoutBlockedReason = !snapshotSettled ? ""
    : !snapshotReady ? "Your billing details didn't load, so payment is paused. Refresh to try again."
      : checkoutGateKnown ? "Online payment isn't switched on for this workspace yet, so nothing can be charged."
        : trialActive ? `You can buy a plan when your free trial ends on ${dateTime(subscription.trial_ends_at)}.` : "";
  const plans = BUILDER_PLANS;
  const selectedPlan = findBuilderPlan(selectedPlanKey) || findBuilderPlan(BUILDER_DEFAULT_PLAN_KEY);

  // The expiry preview is a mirror of the finalisation RPC, never its substitute.
  const projectedPeriod = useMemo(() => {
    if (!selectedPlan) return null;
    try {
      return computePurchasedPeriod({
        currentPeriodEnd: subscription?.current_period_end || null,
        status,
        paidAt: new Date(),
        periodMonths: selectedPlan.periodMonths,
      });
    } catch { return null; }
  }, [selectedPlan, subscription?.current_period_end, status]);

  // Radio group keyboard pattern: arrows move the choice and the focus together.
  const onPlanKeyDown = (event) => {
    const keys = plans.map(plan => plan.planKey);
    const index = keys.indexOf(selectedPlan.planKey);
    const moves = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    let next = null;
    if (event.key in moves) next = keys[(index + moves[event.key] + keys.length) % keys.length];
    else if (event.key === "Home") next = keys[0];
    else if (event.key === "End") next = keys[keys.length - 1];
    if (!next) return;
    event.preventDefault();
    setSelectedPlanKey(next);
    planRefs.current[next]?.focus();
  };

  const onTabKeyDown = (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = activeTab === "overview" ? "invoices" : "overview";
    setActiveTab(next);
    tabRefs.current[next]?.focus();
  };

  const checkout = async () => {
    if (!selectedPlan) { setError("Select a Builder plan first"); return; }
    setWorking("checkout"); setError(""); setNotice(null);
    try {
      // Only the catalogue plan identifier plus a request id are sent. The
      // server derives the amount, currency and duration itself.
      const result = await call({
        action: "billing.checkout.create",
        requestId: crypto.randomUUID(),
        planKey: selectedPlan.planKey,
      });
      if (result?.verified && result?.status === "succeeded") {
        setNotice({ tone: "success", text: "Your earlier payment had already gone through, and it's now confirmed." });
        await refresh();
        setWorking("");
        return;
      }
      if (!result?.checkout_url || !result.checkout_url.startsWith("https://checkout.paystack.com/")) {
        throw new Error("The payment provider returned an invalid checkout URL");
      }
      if (result.currency && result.currency !== "NGN") {
        throw new Error("The payment provider returned an unexpected currency");
      }
      window.location.assign(result.checkout_url);
    } catch (err) { setError(err?.message || "Could not start checkout"); setWorking(""); }
  };

  // A specialist credit top-up: only the catalogue pack key and a request id
  // are sent; the server sets the amount and Paystack confirms the payment
  // before the balance changes.
  const topUp = async () => {
    const workPack = findWorkCreditPack(selectedPackKey);
    const pack = workPack || findCreditPack(selectedPackKey);
    if (!pack) { setError("Choose how much credit to add"); return; }
    setWorking("topup"); setError(""); setNotice(null);
    try {
      const result = await call({
        action: workPack ? "billing.work_credit.checkout" : "billing.credit.checkout",
        requestId: crypto.randomUUID(),
        packKey: pack.packKey,
      });
      if (result?.verified && result?.status === "succeeded") {
        setNotice({ tone: "success", text: workPack
          ? "Your earlier top-up had already gone through, and the specialist rounds are on your ledger."
          : "Your earlier top-up had already gone through, and it's now in your specialist credit." });
        await Promise.all([refresh(), loadAgentic()]);
        setWorking("");
        return;
      }
      if (!result?.checkout_url || !result.checkout_url.startsWith("https://checkout.paystack.com/")) {
        throw new Error("The payment provider returned an invalid checkout URL");
      }
      if (result.currency && result.currency !== "NGN") throw new Error("The payment provider returned an unexpected currency");
      window.location.assign(result.checkout_url);
    } catch (err) { setError(err?.message || "Could not start the top-up"); setWorking(""); }
  };

  const invoices = snapshotReady ? (snapshot?.invoices || []) : [];
  const payments = snapshotReady ? (snapshot?.payments || []) : [];
  const extending = Boolean(projectedPeriod?.extended);
  // The balance from jd-billing, or from the billing summary while an older
  // jd-billing is still live.
  const credit = (snapshotReady && snapshot?.credit) || agentic?.credit || null;

  return <div className="jd-billing-page">
    <header className="jd-billing-header">
      <div className="jd-billing-heading">
        <div className="jd-billing-eyebrow"><Wallet size={15} aria-hidden="true"/> Finance</div>
        <h1 className="jd-billing-title">Billing <span>& plans</span></h1>
        <p>Pay once in Naira for the time you need. Plans never renew on their own.</p>
        <div className="jd-billing-workspace"><span className="jd-billing-workspace-dot" aria-hidden="true"/>{workspaceName}</div>
      </div>
      <button type="button" className="jd-billing-refresh" onClick={refresh} disabled={loading || Boolean(working)} aria-label={loading ? "Refreshing billing" : "Refresh billing"}>
        <span className="jd-billing-swap" key={loading ? "busy" : "idle"}>
          {loading ? <LoaderCircle size={16} className="jd-billing-spin" aria-hidden="true"/> : <RefreshCw size={16} aria-hidden="true"/>}
          <span className="jd-billing-refresh-label">{loading ? "Refreshing…" : "Refresh"}</span>
        </span>
      </button>
    </header>

    {error && <Flash key={error} tone="error" onClose={() => setError("")}>{error}</Flash>}
    {notice && <Flash key={notice.text} tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Flash>}

    <div className="jd-billing-tabs" role="tablist" aria-label="Billing sections" onKeyDown={onTabKeyDown}>
      <button type="button" role="tab" id="jd-billing-tab-overview" aria-selected={activeTab === "overview"} aria-controls="jd-billing-panel"
        tabIndex={activeTab === "overview" ? 0 : -1} ref={node => { tabRefs.current.overview = node; }}
        className={activeTab === "overview" ? "active" : ""} onClick={() => setActiveTab("overview")}>Overview</button>
      <button type="button" role="tab" id="jd-billing-tab-invoices" aria-selected={activeTab === "invoices"} aria-controls="jd-billing-panel"
        tabIndex={activeTab === "invoices" ? 0 : -1} ref={node => { tabRefs.current.invoices = node; }}
        className={activeTab === "invoices" ? "active" : ""} onClick={() => setActiveTab("invoices")}>
        Invoices & history <span className="jd-billing-tab-count">{snapshotReady ? invoices.length : "—"}</span>
      </button>
    </div>

    <div className="jd-billing-view" key={activeTab} role="tabpanel" id="jd-billing-panel" aria-labelledby={`jd-billing-tab-${activeTab}`}>
      {activeTab === "overview" ? <>
        <CurrentPlan state={snapshotState} status={status} subscription={subscription} trialActive={trialActive}/>

        <section className="jd-billing-plans" aria-labelledby="jd-builder-plans-title">
          <div className="jd-billing-section-head">
            <div className="jd-billing-kicker">Prepaid Builder plans</div>
            <h2 id="jd-builder-plans-title">{extending ? "Add more time" : "Choose a plan"}</h2>
            <p>{extending
              ? `Prices are fixed in Naira. New time starts when your current plan ends on ${dateTime(subscription?.current_period_end)}, so none is wasted.`
              : "Prices are fixed in Naira. Pay once with Paystack; your plan does not renew automatically."}</p>
          </div>
          <div className="jd-billing-plan-grid" role="radiogroup" aria-labelledby="jd-builder-plans-title">
            {plans.map(plan => <PlanOption
              key={plan.planKey}
              plan={plan}
              selected={plan.planKey === selectedPlan.planKey}
              onSelect={setSelectedPlanKey}
              onKeyDown={onPlanKeyDown}
              buttonRef={node => { planRefs.current[plan.planKey] = node; }}
            />)}
          </div>
          <div className="jd-billing-summary">
            <div className="jd-billing-summary-body">
              <div className="jd-billing-kicker">Order summary</div>
              <dl className="jd-billing-summary-list">
                <div className="jd-billing-summary-row"><dt>Plan</dt><dd>{planLabel(selectedPlan.planKey, selectedPlan.periodMonths)}</dd></div>
                <div className="jd-billing-summary-row"><dt>{projectedPeriod?.extended ? "Extension begins" : "Access starts"}</dt><dd>{projectedPeriod?.extended ? dateTime(projectedPeriod?.periodStart) : `Today, ${dateTime(projectedPeriod?.periodStart)}`}</dd></div>
                <div className="jd-billing-summary-row"><dt>Access ends</dt><dd><span className="jd-billing-pop" key={selectedPlan.planKey}>{dateTime(projectedPeriod?.periodEnd)}</span></dd></div>
                <div className="jd-billing-summary-row"><dt>Specialist rounds</dt><dd>{MONTHLY_INCLUDED_WORK_CREDITS} included each month</dd></div>
              </dl>
              <p className="jd-billing-summary-note">
                {projectedPeriod?.extended
                  ? `You are charged today, but no access is lost and none is wasted: your current plan keeps running until ${dateTime(projectedPeriod?.periodStart)}, and the ${selectedPlan.periodMonths} new month${selectedPlan.periodMonths === 1 ? "" : "s"} begin the moment it ends.`
                  : "This is a prepaid, fixed-duration plan. It does not renew automatically and no card is stored for future charges."}
              </p>
            </div>
            <div className="jd-billing-summary-action">
              <div className="jd-billing-summary-total"><span className="jd-billing-pop" key={selectedPlan.planKey}>{naira(selectedPlan.amountMinor)}</span></div>
              <div className="jd-billing-summary-caption">{projectedPeriod?.extended ? "Paid today" : "Paid once"} · One-time payment · no auto-renewal</div>
              <button type="button" className="jd-billing-primary" onClick={checkout} disabled={!checkoutEnabled || trialActive || Boolean(working)}>
                <span className="jd-billing-swap" key={working === "checkout" ? "busy" : "idle"}>
                  {working === "checkout"
                    ? <><LoaderCircle size={16} className="jd-billing-spin" aria-hidden="true"/> Opening Paystack…</>
                    : <><CreditCard size={16} aria-hidden="true"/> Continue to Paystack <ArrowUpRight size={16} aria-hidden="true"/></>}
                </span>
              </button>
              {checkoutBlockedReason
                ? <p className="jd-billing-summary-reason"><CircleAlert size={15} aria-hidden="true"/><span>{checkoutBlockedReason}</span></p>
                : <p className="jd-billing-summary-secure"><ShieldCheck size={15} aria-hidden="true"/><span>Paystack confirms the payment before your time is added.</span></p>}
            </div>
          </div>
        </section>

        <div className="jd-billing-lower">
          <SpecialistCredit agentic={agentic} credit={credit} workCredit={snapshotReady ? snapshot?.work_credit : null} snapshotState={snapshotState} snapshot={snapshot} working={working}
            packKey={selectedPackKey} onPack={setSelectedPackKey} onTopUp={topUp}/>

          <section className="jd-billing-how" aria-labelledby="jd-billing-how-title">
            <div className="jd-billing-section-head">
              <h2 id="jd-billing-how-title" className="jd-billing-kicker">How payment works</h2>
            </div>
            <ul className="jd-billing-how-list">
              <li><ShieldCheck size={18} aria-hidden="true"/><div><h3>Checked with Paystack</h3><p>JD confirms every payment with Paystack itself before adding time. The price is set by JD's server, never by your browser.</p></div></li>
              <li><CalendarDays size={18} aria-hidden="true"/><div><h3>Prepaid, never recurring</h3><p>You pay once for a fixed period. Nothing renews or charges you again; buy more time whenever you like and it starts when your current time ends.</p></div></li>
              <li><Coins size={18} aria-hidden="true"/><div><h3>Work credits with your plan</h3><p>Each Builder month includes {MONTHLY_INCLUDED_WORK_CREDITS} specialist rounds. Extra rounds are a one-time top-up. Approving holds one credit per round; only delivered reports are taken. Rounds are paced (2 an hour, 4 a day) so a month's work cannot run in one go.</p></div></li>
            </ul>
          </section>
        </div>
      </> : <section className="jd-billing-records" aria-labelledby="jd-billing-records-title">
        <div className="jd-billing-section-head is-split">
          <div>
            <div className="jd-billing-kicker">Your records</div>
            <h2 id="jd-billing-records-title">Invoices & payments</h2>
            <p>Each Builder purchase and credit top-up gets one paid invoice, in the currency it was charged.</p>
          </div>
          <span className="jd-billing-count">{`${invoices.length} invoice${invoices.length === 1 ? "" : "s"}`}</span>
        </div>
        {loading && !snapshotReady ? <div className="jd-billing-record-list is-loading" aria-busy="true"><span className="jd-billing-skeleton is-record"/><span className="jd-billing-skeleton is-record"/><span className="jd-billing-sr">Loading billing records…</span></div> :
          invoices.length === 0 ? <div className="jd-billing-empty"><FileText size={24} aria-hidden="true"/><strong>No invoices yet</strong><span>Invoices appear here after your first confirmed payment.</span></div> :
            <ul className="jd-billing-record-list" aria-label="Invoices">
              {invoices.map(invoice => <li className="jd-billing-record" key={invoice.id}>
                <div className="jd-billing-record-line">
                  <strong>{isCreditInvoice(invoice) ? (String(invoice.invoice_number || "").startsWith("JDW-") ? "Work credits" : "Specialist credit") : "Invoice"} · {dateTime(invoice.issued_at || invoice.period_start)}</strong>
                  <strong className="jd-billing-record-amount">{moneyInNaira(invoice.total_minor, invoice.currency)}</strong>
                </div>
                <div className="jd-billing-record-meta">
                  <span className={`jd-billing-record-state${invoice.status === "paid" ? " is-done" : ""}`}>{invoice.status === "paid" ? <CircleCheck size={14} aria-hidden="true"/> : <CircleAlert size={14} aria-hidden="true"/>}{INVOICE_WORDS[invoice.status] || "Unknown"}</span>
                  {isCreditInvoice(invoice) ? <span>Added to your work credits</span> : <span>Covers {dateTime(invoice.period_start)} – {dateTime(invoice.period_end)}</span>}
                  {Number(invoice.paid_minor) !== Number(invoice.total_minor) && <span>Paid {moneyInNaira(invoice.paid_minor, invoice.currency)}</span>}
                </div>
                <code className="jd-billing-ref">{invoice.invoice_number}</code>
              </li>)}
            </ul>}
        {payments.length > 0 && <>
          <h3 className="jd-billing-records-subtitle">Payments</h3>
          <ul className="jd-billing-record-list" aria-label="Payments">
            {payments.map(payment => {
              const state = paymentState(payment);
              return <li className="jd-billing-record" key={payment.id}>
                <div className="jd-billing-record-line">
                  <strong>{payment.purpose === "work_credit" ? "Work credits" : payment.purpose === "specialist_credit" ? "Specialist credit" : payment.plan_key ? planLabel(payment.plan_key, payment.period_months) : "Legacy monthly"}</strong>
                  <strong className="jd-billing-record-amount">{moneyInNaira(payment.amount_minor, payment.currency)}</strong>
                </div>
                <div className="jd-billing-record-meta">
                  <span className={`jd-billing-record-state${state.done ? " is-done" : ""}`}>{state.done ? <CircleCheck size={14} aria-hidden="true"/> : <CircleAlert size={14} aria-hidden="true"/>}{state.label}</span>
                  <span>{state.detail}</span>
                </div>
                <code className="jd-billing-ref">{payment.provider_reference}</code>
              </li>;
            })}
          </ul>
        </>}
        <p className="jd-billing-record-foot">Builder plans and credit top-ups are prepaid and non-recurring. Historical USD amounts are shown as Naira equivalents using the reference display rate.</p>
      </section>}
    </div>

    <footer className="jd-billing-footer">
      <span><ShieldCheck size={15} aria-hidden="true"/> Payments in Naira, handled by Paystack</span>
      {lastUpdated && <span>Updated {lastUpdated.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}</span>}
    </footer>
  </div>;
}

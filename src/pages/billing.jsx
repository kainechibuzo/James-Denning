import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarDays, CheckCircle2, Clock3, CreditCard, FileText, LoaderCircle, RefreshCw, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { supabase } from "../supabaseClient.js";
import { discoveryRequest } from "../software-factory/discovery-client.mjs";
import {
  BUILDER_DEFAULT_PLAN_KEY,
  BUILDER_PLANS,
  findBuilderPlan,
  formatNairaMinor,
  monthlyEquivalentMinor,
  savingsPercent,
} from "../config/billing.mjs";
import { computePurchasedPeriod } from "../../supabase/functions/_shared/jd-builder-checkout.mjs";
import "./billing.css";

/**
 * Format any billing amount. Builder prices are NGN; historical invoices may
 * still be USD, and those records must keep displaying in their own currency.
 */
const money = (minor, currency = "NGN") => {
  const code = String(currency || "NGN").toUpperCase();
  const locale = code === "NGN" ? "en-NG" : "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency", currency: code, maximumFractionDigits: code === "NGN" ? 0 : 2,
    minimumFractionDigits: code === "NGN" ? 0 : 2,
  }).format((Number(minor) || 0) / 100);
};
const naira = (minor) => formatNairaMinor(minor);
const dateTime = (value) => value ? new Date(value).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" }) : "—";
const remaining = (value) => {
  if (!value) return "";
  const ms = Math.max(0, Date.parse(value) - Date.now());
  const hours = Math.floor(ms / 3_600_000);
  const days = Math.floor(hours / 24);
  return days ? `${days} day${days === 1 ? "" : "s"} remaining` : `${hours} hour${hours === 1 ? "" : "s"} remaining`;
};
const planLabel = (planKey, months) => {
  const plan = findBuilderPlan(planKey);
  if (plan) return `Builder · ${plan.label}`;
  if (months) return `Builder · ${months} month${months === 1 ? "" : "s"}`;
  return "Builder plan";
};

const KNOWN_STATUSES = Object.freeze(["trialing", "checkout_required", "active", "past_due", "cancelled", "expired", "incomplete"]);

function Status({ status }) {
  // An unknown status means the snapshot has not loaded yet. That must never be
  // rendered as a confident negative ("Not started") for a paying workspace.
  if (!KNOWN_STATUSES.includes(status)) {
    return <span className="jd-billing-status status-unknown">
      <span className="jd-billing-status-dot"/>
      Loading status
    </span>;
  }
  const label = ({ trialing: "Free trial", checkout_required: "Payment required", active: "Active",
    past_due: "Payment overdue", cancelled: "Ended", expired: "Expired", incomplete: "Incomplete" })[status];
  return <span className={`jd-billing-status status-${status || "not_started"}`}>
    <span className="jd-billing-status-dot"/>
    {label}
  </span>;
}

function PlanOption({ plan, selected, onSelect, disabled }) {
  const savings = savingsPercent(plan);
  return <button
    type="button"
    role="radio"
    aria-checked={selected}
    className={`jd-billing-plan-option${selected ? " selected" : ""}`}
    onClick={() => onSelect(plan.planKey)}
    disabled={disabled}
  >
    <span className="jd-billing-plan-option-head">
      <span className="jd-billing-plan-option-radio" aria-hidden="true"/>
      <span className="jd-billing-plan-option-duration">{plan.label}</span>
      {savings > 0 && <span className="jd-billing-plan-option-savings">Save {savings}%</span>}
    </span>
    <span className="jd-billing-plan-option-price">{naira(plan.amountMinor)}</span>
    <span className="jd-billing-plan-option-meta">{naira(monthlyEquivalentMinor(plan))} / month equivalent</span>
    <span className="jd-billing-plan-option-foot">
      {savings > 0
        ? `Save ${naira(plan.savingsMinor)} vs ${plan.periodMonths} monthly payments`
        : "Standard monthly rate"}
    </span>
    <span className="jd-billing-plan-option-billing">One-time payment · no auto-renewal</span>
  </button>;
}

export function BillingPage({ ctx }) {
  const [snapshot, setSnapshot] = useState(null);
  // True once a snapshot request has settled. Until then the page knows nothing
  // about the tenant's entitlement and must not assert any billing fact.
  const [snapshotSettled, setSnapshotSettled] = useState(false);
  const [agentic, setAgentic] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedPlanKey, setSelectedPlanKey] = useState(BUILDER_DEFAULT_PLAN_KEY);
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
    if (!ctx?.user?.role) return;
    try {
      const summary = await discoveryRequest(supabase, ctx.user.role, { action: "billing.summary" });
      setAgentic(summary);
    } catch {
      setAgentic(null); // agentic metering is informational; billing page stays usable without it
    }
  }, [ctx?.user?.role]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { loadAgentic(); }, [loadAgentic]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (params.get("billing") !== "paystack" || !reference) return;
    let active = true;
    setWorking("verify"); setNotice("Confirming your payment with Paystack…"); setError("");
    // Only the reference is sent: the browser's redirect is never payment proof,
    // the server verifies the transaction with Paystack itself.
    call({ action: "billing.checkout.verify", reference })
      .then(result => {
        if (!active) return;
        setNotice(result.verified
          ? `Payment verified. Your Builder access is extended to ${dateTime(result.period_end || result.current_period_end)}. This plan does not renew automatically.`
          : "Payment is not yet confirmed.");
        const url = new URL(window.location.href);
        url.searchParams.delete("billing"); url.searchParams.delete("reference"); url.searchParams.delete("trxref"); url.searchParams.delete("plan");
        window.history.replaceState({}, "", url.toString());
        return refresh();
      })
      .catch(err => { if (active) setNotice(""); setError(err?.message || "Payment verification failed"); })
      .finally(() => { if (active) setWorking(""); });
    return () => { active = false; };
  }, [call, refresh]);

  const subscription = snapshot?.subscription;
  // Four render states. Only "ready" may assert billing facts; "loading" and
  // "unavailable" must render as unknown rather than as an empty subscription.
  const snapshotState = !snapshotSettled ? "loading" : snapshot ? "ready" : "unavailable";
  const snapshotReady = snapshotState === "ready";
  const status = subscription?.effective_status || subscription?.status || (snapshotReady ? "not_started" : null);
  const trialActive = status === "trialing" && subscription?.trial_ends_at && Date.parse(subscription.trial_ends_at) > Date.now();
  const checkoutDue = ["checkout_required", "expired", "past_due", "incomplete", "not_started"].includes(status) ||
    (status === "trialing" && subscription?.trial_ends_at && Date.parse(subscription.trial_ends_at) <= Date.now()) ||
    (status === "active" && subscription?.current_period_end && Date.parse(subscription.current_period_end) <= Date.now());
  // Only a settled snapshot can tell us whether checkout is enabled. While
  // unknown, the button stays disabled but no "provider not configured"
  // explanation is shown, because we do not know that to be true.
  const checkoutEnabled = Boolean(snapshotReady && snapshot?.checkout_enabled);
  const checkoutGateKnown = snapshotReady && snapshot?.checkout_enabled === false;
  const plans = BUILDER_PLANS;
  const selectedPlan = findBuilderPlan(selectedPlanKey) || findBuilderPlan(BUILDER_DEFAULT_PLAN_KEY);
  const isPrepaid = Boolean(subscription) && !subscription?.provider_subscription_code;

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

  const startTrial = async () => {
    setWorking("trial"); setError(""); setNotice("");
    try {
      await call({ action: "billing.trial.start", requestId: crypto.randomUUID() });
      setNotice("Your 3-day trial has started. No payment has been taken.");
      await refresh();
    } catch (err) { setError(err?.message || "Could not start the trial"); }
    finally { setWorking(""); }
  };

  const managePaymentMethod = async () => {
    setWorking("manage"); setError(""); setNotice("");
    try {
      const result = await call({ action: "billing.subscription.manage_link" });
      if (!result?.url || !result.url.startsWith("https://paystack.com/manage/subscriptions/")) {
        throw new Error("Paystack returned an invalid payment-method management link");
      }
      window.location.assign(result.url);
    } catch (err) { setError(err?.message || "Could not open payment-method management"); setWorking(""); }
  };

  const cancelSubscription = async () => {
    setWorking("cancel"); setError(""); setNotice("");
    try {
      const result = await call({ action: "billing.subscription.cancel" });
      setNotice(result?.prepaid
        ? `This prepaid plan has no automatic renewal, so no further charge will be taken. Partner access runs to ${dateTime(result.current_period_end)}.`
        : result?.cancelled
          ? `Subscription cancelled. No further automatic renewals are scheduled. Current paid period ends ${dateTime(result.current_period_end)}.`
          : "Cancellation status is being reconciled.");
      setConfirmCancel(false);
      await refresh();
    } catch (err) { setError(err?.message || "Could not cancel the subscription"); }
    finally { setWorking(""); }
  };

  const checkout = async () => {
    if (!selectedPlan) { setError("Select a Builder plan first"); return; }
    setWorking("checkout"); setError(""); setNotice("");
    try {
      // Only the catalogue plan identifier plus a request id are sent. The
      // server derives the amount, currency and duration itself.
      const result = await call({
        action: "billing.checkout.create",
        requestId: crypto.randomUUID(),
        planKey: selectedPlan.planKey,
      });
      if (result?.verified && result?.status === "succeeded") {
        setNotice("Your previous payment was already completed and has now been verified.");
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

  const invoices = snapshotReady ? (snapshot?.invoices || []) : [];
  const payments = snapshotReady ? (snapshot?.payments || []) : [];
  const periodEnd = subscription?.current_period_end;
  const subscriptionCurrency = subscription?.currency || "NGN";
  const purchasedPlan = findBuilderPlan(subscription?.plan_key);

  const statusDescription = useMemo(() => {
    if (trialActive) return `Your free trial ends ${dateTime(subscription.trial_ends_at)}. No payment has been taken. Builder plans start after the trial.`;
    if (status === "cancelled") return `This plan has ended. Nothing renews automatically. The last paid period ended ${dateTime(periodEnd)}.`;
    if (status === "active") return `Your Builder access is prepaid and runs to ${dateTime(periodEnd)}. It does not renew automatically — purchase another plan whenever you want to extend it.`;
    if (status === "expired") return `Your prepaid Builder period ended ${dateTime(periodEnd)}. Choose a plan below to restore access; nothing is charged automatically.`;
    if (checkoutDue) return "Choose a prepaid Builder plan below. You pay once in Naira and access runs for the plan's full duration — no automatic renewal.";
    return "Start with a 3-day trial, or purchase a Builder plan. No payment is taken when the trial starts.";
  }, [trialActive, status, periodEnd, checkoutDue, subscription?.trial_ends_at]);

  return <main className="jd-billing-page">
    <header className="jd-billing-header">
      <div className="jd-billing-heading">
        <div className="jd-billing-eyebrow"><Wallet size={15}/> JAMES-DENNING / FINANCE</div>
        <h1>Billing <span>& plans</span></h1>
        <p>Prepaid Builder plans in Naira. Pay once, work for the full period.</p>
        <div className="jd-billing-workspace"><span className="jd-billing-workspace-dot"/>{workspaceName}</div>
      </div>
      <button className="jd-billing-refresh" onClick={refresh} disabled={loading || Boolean(working)}>
        {loading ? <LoaderCircle size={15} className="jd-billing-spin"/> : <RefreshCw size={15}/>} Refresh
      </button>
    </header>

    {error && <div className="jd-billing-alert" role="alert"><span>{error}</span><button onClick={()=>setError("")} aria-label="Dismiss error">×</button></div>}
    {notice && <div className="jd-billing-notice" role="status"><CheckCircle2 size={16}/><span>{notice}</span><button onClick={()=>setNotice("")} aria-label="Dismiss notice">×</button></div>}

    <nav className="jd-billing-tabs" aria-label="Billing sections">
      <button className={activeTab === "overview" ? "active" : ""} onClick={()=>setActiveTab("overview")}>Overview</button>
      <button className={activeTab === "invoices" ? "active" : ""} onClick={()=>setActiveTab("invoices")}>Invoices & history <span>{snapshotReady ? invoices.length : "—"}</span></button>
    </nav>

    {activeTab === "overview" ? <>
      <section className="jd-billing-hero">
        <div className="jd-billing-plan-card">
          <div className="jd-billing-plan-top">
            <span className="jd-billing-kicker">YOUR CURRENT PLAN</span>
            <Status status={status}/>
          </div>
          <div className="jd-billing-plan-name">
            {subscription ? <>James-Denning <span>Builder</span></> : <>James-Denning <span>Builder</span></>}
          </div>
          <div className="jd-billing-price">
            {!snapshotReady
              ? <span className="jd-billing-price-unknown">—</span>
              : <>
                  {money(subscription?.amount_minor ?? selectedPlan?.amountMinor ?? 0, subscriptionCurrency)}
                  <span>{subscription?.period_months ? ` / ${subscription.period_months} month${subscription.period_months === 1 ? "" : "s"}` : subscription?.plan_key === "platform_monthly_v1" ? " / month" : " prepaid"}</span>
                </>}
          </div>
          <p className="jd-billing-plan-copy">
            {snapshotState === "loading" ? "Loading your current plan…"
              : snapshotState === "unavailable" ? "We could not load your current plan. Your existing access is unaffected — retry to refresh."
              : statusDescription}
          </p>
          <div className="jd-billing-plan-bottom">
            <div className="jd-billing-renewal">
              <CalendarDays size={15}/>
              <span>
                {!snapshotReady
                  ? "Checking your access period…"
                  : trialActive
                    ? `Trial ends ${dateTime(subscription.trial_ends_at)}`
                    : periodEnd
                      ? `${checkoutDue ? "Last period ended" : "Access until"} ${dateTime(periodEnd)} · no auto-renewal`
                      : "No paid period yet · plans do not renew automatically"}
              </span>
            </div>
            {!snapshotReady ? <span className="jd-billing-muted">
                {snapshotState === "loading" ? "Loading…" : <button className="jd-billing-secondary" onClick={refresh} disabled={loading}>Retry</button>}
              </span> :
              !subscription ? <button className="jd-billing-primary" onClick={startTrial} disabled={Boolean(working)}>
                {working === "trial" ? <LoaderCircle size={15} className="jd-billing-spin"/> : <Sparkles size={15}/>} Start 3-day free trial <ArrowUpRight size={15}/>
              </button> :
              trialActive ? <span className="jd-billing-trial-live"><CheckCircle2 size={15}/> Trial active · {remaining(subscription.trial_ends_at)}</span> :
              <div className="jd-billing-plan-actions">
                <button className="jd-billing-primary" onClick={checkout} disabled={!checkoutEnabled || Boolean(working)} title={!checkoutEnabled ? "Checkout is not enabled yet" : `Pay ${naira(selectedPlan.amountMinor)} for ${selectedPlan.label}`}>
                  {working === "checkout" ? <LoaderCircle size={15} className="jd-billing-spin"/> : <CreditCard size={15}/>} {checkoutDue ? `Buy ${selectedPlan.label} plan` : `Extend by ${selectedPlan.label}`} · {naira(selectedPlan.amountMinor)} <ArrowUpRight size={15}/>
                </button>
                {subscription?.provider_subscription_code && !subscription?.cancel_at_period_end && ["active","past_due"].includes(status) && <>
                  <button className="jd-billing-secondary" onClick={managePaymentMethod} disabled={Boolean(working)}>{working === "manage" ? <LoaderCircle size={14} className="jd-billing-spin"/> : <CreditCard size={14}/>} Update payment method</button>
                  <button className="jd-billing-text-button" onClick={()=>setConfirmCancel(true)} disabled={Boolean(working)}>Cancel renewal</button>
                </>}
              </div>}
          </div>
          {checkoutGateKnown && <div className="jd-billing-gate-note">Secure checkout is currently being prepared. No payment can be taken until provider configuration and release checks are complete.</div>}
          {periodEnd && !trialActive && <div className="jd-billing-gate-note">Prepaid plan: access ends {dateTime(periodEnd)} unless you purchase another plan. No card is charged automatically.</div>}
        </div>

        <div className="jd-billing-usage-card">
          <div className="jd-billing-usage-icon"><Sparkles size={18}/></div>
          <div className="jd-billing-kicker">AI EMPLOYEE USAGE</div>
          <div className="jd-billing-usage-price">US$1 <span>/ active hour</span></div>
          <p>Indicative USD usage metering for each AI employee while actively working. This is separate from Builder, is not currently collected, and will be disclosed before any charging is enabled.</p>
          <div className="jd-billing-usage-rules">
            <div><CheckCircle2 size={14}/> Active work only</div>
            <div><CheckCircle2 size={14}/> Idle and queued time excluded</div>
            <div><ShieldCheck size={14}/> Usage billing not yet enabled</div>
          </div>
          <div className="jd-billing-usage-foot">You will see usage charges here before collection is enabled.</div>
        </div>
      </section>

      <section className="jd-billing-plans" aria-labelledby="jd-builder-plans-title">
        <div className="jd-billing-plans-head">
          <div>
            <div className="jd-billing-kicker">PREPAID BUILDER PLANS</div>
            <h2 id="jd-builder-plans-title">Choose how long you want to work</h2>
            <p>Prices are fixed in Naira. Pay once with Paystack — your plan does not renew automatically.</p>
          </div>
          <span className="jd-billing-record-count">NGN · one-time</span>
        </div>
        <div className="jd-billing-plan-grid" role="radiogroup" aria-label="Builder plans" aria-disabled={!checkoutEnabled}>
          {plans.map(plan => <PlanOption
            key={plan.planKey}
            plan={plan}
            selected={plan.planKey === selectedPlanKey}
            onSelect={setSelectedPlanKey}
            disabled={false}
          />)}
        </div>
        <div className="jd-billing-summary">
          <div>
            <div className="jd-billing-kicker">ORDER SUMMARY</div>
            <div className="jd-billing-summary-row"><span>{planLabel(selectedPlan.planKey, selectedPlan.periodMonths)}</span><strong>{naira(selectedPlan.amountMinor)}</strong></div>
            <div className="jd-billing-summary-row"><span>Billing</span><span>One-time payment in Naira</span></div>
            <div className="jd-billing-summary-row"><span>{projectedPeriod?.extended ? "Paid today" : "Access starts"}</span><span>{projectedPeriod?.extended ? naira(selectedPlan.amountMinor) : dateTime(projectedPeriod?.periodStart)}</span></div>
            <div className="jd-billing-summary-row"><span>{projectedPeriod?.extended ? "Extension begins" : "Access ends"}</span><span>{projectedPeriod?.extended ? `after ${dateTime(projectedPeriod?.periodStart)}` : dateTime(projectedPeriod?.periodEnd)}</span></div>
            <div className="jd-billing-summary-row"><span>Access ends</span><span>{dateTime(projectedPeriod?.periodEnd)}</span></div>
            <p className="jd-billing-summary-note">
              {projectedPeriod?.extended
                ? `You are charged today, but no access is lost and none is wasted: your current plan keeps running until ${dateTime(projectedPeriod?.periodStart)}, and the ${selectedPlan.periodMonths} new month${selectedPlan.periodMonths === 1 ? "" : "s"} begin the moment it ends.`
                : "This is a prepaid, fixed-duration plan. It does not renew automatically and no card is stored for future charges."}
            </p>
          </div>
          <div className="jd-billing-summary-action">
            <div className="jd-billing-summary-total">{naira(selectedPlan.amountMinor)}<span> charged once</span></div>
            <button className="jd-billing-primary" onClick={checkout} disabled={!checkoutEnabled || Boolean(working)}>
              {working === "checkout" ? <LoaderCircle size={15} className="jd-billing-spin"/> : <CreditCard size={15}/>} Continue to Paystack <ArrowUpRight size={15}/>
            </button>
            <span className="jd-billing-summary-secure"><ShieldCheck size={13}/> Verified server-side before access is granted</span>
          </div>
        </div>
      </section>

      <section className="jd-billing-detail-grid">
        <article className="jd-billing-detail-card">
          <div className="jd-billing-detail-icon"><Clock3 size={17}/></div>
          <div>
            <h3>Agent work time</h3>
            {agentic ? (
              <>
                <p>Agent time is metered by actual work seconds; queued and waiting time is excluded. Access: <strong>{agentic.subscription_status || "not verified"}</strong> · autonomy: <strong>{agentic.mode}</strong> · specialist runs: <strong>{agentic.specialist_runs || 0}</strong>. Measured work: <strong>{Math.round((agentic.actual_seconds || 0) / 60)} min</strong> · approved estimates in flight: <strong>{Math.round((agentic.confirmed_estimate_seconds || 0) / 60)} min</strong> · workspace ceiling: <strong>{Math.round((agentic.spend_ceiling_seconds || 0) / 60)} min</strong>.</p>
                <p style={{ fontWeight: 700 }}>Measured usage value (not charged): {money(agentic.amount_minor_actual, agentic.currency || "USD")} <span style={{ fontWeight: 400, fontSize: 11 }}>({money(agentic.agentic_rate_minor_per_hour, agentic.currency || "USD")}/agent-hour)</span></p>
                <p style={{ fontSize: 11 }}>Usage metering is separate from the prepaid Builder plan and is not collected while charging is disabled.</p>
              </>
            ) : <p>Agentic-time metering could not be read in this workspace. Runs still meter in the background; reload later.</p>}
          </div>
        </article>
        <article className="jd-billing-detail-card">
          <div className="jd-billing-detail-icon"><ShieldCheck size={17}/></div>
          <div><h3>Protected payments</h3><p>Every payment is verified directly with Paystack before JD extends your access. A browser redirect is never treated as proof of payment, and the amount is fixed by the server.</p></div>
        </article>
        <article className="jd-billing-detail-card">
          <div className="jd-billing-detail-icon"><CalendarDays size={17}/></div>
          <div><h3>Prepaid, not recurring</h3><p>Builder plans are bought once for a fixed period. Nothing renews automatically; buy another plan at any time to extend from your current expiry date.</p></div>
        </article>
      </section>

      {confirmCancel && <section className="jd-billing-cancel-panel">
        <div>
          <strong>{isPrepaid ? "End your prepaid access early?" : "Cancel recurring renewal?"}</strong>
          <p>{isPrepaid
            ? `Prepaid Builder plans have no automatic renewal, so there is no future charge to cancel. Access is recorded through ${dateTime(periodEnd)} and no refund is issued for unused time.`
            : `This asks Paystack to stop future automatic renewals. It does not refund previous payments. Your current paid period is recorded through ${dateTime(periodEnd)}.`}</p>
        </div>
        <div className="jd-billing-cancel-actions">
          <button className="jd-billing-danger" onClick={cancelSubscription} disabled={Boolean(working)}>{working === "cancel" ? <LoaderCircle size={14} className="jd-billing-spin"/> : null} {isPrepaid ? "Confirm" : "Confirm cancellation"}</button>
          <button className="jd-billing-secondary" onClick={()=>setConfirmCancel(false)} disabled={Boolean(working)}>Keep plan</button>
        </div>
      </section>}
    </> : <section className="jd-billing-invoices">
      <div className="jd-billing-invoices-head">
        <div><div className="jd-billing-kicker">YOUR RECORDS</div><h2>Invoices & payment history</h2><p>Each prepaid Builder purchase produces one paid invoice in the currency it was charged.</p></div>
        <span className="jd-billing-record-count">{invoices.length} records</span>
      </div>
      {loading ? <div className="jd-billing-empty"><LoaderCircle size={20} className="jd-billing-spin"/> Loading billing records…</div> :
        invoices.length === 0 ? <div className="jd-billing-empty"><FileText size={24}/><strong>No invoices yet</strong><span>Invoices will appear here after your first verified payment.</span></div> :
        <div className="jd-billing-table-wrap"><table className="jd-billing-table">
          <thead><tr><th>Invoice</th><th>Date</th><th>Status</th><th>Period</th><th>Total</th><th>Paid</th></tr></thead>
          <tbody>{invoices.map(invoice=><tr key={invoice.id}>
            <td><strong>{invoice.invoice_number}</strong></td>
            <td>{dateTime(invoice.issued_at || invoice.period_start)}</td>
            <td><span className={`jd-billing-invoice-status status-${invoice.status}`}>{invoice.status}</span></td>
            <td>{dateTime(invoice.period_start)} – {dateTime(invoice.period_end)}</td>
            <td>{money(invoice.total_minor, invoice.currency)}</td>
            <td>{money(invoice.paid_minor, invoice.currency)}</td>
          </tr>)}</tbody>
        </table></div>}
      {payments.length > 0 && <div className="jd-billing-table-wrap" style={{ marginTop: 18 }}>
        <table className="jd-billing-table">
          <thead><tr><th>Payment reference</th><th>Plan</th><th>Amount</th><th>Status</th><th>Paid</th></tr></thead>
          <tbody>{payments.map(payment=><tr key={payment.id}>
            <td><strong>{payment.provider_reference}</strong></td>
            <td>{payment.plan_key ? planLabel(payment.plan_key, payment.period_months) : "Legacy monthly"}</td>
            <td>{money(payment.amount_minor, payment.currency)}</td>
            <td><span className={`jd-billing-invoice-status status-${payment.status}`}>{payment.status}</span></td>
            <td>{dateTime(payment.paid_at)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <div className="jd-billing-record-foot">Builder plans are prepaid and non-recurring. Historical invoices keep the currency they were issued in.</div>
    </section>}

    <footer className="jd-billing-footer">
      <span><ShieldCheck size={14}/> Secure Naira billing powered by Paystack</span>
      {lastUpdated && <span>Last updated {lastUpdated.toLocaleTimeString("en-NG")}</span>}
    </footer>
  </main>;
}

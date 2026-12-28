import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  BUILDER_CURRENCY,
  builderPlanCatalogue,
  rejectClientPricingOverrides,
  requireBuilderPlan,
  BuilderPlanError,
} from "../_shared/jd-builder-plans.mjs";
import {
  BuilderCheckoutError,
  buildCheckoutRequest,
  checkoutEligibility,
  generateReference,
  isSafeReference,
  planForPayment,
  resolvePendingCheckout,
  verifyTransaction,
} from "../_shared/jd-builder-checkout.mjs";
import {
  CREDIT_CURRENCY,
  SPECIALIST_REPORT_PRICE_MINOR,
  buildCreditCheckoutRequest,
  creditPackCatalogue,
  creditPackForPayment,
  isCreditPayment,
  requireCreditPack,
  resolvePendingCreditCheckout,
} from "../_shared/jd-specialist-credit.mjs";
import {
  MONTHLY_INCLUDED_WORK_CREDITS,
  buildWorkCreditCheckoutRequest,
  isWorkCreditPayment,
  requireWorkCreditPack,
  resolvePendingWorkCreditCheckout,
  workCreditPackCatalogue,
  workCreditPackForPayment,
} from "../_shared/jd-work-credit-model.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const send = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
/**
 * Finalise a verified payment through the authoritative database function.
 *
 * Both the interactive verification path and the stale-checkout reconciliation
 * path must finalise identically: the amount and currency submitted are the
 * ones Paystack returned (never anything the browser supplied), and the
 * database function re-validates them against the persisted payment record
 * before granting any period.
 */
async function finaliseVerifiedPayment({ db, schoolId, reference, transaction, outcome, actorId, purpose = "plan" }: {
  db: BillingDb;
  schoolId: string;
  reference: string;
  transaction: { amount: number; currency: string };
  outcome: { paidAt?: string | null; customerCode?: string | null };
  actorId: string;
  purpose?: string;
}) {
  // A specialist credit top-up adds to the workspace's balance; it is never a
  // plan (the plan function refuses it). Both re-check the amount themselves.
  const args = {
    p_school_id: schoolId,
    p_reference: reference,
    p_amount_minor: transaction.amount,
    p_currency: transaction.currency,
    p_paid_at: outcome.paidAt ?? null,
    p_customer_code: outcome.customerCode ?? null,
    p_actor_id: actorId,
    p_source_webhook_receipt_id: null,
  };
  const { data, error } = purpose === "work_credit"
    ? await db.rpc("jd_work_credit_finalize_topup", args)
    : purpose === "specialist_credit"
      ? await db.rpc("jd_specialist_credit_finalize_topup", args)
      : await db.rpc("jd_billing_finalize_payment", args);
  if (error) return { finalised: null, error };
  const finalised = data as Record<string, unknown> | null;
  if (!finalised?.verified) return { finalised: null, error: null };
  return { finalised, error: null };
}

const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/**
 * Service-role client shape for this function.
 *
 * The generated database types are not checked into this repository, so the
 * client is created without a schema generic. Naming the concrete type keeps
 * the helper signatures (and therefore every `rpc()` call they contain)
 * resolvable by `deno check`.
 */
type BillingDb = SupabaseClient<any, "public", "public">;

/** Map a pricing or checkout error onto a stable JSON error response. */
const pricingError = (error: unknown) => {
  if (error instanceof BuilderPlanError) {
    return send({ error: error.message, code: `billing_${error.code}` }, error.code === "client_pricing_override" ? 400 : 422);
  }
  if (error instanceof BuilderCheckoutError) {
    return send({ error: error.message, code: `billing_${error.code}`, ...error.extra }, error.status);
  }
  throw error;
};

// Every column, so these reads work before and after the credit columns
// (purpose, credit_pack_key) exist; rows never leave this function whole.
const PAYMENT_COLUMNS = "*";
/** A payment as the Billing page sees it. */
const shownPayment = (row: Record<string, unknown>) => ({
  id: row.id, provider_reference: row.provider_reference, status: row.status, currency: row.currency,
  amount_minor: row.amount_minor, plan_key: row.plan_key, period_months: row.period_months, paid_at: row.paid_at,
  checkout_expires_at: row.checkout_expires_at, created_at: row.created_at,
  purpose: row.purpose === "work_credit" ? "work_credit" : row.purpose === "specialist_credit" ? "specialist_credit" : "plan",
  credit_pack_key: row.purpose === "work_credit" || row.purpose === "specialist_credit" ? row.credit_pack_key ?? null : null,
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return send({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return send({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return send({ error: "Billing service not configured" }, 503);

  const auth = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return send({ error: "Invalid session" }, 401);

  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("id,school_id,role")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError || !profile?.school_id) return send({ error: "Workspace required" }, 403);
  if (!["owner", "admin"].includes(profile.role)) return send({ error: "Workspace owner permission required" }, 403);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return send({ error: "Invalid request" }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return send({ error: "Invalid JSON" }, 400);
  }

  if (body.action === "billing.trial.start") {
    if (!isUuid(body.requestId)) return send({ error: "A UUID requestId is required" }, 400);
    const { data, error } = await db.rpc("jd_billing_start_trial", {
      p_actor_id: authData.user.id,
      p_request_id: body.requestId,
    });
    if (error) {
      const denied = error.code === "42501";
      return send({ error: denied ? "Workspace owner permission required" : "Could not start the trial", code: error.code || "billing_trial_failed" }, denied ? 403 : 409);
    }
    return send({ trial: data });
  }

  if (body.action === "billing.trial.cancel") {
    if (!isUuid(body.requestId)) return send({ error: "A UUID requestId is required" }, 400);
    const { data, error } = await db.rpc("jd_billing_cancel_trial", {
      p_school_id: profile.school_id,
      p_actor_id: authData.user.id,
    });
    if (error) {
      return send({ error: error.message || "Could not cancel the trial", code: error.code || "billing_trial_cancel_failed" }, 409);
    }
    return send({ cancelled: data?.cancelled ?? false, reason: data?.reason });
  }

  if (body.action === "billing.snapshot") {
    const { data: subscription, error: subscriptionError } = await db
      .from("jd_billing_subscriptions")
      .select("plan_key,plan_key_v2,period_months,status,currency,amount_minor,trial_started_at,trial_ends_at,current_period_start,current_period_end,cancel_at_period_end,next_payment_at,last_payment_at,provider_subscription_code,created_at")
      .eq("school_id", profile.school_id)
      .maybeSingle();
    if (subscriptionError) return send({ error: "Could not load billing status" }, 503);

    const { data: invoices, error: invoiceError } = await db
      .from("jd_billing_invoices")
      .select("id,invoice_number,status,currency,subtotal_minor,tax_minor,total_minor,paid_minor,issued_at,due_at,period_start,period_end")
      .eq("school_id", profile.school_id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (invoiceError) return send({ error: "Could not load invoices" }, 503);

    const { data: payments, error: paymentError } = await db
      .from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (paymentError) return send({ error: "Could not load payment history" }, 503);

    // Specialist credit: balance, held and free. Null until the credit
    // migration is in the database (the page then shows it as unavailable).
    const { data: credit, error: creditError } = await db.rpc("jd_specialist_credit_state", { p_school: profile.school_id });
    if (creditError) console.error("Could not load specialist credit", creditError.code);
    const { data: workCredit, error: workCreditError } = await db.rpc("jd_work_credit_state", { p_school: profile.school_id });
    if (workCreditError) console.error("Could not load work credit", workCreditError.code);

    const expiredTrial = Boolean(subscription && subscription.status === "trialing" &&
      subscription.trial_ends_at && Date.parse(subscription.trial_ends_at) <= Date.now());
    const paidPeriodEnded = Boolean(subscription && subscription.status === "active" &&
      subscription.current_period_end && Date.parse(subscription.current_period_end) <= Date.now());
    const cancelledPeriodEnded = Boolean(subscription && ["active", "past_due"].includes(subscription.status) && subscription.cancel_at_period_end &&
      subscription.current_period_end && Date.parse(subscription.current_period_end) <= Date.now());
    const effectiveStatus = expiredTrial || paidPeriodEnded
      ? "checkout_required"
      : cancelledPeriodEnded ? "cancelled" : subscription?.status;

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    const appUrl = Deno.env.get("JD_APP_URL");
    return send({
      subscription: subscription ? {
        ...subscription,
        plan_key: subscription.plan_key_v2 || subscription.plan_key,
        effective_status: effectiveStatus,
        // Builder plans are prepaid and never auto-renew.
        auto_renews: false,
        renews_at: subscription.current_period_end || null,
      } : null,
      invoices: invoices || [],
      payments: (payments || []).map(shownPayment),
      builder_plans: builderPlanCatalogue(),
      // Specialist credit top-ups: the packs, and that this server sells them.
      credit_packs: creditPackCatalogue(),
      credit_currency: CREDIT_CURRENCY,
      specialist_report_price_minor: SPECIALIST_REPORT_PRICE_MINOR,
      credit_checkout_available: !creditError && Boolean(credit),
      credit: creditError ? null : credit ?? null,
      work_credit_packs: workCreditPackCatalogue(),
      work_credits_per_month: MONTHLY_INCLUDED_WORK_CREDITS,
      work_credit_checkout_available: !workCreditError && Boolean(workCredit),
      work_credit: workCreditError ? null : workCredit ?? null,
      currency: BUILDER_CURRENCY,
      billing_live: Boolean(secret),
      checkout_enabled: Deno.env.get("JD_BILLING_CHECKOUT_ENABLED") === "true" && Boolean(secret && appUrl && appUrl.startsWith("https://")),
      note: "Builder plans are prepaid, fixed-duration NGN purchases. They do not renew automatically; purchase another plan to extend.",
    });
  }

  if (body.action === "billing.subscription.manage_link") {
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return send({ error: "Paystack subscription management is not configured", code: "billing_provider_not_configured" }, 503);
    const { data: subscription, error: subscriptionError } = await db
      .from("jd_billing_subscriptions")
      .select("provider_subscription_code")
      .eq("school_id", profile.school_id)
      .maybeSingle();
    if (subscriptionError) return send({ error: "Could not load subscription state" }, 503);
    if (!subscription?.provider_subscription_code) return send({ error: "No Paystack subscription is linked to this workspace", code: "billing_subscription_not_linked" }, 409);
    const response = await fetch(`https://api.paystack.co/subscription/${encodeURIComponent(subscription.provider_subscription_code)}/manage/link`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const result = await response.json().catch(() => null);
    const link = result?.data?.link;
    let parsed: URL | null = null;
    try { parsed = typeof link === "string" ? new URL(link) : null; } catch { /* rejected below */ }
    if (!response.ok || result?.status !== true || !parsed || parsed.protocol !== "https:" ||
        !(parsed.hostname === "paystack.com" || parsed.hostname.endsWith(".paystack.com")) ||
        !parsed.pathname.startsWith("/manage/subscriptions/")) {
      console.error("Paystack subscription management link unavailable", { status: response.status });
      return send({ error: "Paystack could not create a safe payment-method management link", code: "billing_manage_link_unavailable" }, 502);
    }
    return send({ url: parsed.toString() });
  }

  if (body.action === "billing.subscription.cancel") {
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return send({ error: "Paystack subscription management is not configured", code: "billing_provider_not_configured" }, 503);
    const { data: subscription, error: subscriptionError } = await db
      .from("jd_billing_subscriptions")
      .select("status,provider_subscription_code,provider_customer_code,current_period_end,cancel_at_period_end,plan_key_v2,plan_key")
      .eq("school_id", profile.school_id)
      .maybeSingle();
    if (subscriptionError) return send({ error: "Could not load subscription state" }, 503);

    // Prepaid Builder plans are non-recurring: there is nothing at Paystack to
    // cancel and no automatic charge can occur. Report the paid-through date.
    const isPrepaid = !subscription?.provider_subscription_code;
    if (isPrepaid) {
      if (!subscription) return send({ cancelled: true, prepaid: true, reused: true, auto_renews: false, current_period_end: null });
      return send({
        cancelled: true,
        prepaid: true,
        reused: true,
        auto_renews: false,
        current_period_end: subscription.current_period_end,
        message: "Your Builder plan is prepaid and does not renew automatically, so no cancellation charge exists. Access runs to the recorded expiry date.",
      });
    }

    if (subscription.status === "cancelled" || subscription.cancel_at_period_end) return send({ cancelled: true, reused: true, cancel_at_period_end: Boolean(subscription.cancel_at_period_end), current_period_end: subscription.current_period_end });
    if (!["active", "past_due"].includes(subscription.status)) {
      return send({ error: "This subscription cannot be cancelled in its current state", code: "billing_cancellation_not_available" }, 409);
    }

    const providerResponse = await fetch(`https://api.paystack.co/subscription/${encodeURIComponent(subscription.provider_subscription_code)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const providerResult = await providerResponse.json().catch(() => null);
    const providerSubscription = providerResult?.data;
    if (!providerResponse.ok || providerResult?.status !== true ||
        providerSubscription?.subscription_code !== subscription.provider_subscription_code ||
        !["active", "non-renewing", "inactive"].includes(providerSubscription?.status) ||
        (providerSubscription?.status === "active" && typeof providerSubscription?.email_token !== "string")) {
      console.error("Paystack subscription could not be verified for cancellation", {
        status: providerResponse.status,
        provider_status: providerSubscription?.status,
      });
      return send({ error: "Paystack could not confirm the linked subscription. No local cancellation was recorded.", code: "billing_provider_subscription_unverified" }, 409);
    }
    const providerCustomerCode = providerSubscription.customer?.customer_code;
    if (subscription.provider_customer_code && providerCustomerCode !== subscription.provider_customer_code) {
      return send({ error: "The provider subscription customer does not match this workspace", code: "billing_subscription_customer_mismatch" }, 403);
    }

    if (providerSubscription.status === "active") {
      const disableResponse = await fetch("https://api.paystack.co/subscription/disable", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ code: subscription.provider_subscription_code, token: providerSubscription.email_token }),
      });
      const disableResult = await disableResponse.json().catch(() => null);
      if (!disableResponse.ok || disableResult?.status !== true) {
        console.error("Paystack subscription disable failed", { status: disableResponse.status, message: disableResult?.message });
        return send({ error: "Paystack could not disable future renewals. Your local subscription state was not changed.", code: "billing_provider_cancellation_failed" }, 502);
      }
    }

    const { data: cancellation, error: cancellationError } = await db.rpc("jd_billing_mark_subscription_cancelled", {
      p_school_id: profile.school_id,
      p_actor_id: authData.user.id,
      p_subscription_code: subscription.provider_subscription_code,
    });
    if (cancellationError || !cancellation?.cancelled) {
      return send({ error: "Paystack has stopped future renewals, but JD is still reconciling the local subscription state.", code: "billing_cancellation_reconciliation_pending" }, 503);
    }
    return send({ cancelled: true, reused: Boolean(cancellation.reused), current_period_end: cancellation.current_period_end });
  }

  if (body.action === "billing.checkout.create") {
    if (!isUuid(body.requestId)) return send({ error: "A UUID requestId is required" }, 400);

    // The plan identifier is the only pricing input accepted from the browser.
    let plan;
    try {
      rejectClientPricingOverrides(body);
      plan = requireBuilderPlan(body.planKey);
    } catch (error) {
      return pricingError(error);
    }

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    const appUrl = Deno.env.get("JD_APP_URL");
    if (Deno.env.get("JD_BILLING_CHECKOUT_ENABLED") !== "true" || !secret || !appUrl || !appUrl.startsWith("https://")) {
      return send({ error: "Paystack checkout is not enabled or configured", code: "billing_provider_not_configured" }, 503);
    }

    const { data: subscription, error: stateError } = await db
      .from("jd_billing_subscriptions")
      .select("status,trial_ends_at,currency,amount_minor")
      .eq("school_id", profile.school_id)
      .maybeSingle();
    if (stateError) return send({ error: "Could not verify subscription state" }, 503);

    const eligibility = checkoutEligibility({ subscription });
    if (!eligibility.allowed) {
      return send({ error: eligibility.message, code: eligibility.code, ...eligibility.extra }, eligibility.status);
    }

    // Idempotent retries: the same requestId returns the same reference, never a
    // second charge.
    const { data: existing, error: existingError } = await db
      .from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id)
      .eq("request_id", body.requestId)
      .maybeSingle();
    if (existingError) return send({ error: "Could not load checkout request" }, 503);
    if (existing && isCreditPayment(existing)) {
      return send({ error: "This checkout request was created for a credit top-up", code: "billing_request_plan_mismatch" }, 409);
    }
    if (existing?.status === "pending" && existing.plan_key && existing.plan_key !== plan.planKey) {
      return send({ error: "This checkout request was created for a different plan", code: "billing_request_plan_mismatch" }, 409);
    }
    if (existing?.checkout_url && existing.status === "pending") {
      return send({ checkout_url: existing.checkout_url, reference: existing.provider_reference, reused: true, plan_key: existing.plan_key, amount_minor: Number(existing.amount_minor), currency: existing.currency });
    }
    if (existing?.status === "pending") {
      return send({ error: "Checkout is still being initialised. Refresh billing before retrying.", code: "billing_checkout_in_progress" }, 409);
    }
    if (existing?.status === "succeeded") {
      return send({ verified: true, status: "succeeded", reference: existing.provider_reference, reused: true });
    }
    if (existing) return send({ error: "This checkout request has already been used. Start a new request.", code: "billing_request_reused" }, 409);

    // One outstanding payable checkout per workspace.
    const { data: pendingCheckout, error: pendingCheckoutError } = await db.from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (pendingCheckoutError) return send({ error: "Could not inspect an existing checkout", code: "billing_checkout_lookup_failed" }, 503);

    const pending = resolvePendingCheckout({ pending: pendingCheckout, plan });
    if (pending.action === "reuse") {
      return send({ checkout_url: pending.checkoutUrl, reference: pending.reference, reused: true, plan_key: plan.planKey, amount_minor: plan.amountMinor, currency: plan.currency });
    }
    if (pending.action === "conflict") {
      return send({ error: "Another checkout is still being initialised or remains payable. Refresh billing before retrying.", code: pending.code }, 409);
    }
    if (pending.action === "reconcile") {
      const reconciled = await reconcilePendingCheckout({ db, secret, profile, reference: pending.reference, requestId: body.requestId, actorId: authData.user.id });
      if (reconciled.handled && reconciled.response) return reconciled.response;
    }

    const reference = generateReference();
    const callback = new URL("/", appUrl);
    callback.searchParams.set("billing", "paystack");
    callback.searchParams.set("plan", plan.planKey);

    let payload;
    try {
      payload = buildCheckoutRequest({
        plan,
        email: authData.user.email || "",
        reference,
        requestId: body.requestId,
        callbackUrl: callback.toString(),
        workspaceId: profile.school_id,
      });
    } catch (error) {
      return pricingError(error);
    }

    const { error: insertError } = await db.from("jd_billing_payments").insert({
      school_id: profile.school_id,
      provider: "paystack",
      provider_reference: reference,
      request_id: body.requestId,
      amount_minor: plan.amountMinor,
      currency: plan.currency,
      plan_key: plan.planKey,
      period_months: plan.periodMonths,
      status: "pending",
    });
    if (insertError) {
      if (insertError.code === "23505") return send({ error: "Checkout is already being initialised. Refresh billing and retry shortly.", code: "billing_checkout_in_progress" }, 409);
      console.error("Could not reserve Builder checkout", insertError.code);
      return send({ error: "Could not reserve checkout" }, 503);
    }

    const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const providerResult = await paystackResponse.json().catch(() => null);
    if (!paystackResponse.ok || providerResult?.status !== true ||
        typeof providerResult?.data?.authorization_url !== "string" ||
        providerResult?.data?.reference !== reference) {
      await db.from("jd_billing_payments").update({ status: "failed" })
        .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
      console.error("Paystack checkout initialisation failed", { status: paystackResponse.status, message: providerResult?.message });
      return send({ error: "Paystack could not initialise checkout", code: "billing_provider_checkout_failed" }, 502);
    }

    const { error: saveError } = await db.from("jd_billing_payments").update({
      checkout_url: providerResult.data.authorization_url,
      checkout_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    }).eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
    if (saveError) {
      await db.from("jd_billing_payments").update({ status: "failed" })
        .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
      console.error("Could not persist Paystack checkout URL", saveError.code);
      return send({ error: "Checkout could not be safely saved. No payment link was returned; start a new checkout request.", code: "billing_checkout_persist_failed" }, 503);
    }
    return send({
      checkout_url: providerResult.data.authorization_url,
      reference,
      reused: false,
      plan_key: plan.planKey,
      period_months: plan.periodMonths,
      amount_minor: plan.amountMinor,
      currency: plan.currency,
    });
  }

  // Work-credit top-up: prepaid specialist rounds (work_10 / work_40). The
  // pack key is the only pricing input taken from the browser. Charging of
  // those rounds stays off until the owner switches it on.
  if (body.action === "billing.work_credit.checkout") {
    if (!isUuid(body.requestId)) return send({ error: "A UUID requestId is required" }, 400);
    let pack;
    try {
      rejectClientPricingOverrides(body);
      pack = requireWorkCreditPack(body.packKey);
    } catch (error) {
      return pricingError(error);
    }

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    const appUrl = Deno.env.get("JD_APP_URL");
    if (Deno.env.get("JD_BILLING_CHECKOUT_ENABLED") !== "true" || !secret || !appUrl || !appUrl.startsWith("https://")) {
      return send({ error: "Paystack checkout is not enabled or configured", code: "billing_provider_not_configured" }, 503);
    }

    const { data: existing, error: existingError } = await db
      .from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id)
      .eq("request_id", body.requestId)
      .maybeSingle();
    if (existingError) return send({ error: "Could not load checkout request" }, 503);
    if (existing && (!isWorkCreditPayment(existing) || existing.credit_pack_key !== pack.packKey)) {
      return send({ error: "This checkout request was created for something else", code: "billing_request_plan_mismatch" }, 409);
    }
    if (existing?.checkout_url && existing.status === "pending") {
      return send({ checkout_url: existing.checkout_url, reference: existing.provider_reference, reused: true, purpose: "work_credit", credit_pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: pack.currency, work_credits: pack.credits });
    }
    if (existing?.status === "pending") {
      return send({ error: "Checkout is still being initialised. Refresh billing before retrying.", code: "billing_checkout_in_progress" }, 409);
    }
    if (existing?.status === "succeeded") {
      return send({ verified: true, status: "succeeded", reference: existing.provider_reference, reused: true, purpose: "work_credit" });
    }
    if (existing) return send({ error: "This checkout request has already been used. Start a new request.", code: "billing_request_reused" }, 409);

    const { data: pendingCheckout, error: pendingCheckoutError } = await db.from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (pendingCheckoutError) return send({ error: "Could not inspect an existing checkout", code: "billing_checkout_lookup_failed" }, 503);
    const pending = resolvePendingWorkCreditCheckout({ pending: pendingCheckout, pack });
    if (pending.action === "reuse") {
      return send({ checkout_url: pending.checkoutUrl, reference: pending.reference, reused: true, purpose: "work_credit", credit_pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: pack.currency, work_credits: pack.credits });
    }
    if (pending.action === "conflict") {
      return send({ error: "Another checkout is still open. Finish or close it, then try again in a few minutes.", code: pending.code }, 409);
    }
    if (pending.action === "reconcile") {
      const reconciled = await reconcilePendingCheckout({ db, secret, profile, reference: pending.reference, requestId: body.requestId, actorId: authData.user.id });
      if (reconciled.handled && reconciled.response) return reconciled.response;
    }

    const reference = generateReference();
    const callback = new URL("/", appUrl);
    callback.searchParams.set("billing", "paystack");
    callback.searchParams.set("credit", pack.packKey);
    let payload;
    try {
      payload = buildWorkCreditCheckoutRequest({
        pack,
        email: authData.user.email || "",
        reference,
        requestId: body.requestId,
        callbackUrl: callback.toString(),
        workspaceId: profile.school_id,
      });
    } catch (error) {
      return pricingError(error);
    }

    const { error: insertError } = await db.from("jd_billing_payments").insert({
      school_id: profile.school_id,
      provider: "paystack",
      provider_reference: reference,
      request_id: body.requestId,
      amount_minor: pack.amountMinor,
      currency: pack.currency,
      purpose: "work_credit",
      credit_pack_key: pack.packKey,
      status: "pending",
    });
    if (insertError) {
      if (insertError.code === "23505") return send({ error: "Checkout is already being initialised. Refresh billing and retry shortly.", code: "billing_checkout_in_progress" }, 409);
      if (insertError.code === "42703") return send({ error: "Work-credit top-ups are not switched on in this workspace's database yet.", code: "billing_credit_unavailable" }, 503);
      console.error("Could not reserve work-credit checkout", insertError.code);
      return send({ error: "Could not reserve checkout" }, 503);
    }

    const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const providerResult = await paystackResponse.json().catch(() => null);
    if (!paystackResponse.ok || providerResult?.status !== true ||
        typeof providerResult?.data?.authorization_url !== "string" ||
        providerResult?.data?.reference !== reference) {
      await db.from("jd_billing_payments").update({ status: "failed" })
        .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
      console.error("Paystack work-credit checkout initialisation failed", { status: paystackResponse.status, message: providerResult?.message });
      return send({ error: "Paystack could not initialise checkout", code: "billing_provider_checkout_failed" }, 502);
    }
    const { error: saveError } = await db.from("jd_billing_payments").update({
      checkout_url: providerResult.data.authorization_url,
      checkout_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    }).eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
    if (saveError) {
      await db.from("jd_billing_payments").update({ status: "failed" })
        .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
      console.error("Could not persist Paystack work-credit checkout URL", saveError.code);
      return send({ error: "Checkout could not be safely saved. No payment link was returned; start a new checkout request.", code: "billing_checkout_persist_failed" }, 503);
    }
    return send({
      checkout_url: providerResult.data.authorization_url,
      reference,
      reused: false,
      purpose: "work_credit",
      credit_pack_key: pack.packKey,
      amount_minor: pack.amountMinor,
      currency: pack.currency,
      work_credits: pack.credits,
    });
  }

  // Specialist credit top-up: a one-time Paystack payment for a catalogue
  // pack. The pack key is the only pricing input taken from the browser; the
  // verified payment adds to the balance (jd_specialist_credit_finalize_topup).
  // Top-ups are open during a trial too: they buy specialist work, not plan time.
  if (body.action === "billing.credit.checkout") {
    if (!isUuid(body.requestId)) return send({ error: "A UUID requestId is required" }, 400);
    let pack;
    try {
      rejectClientPricingOverrides(body);
      pack = requireCreditPack(body.packKey);
    } catch (error) {
      return pricingError(error);
    }

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    const appUrl = Deno.env.get("JD_APP_URL");
    if (Deno.env.get("JD_BILLING_CHECKOUT_ENABLED") !== "true" || !secret || !appUrl || !appUrl.startsWith("https://")) {
      return send({ error: "Paystack checkout is not enabled or configured", code: "billing_provider_not_configured" }, 503);
    }

    // Idempotent retries: the same requestId returns the same reference.
    const { data: existing, error: existingError } = await db
      .from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id)
      .eq("request_id", body.requestId)
      .maybeSingle();
    if (existingError) return send({ error: "Could not load checkout request" }, 503);
    if (existing && (!isCreditPayment(existing) || existing.credit_pack_key !== pack.packKey)) {
      return send({ error: "This checkout request was created for something else", code: "billing_request_plan_mismatch" }, 409);
    }
    if (existing?.checkout_url && existing.status === "pending") {
      return send({ checkout_url: existing.checkout_url, reference: existing.provider_reference, reused: true, purpose: "specialist_credit", credit_pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: pack.currency });
    }
    if (existing?.status === "pending") {
      return send({ error: "Checkout is still being initialised. Refresh billing before retrying.", code: "billing_checkout_in_progress" }, 409);
    }
    if (existing?.status === "succeeded") {
      return send({ verified: true, status: "succeeded", reference: existing.provider_reference, reused: true, purpose: "specialist_credit" });
    }
    if (existing) return send({ error: "This checkout request has already been used. Start a new request.", code: "billing_request_reused" }, 409);

    // One outstanding payable checkout per workspace, plans included.
    const { data: pendingCheckout, error: pendingCheckoutError } = await db.from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (pendingCheckoutError) return send({ error: "Could not inspect an existing checkout", code: "billing_checkout_lookup_failed" }, 503);
    const pending = resolvePendingCreditCheckout({ pending: pendingCheckout, pack });
    if (pending.action === "reuse") {
      return send({ checkout_url: pending.checkoutUrl, reference: pending.reference, reused: true, purpose: "specialist_credit", credit_pack_key: pack.packKey, amount_minor: pack.amountMinor, currency: pack.currency });
    }
    if (pending.action === "conflict") {
      return send({ error: "Another checkout is still open. Finish or close it, then try again in a few minutes.", code: pending.code }, 409);
    }
    if (pending.action === "reconcile") {
      const reconciled = await reconcilePendingCheckout({ db, secret, profile, reference: pending.reference, requestId: body.requestId, actorId: authData.user.id });
      if (reconciled.handled && reconciled.response) return reconciled.response;
    }

    const reference = generateReference();
    const callback = new URL("/", appUrl);
    callback.searchParams.set("billing", "paystack");
    callback.searchParams.set("credit", pack.packKey);
    let payload;
    try {
      payload = buildCreditCheckoutRequest({
        pack,
        email: authData.user.email || "",
        reference,
        requestId: body.requestId,
        callbackUrl: callback.toString(),
        workspaceId: profile.school_id,
      });
    } catch (error) {
      return pricingError(error);
    }

    const { error: insertError } = await db.from("jd_billing_payments").insert({
      school_id: profile.school_id,
      provider: "paystack",
      provider_reference: reference,
      request_id: body.requestId,
      amount_minor: pack.amountMinor,
      currency: pack.currency,
      purpose: "specialist_credit",
      credit_pack_key: pack.packKey,
      status: "pending",
    });
    if (insertError) {
      if (insertError.code === "23505") return send({ error: "Checkout is already being initialised. Refresh billing and retry shortly.", code: "billing_checkout_in_progress" }, 409);
      // 42703: the credit columns are not in this database yet.
      if (insertError.code === "42703") return send({ error: "Credit top-ups are not switched on in this workspace's database yet.", code: "billing_credit_unavailable" }, 503);
      console.error("Could not reserve credit checkout", insertError.code);
      return send({ error: "Could not reserve checkout" }, 503);
    }

    const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const providerResult = await paystackResponse.json().catch(() => null);
    if (!paystackResponse.ok || providerResult?.status !== true ||
        typeof providerResult?.data?.authorization_url !== "string" ||
        providerResult?.data?.reference !== reference) {
      await db.from("jd_billing_payments").update({ status: "failed" })
        .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
      console.error("Paystack credit checkout initialisation failed", { status: paystackResponse.status, message: providerResult?.message });
      return send({ error: "Paystack could not initialise checkout", code: "billing_provider_checkout_failed" }, 502);
    }
    const { error: saveError } = await db.from("jd_billing_payments").update({
      checkout_url: providerResult.data.authorization_url,
      checkout_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    }).eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
    if (saveError) {
      await db.from("jd_billing_payments").update({ status: "failed" })
        .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
      console.error("Could not persist Paystack credit checkout URL", saveError.code);
      return send({ error: "Checkout could not be safely saved. No payment link was returned; start a new checkout request.", code: "billing_checkout_persist_failed" }, 503);
    }
    return send({
      checkout_url: providerResult.data.authorization_url,
      reference,
      reused: false,
      purpose: "specialist_credit",
      credit_pack_key: pack.packKey,
      amount_minor: pack.amountMinor,
      currency: pack.currency,
    });
  }

  if (body.action === "billing.checkout.verify") {
    const reference = typeof body.reference === "string" ? body.reference : "";
    if (!isSafeReference(reference)) return send({ error: "Invalid payment reference" }, 400);
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return send({ error: "Paystack billing is not configured", code: "billing_provider_not_configured" }, 503);

    const { data: payment, error: paymentError } = await db
      .from("jd_billing_payments")
      .select(PAYMENT_COLUMNS)
      .eq("school_id", profile.school_id)
      .eq("provider_reference", reference)
      .maybeSingle();
    if (paymentError) return send({ error: "Could not load the payment record" }, 503);
    if (!payment) return send({ error: "Payment reference was not found for this workspace" }, 404);
    const topUp = isCreditPayment(payment);
    const workTopUp = isWorkCreditPayment(payment);
    if (payment.status === "succeeded") {
      return send(workTopUp
        ? { verified: true, status: "succeeded", reference, reused: true, purpose: "work_credit", amount_minor: Number(payment.amount_minor), currency: payment.currency }
        : topUp
          ? { verified: true, status: "succeeded", reference, reused: true, purpose: "specialist_credit", amount_minor: Number(payment.amount_minor), currency: payment.currency }
          : { verified: true, status: "succeeded", reference, reused: true, plan_key: payment.plan_key });
    }

    // A top-up must match its pack, a plan payment its approved price version.
    let plan = null;
    try {
      if (workTopUp) workCreditPackForPayment(payment);
      else if (topUp) creditPackForPayment(payment);
      else plan = planForPayment(payment);
    } catch (error) { return pricingError(error); }

    const verifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const verifyResult = await verifyResponse.json().catch(() => null);
    if (!verifyResponse.ok || verifyResult?.status !== true) {
      return send({ verified: false, status: "unverified", error: "Payment details could not be verified" }, 409);
    }

    let outcome;
    try {
      outcome = verifyTransaction({ transaction: verifyResult.data, payment, plan, reference });
    } catch (error) {
      if (error instanceof BuilderCheckoutError) {
        console.error("Paystack verification rejected", error.code);
        return send({ verified: false, status: "unverified", error: error.message, code: `billing_${error.code}` }, error.status);
      }
      throw error;
    }

    if (!outcome.verified) {
      if (outcome.failed) {
        const { error: failedUpdateError } = await db.from("jd_billing_payments").update({ status: "failed" })
          .eq("school_id", profile.school_id).eq("provider_reference", reference).eq("status", "pending");
        if (failedUpdateError) return send({ error: "Payment is not successful and its state could not be reconciled" }, 503);
      }
      return send({ verified: false, status: outcome.status, error: "Payment has not been verified as successful" }, 409);
    }

    const { finalised, error: finaliseError } = await finaliseVerifiedPayment({
      db,
      schoolId: profile.school_id,
      reference,
      transaction: verifyResult.data,
      outcome,
      actorId: authData.user.id,
      purpose: workTopUp ? "work_credit" : topUp ? "specialist_credit" : "plan",
    });
    if (!finalised) {
      console.error("Verified payment finalisation failed", finaliseError?.code || "invalid_rpc_result");
      return send({ error: workTopUp || topUp
        ? "Payment was verified, but adding the credit is pending reconciliation"
        : "Payment was verified, but subscription finalisation is pending reconciliation", code: "billing_finalisation_pending" }, 503);
    }
    if (workTopUp) return send({ ...finalised, paid_at: outcome.paidAt, purpose: "work_credit" });
    if (topUp) return send({ ...finalised, paid_at: outcome.paidAt, purpose: "specialist_credit" });
    // The RPC is authoritative; the local preview never overrides it.
    return send({ ...finalised, paid_at: outcome.paidAt, plan_key: (finalised.plan_key as string | undefined) ?? payment.plan_key });
  }

  return send({ error: "Unsupported billing action" }, 400);
});

/**
 * Reconcile a single stale pending checkout before allowing a replacement.
 * Never creates a second payable link while one may still be live.
 */
async function reconcilePendingCheckout({ db, secret, profile, reference, requestId, actorId }: {
  db: BillingDb;
  secret: string;
  profile: { school_id: string };
  reference: string;
  requestId: string;
  actorId: string;
}): Promise<{ handled: boolean; response?: Response }> {
  const staleVerifyResponse = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
  const staleVerifyResult = await staleVerifyResponse.json().catch(() => null);
  const staleTransaction = staleVerifyResult?.data;
  if (!staleVerifyResponse.ok || staleVerifyResult?.status !== true || staleTransaction?.reference !== reference) {
    console.error("Stale Paystack checkout could not be reconciled", { status: staleVerifyResponse.status });
    return { handled: true, response: send({ error: "The previous checkout could not be reconciled with Paystack. No new checkout was created.", code: "billing_stale_checkout_unresolved" }, 503) };
  }

  const { data: stalePayment } = await db.from("jd_billing_payments")
    .select(PAYMENT_COLUMNS)
    .eq("school_id", profile.school_id)
    .eq("provider_reference", reference)
    .maybeSingle();
  if (!stalePayment) {
    return { handled: true, response: send({ error: "The previous checkout record is unavailable.", code: "billing_stale_checkout_missing" }, 503) };
  }

  const staleTopUp = isCreditPayment(stalePayment);
  const staleWorkTopUp = isWorkCreditPayment(stalePayment);
  let plan = null;
  try {
    if (staleWorkTopUp) workCreditPackForPayment(stalePayment);
    else if (staleTopUp) creditPackForPayment(stalePayment);
    else plan = planForPayment(stalePayment);
  } catch (error) { return { handled: true, response: pricingError(error) }; }

  if (staleTransaction.status === "success") {
    let outcome;
    try {
      outcome = verifyTransaction({ transaction: staleTransaction, payment: stalePayment, plan, reference });
    } catch (error) {
      if (error instanceof BuilderCheckoutError) {
        return { handled: true, response: send({ error: "The previous Paystack payment does not match this workspace's plan.", code: `billing_${error.code}` }, error.status) };
      }
      throw error;
    }
    if (!outcome.verified) {
      return { handled: true, response: send({ error: "The previous checkout is not payable and was not a success.", code: "billing_stale_checkout_unsuccessful" }, 409) };
    }
    const { finalised } = await finaliseVerifiedPayment({
      db,
      schoolId: profile.school_id,
      reference,
      transaction: staleTransaction,
      outcome,
      actorId,
      purpose: staleWorkTopUp ? "work_credit" : staleTopUp ? "specialist_credit" : "plan",
    });
    if (!finalised) {
      return { handled: true, response: send({ error: "The previous payment succeeded, but JD could not finish recording it. Contact support before retrying.", code: "billing_stale_payment_finalisation_pending" }, 503) };
    }
    return { handled: true, response: send({ ...finalised, reconciled: true, requestId }) };
  }

  if (["failed", "abandoned"].includes(staleTransaction.status)) {
    const { error: staleUpdateError } = await db.from("jd_billing_payments")
      .update({ status: "failed" })
      .eq("school_id", profile.school_id)
      .eq("provider_reference", reference)
      .eq("status", "pending");
    if (staleUpdateError) {
      return { handled: true, response: send({ error: "Paystack confirmed the previous checkout failed, but JD could not reconcile it. No new checkout was created.", code: "billing_stale_checkout_update_failed" }, 503) };
    }
    return { handled: false, response: undefined };
  }

  return { handled: true, response: send({ error: "Paystack still reports the previous checkout as pending. No duplicate checkout was created.", code: "billing_checkout_still_pending" }, 409) };
}

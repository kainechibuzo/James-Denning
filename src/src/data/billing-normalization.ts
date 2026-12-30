export function availableWorkCredits(workCredit: any): number | null {
  if (!workCredit || typeof workCredit !== "object") return null;
  const included = Number(workCredit.included_remaining ?? 0);
  const purchased = Number(workCredit.purchased_available ?? 0);
  return Number.isFinite(included) && Number.isFinite(purchased) ? included + purchased : null;
}

export function normalizeBilling(data: any): any {
  const sub = data.subscription ?? {};
  const workCredit = data.work_credit;
  const payments = Array.isArray(data.payments) ? data.payments : [];
  const status = sub.effective_status ?? sub.status ?? data.status ?? "";
  return {
    ...data,
    trialActive: status === "trialing" || sub.trial_active === true,
    trialStarted: Boolean(sub.trial_started_at || sub.status === "trialing"),
    trial: { endsAt: sub.trial_ends_at ?? sub.trialEndsAt ?? null },
    plan: sub.plan ?? sub.plan_key ?? data.plan ?? "",
    status,
    credits: availableWorkCredits(workCredit) ?? data.credits ?? "—",
    checkoutAvailable: data.checkout_enabled ?? data.checkoutAvailable ?? false,
    workCreditCheckoutAvailable: data.work_credit_checkout_available ?? false,
    policy: data.note ?? "",
    payments: payments.map((payment: any) => ({
      id: payment.id ?? "",
      ref: payment.provider_reference ?? payment.reference ?? payment.ref ?? "",
      item: payment.item ?? paymentItemLabel(payment),
      amount: payment.amount_minor != null
        ? Number(payment.amount_minor) / 100
        : payment.amount != null ? Number(payment.amount) / 100 : 0,
      status: payment.status ?? "",
      createdAt: payment.createdAt ?? payment.created_at ?? "",
      expiresAt: payment.checkout_expires_at ?? payment.expiresAt ?? null,
    })),
  };
}

/** A plain label for a payment row's plan or credit pack. */
function paymentItemLabel(payment: any): string {
  const plan = String(payment.plan_key ?? "");
  const planMatch = plan.match(/^builder_(\d+)m$/);
  if (planMatch) return `Builder plan · ${planMatch[1]} month${planMatch[1] === "1" ? "" : "s"}`;
  if (plan) return `Builder plan · ${plan.replace(/[._]+/g, " ")}`;
  const pack = String(payment.credit_pack_key ?? "");
  const work = pack.match(/^work_(\d+)$/);
  if (payment.purpose === "work_credit" && work) return `${work[1]} work credit rounds`;
  const credit = pack.match(/^credit_(\d+)$/);
  if (credit) return `${credit[1]} specialist credits`;
  if (payment.purpose === "work_credit") return "Work credit top-up";
  if (payment.purpose === "specialist_credit") return "Specialist credit top-up";
  return "Purchase";
}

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
      item: payment.item ?? payment.plan_key ?? payment.credit_pack_key ?? payment.purpose ?? "",
      amount: payment.amount_minor != null
        ? Number(payment.amount_minor) / 100
        : payment.amount != null ? Number(payment.amount) / 100 : 0,
      status: payment.status ?? "",
      createdAt: payment.createdAt ?? payment.created_at ?? "",
    })),
  };
}

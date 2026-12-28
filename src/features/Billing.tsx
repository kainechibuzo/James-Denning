import { useEffect, useRef, useState } from "react";
import { useAction, useApp, useQuery } from "../data/context";
import { PACKS, PLANS } from "../config/catalogues";
import { Button, Card, Confirm, Load, Notice, Page, Stat, Status, Table, UncertainBanner, naira, when } from "../ui/kit";
import { cn } from "../utils/cn";

export function Billing() {
  const q = useQuery("billing");
  const act = useAction();
  const cloud = useQuery("bizList");
  const usage = useQuery("usage");
  const { go } = useApp();
  const [trial, setTrial] = useState(false);
  const [cancelTrial, setCancelTrial] = useState(false);
  const [payError, setPayError] = useState("");
  const [verify, setVerify] = useState<{ state: "checking" | "done" | "error"; text: string }>();
  const verified = useRef(false);
  const reference = new URLSearchParams(location.search).get("billing") === "paystack" ? new URLSearchParams(location.search).get("reference") : null;
  const reload = q.reload;
  const run = act.run;

  // Paystack return: the server verifies; the URL alone proves nothing.
  useEffect(() => {
    if (!reference || verified.current) return;
    verified.current = true;
    setVerify({ state: "checking", text: "Verifying payment with the server…" });
    void run("verify", { reference, request_id: `verify-${reference}` }).then(async (r) => {
      setVerify(r ? { state: "done", text: `Server reports this payment as: ${r.status ?? "unknown"}.` } : { state: "error", text: "Not verified. Check payment history before paying again." });
      if (r) history.replaceState({}, "", "/");
      await reload();
    });
  }, [reference, run, reload]);

  const buy = async (key: string) => {
    setPayError("");
    const r = await act.run("checkout", { key });
    const url = r?.checkout_url ?? r?.authorization_url;
    if (typeof url === "string" && /^https:\/\/([\w-]+\.)*paystack\.(com|co)\//.test(url)) {
      location.assign(url);
      return;
    }
    if (r && r.verified !== true) setPayError("Paystack did not return a payment link. Wait a moment and try again.");
  };

  return (
    <Page eyebrow="Money" title="Billing" intro="Prepaid, fixed-duration plans in naira. One-time purchase, no auto-renewal. The server sets the price." wide>
      {verify && <Notice tone={verify.state === "error" ? "bad" : "info"}>{verify.text}</Notice>}
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      {act.error && <Notice tone="bad">{act.error}</Notice>}
      {payError && <Notice tone="bad">{payError}</Notice>}
      <Load q={q}>{(d: any) => (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Plan" value={d.trialActive ? "Trial" : d.plan ?? "None"} sub={d.trialActive ? `Ends ${when(d.trial.endsAt)}` : <Status value={d.status === "none" ? "not_connected" : d.status} label={d.status === "none" ? "No active plan" : undefined} />} />
            <Stat label="Work credits" value={d.credits} sub="1 per delivered specialist round" />
            <Stat label="Rounds delivered" value={usage.data?.rounds ?? "—"} sub={`${cloud.data?.items.length ?? "—"} businesses in workspace`} />
          </div>
          {!d.trialStarted && <Notice tone="ok" title="3-day free trial" action={<Button size="sm" variant="dark" onClick={() => setTrial(true)}>Start trial</Button>}>Starts only when you choose. Plans bought during the trial begin when it ends.</Notice>}
          {d.trialActive && (
            <>
              <Notice tone="info">You are on the trial until {when(d.trial.endsAt)}. Work-credit top-ups are available now; a plan you buy now starts when the trial ends.</Notice>
              <Button size="sm" variant="danger" onClick={() => setCancelTrial(true)}>Cancel trial</Button>
            </>
          )}
          {d.checkoutAvailable === false && <Notice tone="warn">Checkout is currently unavailable from the server.</Notice>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((p) => (
              <div key={p.key} className={cn("flex flex-col rounded-2xl border bg-surface p-5", p.months === 12 ? "border-ink shadow-[5px_5px_0_var(--ink)]" : "border-line")}>
                <p className="font-mono text-[11px] uppercase text-muted">Builder · {p.months} month{p.months > 1 && "s"}</p>
                <p className="mt-2 font-display text-4xl">{naira(p.price)}</p>
                <p className="mt-1 flex-1 text-sm text-muted">{p.rounds} specialist rounds</p>
                <Button className="mt-4" variant={p.months === 12 ? "primary" : "secondary"} disabled={d.checkoutAvailable === false || act.busy || act.uncertain} onClick={() => buy(p.key)}>Buy {p.months}-month</Button>
              </div>
            ))}
          </div>
          <Card title="Top up work credits" hint="Pacing limits: 2 per hour, 4 per day. Approvals hold one credit; only delivered reports are charged.">
            <div className="flex flex-wrap gap-2">{PACKS.map((p) => <Button key={p.key} disabled={d.workCreditCheckoutAvailable === false || act.busy} onClick={() => buy(p.key)}>{p.rounds} rounds · {naira(p.price)}</Button>)}</div>
            {d.policy && <p className="mt-3 text-xs text-muted">{d.policy}</p>}
          </Card>
          <h2 className="pt-2 font-display text-2xl">Invoices and payments</h2>
          <Table empty="No payments" head={["Reference", "Item", "Amount", "State", "Date"]} rows={d.payments.map((p: any) => ({ key: p.id, cells: [<span key="r" className="font-mono text-xs">{p.ref}</span>, p.item, naira(p.amount), <span key="s" className="flex flex-col gap-0.5"><Status value={p.status} />{p.status === "pending" && p.expiresAt && <span className="text-xs text-muted">Open until {when(p.expiresAt)}</span>}</span>, when(p.createdAt)] }))} />
          <div className="grid gap-3 md:grid-cols-2">
            <Card title="Employee usage (shadow ledger)" hint="Active-time basis. Not payable, and never part of your platform subscription."><p className="font-display text-4xl">{usage.data?.shadowMinutes ?? "—"} <span className="text-lg text-muted">minutes</span></p></Card>
            <Card title="JD Cloud plans" hint="Quoted and approved per business."><Button onClick={() => go("businesses")}>Open businesses</Button></Card>
          </div>
        </>
      )}</Load>
      {trial && <Confirm title="Start the 3-day trial?" confirmLabel="Start now" busy={act.busy} body="It can be used once." onClose={() => setTrial(false)} onConfirm={async () => { if (await act.run("trial", {}, "Trial started")) void q.reload(); setTrial(false); }} />}
      {cancelTrial && <Confirm title="Cancel the free trial?" confirmLabel="Cancel now" busy={act.busy} body="Your trial ends now. Work credits already granted remain usable, and any plan you buy starts immediately." onClose={() => setCancelTrial(false)} onConfirm={async () => { if (await act.run("trialCancel", {}, "Trial cancelled")) void q.reload(); setCancelTrial(false); }} />}
    </Page>
  );
}

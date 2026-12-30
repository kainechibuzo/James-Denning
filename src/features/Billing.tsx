import { useEffect, useRef, useState } from "react";
import { useAction, useApp, useQuery } from "../data/context";
import { PLANS } from "../config/catalogues";
import { Button, Card, Confirm, Load, Notice, Page, Status, Table, UncertainBanner, naira, when } from "../ui/kit";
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
    <Page eyebrow="Money" title="Billing" intro="Choose a plan that fits your needs. Monthly, no hidden fees." wide>
      {verify && <Notice tone={verify.state === "error" ? "bad" : "info"}>{verify.text}</Notice>}
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      {act.error && <Notice tone="bad">{act.error}</Notice>}
      {payError && <Notice tone="bad">{payError}</Notice>}
      <Load q={q}>{(d: any) => (
        <>
          {!d.trialStarted && <Notice tone="ok" title="3-day free trial" action={<Button size="sm" variant="dark" onClick={() => setTrial(true)}>Start trial</Button>}>Try JD free for 3 days before choosing a plan.</Notice>}
          {d.trialActive && (
            <>
              <Notice tone="info">You are on the trial until {when(d.trial.endsAt)}.</Notice>
              <Button size="sm" variant="danger" onClick={() => setCancelTrial(true)}>Cancel trial</Button>
            </>
          )}
          {d.checkoutAvailable === false && <Notice tone="warn">Checkout is currently unavailable from the server.</Notice>}

          <div className="grid gap-4 md:grid-cols-2 max-w-3xl mx-auto">
            {PLANS.map((p) => (
              <div key={p.key} className={cn("flex flex-col rounded-2xl border-2 p-6", p.recommended ? "border-ink bg-surface" : "border-line bg-sunken")}>
                {p.recommended && <span className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink">Recommended</span>}
                <h3 className="font-display text-2xl">{p.key === "starter" ? "Starter" : "Pro"}</h3>
                <p className="mt-1 text-4xl font-semibold">{naira(p.price)}<span className="text-lg text-muted font-normal">/month</span></p>
                <p className="mt-2 text-sm text-muted">{p.rounds} specialist rounds included</p>
                <ul className="mt-4 space-y-2 text-sm">
                  <li className="flex items-start gap-2">
                    <span className="text-ink">✓</span>
                    <span>Build websites and stores</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-ink">✓</span>
                    <span>Hire specialists (research, finance, design, code)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-ink">✓</span>
                    <span>JD Cloud data storage</span>
                  </li>
                  {p.key === "pro" && (
                    <>
                      <li className="flex items-start gap-2">
                        <span className="text-ink">✓</span>
                        <span>Advanced AI models</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-ink">✓</span>
                        <span>Priority support</span>
                      </li>
                    </>
                  )}
                </ul>
                <Button className="mt-6" variant={p.recommended ? "primary" : "secondary"} disabled={d.checkoutAvailable === false || act.busy || act.uncertain} onClick={() => buy(p.key)}>
                  {p.recommended ? "Get Pro" : "Get Starter"}
                </Button>
              </div>
            ))}
          </div>

          <div className="mt-8 max-w-3xl mx-auto rounded-xl border border-line bg-surface p-6 flex items-center gap-4">
            <span className="text-ink font-display text-3xl">3×</span>
            <p className="text-sm text-muted">Pro gives you 30 specialist rounds — 3 times the usage of Starter (10 rounds) — plus advanced AI models and priority support.</p>
          </div>

          <div className="mt-8 max-w-3xl mx-auto">
            <h2 className="font-display text-xl mb-4">Payment history</h2>
            <Table empty="No payments" head={["Item", "Amount", "State", "Date"]} rows={d.payments.map((p: any) => ({ key: p.id, cells: [p.item, naira(p.amount), <Status value={p.status} />, when(p.createdAt)] }))} />
          </div>

          <div className="mt-8 grid gap-3 md:grid-cols-2 max-w-3xl mx-auto">
            <Card title="JD Cloud plans" hint="Quoted and approved per business."><Button onClick={() => go("businesses")}>Open businesses</Button></Card>
            <Card title="Your usage" hint={`Rounds delivered: ${usage.data?.rounds ?? "—"} · Businesses: ${cloud.data?.items.length ?? "—"}`}><p className="font-display text-4xl">{usage.data?.rounds ?? "—"} <span className="text-lg text-muted">rounds</span></p></Card>
          </div>
        </>
      )}</Load>
      {trial && <Confirm title="Start the 3-day trial?" confirmLabel="Start now" busy={act.busy} body="It can be used once." onClose={() => setTrial(false)} onConfirm={async () => { if (await act.run("trial", {}, "Trial started")) void q.reload(); setTrial(false); }} />}
      {cancelTrial && <Confirm title="Cancel the free trial?" confirmLabel="Cancel now" busy={act.busy} body="Your trial ends now. Work credits already granted remain usable, and any plan you buy starts immediately." onClose={() => setCancelTrial(false)} onConfirm={async () => { if (await act.run("trialCancel", {}, "Trial cancelled")) void q.reload(); setCancelTrial(false); }} />}
    </Page>
  );
}

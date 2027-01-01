import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { OUTREACH_LIMITS, OPT_OUT_LINE, parseRecipients } from "../../supabase/functions/_shared/jd-outreach-kit.mjs";
import { TokenConnectDialog } from "../connectors/TokenConnectDialog.jsx";
import { callConnect, callJd } from "../cloud/cloud-client.mjs";

const RESEND = { id: "resend", name: "Resend" };
const BLOCK_REASON = { unsubscribed: "opted out", bounced: "bounced before", complaint: "complained before", owner: "opted out", invalid: "not a valid address" };

/**
 * Send an outreach email to up to 50 people from the business's own email
 * service (Resend, connected in JD Connect). Three steps: write it, review
 * exactly what goes out (JD holds back anyone who opted out and asks the
 * connection for an approval), then approve and send. Nothing is sent before
 * the person presses "Approve and send".
 */
export function SendEmailDialog({ initial = {}, businessId = null, businesses = [], onClose, onSent }) {
  const dialog = useRef(null);
  const [step, setStep] = useState("write");
  const [status, setStatus] = useState({ checking: true, connected: false, server: "" });
  const [connecting, setConnecting] = useState(false);
  const [business, setBusiness] = useState(businessId || (businesses.length === 1 ? businesses[0].id : ""));
  const [from, setFrom] = useState(initial.from || "");
  const [replyTo, setReplyTo] = useState("");
  const [recipientsText, setRecipientsText] = useState(initial.recipients || "");
  const [subject, setSubject] = useState(initial.subject || "");
  const [body, setBody] = useState(initial.body || "");
  const [saveContacts, setSaveContacts] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState(null);
  const [result, setResult] = useState(null);
  const { valid, invalid } = useMemo(() => parseRecipients(recipientsText), [recipientsText]);
  const tooMany = valid.length > OUTREACH_LIMITS.batch;

  useEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement;
    if (typeof node?.showModal === "function" && !node.open) node.showModal();
    return () => { if (node?.open) node.close(); if (previous?.isConnected) previous.focus?.(); };
  }, []);

  const checkConnection = async () => {
    setStatus((current) => ({ ...current, checking: true }));
    try {
      const data = await callJd({ action: "outreach.email.status" });
      setStatus({ checking: false, connected: data.connected === true, server: data.server || "" });
    } catch (failure) {
      setStatus({ checking: false, connected: false, server: "", error: failure.message });
    }
  };
  useEffect(() => { void checkConnection(); }, []);

  const canReview = status.connected && business && from.trim() && subject.trim().length >= 3 && body.trim().length >= 20 && valid.length > 0 && !tooMany && !busy;

  const review = async (event) => {
    event.preventDefault();
    if (!canReview) return;
    setBusy(true); setError("");
    try {
      const data = await callJd({
        action: "outreach.email.prepare", confirm: true, businessId: business, from: from.trim(), replyTo: replyTo.trim() || undefined,
        subject: subject.trim(), body: body.trim(), recipients: valid, saveContacts,
      });
      setPrepared(data);
      setStep("review");
    } catch (failure) {
      setError(failure.message);
      if (failure.code === "email_connector_missing") setStatus({ checking: false, connected: false, server: "" });
    } finally {
      setBusy(false);
    }
  };

  const decide = async (decision) => {
    if (!prepared) return;
    setBusy(true); setError("");
    try {
      let resolveError = null;
      try {
        await callConnect({ action: "approvals.resolve", approvalId: prepared.approvalId, decision });
      } catch (failure) {
        resolveError = failure;
      }
      let settled = null;
      try {
        settled = await callJd({ action: "outreach.email.settle", batchId: prepared.batchId });
      } catch { /* the batch record catches up next time; the send result below is what matters */ }
      if (decision === "deny") { onClose(); return; }
      if (resolveError && settled?.status !== "sent") {
        setResult({ ok: false, message: resolveError.message });
      } else {
        setResult({ ok: true, count: prepared.recipients, settled });
        onSent?.(settled);
      }
      setStep("done");
    } finally {
      setBusy(false);
    }
  };

  const close = () => { if (!busy) onClose(); };
  const blocked = Array.isArray(prepared?.blocked) ? prepared.blocked : [];
  const expires = prepared?.expiresAt ? new Date(prepared.expiresAt) : null;

  return (
    <dialog ref={dialog} className="jd-outreach-dialog" aria-labelledby="jd-outreach-send-title" onCancel={(event) => { event.preventDefault(); close(); }}>
      <div className="jd-outreach-dialog-head">
        <h2 id="jd-outreach-send-title">{step === "write" ? "Send an email" : step === "review" ? "Check and approve" : "Email sent"}</h2>
        <button type="button" className="jd-outreach-icon" aria-label="Close" onClick={close} disabled={busy}><X size={18} aria-hidden="true" /></button>
      </div>

      {step === "write" && (
        <form className="jd-outreach-form" onSubmit={review}>
          {status.checking ? (
            <p className="jd-outreach-note" role="status">Checking your email connection…</p>
          ) : status.connected ? (
            <p className="jd-outreach-note">Sends from your own email through {status.server || "Resend"}. You approve the exact emails before any go out.</p>
          ) : (
            <div className="jd-outreach-callout" role="status">
              <p><strong>Connect your email service first.</strong> JD sends outreach from your own domain through Resend, never from JD's address, so replies come to you and your sender reputation stays yours.</p>
              <button type="button" className="jd-outreach-button" onClick={() => setConnecting(true)}>Connect Resend</button>
            </div>
          )}

          {!businessId && (
            <label className="jd-outreach-field">Business
              <select value={business} onChange={(event) => setBusiness(event.target.value)} required>
                <option value="">Choose a business</option>
                {businesses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              {!businesses.length && <small>Create a business first: its contacts and opt-outs live in its JD Cloud.</small>}
            </label>
          )}
          <label className="jd-outreach-field">From
            <input value={from} onChange={(event) => setFrom(event.target.value)} placeholder="Ada at NaijaHaul <hello@yourdomain.com>" autoComplete="email" required />
            <small>An address on the domain you verified in Resend.</small>
          </label>
          <label className="jd-outreach-field">Replies go to <span className="jd-outreach-optional">(optional)</span>
            <input value={replyTo} onChange={(event) => setReplyTo(event.target.value)} placeholder="sales@yourdomain.com" autoComplete="email" />
          </label>
          <label className="jd-outreach-field">To
            <textarea rows={4} value={recipientsText} onChange={(event) => setRecipientsText(event.target.value)} placeholder={"Ngozi Eze <ngozi@company.ng>\nbisi@shop.ng"} required />
            <small aria-live="polite">
              {valid.length} {valid.length === 1 ? "person" : "people"}{invalid.length ? `, ${invalid.length} line${invalid.length === 1 ? "" : "s"} not understood` : ""}
              {tooMany ? ` · ${OUTREACH_LIMITS.batch} at most per batch` : ""}. One per line: an address, or a name and address.
            </small>
          </label>
          <label className="jd-outreach-field">Subject
            <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={150} required />
          </label>
          <label className="jd-outreach-field">Message
            <textarea rows={8} value={body} onChange={(event) => setBody(event.target.value)} maxLength={5000} required />
            <small>{"{first_name}"} and {"{company}"} are filled in for each person. JD adds this line if it's missing: {OPT_OUT_LINE}</small>
          </label>
          <label className="jd-outreach-check">
            <input type="checkbox" checked={saveContacts} onChange={(event) => setSaveContacts(event.target.checked)} />
            Add new recipients to this business's contacts once sent
          </label>
          {error && <p className="jd-outreach-error" role="alert">{error}</p>}
          <div className="jd-outreach-actions">
            <button type="button" className="jd-outreach-button is-quiet" onClick={close}>Cancel</button>
            <button type="submit" className="jd-outreach-button is-primary" disabled={!canReview} aria-busy={busy ? "true" : undefined}>
              {busy ? "Preparing…" : "Review before sending"}
            </button>
          </div>
        </form>
      )}

      {step === "review" && prepared && (
        <div className="jd-outreach-form">
          <p className="jd-outreach-note">
            <strong>{prepared.recipients} {prepared.recipients === 1 ? "email" : "emails"}</strong> ready to send through {prepared.server || "your email service"}, one to each person.
            {expires && !Number.isNaN(expires.getTime()) ? ` Approve by ${expires.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, or prepare it again.` : ""}
          </p>
          {blocked.length > 0 && (
            <div className="jd-outreach-callout" role="status">
              <p><strong>{blocked.length} held back:</strong></p>
              <ul>{blocked.slice(0, 10).map((item) => <li key={item.email}>{item.email}: {BLOCK_REASON[item.reason] || item.reason}</li>)}</ul>
            </div>
          )}
          <figure className="jd-outreach-preview" aria-label="The first email, as it will be sent">
            <dl>
              <dt>To</dt><dd>{prepared.preview?.to}</dd>
              <dt>Subject</dt><dd>{prepared.preview?.subject}</dd>
            </dl>
            <pre>{prepared.preview?.text}</pre>
          </figure>
          {error && <p className="jd-outreach-error" role="alert">{error}</p>}
          <div className="jd-outreach-actions">
            <button type="button" className="jd-outreach-button is-quiet" onClick={() => void decide("deny")} disabled={busy}>Don't send</button>
            <button type="button" className="jd-outreach-button is-primary" onClick={() => void decide("approve")} disabled={busy} aria-busy={busy ? "true" : undefined}>
              {busy ? "Sending…" : `Approve and send ${prepared.recipients} ${prepared.recipients === 1 ? "email" : "emails"}`}
            </button>
          </div>
        </div>
      )}

      {step === "done" && result && (
        <div className="jd-outreach-form">
          {result.ok ? (
            <p className="jd-outreach-note" role="status">
              <strong>Sent.</strong> Your email service accepted {result.count} {result.count === 1 ? "email" : "emails"}; replies come to your inbox.
              {result.settled?.contacts_added ? ` ${result.settled.contacts_added} new ${result.settled.contacts_added === 1 ? "contact was" : "contacts were"} added to JD Cloud.` : ""}
              {result.settled?.contacts_updated ? ` ${result.settled.contacts_updated} ${result.settled.contacts_updated === 1 ? "contact was" : "contacts were"} marked as contacted.` : ""}
            </p>
          ) : (
            <p className="jd-outreach-error" role="alert">{result.message} Check your email service's sent list before trying again.</p>
          )}
          <div className="jd-outreach-actions">
            <button type="button" className="jd-outreach-button is-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      )}

      {connecting && (
        <TokenConnectDialog entry={RESEND} onClose={() => setConnecting(false)} onConnected={() => { setConnecting(false); void checkConnection(); }} />
      )}
    </dialog>
  );
}

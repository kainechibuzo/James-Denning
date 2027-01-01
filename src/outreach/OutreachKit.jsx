import React, { useMemo, useState } from "react";
import { Copy, Send, Share2, UserPlus } from "lucide-react";
import { OUTREACH_CHANNEL_LABELS, channelLimit, shareLink } from "../../supabase/functions/_shared/jd-outreach-kit.mjs";
import { prospectContact } from "../cloud/cloud-data.mjs";
import { callJd } from "../cloud/cloud-client.mjs";
import { SendEmailDialog } from "./SendEmailDialog.jsx";
import "../connectors/connectors.css";
import "./outreach.css";

const TABS = [
  { id: "emails", label: "Emails" },
  { id: "posts", label: "Posts" },
  { id: "prospects", label: "Prospects" },
];

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Under an Outreach & Distribution Agent report: its emails (copy, or send
 * from the business's own email after approval), ready-to-post messages with
 * one-tap sharing, and the prospects it found (saved to the business's JD
 * Cloud contacts on request). Nothing is sent or posted by JD on its own.
 */
export function OutreachKit({ agent, businessId = null, businesses = null }) {
  const kit = agent?.outreachKit && typeof agent.outreachKit === "object" ? agent.outreachKit : null;
  const emails = Array.isArray(kit?.emails) ? kit.emails : [];
  const posts = Array.isArray(kit?.posts) ? kit.posts : [];
  const prospects = Array.isArray(kit?.prospects) ? kit.prospects : [];
  const sources = Array.isArray(agent?.sources) ? agent.sources : [];
  const businessList = useMemo(() => (Array.isArray(businesses) ? businesses.filter((item) => item?.id && item?.name) : []), [businesses]);
  const [tab, setTab] = useState(emails.length ? "emails" : posts.length ? "posts" : prospects.length ? "prospects" : "emails");
  const [sending, setSending] = useState(null);
  const [notice, setNotice] = useState("");
  const [chosen, setChosen] = useState(() => new Set(prospects.map((_, index) => index)));
  const [saveBusiness, setSaveBusiness] = useState(businessId || (businessList.length === 1 ? businessList[0].id : ""));
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState(null);

  const withEmail = prospects.filter((prospect) => prospect.email);
  const recipientsFromProspects = withEmail.map((prospect) => `${prospect.name} <${prospect.email}>`).join("\n");
  const copied = async (text, what) => setNotice((await copyText(text)) ? `${what} copied.` : "Couldn't copy here. Select the text and copy it instead.");

  const save = async () => {
    const picked = prospects.filter((_, index) => chosen.has(index));
    if (!picked.length || !saveBusiness) return;
    setSaving(true); setSaveResult(null);
    try {
      const overview = await callJd({ action: "cloud.overview", businessId: saveBusiness });
      const contacts = (overview.tables || []).find((table) => table.system_key === "contacts");
      if (!contacts) throw new Error("This business's contacts couldn't be opened.");
      const saved = await callJd({ action: "cloud.rows.save", businessId: saveBusiness, tableId: contacts.id, source: "import", sourceRef: "outreach-kit", rows: picked.map((prospect) => ({ data: prospectContact(prospect, sources) })) });
      setSaveResult({ ok: true, ...saved });
    } catch (failure) {
      setSaveResult({ ok: false, message: failure.message || "Couldn't save the contacts." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="jd-outreach" aria-label="Outreach kit">
      <div className="jd-outreach-head">
        <h3>Outreach kit</h3>
        <p>Send from your own email after you approve each batch, or share in one tap. JD never sends or posts on its own.</p>
      </div>
      <div className="jd-outreach-tabs" role="tablist" aria-label="Outreach kit parts">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" id={`jd-outreach-tab-${item.id}`} aria-selected={tab === item.id} aria-controls={`jd-outreach-panel-${item.id}`}
            className={"jd-outreach-tab" + (tab === item.id ? " is-active" : "")} onClick={() => setTab(item.id)}>
            {item.label} <span className="jd-outreach-count">{item.id === "emails" ? emails.length : item.id === "posts" ? posts.length : prospects.length}</span>
          </button>
        ))}
      </div>
      {notice && <p className="jd-outreach-note" role="status">{notice}</p>}

      {tab === "emails" && (
        <div role="tabpanel" id="jd-outreach-panel-emails" aria-labelledby="jd-outreach-tab-emails" className="jd-outreach-panel">
          {emails.length === 0 && <p className="jd-outreach-note">JD couldn't lift the emails out of this report. Copy them from the report above, or write one here.</p>}
          {emails.map((email, index) => (
            <article key={index} className="jd-outreach-item">
              <p className="jd-outreach-item-meta">{email.label}{index > 0 && email.wait_days ? ` · ${email.wait_days} ${email.wait_days === 1 ? "day" : "days"} after the last one` : index === 0 ? " · send first" : ""}</p>
              <h4>{email.subject}</h4>
              <p className="jd-outreach-text">{email.body}</p>
              <div className="jd-outreach-item-actions">
                <button type="button" className="jd-outreach-button is-quiet" onClick={() => void copied(`Subject: ${email.subject}\n\n${email.body}`, "Email")}><Copy size={14} aria-hidden="true" /> Copy</button>
                <button type="button" className="jd-outreach-button" onClick={() => setSending({ subject: email.subject, body: email.body, recipients: recipientsFromProspects })}
                  aria-label={`Send ${email.label.toLowerCase()} from your email`}><Send size={14} aria-hidden="true" /> Send…</button>
              </div>
            </article>
          ))}
          {emails.length === 0 && (
            <div className="jd-outreach-item-actions">
              <button type="button" className="jd-outreach-button" onClick={() => setSending({ subject: "", body: "", recipients: recipientsFromProspects })}><Send size={14} aria-hidden="true" /> Write an email</button>
            </div>
          )}
        </div>
      )}

      {tab === "posts" && (
        <div role="tabpanel" id="jd-outreach-panel-posts" aria-labelledby="jd-outreach-tab-posts" className="jd-outreach-panel">
          {posts.length === 0 && <p className="jd-outreach-note">No ready-to-post messages came with this report.</p>}
          {posts.map((post, index) => {
            const label = OUTREACH_CHANNEL_LABELS[post.channel] || post.channel;
            const href = shareLink(post.channel, post.text);
            const limit = channelLimit(post.channel);
            return (
              <article key={index} className="jd-outreach-item">
                <p className="jd-outreach-item-meta">{label}{limit ? ` · ${post.text.length} of ${limit} characters${post.text.length > limit ? " (too long: shorten before posting)" : ""}` : ""}</p>
                <p className="jd-outreach-text">{post.text}</p>
                <div className="jd-outreach-item-actions">
                  {href && (
                    <a className="jd-outreach-button" href={href} target="_blank" rel="noopener noreferrer">
                      <Share2 size={14} aria-hidden="true" /> {post.channel === "sms" ? "Open in messages" : `Share on ${label}`}<span className="jd-outreach-sr"> (opens {label})</span>
                    </a>
                  )}
                  <button type="button" className="jd-outreach-button is-quiet" onClick={() => void copied(post.text, `${label} post`)}><Copy size={14} aria-hidden="true" /> Copy</button>
                </div>
                {!href && <p className="jd-outreach-hint">{post.channel === "instagram" ? "Instagram has no share link: copy the caption, then post it in the app." : "Facebook shares a page, not text: copy this into a post instead."}</p>}
              </article>
            );
          })}
        </div>
      )}

      {tab === "prospects" && (
        <div role="tabpanel" id="jd-outreach-panel-prospects" aria-labelledby="jd-outreach-tab-prospects" className="jd-outreach-panel">
          {prospects.length === 0 ? (
            <p className="jd-outreach-note">No prospects came with this report. Live search finds them when JD's search is switched on.</p>
          ) : (
            <>
              <ul className="jd-outreach-prospects">
                {prospects.map((prospect, index) => {
                  const source = sources.find((item) => item.n === prospect.source);
                  return (
                    <li key={index}>
                      <label className="jd-outreach-check">
                        <input type="checkbox" checked={chosen.has(index)} onChange={(event) => setChosen((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(index); else next.delete(index);
                          return next;
                        })} />
                        <span><strong>{prospect.name}</strong>{prospect.city ? ` · ${prospect.city}` : ""}</span>
                      </label>
                      {prospect.why && <p className="jd-outreach-text">{prospect.why}</p>}
                      <p className="jd-outreach-item-meta">
                        {[prospect.email, prospect.phone].filter(Boolean).join(" · ") || "No public email or phone in the search results"}
                        {prospect.website && <> · <a href={prospect.website} target="_blank" rel="noopener noreferrer">Website</a></>}
                        {source && <> · <a href={source.url} target="_blank" rel="noopener noreferrer">Source {source.n}</a></>}
                      </p>
                    </li>
                  );
                })}
              </ul>
              <p className="jd-outreach-hint">Saved as business contacts found in public sources (legitimate interest). Every email JD sends carries an opt-out, and anyone who opts out is never emailed again.</p>
              {!businessId && (
                <label className="jd-outreach-field">Save to
                  <select value={saveBusiness} onChange={(event) => setSaveBusiness(event.target.value)}>
                    <option value="">Choose a business</option>
                    {businessList.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              )}
              <div className="jd-outreach-item-actions">
                <button type="button" className="jd-outreach-button" onClick={() => void save()} disabled={saving || !chosen.size || !saveBusiness} aria-busy={saving ? "true" : undefined}>
                  <UserPlus size={14} aria-hidden="true" /> {saving ? "Saving…" : `Save ${chosen.size} to contacts`}
                </button>
                {withEmail.length > 0 && (
                  <button type="button" className="jd-outreach-button is-quiet" onClick={() => setSending({ subject: emails[0]?.subject || "", body: emails[0]?.body || "", recipients: recipientsFromProspects })}>
                    <Send size={14} aria-hidden="true" /> Email {withEmail.length} with a public address
                  </button>
                )}
              </div>
              {saveResult && (saveResult.ok ? (
                <p className="jd-outreach-note" role="status">
                  Saved to JD Cloud: {saveResult.inserted} new, {saveResult.updated} updated{saveResult.skipped?.length ? `, ${saveResult.skipped.length} skipped (${saveResult.skipped[0].reason})` : ""}.
                </p>
              ) : <p className="jd-outreach-error" role="alert">{saveResult.message}</p>)}
            </>
          )}
        </div>
      )}

      {sending && (
        <SendEmailDialog initial={sending} businessId={businessId} businesses={businessList} onClose={() => setSending(null)} onSent={() => setNotice("Sent. JD Cloud now shows who you contacted.")} />
      )}
    </section>
  );
}

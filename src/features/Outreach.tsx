import { useState } from "react";
import { Send } from "lucide-react";
import { useQuery } from "../data/context";
import { Button, Card, Field, Load, Page, Stat, Status, Table } from "../ui/kit";

export function Outreach() {
  const q = useQuery("outreach");
  const [step, setStep] = useState<"list" | "compose" | "confirm">("list");
  const [campaign, setCampaign] = useState<any>(null);
  const [recipients, setRecipients] = useState<Array<{ email: string; name: string; company: string }>>([]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  return (
    <Page eyebrow="Outreach" title="Send outreach emails" wide>
      {step === "list" && (
        <>
          <div className="flex flex-wrap gap-2 mb-4">
            <Button variant="primary" icon={Send} onClick={() => setStep("compose")}>
              New campaign
            </Button>
            <Button variant="secondary" onClick={() => q.reload()}>
              Refresh
            </Button>
          </div>
          <Load q={q}>{(d: any) => {
            const batches = (d.batches || []).slice(0, 20);
            return (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <Stat key="total" label="Total campaigns" value={batches.length} />
                  <Stat key="sent" label="Sent" value={batches.filter((b: any) => b.status === "sent").length} />
                  <Stat key="pending" label="Pending" value={batches.filter((b: any) => b.status === "pending").length} />
                  <Stat key="failed" label="Failed" value={batches.filter((b: any) => b.status === "failed").length} />
                </div>
                {batches.length === 0 ? (
                  <div className="rounded-xl border border-line bg-surface p-12 text-center">
                    <div className="text-muted text-sm font-mono mb-2">No campaigns yet</div>
                    <p className="text-sm mb-6">
                      Send outreach emails to leads collected from your website contact forms.
                      Select recipients, write your message, and send.
                    </p>
                    <Button variant="primary" icon={Send} onClick={() => setStep("compose")}>
                      Create your first campaign
                    </Button>
                  </div>
                ) : (
                  <Table empty="No campaigns yet" head={["Campaign", "Business", "Recipients", "Sent", "Failed", "Status", "Created"]} rows={batches.map((b: any) => ({
                    key: b.id,
                    cells: [
                      b.title || b.business_id || b.id,
                      b.business_name || b.business_id || "—",
                      String(b.recipient_count || 0),
                      String(b.sent_count || 0),
                      String(b.failed_count || 0),
                      <Status key="s" value={b.status} />,
                      humanise(b.created_at),
                    ],
                  }))} />
                )}
              </>
            );
          }}</Load>
        </>
      )}
      {step === "compose" && (
        <>
          <Button variant="secondary" size="sm" onClick={() => setStep("list")}>
            ← Back
          </Button>
          <Load q={q}>{(d: any) => {
            const leads = (d.leads || []).slice(0, 50);
            return (
              <div className="space-y-4">
                <div className="rounded-xl border border-line bg-surface p-6">
                  <p className={eyebrow}>Compose outreach email</p>
                  <h2 className="mt-2 font-display text-2xl">Send to website leads</h2>
                  <p className="mt-2 text-sm text-muted">Select leads from your website contact forms to send an outreach email.</p>
                </div>
                <div className="grid gap-4">
                  <div className="col-span-full">
                    <Field label="Subject"><input className="field" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
                    <Field label="Message"><textarea className="field" rows={6} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
                  </div>
                  <div className="col-span-full">
                    <p className="text-sm font-medium mb-2">Leads ({leads.length})</p>
                    <div className="rounded-xl border border-line bg-surface p-4 overflow-y-auto max-h-96">
                      {leads.length === 0 ? (
                        <div className="rounded-lg border border-line bg-sunken p-8 text-center">
                          <p className="text-sm text-muted mb-4">No leads found yet</p>
                          <p className="text-xs text-muted">Leads come from contact form submissions on your website.</p>
                        </div>
                      ) : (
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-line text-xs text-muted">
                              <th className="text-left w-1/4">Name</th>
                              <th className="text-left w-1/3">Email</th>
                              <th className="text-left w-1/4">Company</th>
                              <th className="text-right w-1/8">Select</th>
                            </tr>
                          </thead>
                          <tbody>
                            {leads.map((lead: any) => {
                              const data = lead.data || {};
                              const email = data.email || data.Email || data.email_address;
                              const name = data.name || data.Name || data.customer_name || "there";
                              const company = data.company || data.Company || data.business || "";
                              const isSelected = recipients.some((r) => r.email === email);
                              return (
                                <tr key={lead.id} className="border-b border-line/50 hover:bg-sunken/30">
                                  <td className="font-medium">{name}</td>
                                  <td className="font-mono text-xs">{email}</td>
                                  <td className="text-xs text-muted">{company}</td>
                                  <td className="text-right">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setRecipients([...recipients, { email, name, company }]);
                                        } else {
                                          setRecipients(recipients.filter((r) => r.email !== email));
                                        }
                                      }}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                  <div className="mt-6 flex justify-end gap-2">
                    <Button variant="secondary" onClick={() => setStep("list")}>
                      Cancel
                    </Button>
                    <Button variant="primary" onClick={() => {
                      if (!subject || !message) return;
                      setCampaign({ subject, message, recipients: recipients.map((r) => ({ email: r.email, name: r.name, company: r.company })) });
                      setStep("confirm");
                    }} disabled={!subject || !message || recipients.length === 0}>
                      Preview & send
                    </Button>
                  </div>
                </div>
              </div>
            );
          }}</Load>
        </>
      )}
      {step === "confirm" && campaign && (
        <>
          <Button variant="secondary" size="sm" onClick={() => setStep("compose")}>
            ← Back
          </Button>
          <Page eyebrow="Confirm & send" title={campaign.recipients.length + " lead(s)"} wide>
            <Card>
              <p className="text-sm text-muted">{campaign.subject}</p>
              <div className="mt-2 rounded-lg border border-line bg-sunken p-4 text-sm">
                {campaign.message.split("\n").map((line: string, i: number) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
              <Table head={["Name", "Email", "Company"]} rows={campaign.recipients.map((r: any) => ({
                key: r.email,
                cells: [r.name, r.email, r.company || "—"],
              }))} />
            </Card>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setStep("compose")}>
                Edit
              </Button>
              <Button variant="primary" onClick={sendCampaign} disabled={sending} busy={sending}>
                Send {campaign.recipients.length} email(s)
              </Button>
            </div>
          </Page>
        </>
      )}
    </Page>
  );

  async function sendCampaign() {
    if (!campaign) return;
    setSending(true);
    try {
      // Outreach sending goes through the Outreach kit flow
      // (compose → approve → send via outreach.email.send).
      // This preview shows what would be sent; the actual send
      // is handled by the cloud Outreach component.
      setSending(false);
      setStep("list");
      void q.reload();
      alert("Prepared " + campaign.recipients.length + " recipient(s). Open the Outreach kit to send.");
    } catch (err) {
      setSending(false);
      alert(err instanceof Error ? err.message : "Failed to prepare outreach");
    }
  }
}

function humanise(ts: string | null | undefined): string {
  if (!ts) return "—";
  try {
    const d = new Date(ts);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return diffMins + "m ago";
    const diffHours = Math.floor(diffMs / 3600000);
    if (diffHours < 24) return diffHours + "h ago";
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffDays < 7) return diffDays + "d ago";
    return d.toLocaleDateString();
  } catch {
    return String(ts);
  }
}

const eyebrow = "flex items-center gap-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted";
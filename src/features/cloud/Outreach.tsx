import { useState } from "react";
import { Ban, Copy, ExternalLink, Send, UserPlus } from "lucide-react";
import { useAction, useApp, useQuery } from "../../data/context";
import { Button, Card, Confirm, Load, Notice, UncertainBanner } from "../../ui/kit";

const share: Record<string, (t: string) => string> = {
  WhatsApp: (t) => `https://wa.me/?text=${encodeURIComponent(t)}`,
  X: (t) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(t)}`,
};
const httpUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);

export function Outreach({ businessId }: { businessId: string }) {
  const q = useQuery("outreach", { businessId });
  const cloud = useQuery("cloudGet", { businessId });
  const contactsTable = cloud.data?.tables?.find((t: any) => t.systemKey === "contacts" || t.id === "contacts")?.id ?? "contacts";
  const act = useAction();
  const { toast, go, role } = useApp();
  const [sending, setSending] = useState<any>();
  const [senderFrom, setSenderFrom] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); toast("Copied"); };
  return (
    <Load q={q}>{(d: any) => (
      <div className="space-y-4">
        <Notice tone="info" title="Outreach kit" action={!d.senderConnected && (role === "admin" || role === "owner") && <Button size="sm" onClick={() => go("settings", { tab: "connect" })}>Connect Resend</Button>}>
          Drafts from your Outreach Specialist. {d.senderConnected ? "Sending uses your own Resend connection." : "No sending connection is confirmed — copy drafts or connect Resend."}
        </Notice>
        <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
        <Card title="Emails">
          {d.emails.map((m: any) => {
            const out = d.optOuts.includes(m.to.toLowerCase());
            return (
              <div key={m.id} className="border-b border-line py-3 last:border-0">
                <p className="text-xs text-muted">To {m.to}</p><p className="font-semibold">{m.subject}</p><p className="whitespace-pre-wrap text-sm text-muted">{m.body}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" icon={Copy} onClick={() => copy(`${m.subject}\n\n${m.body}`)}>Copy</Button>
                  {out ? <span className="flex items-center gap-1 text-xs text-bad"><Ban size={13} />Opted out — cannot send</span> : <Button size="sm" variant="dark" icon={Send} disabled={!d.senderConnected} onClick={() => setSending(m)}>Review and send</Button>}
                </div>
              </div>
            );
          })}
        </Card>
        <Card title="Posts">
          {d.posts.map((p: any) => (
            <div key={p.channel} className="flex flex-wrap items-center gap-2 border-b border-line py-3 text-sm last:border-0">
              <span className="w-20 font-mono text-xs">{p.channel}</span><p className="min-w-0 flex-1">{p.text}</p>
              <Button size="sm" icon={Copy} onClick={() => copy(p.text)}>Copy</Button>
              {share[p.channel] && <a className="inline-flex items-center gap-1 text-xs underline" href={share[p.channel](p.text)} target="_blank" rel="noreferrer">Share<ExternalLink size={12} /></a>}
            </div>
          ))}
        </Card>
        <Card title="Prospects" hint="Public sources only. Check lawful basis before contacting anyone."
          actions={<Button size="sm" icon={UserPlus} disabled={!picked.length} busy={act.busy} onClick={async () => {
            const rows = d.prospects.filter((p: any) => picked.includes(p.name)).map((p: any) => ({ name: p.name, source: p.source, notes: p.note, status: "lead", lawful_basis: "legitimate_interest" }));
            if (await act.run("rowsSave", { businessId, tableId: contactsTable, rows }, "Saved to Contacts")) { setSaved([...saved, ...picked]); setPicked([]); }
          }}>Save selected to Contacts</Button>}>
          {d.prospects.map((p: any) => (
            <label key={p.name} className="flex items-center gap-3 py-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" disabled={saved.includes(p.name)} checked={saved.includes(p.name) || picked.includes(p.name)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.name] : picked.filter((x) => x !== p.name))} />
              <span className="min-w-0 flex-1"><span className="font-medium">{p.name}</span><span className="block text-xs text-muted">{p.note}</span></span>
              <a href={httpUrl(p.source)} target="_blank" rel="noreferrer noopener" className="text-xs underline">Source</a>
            </label>
          ))}
        </Card>
        {sending && <Confirm title="Send this email?" confirmLabel="Approve and send" busy={act.busy} onClose={() => setSending(undefined)}
          body={<>
            <p>To every reachable prospect in the latest kit (opt-outs excluded)</p><p>Subject: {sending.subject}</p>
            <input className="field mt-2" type="email" required placeholder="From address (your verified sending domain)" aria-label="From address" value={senderFrom} onChange={(e) => setSenderFrom(e.target.value)} />
            <p className="mt-2 whitespace-pre-wrap rounded-xl bg-sunken p-3">{sending.body}</p>
          </>}
          onConfirm={async () => { await act.run("outreachSend", { businessId, emailId: sending.id, from: senderFrom, confirm: true }, "Send requested"); setSending(undefined); setSenderFrom(""); }} />}
      </div>
    )}</Load>
  );
}

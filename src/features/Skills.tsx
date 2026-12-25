import { useState } from "react";
import { Upload } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { newRequestId } from "../data/client";
import { Button, Card, Confirm, Field, Form, Load, Modal, Notice, Page, Status, Table, Tabs, UncertainBanner, naira } from "../ui/kit";

export function Skills() {
  const q = useQuery("skills");
  const act = useAction();
  const { preview, toast } = useApp();
  const [tab, setTab] = useState("catalogue");
  const [review, setReview] = useState<any>();
  const [note, setNote] = useState("");
  const [lifecycle, setLifecycle] = useState<{ s: any; status: string }>();
  const [uploading, setUploading] = useState(false);
  const run = async (...a: Parameters<typeof act.run>) => { const r = await act.run(...a); if (r) await q.reload(); return r; };

  const upload = async (file: File) => {
    if (!/\.zip$/i.test(file.name)) return toast("Upload a ZIP archive.", "bad");
    if (file.size > 20 * 1024 * 1024) return toast("ZIP must be 20 MiB or smaller.", "bad");
    setUploading(true);
    try {
      const importId = newRequestId();
      const p = await act.run("skillUpload", { importId, filename: file.name, size: file.size });
      if (!p) return;
      if (p.uploadUrl) {
        const res = await fetch(p.uploadUrl, { method: "PUT", body: file, headers: { "content-type": "application/zip" } });
        if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      } else if (!preview) throw new Error("The server did not return an upload URL.");
      await run("skillInspect", { importId: p.importId ?? importId, filename: file.name }, "Sent to quarantine for inspection");
    } catch (e) { toast((e as Error).message, "bad"); } finally { setUploading(false); }
  };

  return (
    <Page eyebrow="Admin" title="Skills catalogue" intro="Skill text is untrusted context. Loading a skill never grants tools, execution, hiring or billing." wide
      actions={<label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink focus-within:outline-2"><Upload size={15} />{uploading ? "Uploading…" : "Upload ZIP"}<input type="file" accept=".zip" className="sr-only" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} /></label>}>
      <Tabs value={tab} onChange={setTab} tabs={[["catalogue", "Catalogue"], ["discover", "Discovery"]]} />
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => tab === "catalogue" ? (
        <Table empty="No skills imported" head={["Skill", "Source", "Version", "State"]} rows={d.items.map((s: any) => ({
          key: s.id, cells: [s.name, s.source, s.version, <Status key="s" value={s.status} />],
          detail: (
            <div className="space-y-2 text-sm">
              <p><strong>Inspection:</strong> {s.notes}</p><p className="break-all font-mono text-xs">{s.hash}</p>
              <div className="flex flex-wrap gap-2">
                {["needs_review", "draft"].includes(s.status) && <Button size="sm" variant="dark" disabled={s.importer === "self"} onClick={() => { setReview(s); setNote(""); }}>{s.importer === "self" ? "Another admin must review" : "Review"}</Button>}
                {s.status === "approved" && <Button size="sm" variant="primary" onClick={() => setLifecycle({ s, status: "published" })}>Publish version</Button>}
                {s.status === "published" && <Button size="sm" onClick={() => setLifecycle({ s, status: "deprecated" })}>Deprecate</Button>}
                {["published", "deprecated"].includes(s.status) && <Button size="sm" variant="danger" onClick={() => setLifecycle({ s, status: "revoked" })}>Revoke</Button>}
              </div>
            </div>
          ),
        }))} />
      ) : (
        <>
          <Card title="Find a capability" hint="Searches the allowlisted source catalogue. Provenance is pinned to repository, commit and package hash.">
            <Form submitLabel="Start discovery" busy={act.busy} fields={[{ name: "goal", label: "Capability needed", required: true }, { name: "role", label: "Bind to role", type: "select", required: true, options: ["outreach_specialist", "research_analyst", "software_engineer", "quality_assurance"] }, { name: "mode", label: "Mode", type: "select", required: true, options: ["assisted", "autonomous"] }, { name: "ceiling", label: "Spend ceiling (₦)", type: "number", required: true, initial: 0 }]}
              onSubmit={(v) => run("discoveryStart", { ...v, ceiling: Number(v.ceiling) }, "Discovery requested")} />
          </Card>
          {d.discovery && (
            <Card title={d.discovery.goal} actions={<Status value={d.discovery.status} />} hint={`Ceiling ${naira(d.discovery.ceiling)} · ${d.discovery.candidate}`}>
              <div className="flex gap-2">
                {d.discovery.status === "awaiting_approval" && <><Button variant="primary" onClick={() => run("discoveryDecide", { approve: true }, "Approved")}>Approve candidate</Button><Button onClick={() => run("discoveryDecide", { approve: false }, "Rejected")}>Reject</Button></>}
                {d.discovery.status === "approved" && <Button variant="dark" onClick={() => run("discoveryProceed", {}, "Proceeding to inspection")}>Acquire and inspect</Button>}
              </div>
            </Card>
          )}
          <Notice>Autonomous publication happens only when workspace policy allows it.</Notice>
        </>
      )}</Load>
      {review && (
        <Modal title={`Review ${review.name}`} onClose={() => setReview(undefined)}>
          <p className="text-sm text-muted">{review.notes}</p>
          <Field label="Review note"><textarea className="field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">{(["rejected", "approved"] as const).map((decision) => <Button key={decision} variant={decision === "approved" ? "primary" : "danger"} busy={act.busy} disabled={!note.trim()} onClick={async () => { if (await run("skillReview", { id: review.id, decision, note }, "Review recorded")) setReview(undefined); }}>{decision === "approved" ? "Approve" : "Reject"}</Button>)}</div>
        </Modal>
      )}
      {lifecycle && <Confirm title={`Set ${lifecycle.s.name} to ${lifecycle.status}?`} danger={lifecycle.status === "revoked"} busy={act.busy} body={lifecycle.status === "published" ? "Publishes an immutable version for this organisation's specialists." : "Specialists will stop picking up this version."} onClose={() => setLifecycle(undefined)} onConfirm={async () => { if (await run("skillLifecycle", { id: lifecycle.s.id, status: lifecycle.status }, "Updated")) setLifecycle(undefined); }} />}
    </Page>
  );
}

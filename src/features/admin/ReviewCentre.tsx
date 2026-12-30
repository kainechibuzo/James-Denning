import { useState } from "react";
import { useAction, useQuery } from "../../data/context";
import { Button, Confirm, Load, Page, Stat, Status, UncertainBanner } from "../../ui/kit";
import { Select } from "../../ui/Select";

export function ReviewCentre() {
  const act = useAction();
  const q = useQuery("approvals");
  const [status, setStatus] = useState("");
  const [risk, setRisk] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<{ payload: any; text: string } | null>(null);

  return (
    <Page eyebrow="Review Centre" title="Pending approvals" wide>
      <div className="flex flex-wrap gap-2">
        <input className="field max-w-56" placeholder="Search title, action, actor" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select className="w-48" aria-label="Status" value={status} onChange={setStatus} options={[{ value: "", label: "All statuses" }, { value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "expired", label: "Expired" }]} />
        <Select className="w-48" aria-label="Risk" value={risk} onChange={setRisk} options={[{ value: "", label: "All risk levels" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "critical", label: "Critical" }]} />
        {picked.length > 0 && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setConfirm({ payload: { ids: picked, decision: "approve" }, text: "Approve " + picked.length + " approval(s)? This will execute the approved changes." })} size="sm">Approve selected</Button>
            <Button variant="danger" onClick={() => setConfirm({ payload: { ids: picked, decision: "reject" }, text: "Reject " + picked.length + " approval(s)?" })} size="sm">Reject selected</Button>
          </div>
        )}
      </div>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); act.clearUncertain(); }} />
      <Load q={q}>{(d: any) => {
        const items = (d.items || []).filter((a: any) => {
          const text = (a.title + " " + a.action_key + " " + (a.created_by_agent ? "agent" : "user")).toLowerCase();
          return (!search || text.includes(search.toLowerCase())) && (!status || a.status === status) && (!risk || a.risk_level === risk);
        });
        return (
          <>
            {items.length === 0 && (
              <div className="rounded-xl border border-line bg-surface p-12 text-center">
                <div className="text-muted text-sm font-mono mb-2">No approvals found</div>
                <p className="text-sm mb-4">
                  The Review Centre shows actions that need your decision before JD executes them.
                  Approve or reject items to keep your workspace moving.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Stat key="total" label="Pending approvals" value={items.filter((a: any) => a.status === "pending").length} />
                  <Stat key="approved" label="Approved today" value={items.filter((a: any) => a.status === "approved").length} />
                  <Stat key="rejected" label="Rejected today" value={items.filter((a: any) => a.status === "rejected").length} />
                </div>
              </div>
            )}
            {items.length > 0 && (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 mb-4">
                  <Stat key="total" label="Total" value={items.length} />
                  <Stat key="pending" label="Pending" value={items.filter((a: any) => a.status === "pending").length} />
                  <Stat key="approved" label="Approved" value={items.filter((a: any) => a.status === "approved").length} />
                  <Stat key="rejected" label="Rejected" value={items.filter((a: any) => a.status === "rejected").length} />
                </div>
                <div className="rounded-xl border border-line bg-surface overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-sunken">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-muted">Title</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-muted">Action</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-muted">Actor</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-muted">Risk</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-muted">Status</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-muted">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((a: any) => (
                        <tr key={a.id} className="border-b border-line/50">
                          <td className="px-4 py-3 text-sm">{a.title}</td>
                          <td className="px-4 py-3 text-xs font-mono text-muted">{a.action_key}</td>
                          <td className="px-4 py-3 text-xs text-muted">{a.created_by_agent ? "JD Agent" : "Workspace user"}</td>
                          <td className="px-4 py-3 text-xs"><span className="text-xs inline-block rounded bg-ink/10 px-2 py-0.5 text-ink">{a.risk_level || "medium"}</span></td>
                          <td className="px-4 py-3 text-xs"><Status key="s" value={a.status} /></td>
                          <td className="px-4 py-3 text-xs text-muted">{humanise(a.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {picked.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => setConfirm({ payload: { ids: picked, decision: "approve" }, text: "Approve " + picked.length + " approval(s)? This will execute the approved changes." })} size="sm">Approve {picked.length}</Button>
                    <Button variant="danger" onClick={() => setConfirm({ payload: { ids: picked, decision: "reject" }, text: "Reject " + picked.length + " approval(s)? This cannot be undone." })} size="sm">Reject {picked.length}</Button>
                  </div>
                )}
              </>
            )}
          </>
        );
      }}</Load>
      {confirm && <Confirm title={confirm.text.split("?")[0] + "?"} danger busy={act.busy} body={confirm.text} onClose={() => setConfirm(null)} onConfirm={async () => {
        const p = confirm && confirm.payload;
        if (!p) return;
        if (p.decision === "approve") {
          const results: any[] = [];
          for (const id of p.ids) {
            const r = await act.run("approvalDecide", { approvalId: id, decision: "approve" }, "Approve " + id.slice(0, 8));
            if (r) results.push({ id: id, result: r });
          }
          if (results.length > 0) { setPicked([]); void q.reload(); }
        } else {
          const results: any[] = [];
          for (const id of p.ids) {
            const r = await act.run("approvalDecide", { approvalId: id, decision: "reject" }, "Reject " + id.slice(0, 8));
            if (r) results.push({ id: id, result: r });
          }
          if (results.length > 0) { setPicked([]); void q.reload(); }
        }
        setConfirm(null);
        }} />}
    </Page>
  );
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

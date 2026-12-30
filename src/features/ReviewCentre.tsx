import { useState } from "react";
import { CheckCircle2, Clock, XCircle, Eye } from "lucide-react";
import { useAction, useQuery } from "../data/context";
import { Button, Card, Empty, Load, Page, Status } from "../ui/kit";
import { cn } from "../utils/cn";

type Approval = {
  id: string;
  run_id: string;
  requested_by: string;
  status: "pending" | "approved" | "rejected" | "expired" | "cancelled";
  reason: string;
  title?: string;
  action_key?: string;
  risk_level?: string;
  proposal_json?: any;
  audience_text?: string;
  execution_status?: string;
  execution_result_json?: any;
  decision_note?: string;
  decided_by?: string;
  decided_at?: string;
  expires_at?: string;
  created_at: string;
};

function formatDate(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return iso; }
}

function timeUntil(iso?: string): string {
  if (!iso) return "—";
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "Expired";
  const hours = Math.floor(diff / 3600000);
  if (hours > 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return `${hours}h ${Math.floor((diff % 3600000) / 60000)}m`;
}

function ActionKeyLabel({ actionKey }: { actionKey?: string }) {
  if (!actionKey) return <span className="text-muted">Unknown action</span>;
  const label = actionKey
    .replace(/_/g, " ")
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return <span>{label}</span>;
}

function ProposalPreview({ proposal }: { proposal?: any }) {
  if (!proposal || typeof proposal !== "object") return null;
  const entries = Object.entries(proposal).filter(([k]) => !k.startsWith("_") && typeof k === "string");
  if (entries.length === 0) return null;
  return (
    <div className="space-y-1 rounded-lg border border-line bg-sunken p-2 text-xs">
      {entries.slice(0, 6).map(([k, v]) => (
        <div key={k} className="flex gap-2">
          <span className="w-32 shrink-0 font-mono text-muted">{k}</span>
          <span className="truncate">{String(v ?? "").slice(0, 120)}</span>
        </div>
      ))}
      {entries.length > 6 && <div className="text-muted">… and {entries.length - 6} more fields</div>}
    </div>
  );
}

function RiskBadge({ level }: { level?: string }) {
  if (!level) return null;
  const l = level.toLowerCase();
  const color = l === "high" ? "bg-bad-soft text-bad" : l === "medium" ? "bg-warn-soft text-warn" : "bg-info-soft text-info";
  return <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider", color)}>{level}</span>;
}

export function ReviewCentre() {
  const q = useQuery("reviewCentre");
  const act = useAction();
  const [filter, setFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [decisionValue, setDecisionValue] = useState<"approve" | "reject">("approve");
  const [decisionNote, setDecisionNote] = useState("");

  const handleDecide = async (id: string, decision: "approve" | "reject") => {
    setDecisionId(id);
    setDecisionValue(decision);
    setDecisionNote("");
  };

  const submitDecision = async () => {
    if (!decisionId) return;
    const r = await act.run("reviewDecide", { approvalId: decisionId, decision: decisionValue, note: decisionNote || undefined }, decisionValue === "approve" ? "Approved" : "Rejected");
    if (r) {
      setDecisionId(null);
      setDecisionNote("");
      await q.reload();
    }
  };

  const filtered = (q.data?.approvals ?? []).filter((a: Approval) => filter === "all" || a.status === filter);
  const pendingCount = (q.data?.approvals ?? []).filter((a: Approval) => a.status === "pending").length;

  return (
    <Page eyebrow="Administration" title="Review Centre" intro={pendingCount > 0 ? `${pendingCount} pending decision${pendingCount > 1 ? "s" : ""} require your attention.` : "No pending decisions right now."} wide>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["all", "pending", "approved", "rejected", "expired"] as const).map((f) => {
          const count = f === "all" ? (q.data?.approvals ?? []).length : (q.data?.approvals ?? []).filter((a: Approval) => a.status === f).length;
          return (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-full px-3 py-1 text-sm font-medium transition",
                filter === f ? "bg-ink text-bg" : "border border-line bg-surface text-muted hover:bg-sunken"
              )}
            >
              {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}{count > 0 && <span className="ml-1 text-xs opacity-70">({count})</span>}
            </button>
          );
        })}
      </div>

      <Load q={q}>
        {(d: any) => {
          const approvals: Approval[] = d.approvals ?? [];
          if (approvals.length === 0) return <Empty icon={CheckCircle2} title={filter === "all" ? "No approval requests yet" : `No ${filter} requests`}><p className="text-muted">Requests appear here when JD needs your approval before performing a consequential action.</p></Empty>;

          return (
            <div className="space-y-3">
              {filtered.map((a: Approval) => {
                const expanded = expandedId === a.id;
                const isPending = a.status === "pending";
                const isDeciding = decisionId === a.id;
                const expiresSoon = isPending && a.expires_at && new Date(a.expires_at).getTime() - Date.now() < 3600000;
                return (
                  <Card key={a.id} className={cn(a.status === "expired" ? "opacity-70" : "", isPending ? "border-accent/40" : "")}>
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate font-medium">{a.title || a.reason || "Approval request"}</h3>
                          <Status value={a.status} />
                          <RiskBadge level={a.risk_level} />
                          {expiresSoon && <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-xs text-warn"><Clock size={11} aria-hidden />Expires soon</span>}
                          {a.execution_status && a.execution_status !== "not_executed" && <Status value={a.execution_status} />}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                          <span>Action: <ActionKeyLabel actionKey={a.action_key} /></span>
                          <span>Created: {formatDate(a.created_at)}</span>
                          {a.expires_at && <span>Expires: {formatDate(a.expires_at)} ({timeUntil(a.expires_at)})</span>}
                          {a.decided_at && <span>Decided: {formatDate(a.decided_at)}</span>}
                        </div>
                        {a.audience_text && <p className="mt-2 text-sm text-muted">{a.audience_text}</p>}
                        {a.decision_note && <p className="mt-2 rounded-lg bg-sunken p-2 text-xs italic text-muted">Decision note: {a.decision_note}</p>}
                      </div>
                      {isPending && (
                        <div className="flex shrink-0 gap-2">
                          {!isDeciding ? (
                            <>
                              <Button size="sm" variant="dark" icon={CheckCircle2} onClick={() => handleDecide(a.id, "approve")}>Approve</Button>
                              <Button size="sm" variant="danger" icon={XCircle} onClick={() => handleDecide(a.id, "reject")}>Reject</Button>
                            </>
                          ) : (
                            <>
                              <input className="field min-w-[200px]" placeholder="Optional note…" value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} />
                              <Button size="sm" variant={decisionValue === "approve" ? "dark" : "danger"} onClick={submitDecision} busy={act.busy}>
                                {decisionValue === "approve" ? <CheckCircle2 size={14} aria-hidden /> : <XCircle size={14} aria-hidden />}
                                Confirm {decisionValue === "approve" ? "approval" : "rejection"}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setDecisionId(null)}>Cancel</Button>
                            </>
                          )}
                        </div>
                      )}
                      <button
                        onClick={() => setExpandedId(expanded ? null : a.id)}
                        className="rounded-full border border-line px-2 py-1 text-xs text-muted hover:bg-sunken"
                        aria-expanded={expanded}
                      >
                        <Eye size={12} className="inline mr-1" aria-hidden />{expanded ? "Hide details" : "Show details"}
                      </button>
                    </div>
                    {expanded && (
                      <div className="mt-3 space-y-3 border-t border-line pt-3">
                        <div>
                          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">Reason</p>
                          <p className="text-sm">{a.reason}</p>
                        </div>
                        {a.proposal_json && (
                          <div>
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">Proposal details</p>
                            <ProposalPreview proposal={a.proposal_json} />
                          </div>
                        )}
                        {a.execution_result_json && typeof a.execution_result_json === "object" && (
                          <div>
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">Execution result</p>
                            <pre className="overflow-x-auto rounded bg-sunken p-2 text-xs">{JSON.stringify(a.execution_result_json, null, 2).slice(0, 1000)}</pre>
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          );
        }}
      </Load>
    </Page>
  );
}

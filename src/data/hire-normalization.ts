const WAITING_REASON: Record<string, string> = {
  credit_low: "Waiting for work credits. Top up in Billing to start the next round.",
  rate_limited: "Waiting for the work-credit pace limit (2 rounds an hour, 4 a day).",
  daily_cap_reached: "Daily report cap reached. The next round starts tomorrow.",
  previous_round_running: "Previous round is still running.",
  capacity_busy: "Waiting for workspace agent time to free up.",
  retry_after_error: "The last attempt failed; retrying soon.",
  standby: "On standby. Add work to continue.",
  credit_approval_required: "New approval needed before this plan can run.",
};

const STATUS_REASON: Record<string, string> = {
  rounds_failing: "Paused after rounds failed in a row.",
  subscription_inactive: "Specialist work needs an active subscription. Renew it in Billing.",
  approver_unavailable: "Paused: the approver is no longer a workspace owner or admin.",
  workspace_ceiling: "Paused: workspace agent-time ceiling reached.",
  dispatch_failed: "Paused after repeated dispatch failures.",
};

export function hireReason(hire: any): string {
  if (!hire || typeof hire !== "object") return "";
  const waiting = WAITING_REASON[String(hire.waiting_reason || "")];
  if (waiting) return waiting;
  const status = STATUS_REASON[String(hire.status_reason || "")];
  if (status) return status;
  return String(hire.reason ?? hire.fail_reason ?? "");
}

// Specialist hires: a customer hires a specialist directly with a brief and
// approves its schedule once, with hard caps (time per round, a daily cap and
// an end date). The database owns every rule (see the jd_specialist_hire_*
// functions); this handler validates the request shape, starts the first
// round at once and translates database outcomes into plain language.
// Called only after bearer-token authentication: identity and tenant come
// from the endpoint, never from the payload.
//
// A continuous hire works through a plan, one part per round, back to back,
// then waits on standby until the owner adds work (agent.hire.add_work). The
// plan is written here from the brief (continuousHirePlan) and stored by the
// database, which offers continuous hires only once it can take them.
import { CONTINUOUS_PART_MAX_CHARS, CONTINUOUS_WORK_MAX, continuousHirePlan, continuousWorkItems } from "./jd-specialist-briefs.mjs";

export const HIRE_CADENCES = Object.freeze(["once", "hourly", "every_6_hours", "daily", "weekly", "continuous"]);
export const HIRE_SPECIALISTS = Object.freeze([
  "business_advisor", "research_analyst", "finance_analyst", "operations_planner",
  "product_designer", "software_engineer", "security_reviewer", "quality_assurance",
  "outreach_specialist",
]);
export const HIRE_BRIEF_MIN = 20;
export const HIRE_BRIEF_MAX = 2000;
export const HIRE_ROUND_MIN_SECONDS = 300;
export const HIRE_ROUND_MAX_SECONDS = 14400;
export const HIRE_WORK_MAX_CHARS = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (value) => typeof value === "string" && UUID.test(value);
const isTimezone = (value) => typeof value === "string" && /^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(value);

/** Plain-language outcome for a database error (code + message from PostgREST). */
export function hireErrorResponse(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  // Out of work credits: a round holds 1 credit. Top-up unblocks the hire.
  if (code === "JD402") {
    return { status: 402, error: "Not enough work credits for this. Each round uses 1 credit from your included monthly allowance, then any extra rounds you have bought. Top up on the Billing page, then try again. Nothing was charged." };
  }
  if (code === "JD429") {
    return { status: 429, error: "Specialist rounds are paced: up to 2 an hour and 4 a day, so a month's work can't run in one go. This one wasn't started. Try again in a bit." };
  }
  if (code === "42501" && /subscription/i.test(message)) {
    return { status: 402, error: "Specialist work needs an active subscription. Renew it in Billing, then try again." };
  }
  if (code === "42501") return { status: 403, error: "Only a workspace owner or admin can approve or change specialist hires." };
  if (code === "22023" && /end date/i.test(message)) return { status: 400, error: "This hire has reached its end date. Hire the specialist again to continue." };
  if (code === "22023" && /work plan is full/i.test(message)) {
    return { status: 400, error: "This hire's plan is full (24 parts). Let it finish, or hire the specialist again for more." };
  }
  if (code === "22023" && /work plan/i.test(message)) return { status: 400, error: "Check the work: up to 10 parts at a time, each 2 to 500 characters." };
  if (code === "22023") {
    return { status: 400, error: "Check the brief (20 to 2,000 characters), the schedule and the end date (at least an hour and at most 90 days away)." };
  }
  if (code === "40001" && /rate changed/i.test(message)) {
    return { status: 409, error: "The specialist rate changed since you reviewed it. Check the new price and approve again." };
  }
  if (code === "40001" && /^(Only an? |This hire has already ended)/.test(message)) return { status: 409, error: `${message.replace(/\.$/, "")}.` };
  if (code === "40001") return { status: 409, error: "This hire changed since you last looked. Reload and review it again." };
  if (code === "54000") {
    return { status: 402, error: "The cap per round is above this workspace's agent-time limit. Choose a lower cap or raise the limit in Settings." };
  }
  if (code === "P0002") return { status: 404, error: "That hire or business isn't available in this workspace." };
  if (code === "42883" || /could not find the function|jd_specialist_hire/i.test(message)) {
    return { status: 503, error: "Specialist hiring needs a database update that hasn't been applied yet. Nothing was changed.", releaseEnabled: false };
  }
  if (code === "receipt") return { status: 502, error: "JD couldn't confirm the result. Reload before trying again." };
  return { status: 503, error: "Specialist hiring is unavailable right now. Nothing was changed." };
}

/** Validate an agent.hire.create payload into RPC arguments, or return an error string. */
export function hireCreateArguments(payload, actorId) {
  if (payload?.confirm !== true || !isUuid(payload.requestId)) return { error: "Explicit approval and a request identifier are required." };
  if (!HIRE_SPECIALISTS.includes(payload.specialist)) return { error: "Choose one of the listed specialists." };
  const brief = typeof payload.brief === "string" ? payload.brief.trim() : "";
  if (brief.length < HIRE_BRIEF_MIN || brief.length > HIRE_BRIEF_MAX) return { error: `Write a brief of ${HIRE_BRIEF_MIN} to ${HIRE_BRIEF_MAX.toLocaleString("en-GB")} characters.` };
  if (!HIRE_CADENCES.includes(payload.cadence)) return { error: "Choose how often the specialist works." };
  const round = payload.roundSeconds;
  if (!Number.isInteger(round) || round < HIRE_ROUND_MIN_SECONDS || round > HIRE_ROUND_MAX_SECONDS) return { error: "Choose a cap for each round." };
  const repeating = payload.cadence !== "once";
  const daily = payload.dailyCapSeconds;
  if (repeating && (!Number.isInteger(daily) || daily < round || daily > 86400)) return { error: "Choose a daily cap of at least one round." };
  const endsAt = typeof payload.endsAt === "string" ? payload.endsAt : null;
  if (repeating && (!endsAt || Number.isNaN(Date.parse(endsAt)))) return { error: "Choose when the specialist stops." };
  if (!isTimezone(payload.timezone)) return { error: "Your device's time zone is required for the daily cap." };
  if (!Number.isInteger(payload.rateMinorPerHour) || payload.rateMinorPerHour < 100) return { error: "Review the specialist's price before approving." };
  if (payload.businessId != null && !isUuid(payload.businessId)) return { error: "Choose a business from the list." };
  const args = {
    p_actor: actorId, p_request: payload.requestId, p_role: payload.specialist, p_brief: brief,
    p_business: payload.businessId || null, p_cadence: payload.cadence, p_round_seconds: round,
    p_daily_cap_seconds: repeating ? daily : null, p_ends_at: repeating ? new Date(endsAt).toISOString() : null,
    p_timezone: payload.timezone, p_rate_minor_per_hour: payload.rateMinorPerHour,
  };
  // Only a continuous hire sends a plan, so every other hire still calls the
  // database the way it did before plans existed.
  if (payload.cadence === "continuous") {
    const plan = continuousHirePlan(brief, payload.specialist);
    if (!plan?.items.length) return { error: "Choose one of the listed specialists." };
    args.p_plan = plan.items;
    args.p_plan_source = plan.source;
  }
  return { args };
}

/** Validate the work an owner adds to a continuous hire into its parts, or return an error string. */
export function hireWorkItems(work) {
  const text = typeof work === "string" ? work.trim() : "";
  if (text.length < 3 || text.length > HIRE_WORK_MAX_CHARS) return { error: `Describe the work in 3 to ${HIRE_WORK_MAX_CHARS.toLocaleString("en-GB")} characters.` };
  const items = continuousWorkItems(text);
  if (!items.length) return { error: `Describe the work in 3 to ${HIRE_WORK_MAX_CHARS.toLocaleString("en-GB")} characters.` };
  if (items.length > CONTINUOUS_WORK_MAX) return { error: `Add up to ${CONTINUOUS_WORK_MAX} parts at a time.` };
  if (items.some((item) => item.length > CONTINUOUS_PART_MAX_CHARS)) {
    return { error: `Keep each part under ${CONTINUOUS_PART_MAX_CHARS} characters, or number the parts (1. ..., 2. ...).` };
  }
  return { items };
}

const FAILED_RUN = new Set(["failed", "cancelled"]);
// The provider's refusal when JD's AI credit has run out, as the worker saves it
// (see isProviderOutOfCredit in jd-execution-worker-helpers.ts).
const OUT_OF_CREDIT_DETAIL = /Model provider returned HTTP 402\b/;

/**
 * Why each hire's latest round failed: its run's error code (for example
 * "provider_out_of_credit" when JD's AI credit ran out), added to last_round so
 * the page can say so instead of only "the last 3 rounds failed". Rounds that
 * failed before that code existed were saved as "provider_request_rejected";
 * their saved provider reply still shows the HTTP 402, so they read the same.
 * Read-only and best effort: if the lookup fails, the hires go out as the
 * database sent them.
 * @param {any} admin
 * @param {string} schoolId
 * @param {any[]} hires
 * @returns {Promise<any[]>}
 */
export async function withRoundErrors(admin, schoolId, hires) {
  const list = Array.isArray(hires) ? hires : [];
  const runIds = [...new Set(list.map((hire) => hire?.last_round)
    .filter((round) => round && FAILED_RUN.has(round.run_status) && isUuid(round.run_id))
    .map((round) => round.run_id))];
  if (!runIds.length || typeof admin?.from !== "function") return list;
  try {
    const { data, error } = await admin.from("jd_automation_runs").select("id,error_code:result_json->>error_code,detail:result_json->>message")
      .eq("school_id", schoolId).in("id", runIds);
    if (error || !Array.isArray(data)) return list;
    const codes = new Map(data.filter((row) => isUuid(row?.id) && typeof row.error_code === "string" && /^[a-z_]{1,64}$/.test(row.error_code))
      .map((row) => [row.id, row.error_code === "provider_request_rejected" && OUT_OF_CREDIT_DETAIL.test(String(row.detail || ""))
        ? "provider_out_of_credit" : row.error_code]));
    return list.map((hire) => {
      const code = codes.get(hire?.last_round?.run_id);
      return code ? { ...hire, last_round: { ...hire.last_round, error_code: code } } : hire;
    });
  } catch {
    return list;
  }
}

/**
 * @param {{ payload: any, admin: any, actorId: string, profile: any, json: (body: any, status?: number) => any,
 *   enabled?: boolean, wakeWorker?: () => void }} options
 */
export async function handleSpecialistHires({ payload, admin, actorId, profile, json, enabled = false, wakeWorker = () => {} }) {
  if (!["owner", "admin", "manager"].includes(profile?.role) || profile?.id !== actorId || !profile?.school_id) {
    return json({ error: "Workspace membership required" }, 403);
  }
  if (!enabled) return json({ error: "Specialist hiring isn't switched on for this workspace yet.", releaseEnabled: false }, 409);
  const action = payload?.action;
  const rpc = async (name, args) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw { db: error };
    if (!data || typeof data !== "object") throw { db: { code: "receipt" } };
    return data;
  };
  // The first round (and a resumed hire that is due) starts now rather than at
  // the next minute's tick. A round that has to wait is not an error: the hire
  // is approved and the tick keeps trying within its caps.
  const dispatchNow = async (hireId) => {
    const { data, error } = await admin.rpc("jd_specialist_hire_dispatch", { p_hire: hireId });
    if (error) return { error: error.message || "Dispatch failed" };
    if (!data) return { error: "Dispatch returned no result" };
    if (data.outcome === "dispatched") {
      try { wakeWorker(); } catch { /* the per-minute tick wakes the worker regardless */ }
    }
    return data;
  };
  const latest = async (hireId, fallback) => {
    try {
      const { data } = await admin.rpc("jd_specialist_hire_receipt", { p_hire: hireId });
      return data && typeof data === "object" ? data : fallback;
    } catch {
      return fallback;
    }
  };
  // One hire as the page shows it, with why its latest round failed.
  const shown = async (hire) => (await withRoundErrors(admin, profile.school_id, [hire]))[0];
  try {
    if (action === "agent.hire.list") {
      const hiring = await rpc("jd_specialist_hire_list", { p_actor: actorId });
      const hires = Array.isArray(hiring.hires) ? await withRoundErrors(admin, profile.school_id, hiring.hires) : hiring.hires;
      // Continuous hires need this server (it writes their plan) and a
      // database that takes them; the page offers them only when both are live.
      return json({ hiring: { ...hiring, hires, continuous_available: hiring.continuous_capable === true } });
    }
    if (action === "agent.hire.create") {
      if (!["owner", "admin"].includes(profile.role)) return json({ error: "Only a workspace owner or admin can approve specialist time." }, 403);
      const checked = hireCreateArguments(payload, actorId);
      if (checked.error) return json({ error: checked.error }, 400);
      const hire = await rpc("jd_specialist_hire_create", checked.args);
      let round = null;
      let dispatchError = null;
      if (hire.status === "active" && hire.rounds_dispatched === 0) {
        const result = await dispatchNow(hire.hire_id);
        if (result?.error) {
          dispatchError = result.error;
        } else {
          round = result;
        }
      }
      return json({ hire: await latest(hire.hire_id, hire), round, dispatchError });
    }
    if (action === "agent.hire.control") {
      // UI bridge: { id, command } where command is pause/resume/stop/add_work.
      // Looks up the request_id from the hire_id so the caller only needs one identifier.
      const command = String(payload.command || "");
      const validCommands = ["pause", "resume", "stop", "add_work"];
      if (!validCommands.includes(command)) return json({ error: "Choose pause, resume, stop or add_work." }, 400);
      const hireId = payload.hireId || payload.id;
      if (!isUuid(hireId)) return json({ error: "A valid hire identifier is required." }, 400);
      let requestId = payload.requestId;
      if (!isUuid(requestId)) {
        const { data: lookupHire } = await admin.from("jd_specialist_hires")
          .select("request_id").eq("id", hireId).eq("school_id", profile.school_id).maybeSingle();
        requestId = lookupHire?.request_id;
      }
      if (!isUuid(requestId)) return json({ error: "Could not find the hire request." }, 404);
      if (command === "add_work") {
        if (!["owner", "admin"].includes(profile.role)) return json({ error: "Only a workspace owner or admin can add work to a hire." }, 403);
        const checked = hireWorkItems(payload.item ? [{ item: payload.item }] : payload.work);
        if (checked.error) return json({ error: checked.error }, 400);
        const hire = await rpc("jd_specialist_hire_add_work", { p_actor: actorId, p_request: requestId, p_hire: hireId, p_items: checked.items });
        const due = hire.status === "active" && hire.next_run_at && Date.parse(hire.next_run_at) <= Date.now();
        const round = due ? await dispatchNow(hire.hire_id) : null;
        return json({ hire: await shown(round ? await latest(hire.hire_id, hire) : hire), round });
      }
      const hire = await rpc("jd_specialist_hire_set_status", { p_actor: actorId, p_request: requestId, p_hire: hireId, p_action: command });
      const due = command === "resume" && hire.status === "active" && hire.next_run_at && Date.parse(hire.next_run_at) <= Date.now();
      const round = due ? await dispatchNow(hire.hire_id) : null;
      return json({ hire: await shown(round ? await latest(hire.hire_id, hire) : hire), round });
    }
    if (["agent.hire.pause", "agent.hire.resume", "agent.hire.stop"].includes(action)) {
      if (payload.confirm !== true || !isUuid(payload.requestId) || !isUuid(payload.hireId)) {
        return json({ error: "Explicit confirmation, a request identifier and the hire are required." }, 400);
      }
      const change = action.slice("agent.hire.".length);
      const hire = await rpc("jd_specialist_hire_set_status", { p_actor: actorId, p_request: payload.requestId, p_hire: payload.hireId, p_action: change });
      const due = change === "resume" && hire.status === "active" && hire.next_run_at && Date.parse(hire.next_run_at) <= Date.now();
      const round = due ? await dispatchNow(hire.hire_id) : null;
      return json({ hire: await shown(round ? await latest(hire.hire_id, hire) : hire), round });
    }
    if (action === "agent.hire.add_work") {
      if (!["owner", "admin"].includes(profile.role)) return json({ error: "Only a workspace owner or admin can add work to a hire." }, 403);
      if (payload.confirm !== true || !isUuid(payload.requestId) || !isUuid(payload.hireId)) {
        return json({ error: "Explicit confirmation, a request identifier and the hire are required." }, 400);
      }
      const checked = hireWorkItems(payload.work);
      if (checked.error) return json({ error: checked.error }, 400);
      const hire = await rpc("jd_specialist_hire_add_work", { p_actor: actorId, p_request: payload.requestId, p_hire: payload.hireId, p_items: checked.items });
      // Back from standby, its next part starts now rather than at the next tick.
      const due = hire.status === "active" && hire.next_run_at && Date.parse(hire.next_run_at) <= Date.now();
      const round = due ? await dispatchNow(hire.hire_id) : null;
      return json({ hire: await shown(round ? await latest(hire.hire_id, hire) : hire), round });
    }
    // Advisory quote for the hire form: estimated rounds, the workspace's
    // agentic rate and (for continuous hires) the generated work plan. The
    // database remains authoritative — agent.hire.create re-validates price
    // and caps at approval time.
    if (action === "agent.hire.quote") {
      const specialist = payload.specialist || payload.role;
      if (!HIRE_SPECIALISTS.includes(specialist)) return json({ error: "Choose one of the listed specialists." }, 400);
      const cadence = payload.cadence === "six_hours" ? "every_6_hours" : payload.cadence;
      if (!HIRE_CADENCES.includes(cadence)) return json({ error: "Choose how often the specialist works." }, 400);
      const roundSeconds = Number.isInteger(payload.roundSeconds) ? payload.roundSeconds : 1800;
      const days = Math.min(90, Math.max(1, Number(payload.days) || 7));
      const cap = Math.min(4, Math.max(1, Number(payload.cap) || 1));
      const dailyCapSeconds = cadence === "once" ? null : cap * roundSeconds;
      const endsAt = cadence === "once" ? null : new Date(Date.now() + days * 86400000).toISOString();
      let rate = 10000;
      try {
        const { data: autonomy } = await admin.rpc("jd_read_workspace_autonomy", { p_actor: actorId });
        const r = Number(autonomy?.agentic_rate_minor_per_hour);
        if (Number.isFinite(r) && r >= 100) rate = r;
      } catch { /* default rate */ }
      const plan = cadence === "continuous" ? continuousHirePlan(typeof payload.brief === "string" ? payload.brief : "", specialist)?.items || [] : [];
      const rounds = cadence === "once" ? 1
        : cadence === "continuous" ? Math.max(plan.length, 1)
        : Math.min(days * cap, days * 4, Math.floor((days * 86400) / Math.max(roundSeconds, 1)));
      const estimatedAmountMinor = Math.round(rounds * (roundSeconds / 3600) * rate);
      let credits = null, sufficient = true;
      try {
        const { data: work } = await admin.rpc("jd_work_credit_state", { p_school: profile.school_id });
        if (work?.charging_enabled === true) {
          // Work-credit charging is on: quote against the live work-credit
          // ledger, not the legacy Naira specialist credit (which stays off).
          const included = Number(work.included_remaining ?? 0);
          const purchased = Number(work.purchased_available ?? 0);
          if (Number.isFinite(included) && Number.isFinite(purchased)) {
            credits = included + purchased;
            sufficient = credits >= rounds;
          } else {
            sufficient = false;
          }
        } else {
          const { data: credit } = await admin.rpc("jd_specialist_credit_state", { p_school: profile.school_id });
          const available = Number(credit?.available ?? credit?.balance ?? credit?.credits ?? NaN);
          if (Number.isFinite(available)) { credits = available; sufficient = available >= rounds; }
        }
      } catch { /* credit state unreadable: the create call still enforces it */ }
      return json({
        rounds, rateMinorPerHour: rate, roundSeconds, dailyCapSeconds, endsAt, plan,
        estimatedAmountMinor, currency: "NGN", credits, sufficient,
      });
    }
    // A delivered round's report, read back from the run's stored step output.
    if (action === "agent.hire.report") {
      const hireId = payload.hireId || payload.id;
      if (!isUuid(hireId)) return json({ error: "hireId is required" }, 400);
      const { data: hire, error: hireErr } = await admin.rpc("jd_specialist_hire_receipt", { p_hire: hireId });
      if (hireErr || !hire || typeof hire !== "object") return json({ error: "Hire not found" }, 404);
      const rounds = Array.isArray(hire.rounds) ? hire.rounds : [];
      const latest = rounds.find((r) => r && r.status === "delivered" && isUuid(r.run_id)) || rounds.find((r) => r && isUuid(r.run_id));
      if (!latest?.run_id) return json({ error: "This hire has no delivered rounds yet." }, 404);
      const { data: step } = await admin.from("jd_automation_steps")
        .select("output_json,completed_at").eq("school_id", profile.school_id).eq("run_id", latest.run_id)
        .order("step_index", { ascending: false }).limit(5);
      for (const s of step || []) {
        try {
          const parsed = JSON.parse(String(s.output_json?.tool_output || ""));
          const report = parsed?.result?.report;
          if (typeof report === "string" && report.trim()) {
            return json({ title: `${hire.specialist || hire.role || "Specialist"} report`, body: report, at: s.completed_at || null });
          }
        } catch { /* try next step */ }
      }
      return json({ error: "The latest round's report could not be read." }, 404);
    }
    return json({ error: "Unsupported hire action" }, 400);
  } catch (failure) {
    const { status, ...body } = hireErrorResponse(failure?.db);
    return json(body, status);
  }
}

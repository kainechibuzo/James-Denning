// Deterministic specialist triage and decision policy baked into JD.
// Shared across the Edge Function runtime (TypeScript/Deno) and the React chat UI.
// Pure module: no Deno APIs, no model calls, no database writes, and no authority grants.
// Approval, pricing, spend caps and execution remain strictly server-enforced.

export const SPECIALIST_ROLES = Object.freeze([
  Object.freeze({
    id: "software_engineer",
    name: "Software Engineer",
    displayLabel: "Frontend Developer Agent",
    shortCode: "</>",
    estMinutes: 30,
    whenToCall: "Software architecture, frontend/backend implementation planning, debugging, repository code review, technical specifications and SaaS/website builds.",
    whenNotToCall: "Simple syntax questions, single-sentence conceptual explanations, or unapproved live code changes.",
    signals: [
      /\b(debug|implement|codebase|architecture|software build|technical review|frontend|backend|website|saas|landing page|api design|database schema|refactor|app)\b/i,
    ],
  }),
  Object.freeze({
    id: "research_analyst",
    name: "Research Analyst",
    displayLabel: "Market Research Analyst",
    shortCode: "RS",
    estMinutes: 30,
    whenToCall: "Market sizing, competitor comparisons, customer demand synthesis, pricing benchmarks, evidence synthesis and structured opportunity assessment.",
    whenNotToCall: "Quick factual definitions, workspace status checks, or claiming unverified live web browsing.",
    signals: [
      /\b(research|market size|competitors?|customer demand|industry trends|million-dollar ideas|benchmark|competitive landscape|demand validation|market analysis)\b/i,
    ],
  }),
  Object.freeze({
    id: "finance_analyst",
    name: "Finance Analyst",
    displayLabel: "Finance & Forecast Analyst",
    shortCode: "FN",
    estMinutes: 30,
    whenToCall: "Financial modelling, cash-flow projections, unit economics, budget reconciliation, pricing margin analysis, runway and expense anomaly review.",
    whenNotToCall: "Reading a single invoice total, regulated investment advice, or initiating payments.",
    signals: [
      /\b(financial model|cash[ -]?flow|budget|unit economics|forecast|profitability|margin|runway|reconcil(?:e|iation)|burn rate|pricing model|cost structure)\b/i,
    ],
  }),
  Object.freeze({
    id: "security_reviewer",
    name: "Security Reviewer",
    displayLabel: "Security Review Agent",
    shortCode: "SC",
    estMinutes: 30,
    whenToCall: "Threat modelling, permission and tenant-isolation audits, RLS policy review, secret handling, OAuth/connector risk boundaries and abuse-case analysis.",
    whenNotToCall: "Routine password-reset questions or claiming a live penetration test was executed.",
    signals: [
      /\b(security audit|security review|vulnerabilit(?:y|ies)|threat model|penetration test|rls policy|tenant isolation|access control audit|compliance risk|auth(?:entication|orization) review)\b/i,
    ],
  }),
  Object.freeze({
    id: "product_designer",
    name: "Product Designer",
    displayLabel: "Product & UX Designer",
    shortCode: "UX",
    estMinutes: 30,
    whenToCall: "User journeys, onboarding flows, interface hierarchy, responsive layout critique, accessibility (WCAG) audits, wireframes and UX acceptance criteria.",
    whenNotToCall: "Trivial label wording tweaks or single CSS property lookups.",
    signals: [
      /\b(user experience|ux review|ux design|user journey|interface design|accessibility|wcag|wireframes?|onboarding flow|design system|usability)\b/i,
    ],
  }),
  Object.freeze({
    id: "operations_planner",
    name: "Operations Planner",
    displayLabel: "Operations Planner Agent",
    shortCode: "OP",
    estMinutes: 30,
    whenToCall: "Multi-step operational rollouts, SOPs, logistics/dispatch workflows, department handoffs, launch readiness sequencing, SLAs and dependency mapping.",
    whenNotToCall: "Checking today's open task count or toggling a single checklist item.",
    signals: [
      /\b(operations plan|logistics plan|workflow|operating procedure|\bsop\b|process design|launch plan|rollout plan|supply chain|fulfilment|dispatch plan|capacity plan)\b/i,
    ],
  }),
  Object.freeze({
    id: "business_advisor",
    name: "Business Advisor",
    displayLabel: "Business Strategy Advisor",
    shortCode: "BA",
    estMinutes: 30,
    whenToCall: "Go-to-market strategy, business model trade-offs, positioning, expansion decisions, board/investor decision briefs and strategic risk registers.",
    whenNotToCall: "Greetings, workspace navigation questions, or irreversible legal/commercial commitments.",
    signals: [
      /\b(business strategy|business ideas|go-to-market|\bgtm\b|business model|growth strategy|strategic plan|market entry|positioning|moneti[sz]ation|value proposition)\b/i,
    ],
  }),
  Object.freeze({
    id: "quality_assurance",
    name: "Quality Assurance Analyst",
    displayLabel: "Quality Assurance Agent",
    shortCode: "QA",
    estMinutes: 30,
    whenToCall: "End-to-end test plans, regression matrices, edge-case discovery, release readiness gates and measurable acceptance criteria.",
    whenNotToCall: "Claiming automated tests were executed when no test runner ran.",
    signals: [
      /\b(test plan|quality assurance|qa review|acceptance criteria|regression test|edge cases|release readiness|verification matrix|test coverage)\b/i,
    ],
  }),
]);

// Direct lookup, greeting, or single-step status checks where JD must answer
// directly with its own read tools rather than proposing paid specialists.
const DIRECT_HANDLING_PATTERNS = [
  /^(hi|hello|hey|good\s+(morning|afternoon|evening)|thanks|thank\s+you|ok|okay|got\s+it)\b[!.,?\s]*$/i,
  /^(what\s+can\s+you\s+do|help|who\s+are\s+you|what\s+tools\s+do\s+you\s+have)\b[?.!\s]*$/i,

  /^(how\s+many|count|show|list|check|what\s+is\s+the\s+status\s+of)\s+(my|our|the|current|open|pending|active)\s+(tasks?|approvals?|departments?|members?|staff|emails?|announcements?|runs?)\b[?.!\s]*$/i,
];

/**
 * Capability questions ask ABOUT an agent or specialist rather than asking it to
 * do work ("what can the research agent do?", "how does the research analyst
 * work?"). These must answer from the registry: no run, no quote, no brief.
 *
 * The rule needs both halves — a question shape AND an agent-as-subject — so a
 * genuine request that happens to start with a question word ("can you research
 * our pricing?") still routes to specialist work.
 */
const AGENT_SUBJECT = /\b(agents?|specialists?|ai\s+employees?|workforce|research\s+analyst|finance\s+analyst|business\s+advisor|operations\s+planner|product\s+designer|software\s+engineer|security\s+reviewer|quality\s+assurance)\b/i;
const CAPABILITY_SHAPE = /\b(what\s+can|what\s+does|what\s+do|how\s+does|how\s+do|who\s+is|who\s+are|tell\s+me\s+about|explain|describe|what\s+is|what\s+are|which\s+(agents?|specialists?)|what\s+tools|capabilit(?:y|ies)|good\s+at|when\s+should\s+i\s+use|sounds?\s+(?:nice|good|interesting|useful)|worth\s+(?:using|it)|is\s+(?:it|that)\s+(?:any\s+)?(?:good|useful|worth))\b/i;

/**
 * Work cues that mean the user wants output, not an explanation. These win over
 * a capability shape, so "can you research the EV market in Nigeria" is treated
 * as a request rather than a question about the research agent.
 */
const WORK_REQUEST_CUES = /\b(analyse|analyze|size\s+the\s+market|market\s+siz\w*|compare|competitor\s+breakdown|forecast|build|draft|write|create|produce|model\s+the|review\s+our|audit\s+our|plan\s+the|benchmark|estimate\s+the|summari[sz]e|validate|research\s+(?:the|our|this|that|a|an|into|on|for)\b)/i;

const MULTI_DOMAIN_CUES = /\b(end-to-end|full\s+launch|complete\s+plan|from\s+scratch|build\s+and\s+launch|go-to-market\s+and|architecture\s+and|research\s+and|comprehensive|multi-step|across\s+departments)\b/i;

function countPatternMatches(value, patterns) {
  let hits = 0;
  for (const pattern of patterns) {
    const flags = pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g";
    const matches = value.match(new RegExp(pattern.source, flags));
    if (matches) hits += matches.length;
  }
  return hits;
}

/**
 * Evaluate a user prompt and conversation context to decide whether JD should:
 * 1. Handle directly (`direct`) — greetings, capability checks, single-tool status reads, or short prompts.
 * 2. Recommend a single specialist (`single_specialist`) — deep, bounded work in one specialist domain.
 * 3. Recommend a coordinated specialist team (`specialist_team`) — cross-functional or multi-domain objectives.
 * 4. Execute an already-approved specialist (`execute_approved_specialist`) — when `hasApprovedProposal` is true.
 */
export function assessSpecialistNeed(prompt, options = {}) {
  const value = String(prompt || "").trim();
  const approvedRole = typeof options.approvedSpecialistRole === "string" ? options.approvedSpecialistRole : null;

  if (approvedRole) {
    const spec = SPECIALIST_ROLES.find((role) => role.id === approvedRole) || null;
    if (spec) {
      return {
        decision: "execute_approved_specialist",
        shouldCallSpecialist: true,
        mode: "single",
        primary: { id: spec.id, name: spec.name, displayLabel: spec.displayLabel },
        matchedSpecialists: [{ id: spec.id, name: spec.name, displayLabel: spec.displayLabel, score: 10 }],
        reason: `This run has a linked, user-approved specialist authorisation for ${spec.name}; invoke delegate_to_specialist_agent once within the approved time cap.`,
        task: value.slice(0, 1200),
      };
    }
  }

  // A question about a specialist's capabilities is answered from the registry,
  // never dispatched and never turned into a quote. Checked before the generic
  // direct-handling patterns so the reason is precise and testable.
  if (AGENT_SUBJECT.test(value) && CAPABILITY_SHAPE.test(value) && !WORK_REQUEST_CUES.test(value)) {
    // Match the role id, its display name, or the domain word its id is built
    // from ("research" -> research_analyst), so "the research agent" resolves.
    const subject = SPECIALIST_ROLES.find((role) => {
      const domain = role.id.split("_")[0];
      return new RegExp(`\\b${role.id}\\b|\\b${role.name}\\b|\\b${domain}\\b`, "i").test(value);
    });
    return {
      decision: "capability_question",
      shouldCallSpecialist: false,
      mode: "none",
      primary: subject ? { id: subject.id, name: subject.name, displayLabel: subject.displayLabel } : null,
      matchedSpecialists: [],
      reason: subject
        ? `The user is asking what ${subject.displayLabel} does, not requesting work. Answer from the specialist registry: describe ${subject.displayLabel}'s scope, when it is worth calling, and what it will not do. Do not dispatch a run, quote a price, or request a brief.`
        : "The user is asking about agent capabilities, not requesting work. Answer from the specialist registry and do not dispatch a run or quote a price.",
      task: "",
    };
  }

  if (value.length < 18 || DIRECT_HANDLING_PATTERNS.some((pattern) => pattern.test(value))) {
    return {
      decision: "handle_directly",
      shouldCallSpecialist: false,
      mode: "none",
      primary: null,
      matchedSpecialists: [],
      reason: "Routine conversation, capability lookup or direct workspace status check — JD handles this directly without specialist overhead.",
      task: "",
    };
  }

  const scored = SPECIALIST_ROLES.map((role) => ({
    id: role.id,
    name: role.name,
    displayLabel: role.displayLabel,
    whenToCall: role.whenToCall,
    score: countPatternMatches(value, role.signals),
  }))
    .filter((role) => role.score > 0)
    .sort((a, b) => b.score - a.score);

  if (!scored.length) {
    return {
      decision: "handle_directly",
      shouldCallSpecialist: false,
      mode: "none",
      primary: null,
      matchedSpecialists: [],
      reason: "No specialist domain depth required — JD can answer or use standard read-only workspace tools directly.",
      task: "",
    };
  }

  const primary = scored[0];
  const needsTeam = scored.length >= 2 || (MULTI_DOMAIN_CUES.test(value) && value.length >= 45);

  return {
    decision: needsTeam ? "recommend_specialist_team" : "recommend_single_specialist",
    shouldCallSpecialist: true,
    mode: needsTeam ? "team" : "single",
    primary: { id: primary.id, name: primary.name, displayLabel: primary.displayLabel },
    matchedSpecialists: scored.slice(0, 4),
    reason: needsTeam
      ? `Cross-functional objective spanning ${scored.slice(0, 3).map((s) => s.name).join(", ")}; JD delivers one integrated answer covering each discipline first; specialist passes are optional follow-ups that each need their own approval.`
      : `Focused ${primary.name} work (${primary.whenToCall.toLowerCase()}); JD delivers the complete answer itself first and may offer ${primary.name} as an optional, separately approved deeper pass.`,
    task: value.slice(0, 1200),
  };
}

/**
 * Deliver-first doctrine. JD produces the work product in the same reply;
 * specialists, quotes and approvals are optional upgrades or real-world gates,
 * never a precondition for answering. Pure text: grants no authority.
 */
export const DELIVER_FIRST_POLICY = [
  "Deliver first (highest-priority working rule; it overrides any habit of asking, planning or recommending before answering):",
  "1. Do the work in this reply. When the user asks for something you can produce yourself (research, market or competitor analysis, a business idea assessment, a business plan, strategy, pricing, a budget or financial estimate, marketing copy, social posts, an email, a proposal, a checklist, a process, or a product, UX or technical design), write the complete deliverable now using your own expertise plus any workspace records you checked. Lead with the result itself.",
  "2. Never answer with only a description of what you would do, a list of questions, a team roster, a quote or an approval request. Never say you cannot start until a specialist, quote, approval, hire or connector exists.",
  "3. Assume instead of interrogating. If details are missing, make sensible assumptions for the user's business and location, state them in one short line, and proceed. Ask a question only when two completely different deliverables could be meant, and then ask exactly one.",
  "4. Be honest without hedging. When figures come from general knowledge rather than live or workspace sources, say once and briefly that they are estimates to verify (for example: Figures are estimates, so check them before committing money). Do not open with limitations and do not repeat disclaimers.",
  "5. Make it usable. Structure substantial deliverables with clear headings, tables where they help, concrete numbers or ranges, named options, and a short Next steps list the user can act on today.",
  "6. Specialists are an optional deeper second pass, never a gate. After the deliverable you may add one closing line offering the best-matched specialist when an independent deep-dive would add real value, saying what extra it would add. Do not recommend specialists for greetings, simple questions or quick lookups.",
  "7. Approval boundaries apply only to real-world consequences: spending money, sending or publishing anything outside the workspace, hiring, signing, paying, deploying, or changing workspace records the user did not ask for. Writing analysis, plans, drafts or documents in the chat never needs approval.",
].join("\n");

/**
 * Baked-in system doctrine teaching JD exactly when NOT to call specialists,
 * when one specialist (or a team suggestion) adds a deeper second pass, how the
 * eight built-in specialists map to domains, and how approval/quote/roster
 * gates govern execution. JD's own answer always comes first.
 */
export const SPECIALIST_DECISION_POLICY = [
  "Specialist triage and delegation judgment (baked-in operating instinct; apply on every turn, after the deliver-first rule):",
  "1. JD answers first. Specialists add an independent, deeper second pass; they never replace or delay JD's own answer.",
  "   - Handle DIRECTLY yourself (never suggest or call specialists) for greetings, short factual questions, capability questions, single-step workspace status lookups (counts, open tasks, pending approvals, department lists, recent activity), simple edits, or routine administrative turns where your own read-only tools already give the complete answer.",
  "   - For deep, domain-specific work, produce the full deliverable yourself, then optionally offer ONE matching specialist for a deeper pass:",
  "     * business_advisor (Business Advisor): go-to-market, business models, positioning, strategic trade-offs and executive decision briefs.",
  "     * research_analyst (Research Analyst): market sizing, competitor breakdowns, customer demand, pricing benchmarks and evidence synthesis.",
  "     * finance_analyst (Finance Analyst): financial models, cash-flow forecasts, unit economics, margin/runway analysis and budget reconciliation.",
  "     * operations_planner (Operations Planner): rollout sequencing, SOPs, logistics/dispatch workflows, SLAs and cross-department dependencies.",
  "     * product_designer (Product Designer): user journeys, UX flows, wireframes, responsive usability and WCAG accessibility criteria.",
  "     * software_engineer (Software Engineer): system architecture, frontend/backend implementation plans, debugging and connected repository code review.",
  "     * security_reviewer (Security Reviewer): threat models, permissions, tenant isolation, RLS boundaries, secrets and abuse cases.",
  "     * quality_assurance (Quality Assurance Analyst): test plans, regression matrices, edge cases and release acceptance criteria.",
  "   - For broad objectives spanning several disciplines (for example launching a SaaS product, validating and pricing a new venture, or designing and auditing an operational rollout), cover every discipline yourself in one integrated deliverable. If the user wants help organising the work, you may suggest a small specialist team (2-4 complementary roles) and which part each would deepen, as a suggestion rather than a gate.",
  "2. Respect the exact execution gate before invoking a specialist tool:",
  "   - WHEN AN APPROVED PROPOSAL IS LINKED TO THIS RUN: invoke delegate_to_specialist_agent immediately for that exact authorised specialist role, passing the concrete objective and confirmed workspace context, within the approved time allocation and spend cap. Synthesise and verify the returned specialist report into one accountable JD answer.",
  "   - WHEN NO APPROVED PROPOSAL IS LINKED YET: do not call delegate_to_specialist_agent (the runtime blocks unapproved spend). Deliver the complete answer yourself now (the actual research, plan, model or draft, not framing) and at most mention in one closing line that the matching specialist can do a deeper, independent pass if the user wants a quote. Never make the answer wait for a quote or approval. If the user explicitly asks to use or run one of these built-in specialists, do not file hiring or workforce proposals for it: tell them they can check the exact price and approve the run with the Get exact quote button on the specialist card under your reply, and keep helping with the work yourself meanwhile.",
  "   - WHEN ASSIGNING TO HIRED AI EMPLOYEES OR TEAMS: inspect get_workforce_roster first so recommendations and assignments reflect real active workspace employees, team memberships and current workload.",
].join("\n");

/**
 * The user sees the specialist's whole report next to JD's reply, so JD's
 * reply adds its own view instead of restating the report a second time.
 */
export const SPECIALIST_REPORT_REPLY_RULE = "The user sees the specialist's full report in the chat next to your reply, so do not restate, summarise section by section or reformat it. Reply in at most about 120 words: what you would act on first, anything in the report you disagree with or that needs checking, and one question about the next step.";

/**
 * Per-turn triage hint injected into JD's runtime instructions based on the
 * current prompt and whether a linked specialist approval exists on this run.
 */
export function buildTurnSpecialistGuidance(prompt, options = {}) {
  const assessment = assessSpecialistNeed(prompt, options);
  if (assessment.decision === "execute_approved_specialist" && assessment.primary) {
    return `Current turn specialist triage: APPROVED SPECIALIST RUN (${assessment.primary.id} — ${assessment.primary.name}). Invoke delegate_to_specialist_agent for "${assessment.primary.id}" on the resolved user objective, then independently verify its report. ${SPECIALIST_REPORT_REPLY_RULE}`;
  }
  if (assessment.decision === "capability_question") {
    return `Current turn specialist triage: CAPABILITY QUESTION. ${assessment.reason} Do not call delegate_to_specialist_agent, do not present a quote, and do not ask the user for a brief.`;
  }
  if (assessment.decision === "handle_directly") {
    return "Current turn specialist triage: DIRECT JD HANDLING. Complete this turn directly using your own reasoning and relevant read-only workspace tools; do not call delegate_to_specialist_agent or push unnecessary specialist recommendations.";
  }
  const names = assessment.matchedSpecialists.map((s) => `${s.name} (${s.id})`).join(", ");
  const team = assessment.mode === "team";
  return `Current turn specialist triage: ${team ? "MULTI-SPECIALIST OBJECTIVE" : "SINGLE-SPECIALIST DEPTH"} — matched role(s): ${names}. Deliver the complete ${team ? "integrated deliverable covering each of these disciplines" : "deliverable"} yourself in this reply: the real analysis, numbers, plan or draft, not a description of what a specialist would do. Unless an approved specialist proposal is linked to this run, do not call delegate_to_specialist_agent. Afterwards you may add one closing line offering ${team ? "the matching specialists for deeper passes" : assessment.primary?.name + " for a deeper, independent pass"} if that would add real value.`;
}

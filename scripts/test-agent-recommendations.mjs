import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  recommendSpecialist,
  recommendSpecialistTeams,
  formatSingleAgentEstimate,
  extractAgentDeliverables,
  assessSpecialistNeed,
  buildTurnSpecialistGuidance,
  SPECIALIST_DECISION_POLICY,
  resolveSpecialistOffer,
  describeControlPrompt,
  specialistQuoteTask,
  friendlyQuoteError,
  SPECIALIST_TASK_MIN,
  SPECIALIST_TASK_MAX,
  SPECIALISTS,
  specialistIdentity,
  toolEventsFromSteps,
  needsSpecialistReport,
  specialistLiveLine,
  specialistSpendText,
  specialistCostText,
  formatSpecialistTime,
} from "../src/chat/agent-recommendations.mjs";

test("recommends a research analyst for explicit market research requests",()=>{
  const result=recommendSpecialist("Research market size, competitors and customer demand for a new logistics SaaS");
  assert.equal(result?.id,"research_analyst");
  assert.equal(result?.name,"Research Analyst");
});

test("bakes in deterministic specialist triage across direct handling, single-domain, multi-domain and approved runs",()=>{
  const directStatus=assessSpecialistNeed("Show my current pending approvals");
  assert.equal(directStatus.shouldCallSpecialist,false);
  assert.equal(directStatus.decision,"handle_directly");
  assert.match(buildTurnSpecialistGuidance("Show my current pending approvals"),/DIRECT JD HANDLING/);

  const singleFinance=assessSpecialistNeed("Build a 12-month cash-flow forecast and unit economics sensitivity model for our subscription tiers");
  assert.equal(singleFinance.shouldCallSpecialist,true);
  assert.equal(singleFinance.decision,"recommend_single_specialist");
  assert.equal(singleFinance.mode,"single");
  assert.equal(singleFinance.primary?.id,"finance_analyst");
  assert.match(buildTurnSpecialistGuidance("Build a 12-month cash-flow forecast and unit economics sensitivity model"),/SINGLE-SPECIALIST DEPTH.*Finance Analyst \(finance_analyst\)/);

  const singleSecurity=assessSpecialistNeed("Run a threat model and tenant isolation RLS policy review for our multi-tenant API");
  assert.equal(singleSecurity.decision,"recommend_single_specialist");
  assert.equal(singleSecurity.primary?.id,"security_reviewer");

  const multiDomain=assessSpecialistNeed("Build and launch our SaaS website with market research, UX onboarding flow, backend architecture and QA test plan");
  assert.equal(multiDomain.shouldCallSpecialist,true);
  assert.equal(multiDomain.decision,"recommend_specialist_team");
  assert.equal(multiDomain.mode,"team");
  assert.ok(multiDomain.matchedSpecialists.length>=3);
  assert.match(buildTurnSpecialistGuidance("Build and launch our SaaS website with market research, UX onboarding flow and QA test plan"),/MULTI-SPECIALIST OBJECTIVE/);

  const approvedRun=assessSpecialistNeed("Analyse market demand and competitor pricing",{approvedSpecialistRole:"research_analyst"});
  assert.equal(approvedRun.decision,"execute_approved_specialist");
  assert.equal(approvedRun.primary?.id,"research_analyst");
  assert.match(buildTurnSpecialistGuidance("Analyse market demand",{approvedSpecialistRole:"research_analyst"}),/APPROVED SPECIALIST RUN \(research_analyst — Research Analyst\)/);

  for(const role of ["business_advisor","research_analyst","finance_analyst","operations_planner","product_designer","software_engineer","security_reviewer","quality_assurance"]){
    assert.ok(SPECIALIST_DECISION_POLICY.includes(role),`policy includes ${role}`);
  }
});

test("uses the agentic quote default and never invents a team-wide price from a single-agent rate",()=>{
  const teams=recommendSpecialistTeams("Implement frontend and backend architecture for our SaaS website");
  assert.equal(teams.length,4);
  assert.equal(teams[0].title,"Full Product Launch Team");
  assert.equal(teams[0].rateLabel,"Individual quotes required");
  assert.equal(teams[0].estCostLabel,"Not yet quoted");
  assert.equal(teams[0].executionAvailable,false);
  assert.equal(teams[0].recommended,true);
  const single=formatSingleAgentEstimate(1800);
  assert.equal(single.rateLabel,"₦1,500 / hour (indicative default)");
  assert.equal(single.estTimeLabel,"30 mins");
  assert.equal(single.estCostLabel,"₦750 (indicative only)");
});

test("does not recommend an agent for short or generic messages",()=>{
  assert.equal(recommendSpecialist("Thanks"),null);
  assert.equal(recommendSpecialist("Can you help me?"),null);
});

test("attributes only completed specialist reports with readable report content",()=>{
  const events=[
    {name:"delegate_to_specialist_agent",status:"started"},
    {name:"delegate_to_specialist_agent",status:"completed",toolOutput:JSON.stringify({ok:true,result:{agent_id:"jd-specialist-research_analyst",agent_role:"research_analyst",status:"report_returned",execution_scope:"reasoning_only_no_tools",report:"Findings and assumptions."}})},
    {name:"delegate_to_specialist_agent",status:"completed",toolOutput:"not-json"},
  ];
  const reports=extractAgentDeliverables(events);
  assert.equal(reports.length,1);
  assert.equal(reports[0].role,"research analyst");
  assert.equal(reports[0].report,"Findings and assumptions.");
  assert.equal(reports[0].scope,"reasoning_only_no_tools");
});

// The 2026-12-07 screenshots: the report card said "Software Engineer" with an
// "AI" badge under an approval for the "Frontend Developer Agent", showed the
// raw ledger state "linked" while running, and lost the report on reload.
test("a specialist report uses the roster name and badge from the quote",()=>{
  const output=JSON.stringify({ok:true,result:{agent_id:"jd-specialist-software_engineer",agent_role:"software_engineer",status:"report_returned",execution_scope:"reasoning_only_no_tools",allocated_seconds:1800,actual_seconds:4,actual_amount_minor:167,currency:"NGN",report:"## Findings\nUse a PWA."}});
  const [agent]=extractAgentDeliverables([{name:"delegate_to_specialist_agent",status:"completed",toolOutput:output}]);
  assert.equal(agent.label,"Frontend Developer Agent");
  assert.equal(agent.shortCode,"</>");
  assert.equal(agent.roleId,"software_engineer");
  assert.equal(agent.seconds,4);
  assert.equal(agent.amountMinor,167);
  assert.deepEqual(specialistIdentity("growth_marketer").label,SPECIALISTS.find(s=>s.id==="growth_marketer")?.displayLabel??"Growth Marketer");
  assert.deepEqual(specialistIdentity("made_up_role"),{id:"made_up_role",label:"Made Up Role",shortCode:"AI"});
  assert.deepEqual(specialistIdentity(""),{id:"specialist",label:"Specialist",shortCode:"AI"});
});

test("a reopened chat knows which finished specialist runs need their report fetched back",()=>{
  const stored={role:"assistant",jobId:"job-1",toolEvents:[{name:"delegate_to_specialist_agent",status:"started"},{name:"delegate_to_specialist_agent",status:"completed"}]};
  assert.equal(needsSpecialistReport(stored),true,"stored messages keep only name and status");
  assert.equal(needsSpecialistReport({...stored,jobId:null}),false,"no run to ask");
  assert.equal(needsSpecialistReport({...stored,role:"user"}),false);
  assert.equal(needsSpecialistReport({...stored,toolEvents:[{name:"delegate_to_specialist_agent",status:"failed"}]}),false,"a failed run has no report");
  const steps=[{tool_key:"delegate_to_specialist_agent",status:"completed",risk_level:"low",error_message:null,output_json:{tool_output:"{\"ok\":true}"}}];
  const events=toolEventsFromSteps(steps);
  assert.deepEqual(events,[{name:"delegate_to_specialist_agent",status:"completed",risk:"low",error:null,toolOutput:"{\"ok\":true}"}]);
  assert.equal(needsSpecialistReport({...stored,toolEvents:events}),false,"restored once");
  assert.deepEqual(toolEventsFromSteps(null),[]);
});

test("the running and finished specialist lines are plain words with honest money",()=>{
  const usage={role:"software_engineer",status:"linked",elapsed_seconds:0,allocated_seconds:1800,actual_amount_minor:0,currency:"NGN",charging_enabled:false};
  assert.equal(specialistLiveLine(usage),"Frontend Developer Agent · getting ready · 0s of up to 30m");
  assert.doesNotMatch(specialistLiveLine(usage),/linked|estimate|₦/);
  assert.equal(specialistLiveLine({...usage,status:"running",elapsed_seconds:75}),"Frontend Developer Agent · working · 1m 15s of up to 30m");
  assert.equal(specialistLiveLine(null),"");
  assert.equal(formatSpecialistTime(4),"4s");
  assert.equal(formatSpecialistTime(120),"2m");
  assert.equal(specialistSpendText({seconds:4,amountMinor:167,currency:"NGN",chargingEnabled:false}),"4s · about ₦2 (not charged yet)");
  assert.equal(specialistSpendText({seconds:4,amountMinor:167,currency:"NGN",chargingEnabled:true}),"4s · about ₦2");
  assert.equal(specialistSpendText({}),"");
  assert.equal(specialistCostText({amountMinor:167,chargingEnabled:false}),"about ₦2 (not charged yet)");
  assert.equal(specialistCostText({amountMinor:null}),"");
});

test("JD adds its view of an approved specialist report instead of restating it",()=>{
  const guidance=buildTurnSpecialistGuidance("Analyse market demand",{approvedSpecialistRole:"software_engineer"});
  assert.match(guidance,/APPROVED SPECIALIST RUN/);
  assert.match(guidance,/do not restate/);
  assert.match(guidance,/one question about the next step/);
  assert.doesNotMatch(guidance,/synthesise/);
  const runtime=readFileSync(new URL("../supabase/functions/_shared/jd-agent-runtime.ts",import.meta.url),"utf8");
  assert.match(runtime,/What to check before relying on this/);
  assert.doesNotMatch(runtime,/items JD must independently verify/,"no internal heading in reports people read");
});

test("does not mislabel empty or malformed tool results as agent deliverables",()=>{
  assert.deepEqual(extractAgentDeliverables([{name:"delegate_to_specialist_agent",status:"completed",toolOutput:JSON.stringify({ok:true,result:{agent_role:"research_analyst"}})}]),[]);
});

test("specialist execution is approval-gated, time-bounded and settled server-side",()=>{
  const runtime=readFileSync(new URL("../supabase/functions/_shared/jd-agent-runtime.ts",import.meta.url),"utf8");
  const submission=readFileSync(new URL("../supabase/functions/_shared/jd-chat-submission.mjs",import.meta.url),"utf8");
  const migration=readFileSync(new URL("../supabase/migrations/20261124135136_jd_specialist_run_approval_billing.sql",import.meta.url),"utf8");
  const chat=readFileSync(new URL("../src/chat/ChatHome.jsx",import.meta.url),"utf8");
  const nairaMigration=readFileSync(new URL("../supabase/migrations/20261202120000_jd_agentic_naira_pricing.sql",import.meta.url),"utf8");
  const recoveryMigration=readFileSync(new URL("../supabase/migrations/20261202133000_jd_specialist_safe_settlement_recovery.sql",import.meta.url),"utf8");
  const worker=readFileSync(new URL("../supabase/functions/jd-execution-worker/index.ts",import.meta.url),"utf8");
  assert.match(runtime,/jd_specialist_run_start/);
  assert.match(runtime,/tool.name !== "deploy_specialist_workforce"/);
  assert.match(runtime,/Multi-agent workforce deployment is blocked/);
  assert.match(runtime,/linkedSpecialistProposal/);
  assert.match(runtime,/tool_choice: linkedSpecialistRole \? \{ type: "function", name: "delegate_to_specialist_agent" \} : "auto"/);
  assert.match(runtime,/linkedSpecialistProposal\?\.task \|\| args\.task/);
  assert.match(runtime,/jd_specialist_run_settle/);
  assert.match(runtime,/specialistAbort\.abort/);
  assert.match(runtime,/No valid, approved, priced specialist authorisation/);
  assert.match(submission,/jd_specialist_proposal_link_run/);
  assert.match(migration,/jd_billing_subscriptions/);
  assert.match(migration,/Workspace agent-time ceiling reached before execution/);
  assert.match(migration,/jd_specialist_run_status/);
  assert.match(chat,/agent\.proposal\.create/);
  assert.match(chat,/agent\.proposal\.approve/);
  assert.match(chat,/\[JD APPROVED SPECIALIST RUN\]/);
  assert.match(chat,/proposal\.task\|\|""/);
  // Control prompts never trigger a fresh specialist offer; the follow-up
  // resolver carries the earlier objective forward instead.
  assert.match(chat,/const userTexts=messages\.slice\(0,index\)\.filter\(m=>m\.role==="user"\)\.map\(m=>m\.content\);const recommendation=resolveSpecialistOffer\(userTexts\)/);
  // A failed approved run (and only a failed one) offers a fresh quote for the same specialist and task.
  assert.match(chat,/\(item\.jobStatus\|\|item\.run\?\.status\)==="failed"&&!item\.streaming\?specialistRetryOffer\(userTexts\[userTexts\.length-1\]\)/);
  assert.equal(resolveSpecialistOffer(["Research the EV market in Nigeria","[JD APPROVED SPECIALIST RUN] Execute the exact approved task below."]),null);
  assert.equal(resolveSpecialistOffer(["Research the EV market in Nigeria","[JD TEAM PLANNING PREVIEW] Write the actual work plan for my request above."]),null);
  assert.equal(resolveSpecialistOffer(["Research the EV market in Nigeria","Start using the specialist"])?.id,"research_analyst");
  assert.equal(resolveSpecialistOffer(["Research the EV market in Nigeria","thanks"]),null);
  assert.match(chat,/value=\{900\}/);
  assert.match(chat,/specialistUsage/);
  // Measured specialist time and its naira amount, via the shared helper (which says when it isn't charged).
  assert.match(chat,/specialistSpendText\(\{seconds:item\.specialistUsage\.elapsed_seconds,amountMinor:item\.specialistUsage\.actual_amount_minor,currency:item\.specialistUsage\.currency/);
  assert.match(readFileSync(new URL("../src/chat/agent-recommendations.mjs",import.meta.url),"utf8"),/formatMinorAsNaira\(Number\(amountMinor\), currency \|\| "NGN"\)/);
  assert.match(nairaMigration,/agentic_rate_minor_per_hour,150000/);
  assert.match(nairaMigration,/currency=\x27NGN\x27/);
  assert.doesNotMatch(chat,/!item\.toolEvents\?\.some\(event=>event\.name==="delegate_to_specialist_agent"\)/);
});

test("a question about an agent is a capability lookup, not a work order", () => {
  // Regression: "Research agent sounds nice" was routed to research_analyst as
  // a work order, and the model answered with a self-contradicting "the
  // specialist found no verifiable task" report it was never authorised to run.
  const capability = assessSpecialistNeed("Research agent sounds nice");
  assert.equal(capability.decision, "capability_question");
  assert.equal(capability.shouldCallSpecialist, false);
  assert.equal(capability.primary?.id, "research_analyst");
  assert.equal(capability.task, "");

  const named = assessSpecialistNeed("What can the research agent do?");
  assert.equal(named.decision, "capability_question");
  assert.equal(named.shouldCallSpecialist, false);

  const finance = assessSpecialistNeed("how does the finance analyst work?");
  assert.equal(finance.decision, "capability_question");
  assert.equal(finance.primary?.id, "finance_analyst");
});

test("a genuine work request still routes to specialist depth", () => {
  const brief = assessSpecialistNeed("Research the Nigerian EV market for 2027");
  assert.equal(brief.decision, "recommend_single_specialist");
  assert.equal(brief.primary?.id, "research_analyst");

  // A question-shaped request that wants output is work, not a capability quiz.
  const phrased = assessSpecialistNeed("can you research our competitors pricing?");
  assert.equal(phrased.shouldCallSpecialist, true);
  assert.equal(phrased.primary?.id, "research_analyst");
});

test("capability guidance forbids dispatch, quotes and brief requests", () => {
  const guidance = buildTurnSpecialistGuidance("Research agent sounds nice");
  assert.match(guidance, /CAPABILITY QUESTION/);
  assert.match(guidance, /Do not call delegate_to_specialist_agent/);
  assert.match(guidance, /do not ask the user for a brief/);
  assert.doesNotMatch(guidance, /invoke delegate_to_specialist_agent/);
});

test("specialist triage delivers the work first and never gates the answer on a quote", async () => {
  const { DELIVER_FIRST_POLICY } = await import("../supabase/functions/_shared/jd-specialist-policy.mjs");
  const single = buildTurnSpecialistGuidance("Research the market size and competitors for attendance apps in Nigeria");
  assert.match(single, /SINGLE-SPECIALIST DEPTH/);
  assert.match(single, /Deliver the complete deliverable yourself in this reply/);
  assert.doesNotMatch(single, /initial framing|approve the quote and run/);
  const team = buildTurnSpecialistGuidance("Build and launch our SaaS website with market research, UX onboarding flow and QA test plan");
  assert.match(team, /MULTI-SPECIALIST OBJECTIVE/);
  assert.match(team, /integrated deliverable covering each of these disciplines/);
  assert.match(DELIVER_FIRST_POLICY, /Never say you cannot start until a specialist, quote, approval, hire or connector exists/);
  assert.match(DELIVER_FIRST_POLICY, /Approval boundaries apply only to real-world consequences/);
  assert.match(SPECIALIST_DECISION_POLICY, /Never make the answer wait for a quote or approval/);
});

test("internal control prompts render as compact event labels, never raw instructions", () => {
  const approved = describeControlPrompt("[JD APPROVED SPECIALIST RUN] Execute the exact approved task below. Do not reinterpret it.\n\nSpecialist: research_analyst\nApproved allocation: 30 minutes\n\nApproved task:\nResearch attendance apps in Nigeria");
  assert.equal(approved.kind, "approved_specialist");
  assert.equal(approved.label, "Approved: Market Research Analyst · up to 30 min");
  assert.equal(approved.detail, "Research attendance apps in Nigeria");
  const team = describeControlPrompt("[JD TEAM PLANNING PREVIEW] Write the actual work plan for my request above for the Market Research & Strategy Team (2 proposed specialists: a, b): who owns what.");
  assert.equal(team.label, "Team plan requested: Market Research & Strategy Team");
  assert.equal(describeControlPrompt("Research attendance apps in Nigeria"), null);
});

// December 2026: "An attendance saas" (18 characters) was offered a quote
// that the server could only reject (it quotes briefs of 20-5,000 characters)
// and the card showed "The discovery request was rejected as invalid".
test("a short follow-up becomes a complete brief the server can quote", () => {
  const offer = resolveSpecialistOffer(["Let's make a million dollar business", "An attendance saas"]);
  assert.equal(offer?.id, "software_engineer");
  assert.equal(offer.objective, "An attendance saas");
  assert.deepEqual(offer.context, ["Let's make a million dollar business"]);
  const brief = specialistQuoteTask(offer.id, offer);
  assert.equal(brief, "Architecture, data model and a staged build plan for: An attendance saas. Earlier in this chat: Let's make a million dollar business.");
  assert.ok(brief.trim().length >= SPECIALIST_TASK_MIN);
});

test("every specialist brief stays inside the server's quote limits", () => {
  const tiny = { task: "SaaS" };
  const huge = { objective: "Plan ".repeat(900), context: ["Context ".repeat(200), "More ".repeat(300)] };
  for (const { id } of SPECIALISTS) {
    for (const recommendation of [tiny, huge, {}, null]) {
      const brief = specialistQuoteTask(id, recommendation);
      assert.ok(brief.trim().length >= SPECIALIST_TASK_MIN, `${id}: ${brief}`);
      assert.ok(brief.length <= SPECIALIST_TASK_MAX, `${id}: ${brief.length} characters`);
    }
  }
  // Switching specialist re-aims the same objective.
  assert.match(specialistQuoteTask("finance_analyst", { objective: "An attendance saas" }), /^A cash-flow forecast, unit economics and break-even point for: An attendance saas\.$/);
});

test("a follow-up such as \"use the agent\" quotes the earlier request with its own context", () => {
  const offer = resolveSpecialistOffer(["We run a logistics company in Lagos", "Research market size, competitors and customer demand for a new logistics SaaS", "ok", "use the agent"]);
  assert.equal(offer?.id, "research_analyst");
  assert.equal(offer.objective, "Research market size, competitors and customer demand for a new logistics SaaS");
  assert.deepEqual(offer.context, ["We run a logistics company in Lagos"], "acknowledgements like \"ok\" are not context");
});

test("quote and approval failures are explained in plain words, never as discovery errors", () => {
  const invalid = friendlyQuoteError("The discovery request was rejected as invalid; nothing was changed.");
  assert.match(invalid, /couldn't prepare this quote/);
  assert.match(invalid, /Nothing was charged or started/);
  assert.match(friendlyQuoteError("Authority, independence or mode requirements were not met for this discovery action."), /owners, admins and managers/);
  assert.match(friendlyQuoteError("Edge Function returned a non-2xx status code"), /didn't respond/);
  assert.match(friendlyQuoteError("Discovery or request conflict. Reload the record; reuse the same request identifier after an uncertain submission."), /changed while it was being prepared/);
  assert.match(friendlyQuoteError("Discovery or request conflict. Reload the record; reuse the same request identifier after an uncertain submission.", "decision"), /expired or was already decided/);
  assert.match(friendlyQuoteError("Authority, independence or mode requirements were not met for this discovery action.", "decision"), /who requested this quote/);
  assert.equal(friendlyQuoteError("Quote expired after 15 minutes."), "Quote expired after 15 minutes.", "specific messages pass through");
  assert.match(friendlyQuoteError(""), /could not verify the specialist quote/);
  for (const message of ["The discovery request was rejected as invalid; nothing was changed.", "Discovery or request conflict. Reload the record; reuse the same request identifier after an uncertain submission.", "Authority, independence or mode requirements were not met for this discovery action."]) {
    assert.doesNotMatch(friendlyQuoteError(message), /discovery/i);
    assert.doesNotMatch(friendlyQuoteError(message, "decision"), /discovery/i);
  }
});

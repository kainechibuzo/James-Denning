// Live web search and the outreach kit in approved specialist runs, end to end
// through runAgent with a synthetic database, model and SerpAPI: a search-
// enabled specialist plans its searches, reserves them against the business's
// allowance, gets numbered sources to cite and records them; without JD's key
// or allowance the run still goes ahead and says why; the Outreach agent's
// report comes back with a kit the app can send and share, minus any contact
// the search results did not show.
import { runAgent } from "./jd-agent-runtime.ts";
import { specialistDeliverablesLine } from "./jd-specialist-policy.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function equal(actual: unknown, expected: unknown, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const KEY = "serp_" + "k".repeat(40);
const RESEARCH_TASK = "Size the market for same-day logistics for SMEs in Lagos and name the main competitors. " + specialistDeliverablesLine("research_analyst");
const OUTREACH_TASK = "Find logistics buyers in Ikeja and write the first email and a WhatsApp post to reach them. " + specialistDeliverablesLine("outreach_specialist");
const REPORT = "## Brief and assumptions\nSMEs in Lagos.\n\n## 1. Market size\nAbout 40,000 SMEs ship weekly [S1].\n\n## What to check before relying on this\n- Figures (confirm).";

type Body = { messages?: Array<{ role: string; content?: unknown }>; tool_choice?: any; tools?: unknown[]; max_tokens?: number };
const systemText = (body: Body) => String(body.messages?.find((message) => message.role === "system")?.content || "");
const lastUserText = (body: Body) => String([...(body.messages || [])].reverse().find((message) => message.role === "user")?.content || "");
const forced = (body: Body) => (body.tool_choice && typeof body.tool_choice === "object" ? String(body.tool_choice.function?.name || body.tool_choice.name || "") : "");

function sse(chunks: unknown[]): string {
  return chunks.map((chunk) => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n";
}
const textStream = (text: string) => sse([
  { id: "synthetic", choices: [{ delta: { content: text }, finish_reason: null }] },
  { choices: [{ delta: {}, finish_reason: "stop" }] },
]);
const callStream = (name: string, args: Record<string, unknown>) => sse([
  { id: "synthetic", choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: null }] },
  { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
]);
const streamResponse = (body: string) => new Response(new ReadableStream({
  start(controller) { controller.enqueue(new TextEncoder().encode(body)); controller.close(); },
}), { headers: { "Content-Type": "text/event-stream" } });

const SERP_RESULTS: Record<string, Array<{ title: string; link: string; snippet: string }>> = {
  "logistics companies Ikeja contact": [
    { title: "Ikeja Freight Ltd | Contact", link: "https://ikejafreight.ng/contact", snippet: "Same-day dispatch. Email info@ikejafreight.ng or call +234 803 555 0101." },
    { title: "Lagos logistics directory", link: "https://directory.example.ng/logistics", snippet: "120 logistics firms in Ikeja and Ojota." },
  ],
  "SME logistics market size Lagos": [
    { title: "SME shipping in Lagos 2026", link: "https://research.example.ng/sme-shipping", snippet: "About 40,000 SMEs ship weekly." },
    { title: "Lagos logistics directory (duplicate)", link: "https://directory.example.ng/logistics?ref=2", snippet: "Same page again." },
  ],
};

function syntheticAdmin(role: string, options: { exhausted?: boolean }) {
  const rpcs: Array<{ name: string; args: Record<string, unknown> }> = [];
  let reservedIds = 0;
  const builder = (table: string) => {
    const b: any = {
      select() { return b; }, eq() { return b; }, in() { return b; }, order() { return b; },
      limit() { return Promise.resolve({ data: table === "jd_automation_runs" ? [] : [], error: null }); },
      maybeSingle() {
        if (table === "jd_specialist_run_proposals") {
          return Promise.resolve({ data: { specialist_role: role, status: "linked", task: role === "outreach_specialist" ? OUTREACH_TASK : RESEARCH_TASK, allocated_seconds: 1800, spend_cap_seconds: 1800, rate_minor_per_hour: 150000, estimated_amount_minor: 75000, currency: "NGN" }, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
    };
    return b;
  };
  return {
    rpcs,
    admin: {
      from: (table: string) => builder(table),
      rpc(name: string, args: Record<string, unknown>) {
        rpcs.push({ name, args });
        if (name === "jd_specialist_run_start") return Promise.resolve({ data: { role, allocated_seconds: 1800 }, error: null });
        if (name === "jd_specialist_run_settle") return Promise.resolve({ data: { status: args.p_outcome, actual_seconds: 20, actual_amount_minor: 833, currency: "NGN" }, error: null });
        if (name === "jd_agent_web_search_reserve") {
          const queries = args.p_queries as string[];
          return Promise.resolve({ data: { reserved: options.exhausted ? [] : queries.map((query) => ({ id: `search-${++reservedIds}`, query })), used: options.exhausted ? 20 : 3, limit: 20 }, error: null });
        }
        if (name === "jd_agent_web_search_settle") return Promise.resolve({ data: (args.p_outcomes as unknown[]).length, error: null });
        return Promise.resolve({ data: null, error: null });
      },
    },
  };
}

async function runSpecialist(options: {
  role: "research_analyst" | "outreach_specialist";
  webSearch?: { key: string; perRun: number; businessDaily: number; platformDaily: number } | null;
  exhausted?: boolean;
  queries?: string[];
  report?: string;
  kit?: Record<string, unknown>;
}) {
  const original = globalThis.fetch;
  const requests: Body[] = [];
  const serpCalls: URL[] = [];
  const db = syntheticAdmin(options.role, { exhausted: options.exhausted });
  const toolEvents: Array<Record<string, unknown>> = [];
  const task = options.role === "outreach_specialist" ? OUTREACH_TASK : RESEARCH_TASK;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "serpapi.com") {
      serpCalls.push(url);
      const results = SERP_RESULTS[url.searchParams.get("q") || ""] || [];
      return new Response(JSON.stringify({ organic_results: results }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const body = JSON.parse(String((init as { body?: unknown } | undefined)?.body)) as Body;
    requests.push(body);
    const tool = forced(body);
    if (tool === "delegate_to_specialist_agent") return streamResponse(callStream(tool, { specialist: options.role, task }));
    if (tool === "plan_web_searches") return streamResponse(callStream(tool, { queries: options.queries || ["logistics companies Ikeja contact", "SME logistics market size Lagos"] }));
    if (tool === "save_outreach_kit") return streamResponse(callStream(tool, options.kit || {}));
    if (systemText(body).startsWith("You are the ")) return streamResponse(textStream(options.report || REPORT));
    return streamResponse(textStream("Start with Ikeja Freight. Shall I draft the follow-up?"));
  };
  try {
    await runAgent({
      message: `[JD APPROVED SPECIALIST RUN] Execute the exact approved task below.\n\nSpecialist: ${options.role}\nApproved allocation: 30 minutes\n\nApproved task:\n${task}`,
      history: [{ role: "user", content: task }],
      businessContext: "NaijaHaul Logistics · logistics · Lagos",
      context: { admin: db.admin, schoolId: "school-1", userId: "owner-1", role: "owner", conversationId: "conversation-1", runId: "run-1" },
      apiKey: "synthetic",
      model: "gemini-3.1-flash-lite",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      webSearch: options.webSearch === undefined ? { key: KEY, perRun: 3, businessDaily: 20, platformDaily: 60 } : options.webSearch,
      businessId: "biz-1",
      onToolEvent: async (event) => { toolEvents.push(event); },
    });
    const completed = toolEvents.find((event) => event.name === "delegate_to_specialist_agent" && event.status === "completed");
    assert(completed, "the specialist step completed");
    const result = JSON.parse(String(completed.toolOutput)).result;
    const specialist = requests.find((body) => systemText(body).startsWith("You are the ") && !forced(body));
    assert(specialist, "the specialist wrote a report");
    return { result, requests, serpCalls, rpcs: db.rpcs, pack: lastUserText(specialist), instructions: systemText(specialist) };
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("a research run plans its searches, reserves them, cites numbered sources and records them", async () => {
  const { result, requests, serpCalls, rpcs, pack, instructions } = await runSpecialist({ role: "research_analyst" });
  const plan = requests.find((body) => forced(body) === "plan_web_searches");
  assert(plan, "the searches are planned with a forced function call");
  equal(plan.max_tokens, 400, "a short planning call");
  assert(systemText(plan).includes("You plan Google searches"), "the planning instructions");
  assert(lastUserText(plan).includes("Size the market for same-day logistics"), "the brief goes to the planner");
  assert(lastUserText(plan).includes("NaijaHaul Logistics"), "the business goes to the planner");

  const reserve = rpcs.find((call) => call.name === "jd_agent_web_search_reserve");
  assert(reserve, "the searches are reserved first");
  equal([reserve.args.p_school, reserve.args.p_business, reserve.args.p_run], ["school-1", "biz-1", "run-1"], "reserved for this workspace, business and run");
  equal(reserve.args.p_queries, ["logistics companies Ikeja contact", "SME logistics market size Lagos"], "the planned queries");
  equal([reserve.args.p_business_limit, reserve.args.p_platform_limit], [20, 60], "with the configured allowances");
  equal(serpCalls.length, 2, "one SerpAPI request per reserved search");
  for (const url of serpCalls) {
    equal([url.searchParams.get("engine"), url.searchParams.get("gl"), url.searchParams.get("hl"), url.searchParams.get("num")], ["google", "ng", "en", "5"], "Google in Nigeria, in English");
    equal(url.searchParams.get("api_key"), KEY, "JD's platform key");
  }
  const settle = rpcs.find((call) => call.name === "jd_agent_web_search_settle");
  assert(settle, "the outcomes are recorded");
  equal(settle.args.p_outcomes, [{ id: "search-1", status: "success", results: 2 }, { id: "search-2", status: "success", results: 2 }], "each search's outcome");
  equal(rpcs.map((call) => call.name), ["jd_specialist_run_start", "jd_agent_web_search_reserve", "jd_agent_web_search_settle", "jd_specialist_run_settle"], "authorised, searched, settled");

  assert(pack.includes("Live web search results, retrieved "), "the specialist gets the results");
  assert(pack.includes("[S1] Ikeja Freight Ltd | Contact - https://ikejafreight.ng/contact"), "numbered, with the page address");
  assert(pack.includes("[S2] SME shipping in Lagos 2026 - https://research.example.ng/sme-shipping"), "results from each query take turns");
  assert(!pack.includes("Same page again."), "a page found twice is listed once");
  assert(!pack.includes(KEY), "the key never reaches the specialist");
  assert(instructions.includes("cite each fact you take from one by its number"), "told to cite them");

  equal(result.execution_scope, "reasoning_with_web_search", "the run records that it used live search");
  equal(result.sources.map((source: any) => source.n), [1, 2, 3], "three distinct sources");
  equal(result.sources[0], { n: 1, title: "Ikeja Freight Ltd | Contact", url: "https://ikejafreight.ng/contact" }, "sources keep a title and address");
  equal([result.web_search.status, result.web_search.results, result.web_search.used_today, result.web_search.daily_limit], ["used", 3, 5, 20], "what search did");
  equal(result.web_search.queries, ["logistics companies Ikeja contact", "SME logistics market size Lagos"], "the queries are recorded");
  equal(result.context_supplied.web_results, 3, "the audit trail counts the results supplied");
  assert(!JSON.stringify(result).includes(KEY), "the key is never recorded");
});

Deno.test("without JD's search key the run goes ahead without searching and says so", async () => {
  const { result, requests, serpCalls, rpcs, pack } = await runSpecialist({ role: "research_analyst", webSearch: null });
  equal(requests.filter((body) => forced(body) === "plan_web_searches").length, 0, "no planning call");
  equal(serpCalls.length, 0, "no provider request");
  equal(rpcs.map((call) => call.name), ["jd_specialist_run_start", "jd_specialist_run_settle"], "nothing reserved");
  assert(pack.includes("Live web search: not available for this run"), "the specialist is told to mark facts to confirm");
  equal(result.execution_scope, "reasoning_only_no_tools", "a reasoning-only run");
  equal(result.web_search.status, "unavailable", "the record says why");
  equal(result.sources, undefined, "no sources");
});

Deno.test("when the business has used its searches the run goes ahead and says why", async () => {
  const { result, serpCalls, pack } = await runSpecialist({ role: "research_analyst", exhausted: true });
  equal(serpCalls.length, 0, "nothing is searched past the allowance");
  assert(pack.includes("has used its live web searches for the last 24 hours"), "the specialist is told");
  equal([result.web_search.status, result.web_search.used_today, result.web_search.daily_limit], ["limit_reached", 20, 20], "the record says why");
});

Deno.test("an outreach run returns a kit the app can act on, without invented contacts", async () => {
  const { result, requests } = await runSpecialist({
    role: "outreach_specialist",
    queries: ["logistics companies Ikeja contact"],
    kit: {
      emails: [
        { label: "First email", subject: "Same-day delivery for {company}", body: "Hi {first_name}, we move parcels across Ikeja the same day. Can I send our rates?", wait_days: 0 },
        { subject: "Following up", body: "Hi {first_name}, just checking you saw my note about same-day delivery." },
        { subject: "x", body: "too short" },
      ],
      posts: [
        { channel: "whatsapp", text: "Same-day delivery across Ikeja. Message us for rates." },
        { channel: "twitter", text: "Same-day delivery across Ikeja #Lagos" },
        { channel: "myspace", text: "Not a channel" },
      ],
      prospects: [
        { name: "Ikeja Freight Ltd", website: "ikejafreight.ng", email: "info@ikejafreight.ng", phone: "+234 803 555 0101", why: "Ships daily in Ikeja", source: "S1" },
        { name: "Made Up Movers", email: "ceo@madeupmovers.ng", phone: "0809 000 0000", source: "S9" },
      ],
    },
  });
  const kitCall = requests.find((body) => forced(body) === "save_outreach_kit");
  assert(kitCall, "the kit is asked for with a forced function call");
  assert(lastUserText(kitCall).includes("[S1] Ikeja Freight Ltd | Contact"), "the kit call sees the numbered sources");
  assert(lastUserText(kitCall).includes("About 40,000 SMEs ship weekly"), "and the report");
  const kit = result.outreach_kit;
  assert(kit, "the run returns the kit");
  equal(kit.emails.map((email: any) => [email.label, email.subject, email.wait_days]), [["First email", "Same-day delivery for {company}", 0], ["Follow-up 1", "Following up", 3]], "usable emails, placeholders kept");
  equal(kit.posts, [{ channel: "whatsapp", text: "Same-day delivery across Ikeja. Message us for rates." }, { channel: "x", text: "Same-day delivery across Ikeja #Lagos" }], "known channels only; Twitter is X");
  equal(kit.prospects[0], { name: "Ikeja Freight Ltd", why: "Ships daily in Ikeja", website: "https://ikejafreight.ng/", email: "info@ikejafreight.ng", phone: "+234 803 555 0101", city: "", source: 1 }, "a contact shown in the sources is kept");
  equal([kit.prospects[1].email, kit.prospects[1].phone, kit.prospects[1].source], ["", "", null], "an invented email, phone and source are dropped");
  equal(result.execution_scope, "reasoning_with_web_search", "the outreach run searched");
});

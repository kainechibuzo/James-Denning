// The company builder: "JD, make me a million-dollar company" (December 2026).
//
//   1. Ideas. JD proposes three concrete companies (suggest_business_ideas).
//      The chat shows them as cards, each with a Build button. Nothing is
//      created yet: the owner chose one tap before anything is set up.
//   2. Build. Tapping Build sends LAUNCH_CONTROL_PREFIX with the chosen idea.
//      JD sets the company up in one step (launch_business: the business, the
//      decisions it saves, its JD Cloud tables and a launch checklist), then
//      writes the launch plan in the same reply.
//   3. Keep cooking. Under the plan the chat offers a Launch Manager: a
//      continuous Business Strategy Advisor hire that works through the launch
//      plan one part per round, with a quote the owner approves first.
//
// The Edge Function runtime uses this module; the chat uses the small
// jd-launch-control.mjs (the Build message and the idea cards). Pure: no I/O.

import {
  IDEA_COUNT, IDEA_FIELDS, LAUNCH_CONTROL_PREFIX, LAUNCH_MANAGER,
  buildLaunchControlPrompt, cleanIdea, cleanIdeas, parseLaunchControlPrompt, squash,
} from "./jd-launch-control.mjs";

export {
  IDEA_COUNT, IDEA_FIELDS, LAUNCH_CONTROL_PREFIX, LAUNCH_MANAGER,
  buildLaunchControlPrompt, cleanIdea, cleanIdeas, parseLaunchControlPrompt,
};

const BUSINESS_NOUN = "(?:company|companies|business|businesses|startup|start-up|venture|brand|side[ -]?hustle|hustle|empire|enterprise)";
// "Create a company profile" or "start a business plan" asks for a document.
const NOT_A_DOCUMENT = "(?!\\s+(?:profile|logo|name|names|website|site|page|email|account|policy|handbook|document|deck|plan|proposal|letter|registration|structure|chart|cards?|bank|number|address|details|overview|description|summary|report))";
const ARTICLE = "(?:a|an|one|some|my\\s+own|our\\s+own|me\\s+a|us\\s+a)";
// Up to five describing words ("profitable logistics", "million-dollar")
// between the article and the noun, never crossing "for my", "of the" ...:
// "make me a logo for my company" is not a company request.
const SPAN = "(?:(?!(?:for|of|about|to|with|my|our|your|their|his|her|the|this|that|on|in|at|from|by)\\b)[\\w$₦,.'’-]+\\s+){0,5}?";
const REQUEST_VERB = "(?:make|build|start|create|launch|give|want|need|get|run|own|grow|found|turn|set\\s*up)";
const BIG_MONEY = "(?:million[- ]dollars?|million[- ]naira|billion[- ]naira|\\$\\s?1\\s?m(?:illion)?|7[- ]figures?|six[- ]figures?|seven[- ]figures?)";

const IDEA_PATTERNS = [
  // "make me a million-dollar company", "build us a startup", "find me a business"
  new RegExp(`\\b(?:make|build|start|create|launch|set\\s*up|setup|give|find|get|cook\\s*up|open|run)\\s+(?:me|us)\\s+(?:(?:a|an|one|some)\\s+)?${SPAN}${BUSINESS_NOUN}\\b${NOT_A_DOCUMENT}`, "i"),
  // "I want to start a business", "help me build my own company", "let's launch a startup"
  new RegExp(`\\b(?:help\\s+me(?:\\s+to)?|i\\s+(?:want|wanna|would\\s+like|need|plan|hope)\\s+to|i'?m\\s+(?:trying|planning|looking|hoping)\\s+to|let'?s|can\\s+you|could\\s+you|will\\s+you|please)\\s+(?:start|build|launch|create|open|set\\s*up|run|own|make|grow)\\s+${ARTICLE}\\s+${SPAN}${BUSINESS_NOUN}\\b${NOT_A_DOCUMENT}`, "i"),
  // "start a logistics company in Lagos" (an instruction on its own)
  new RegExp(`^\\s*(?:(?:hey|hi|ok|okay)[,!]?\\s+)?(?:jd[,:!]?\\s+)?(?:please\\s+)?(?:start|build|launch|create|set\\s*up|open)\\s+(?:a|an|me\\s+a|us\\s+a)\\s+${SPAN}${BUSINESS_NOUN}\\b${NOT_A_DOCUMENT}`, "i"),
  // "what business should I start?"
  new RegExp(`\\bwhat\\s+(?:kind\\s+of\\s+|type\\s+of\\s+|sort\\s+of\\s+)?${BUSINESS_NOUN}\\s+(?:should|can|could|do\\s+you\\s+think)\\s+i\\s+(?:start|open|run|do|build|launch)\\b`, "i"),
  // "suggest a business I can start", "recommend us some business ideas"
  new RegExp(`\\b(?:suggest|recommend)\\s+(?:(?:me|us)\\s+)?(?:(?:a|an|some|three|3)\\s+)?${SPAN}(?:business|company|startup)(?:\\s+ideas?)?\\b${NOT_A_DOCUMENT}`, "i"),
  // "I want a million-dollar business", "turn this into a seven-figure company"
  new RegExp(`\\b${REQUEST_VERB}\\b[^.?!\\n]{0,40}?\\b${BIG_MONEY}\\s+${BUSINESS_NOUN}\\b`, "i"),
  // "make me a millionaire", "make me rich"
  /\bmake\s+(?:me|us)\s+(?:a\s+)?(?:millionaires?|rich|wealthy)\b/i,
];

// "Turn my business into a million-dollar company" is about a business the
// person already has ("start my own business" is not: "own" marks a new one).
const EXISTING_BUSINESS = /\b(?:grow|scale|expand|improve|fix|turn|take|transform|market|promote|help|get)\b[^.?!\n]{0,40}?\b(?:my|our|this)\s+(?:current\s+|existing\s+)?(?:business|company|startup|start-up|brand|shop|store|firm)\b(?!\s+ideas?\b)/i;

/**
 * Whether a message asks JD to come up with and build a company for the
 * person: `launch` is true for a request for a new company, false for one
 * about a business they already run.
 */
export function assessLaunchIntent(message) {
  const text = String(message || "").trim().replace(/[‘’ʼ]/g, "'");
  if (!text || text.startsWith("[")) return { launch: false, confident: false, existing: false };
  const asked = IDEA_PATTERNS.some((pattern) => pattern.test(text));
  const existing = asked && EXISTING_BUSINESS.test(text);
  return { launch: asked && !existing, confident: asked && !existing, existing };
}

// ---------------------------------------------------------------------------
// What launch_business sets up when JD gives less than it should.
// ---------------------------------------------------------------------------

// Four plan parts: the Launch Manager's quote is a report per part plus its
// final review, NGN 500 each (NGN 2,500).
export const LAUNCH_LIMITS = Object.freeze({ facts: 8, tables: 4, columns: 12, tasks: 12, planParts: 4 });
export const COLUMN_TYPES = Object.freeze(["text", "long_text", "number", "date", "email", "phone", "url", "select", "checkbox"]);

export const DEFAULT_LAUNCH_TABLES = Object.freeze([
  Object.freeze({
    name: "Orders",
    description: "Every order or job: who it is for, what it is, how much and where it stands.",
    columns: Object.freeze([
      { label: "Date", type: "date" },
      { label: "Customer", type: "text" },
      { label: "Item or service", type: "text" },
      { label: "Amount (₦)", type: "number" },
      { label: "Status", type: "select", options: ["New", "Paid", "Delivered", "Cancelled"] },
      { label: "Notes", type: "long_text" },
    ]),
  }),
  Object.freeze({
    name: "Products and prices",
    description: "What the business sells, what each costs it and what it charges.",
    columns: Object.freeze([
      { label: "Name", type: "text" },
      { label: "Price (₦)", type: "number" },
      { label: "Cost (₦)", type: "number" },
      { label: "Notes", type: "long_text" },
    ]),
  }),
]);

export const DEFAULT_LAUNCH_PLAN = Object.freeze([
  "Demand and pricing: a 10-question customer interview script, 20 places to find the first customers, price points and the margin to aim for",
  "Brand and launch copy: name check, tagline, a one-page website outline and launch posts",
  "First customers: an outreach plan with ready-to-send WhatsApp, Instagram and email messages",
  "Operations and 90-day targets: suppliers, the daily delivery or service routine, and a weekly scorecard with the three numbers to watch",
]);

/** A column key from its label: "Amount (₦)" → "amount", unique among `taken`. */
export function columnKey(label, taken = []) {
  const base = String(label || "")
    .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "c_$1").slice(0, 36) || "column";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) if (!used.has(`${base}_${n}`)) return `${base}_${n}`;
  return `${base}_x`;
}

/**
 * Columns JD Cloud accepts (keys from labels, known types, 1-30 choices), or [] when none are usable.
 * @param {unknown} raw
 * @param {number} [max]
 * @returns {Array<{ key: string, label: string, type: string, options?: string[] }>}
 */
export function cloudColumns(raw, max = LAUNCH_LIMITS.columns) {
  const taken = [];
  const out = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (out.length >= max) break;
    const label = squash(item?.label ?? item?.name, 60);
    if (!label) continue;
    const type = COLUMN_TYPES.includes(item?.type) ? item.type : "text";
    const key = columnKey(label, taken);
    const column = { key, label, type };
    if (type === "select") {
      const options = [...new Set((Array.isArray(item?.options) ? item.options : String(item?.options || "").split(","))
        .map((option) => squash(option, 40)).filter(Boolean))].slice(0, 30);
      if (options.length) column.options = options;
      else column.type = "text";
    }
    taken.push(key);
    out.push(column);
  }
  return out;
}

/**
 * Up to `max` tables with a name and usable columns; the defaults when none are given.
 * @param {unknown} raw
 * @param {number} [max]
 * @returns {Array<{ name: string, description: string, columns: Array<{ key: string, label: string, type: string, options?: string[] }> }>}
 */
export function launchTables(raw, max = LAUNCH_LIMITS.tables) {
  const seen = new Set(["contacts"]);
  const out = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (out.length >= max) break;
    const name = squash(item?.name, 60);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    const columns = cloudColumns(item?.columns);
    if (!columns.length) continue;
    seen.add(key);
    out.push({ name, description: squash(item?.description, 300), columns });
  }
  if (out.length) return out;
  return DEFAULT_LAUNCH_TABLES.slice(0, max).map((table) => ({ name: table.name, description: table.description, columns: cloudColumns(table.columns) }));
}

/**
 * The launch plan's parts for the Launch Manager: 3 or 4 short lines, or the defaults.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function launchPlanParts(raw) {
  const parts = [...new Set((Array.isArray(raw) ? raw : []).map((part) => squash(part, 220).replace(/^\d{1,2}[.)]\s*/, "")).filter((part) => part.length >= 8))]
    .slice(0, LAUNCH_LIMITS.planParts);
  return parts.length >= 3 ? parts : [...DEFAULT_LAUNCH_PLAN];
}

// ---------------------------------------------------------------------------
// The Launch Manager: a continuous hire offered after a launch.
// ---------------------------------------------------------------------------


/**
 * The hire brief: who it works for and its numbered plan (one part per round). At most 2,000 characters.
 * @param {string} businessName
 * @param {unknown} parts
 * @returns {string}
 */
export function launchManagerBrief(businessName, parts) {
  const name = squash(businessName, 120) || "this business";
  const list = launchPlanParts(parts);
  const head = `You are the Launch Manager for ${name}. Work through this launch plan one part per round, building on your earlier reports. Be concrete for a small business in Nigeria: real names, prices in naira and messages ready to send.`;
  let brief = head;
  list.forEach((part, index) => {
    const line = `\n${index + 1}. ${part}`;
    if ((brief + line).length <= 2000) brief += line;
  });
  return brief;
}

// ---------------------------------------------------------------------------
// What JD is told.
// ---------------------------------------------------------------------------

export const LAUNCH_POLICY = [
  "Company builder (for requests to make, start, build or find someone a business or company, with or without an idea, for example \"make me a million-dollar company\"):",
  "1. Research, then three ideas. If search_the_web is available, first search (up to 3 queries) for current demand, competitors and prices in their market. Then call suggest_business_ideas with exactly 3 distinct, concrete companies the person could start now: suited to their country and city (Nigeria and Lagos unless they say otherwise), a modest starting budget unless they give one, and any skills, sector or budget they mention. If they named an idea, make the three options three different ways to build it. For each give the name, a one-line pitch, the customers, how it makes money, the price, the maths to $1M a year (the naira figure and the exchange rate you assumed), the start-up cost, the time to the first sale and the biggest risk, and mark the one you recommend. Nothing is created until they tap Build.",
  "2. Then reply briefly: a short table comparing the three, which one you recommend and why (citing what the searches found as [S1], [S2]), your assumptions in one line, and: tap Build on the one you want and I'll set it up. Do not write the full plan yet, do not offer a specialist and do not ask questions.",
  `3. Build. When the message starts with ${LAUNCH_CONTROL_PREFIX}, call launch_business once with that idea: the business name, industry and a description of what it does, for whom and how it makes money; up to 8 key decisions to remember; up to 4 JD Cloud tables it needs besides Contacts (for example Orders, Products and prices, Suppliers, Deliveries) with their columns; a launch checklist of 6 to 12 tasks; and a launch plan of exactly 4 parts for the Launch Manager. Then, if search_the_web is available, run up to 3 searches to check competitors, prices and demand. Then write the launch plan: what was set up (one line), the business, the maths to $1M a year as a table, the first 7 days, a 90-day plan with weekly targets, ready-to-send drafts (a WhatsApp message, a social post and a short cold email) and the risks with a cheap way to test each. Cite search results as [S1], [S2].`,
  "4. After the build the chat shows a Launch Manager offer (a continuous hire that works through the launch plan one part per round, then pulls the parts together in a final review, priced at ₦500 a report: ₦2,500 for four parts and the review, within caps the owner approves) and the business's JD Cloud plan. Mention each in one line. Never claim the hire has started, the business is registered or funded, or that it has customers, and never promise $1M: show the maths and what has to be true.",
  "When someone in a business's chat asks you to set that business up, use launch_business with its business_id instead of creating a new one.",
].join("\n");

/**
 * This turn's company-builder instruction, and the tool JD must call first.
 * A Build message forces launch_business (when this chat's mode can create
 * things); a clear request for a new company forces suggest_business_ideas
 * (in a business's chat too: the ideas are for a separate business). Anything
 * else, including growing a business they already run, returns null.
 * @param {string} message
 * @param {{ canBuild?: boolean, inBusiness?: boolean, mode?: string }} [options]
 */
export function launchTurnGuidance(message, { canBuild = true, inBusiness = false, mode = "execute" } = {}) {
  const idea = parseLaunchControlPrompt(message);
  if (idea) {
    if (!canBuild) {
      return {
        kind: "build_blocked",
        idea,
        force: null,
        instruction: `Current turn specialist triage: DIRECT JD HANDLING (company builder, no specialist offer this turn). COMPANY BUILDER, BUILD. The owner tapped Build on "${idea.name}", but this chat is in ${mode === "ask" ? "Ask" : "Plan"} mode, which cannot create anything. Say in one line that setting it up needs Execute mode (the mode button next to the message box), then tap Build again; meanwhile write the launch plan for "${idea.name}" as step 3 describes, without claiming anything was set up.`,
      };
    }
    return {
      kind: "build",
      idea,
      force: "launch_business",
      instruction: `Current turn specialist triage: DIRECT JD HANDLING (company builder, no specialist offer this turn). COMPANY BUILDER, BUILD. The owner tapped Build on "${idea.name}" (${idea.pitch}). Call launch_business once now with this idea, then follow step 3 of the company builder. Do not suggest ideas again, do not offer a specialist and do not ask questions.`,
    };
  }
  if (assessLaunchIntent(message).launch) {
    return {
      kind: "ideas",
      force: "suggest_business_ideas",
      instruction: `Current turn specialist triage: DIRECT JD HANDLING (company builder, no specialist offer this turn). COMPANY BUILDER, IDEAS. Follow steps 1 and 2 of the company builder now: research if you can, call suggest_business_ideas with three ideas, then reply briefly. Create nothing yet, do not offer a specialist and do not ask questions.${inBusiness ? " This chat belongs to one of their businesses: the ideas are for a new company, and building one creates a separate business without changing this one." : ""}`,
    };
  }
  return null;
}

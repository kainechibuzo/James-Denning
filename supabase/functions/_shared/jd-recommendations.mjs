// Every JD reply ends with a short "Recommended next steps" list. The model
// writes its own (see the instructions); when it did not, this adds a safe,
// context-aware list so the section is never missing. Each step is written in
// the user's voice so the chat can show it as a one-tap prompt.

const HAS_SECTION = /(?:\*\*\s*recommended next steps\s*\*\*|^#{1,4}\s*recommended next steps\s*$)/im;

export function withRecommendations(text, { events = [], mode = "execute", hasBusiness = true } = {}) {
  const body = String(text || "").trim();
  if (!body) return body;
  if (HAS_SECTION.test(body)) return body;
  // Bare acknowledgements and short clarifying questions do not need suggestions.
  if (/^(?:ok(?:ay)?|thanks?|thank you|cool|great|lol|haha)[!. ]*$/i.test(body)) return body;
  if (body.length < 80 && /\?\s*$/.test(body)) return body;

  const done = new Set((Array.isArray(events) ? events : [])
    .filter((event) => event && event.status !== "failed" && event.status !== "outcome_unknown")
    .map((event) => String(event.name || "")));
  const steps = [];
  if (done.has("suggest_business_ideas") && !done.has("launch_business")) {
    steps.push("Build the idea I like best");
  }
  if (done.has("create_website_preview")) {
    steps.push("Change the colours or text on my website");
  }
  if (done.has("create_hiring_role")) {
    steps.push("Publish this hiring role");
  }
  if (done.has("create_business_cloud_table") || done.has("create_business_cloud_rows")) {
    steps.push("Add customers or orders to JD Cloud");
  }
  if (done.has("launch_business")) {
    steps.push("Draft a hiring role for my first team member");
    steps.push("Set up a JD Cloud table for my orders");
  }
  if (hasBusiness === false) {
    // Without a business, JD Cloud tables and hiring roles have nothing to attach to.
    return `${body}\n\n**Recommended next steps**\n${["Give me business ideas I can start", "Help me set up my business", "Show me what JD Cloud can do"].map((step) => `- ${step}`).join("\n")}`;
  }
  if (mode === "execute") {
    const general = [
      "Draft a hiring role for my team",
      "Set up a JD Cloud table for customers",
      "Create tasks for my launch checklist",
    ];
    for (const item of general) { if (steps.length >= 3) break; if (!steps.includes(item)) steps.push(item); }
  } else if (!steps.length) {
    return body;
  }
  const picked = [...new Set(steps)].slice(0, 3);
  if (!picked.length) return body;
  return `${body}\n\n**Recommended next steps**\n${picked.map((step) => `- ${step}`).join("\n")}`;
}

/** A short, friendly conversation title from the first message (for the sidebar). */
export function smartConversationTitle(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "Conversation";
  if (/^(?:thanks?|thank you|thx|cheers)\b[!. ]*$/i.test(clean)) return "Thanks";
  if (/^(?:hi+|hey+|hello+|yo+|hola|how far|how you dey|wass?up|what'?s up|sup)\b[!,.\s]*$/i.test(clean)) return "Casual greeting";
  if (clean.length <= 40 && /\b(?:hyd|how (?:are )?you|how you doing|how body|you good)\b/i.test(clean)) return "Casual greeting";
  const greet = clean.match(/^(?:hi+|hey+|hello+|yo+)[!,.\s]+(.+)$/i);
  if (greet && /^(?:bro+|bruh|man+|dude|boss|babe|sir|ma|fam|guys?|oga|abeg|my (?:guy|bro|friend))[!. ]*$/i.test(greet[1].trim())) return "Casual greeting";
  const phrase = greet ? greet[1] : clean;
  const title = phrase.replace(/[?!.]+$/g, "").split(" ").slice(0, 8).join(" ");
  return title.charAt(0).toUpperCase() + title.slice(1) || "Conversation";
}

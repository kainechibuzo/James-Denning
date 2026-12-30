// Edit one selected element with JD. Used by the "edit-element" action in
// jd-automation: the browser sends only the element HTML, its short location
// description, the instruction and the page design tokens. Never the whole page.
import { ELEMENT_EDIT_PROMPT } from "./jd-element-edit-prompt.mjs";

export const ELEMENT_HTML_LIMIT = 6000;
export const ELEMENT_RESPONSE_LIMIT = 20000;
export const ELEMENT_INSTRUCTION_LIMIT = 2000;

const UNSAFE_MARKUP = [
  /<\s*(script|iframe|object|embed|link|meta|base|form)\b/i,
  /\son[a-z]+\s*=/i,
  /javascript\s*:/i,
  /data\s*:\s*text\/html/i,
];

/** Same rule as reference.md section F: reject active or dangerous markup. */
export function isUnsafeElementHtml(html) {
  const value = String(html || "");
  return UNSAFE_MARKUP.some((rule) => rule.test(value));
}

/** Validate and shape the browser request for edit-element. */
export function normalizeElementEditRequest(payload) {
  // A numeric instruction of "0" is a real value: a truthiness check would lose it.
  const raw = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const instruction = typeof raw.instruction === "string" ? raw.instruction.trim().slice(0, ELEMENT_INSTRUCTION_LIMIT) : "";
  // A short instruction means at least two characters. A single character is a
  // keystroke, not a request. The check uses String.prototype.length so it
  // works for every character, including a single digit such as "0".
  if (typeof instruction !== "string" || instruction.length < 2) {
    return { error: "Give a short instruction for the selected element." };
  }
  const elementHtml = typeof raw.elementHtml === "string" ? raw.elementHtml.trim().slice(0, ELEMENT_HTML_LIMIT) : "";
  if (!elementHtml || !/^</.test(elementHtml)) return { error: "The selected element HTML is missing." };
  const description = typeof raw.description === "string" && raw.description.trim()
    ? raw.description.trim().replace(/\s+/g, " ").slice(0, 200)
    : "element";
  const sourceTokens = raw.tokens && typeof raw.tokens === "object" && !Array.isArray(raw.tokens) ? raw.tokens : {};
  const cleanList = (list, max, size) => (Array.isArray(list) ? list : [])
    .filter((item) => typeof item === "string")
    .map((item) => item.trim().slice(0, size))
    .filter(Boolean)
    .filter((item, index, all) => all.indexOf(item) === index)
    .slice(0, max);
  const tokens = {
    colors: cleanList(sourceTokens.colors, 12, 32),
    fonts: cleanList(sourceTokens.fonts, 8, 80),
  };
  return { ok: true, instruction, elementHtml, description, tokens };
}

/** Take the single replacement element out of the model text. */
export function extractElementReplacement(text) {
  let source = String(text || "").trim();
  if (!source) return { error: "The AI returned an empty answer. Nothing was changed." };
  const fenced = source.match(/```(?:html|htm)?\s*\n?([\s\S]*?)```/i);
  if (fenced) {
    source = fenced[1].trim();
  } else {
    const first = source.indexOf("<");
    const last = source.lastIndexOf(">");
    if (first > 0) source = source.slice(first);
    if (last >= 0 && last < source.length - 1) source = source.slice(0, last + 1);
    source = source.trim();
  }
  if (!source) return { error: "The AI returned an empty answer. Nothing was changed." };
  if (source.length > ELEMENT_RESPONSE_LIMIT) {
    return { error: "The AI response was too long. Nothing was changed." };
  }
  if (isUnsafeElementHtml(source)) {
    return { error: "The AI returned unsafe markup. Nothing was changed." };
  }
  if (/<\s*(?:html|head|body|style)\b/i.test(source)) {
    return { error: "The AI returned markup that is not a single element. Nothing was changed." };
  }
  return { html: source };
}

const defaultEnv = (name) => {
  try {
    return globalThis.Deno?.env?.get?.(name) || "";
  } catch {
    return "";
  }
};

function readModelText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : ""))
      .join("");
  }
  return "";
}

/**
 * Ask the configured JD model for one replacement element.
 * Returns { ok: true, type: "edit-element", html, description } or { error, status }.
 */
export async function requestElementEdit({
  admin,
  schoolId,
  payload,
  env = defaultEnv,
  fetchImpl = fetch,
} = {}) {
  const input = normalizeElementEditRequest(payload);
  if (input.error) return { error: input.error, status: 400 };

  const selectedProvider = String(env("JD_MODEL_PROVIDER") || "openrouter").toLowerCase();
  const isNvidiaNim = selectedProvider === "nvidia_nim" || selectedProvider === "nvidia-nim";
  const isWekoya = selectedProvider === "wekoya";
  if (!["openrouter", "nvidia_nim", "nvidia-nim", "wekoya"].includes(selectedProvider)) {
    return { error: "JD's website editor is not configured.", status: 503 };
  }
  let apiKey = isNvidiaNim ? env("NVIDIA_NIM_API_KEY")
    : isWekoya ? env("WEKOYA_API_KEY")
    : env("OPENROUTER_API_KEY");
  let byoModel = "";
  let byoBaseUrl = "";
  try {
    if (admin && schoolId) {
      const { data: keyRow } = await admin.from("jd_agent_keys")
        .select("provider,api_key,model,base_url").eq("school_id", schoolId).maybeSingle();
      if (keyRow && String(keyRow.provider || "") === selectedProvider && typeof keyRow.api_key === "string" && keyRow.api_key.trim()) {
        apiKey = keyRow.api_key.trim();
        if (typeof keyRow.model === "string") byoModel = keyRow.model.trim().slice(0, 80);
        if (typeof keyRow.base_url === "string") byoBaseUrl = keyRow.base_url.trim().slice(0, 200);
      }
    }
  } catch { /* workspace agent key is optional */ }

  let businessModel = "";
  let businessContext = "";
  const conversationId = typeof payload?.conversationId === "string" && /^[0-9a-f-]{36}$/i.test(payload.conversationId)
    ? payload.conversationId : "";
  if (admin && schoolId && conversationId) {
    try {
      const { data: convo } = await admin.from("jd_conversations")
        .select("business_id").eq("id", conversationId).eq("school_id", schoolId).maybeSingle();
      if (convo?.business_id) {
        const { data: biz } = await admin.from("jd_businesses")
          .select("name,industry,description,settings").eq("id", convo.business_id).eq("school_id", schoolId).maybeSingle();
        if (biz) {
          const settings = biz.settings && typeof biz.settings === "object" ? biz.settings : {};
          const parts = [];
          if (biz.name) parts.push(`business: ${String(biz.name).slice(0, 120)}`);
          if (biz.industry) parts.push(`industry: ${String(biz.industry).slice(0, 80)}`);
          if (biz.description) parts.push(`about: ${String(biz.description).replace(/\s+/g, " ").slice(0, 400)}`);
          if (settings.tone) parts.push(`tone: ${String(settings.tone).slice(0, 120)}`);
          businessContext = parts.join("; ").slice(0, 800);
          if (typeof settings.model === "string") businessModel = settings.model.trim().slice(0, 80);
        }
      }
    } catch { /* business context is optional */ }
  }

  const configuredModel = businessModel || byoModel || String(env("JD_MODEL_NAME") || "").trim()
    || (isWekoya ? "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning" : isNvidiaNim ? "" : "google/gemini-3.1-flash-lite");
  if ((isNvidiaNim || isWekoya) && !configuredModel) {
    return { error: "JD's website editor is not configured.", status: 503 };
  }
  const baseUrl = byoBaseUrl || (isNvidiaNim
    ? (String(env("NVIDIA_NIM_BASE_URL") || "").trim() || "https://integrate.api.nvidia.com/v1")
    : isWekoya
      ? (String(env("WEKOYA_BASE_URL") || "").trim() || "https://wekoya-api.wekoya.tech/v1")
      : (String(env("JD_MODEL_BASE_URL") || "").trim() || "https://openrouter.ai/api/v1"));
  if (!apiKey) return { error: "JD's website editor is not configured.", status: 503 };

  const requestBody = {
    model: configuredModel,
    temperature: 0.4,
    max_tokens: 2500,
    messages: [
      { role: "system", content: ELEMENT_EDIT_PROMPT },
      {
        role: "user",
        content: JSON.stringify({
          instruction: input.instruction,
          element_description: input.description,
          element_html: input.elementHtml,
          page_tokens: input.tokens,
          ...(businessContext ? { business_context: businessContext } : {}),
        }),
      },
    ],
  };
  let response;
  try {
    response = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": String(env("OPENROUTER_SITE_URL") || "https://james-denning.com"),
        "X-Title": "JAMES-DENNING",
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    return { error: "JD could not reach the website editor. Nothing was changed.", status: 502 };
  }
  if (!response.ok) {
    return { error: "JD could not edit the element right now. Nothing was changed.", status: 502 };
  }
  const data = await response.json().catch(() => null);
  const replacement = extractElementReplacement(readModelText(data));
  if (replacement.error) return { error: replacement.error, status: 422 };
  return { ok: true, type: "edit-element", description: input.description, html: replacement.html };
}

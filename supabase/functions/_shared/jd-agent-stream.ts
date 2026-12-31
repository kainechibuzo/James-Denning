import { createModelTokenFilter, stripModelControlTokens } from "./jd-model-text.mjs";

export type TextDeltaHandler = (delta: string) => void;

// Provider requests reject replayed conversation items whose tool-call
// arguments are not valid JSON, or whose call id / function name are missing.
// A malformed function_call can legitimately enter the transcript when the
// model emits broken arguments and the runtime answers "Invalid tool
// arguments"; replaying that item verbatim makes every subsequent request
// fail (chat-completions conversion throws, Responses API 400s), and the
// broken item survives checkpoints, so a retried run fails instantly. The
// transport boundary sanitises once: keep correlated items, replace unusable
// arguments with an empty object, drop items that cannot be correlated.
export function sanitiseModelConversationInput(items: unknown): unknown[] {
  if (!Array.isArray(items)) return [];
  const dropped = new Set<string>();
  const result: unknown[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const value = item as any;
    if (value.type === "function_call") {
      const callId = String(value.call_id || value.id || "");
      const name = String(value.name || "");
      if (!callId || !name) {
        if (callId) dropped.add(callId);
        continue;
      }
      let parsed: unknown;
      try { parsed = JSON.parse(String(value.arguments ?? "{}")); } catch { parsed = undefined; }
      const usable = Boolean(parsed) && typeof parsed === "object" && !Array.isArray(parsed);
      result.push(usable ? value : { ...value, arguments: "{}" });
      continue;
    }
    if (value.type === "function_call_output") {
      const callId = String(value.call_id || "");
      if (!callId || dropped.has(callId)) continue;
      result.push(value);
      continue;
    }
    result.push(value);
  }
  return result;
}

export class NonRetryableAgentResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableAgentResponseError";
  }
}

const malformedAgentResponse = (message: string) => new NonRetryableAgentResponseError(message);

export function responseOutputText(response: any): string {
  const clean = (value: string) => stripModelControlTokens(value).trim();
  if (typeof response?.output_text === "string") {
    const text = clean(response.output_text);
    if (text) return text;
  }
  const output = Array.isArray(response?.output) ? response.output : [];
  return clean(output
    .filter((item: any) => item?.type === "message" && Array.isArray(item.content))
    .flatMap((item: any) => item.content)
    .filter((part: any) => part?.type === "output_text" || part?.type === "text")
    .map((part: any) => typeof part.text === "string" ? part.text : "")
    .join("\n"));
}

export function shouldContinueResponse(response: any, continuationCount: number, maxContinuations = 2): boolean {
  return response?.status === "incomplete" &&
    response?.incomplete_details?.reason === "max_output_tokens" &&
    continuationCount < maxContinuations;
}

/** Consume OpenRouter Responses API SSE, exposing only user-visible text deltas. */
export async function readResponsesStream(
  body: ReadableStream<Uint8Array>,
  onTextDelta?: TextDeltaHandler,
): Promise<any> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResponse: any = null;
  let streamError: Error | null = null;
  const textFilter = createModelTokenFilter();

  const consumeLine = (raw: string) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let event: any;
    try { event = JSON.parse(payload); } catch { return; }
    if (event?.type === "response.output_text.delta" && typeof event.delta === "string") {
      const safe = textFilter.push(event.delta);
      if (safe) onTextDelta?.(safe);
      return;
    }
    if (event?.type === "response.completed" || event?.type === "response.incomplete") {
      finalResponse = event.response || null;
      return;
    }
    if (event?.type === "response.failed" || event?.type === "error") {
      streamError = new Error("Model provider reported a streamed response error");
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = -1;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        consumeLine(line);
        if (streamError) throw streamError;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeLine(buffer);
    if (streamError) throw streamError;
    const tail = textFilter.flush();
    if (tail) onTextDelta?.(tail);
    if (!finalResponse) throw new Error("Model stream ended without a terminal response event");
    return finalResponse;
  } finally {
    reader.releaseLock();
  }
}


export function responsesInputToChatMessages(input: unknown, instructions?: string): any[] {
  const messages: any[] = [];
  if (typeof instructions === "string" && instructions.trim()) messages.push({ role: "system", content: instructions });
  let pendingAssistantText = "";
  let pendingToolCalls: any[] = [];
  const flushAssistant = () => {
    if (!pendingAssistantText && !pendingToolCalls.length) return;
    messages.push({
      role: "assistant",
      content: pendingAssistantText || null,
      ...(pendingToolCalls.length ? { tool_calls: pendingToolCalls } : {}),
    });
    pendingAssistantText = "";
    pendingToolCalls = [];
  };
  for (const item of Array.isArray(input) ? input : []) {
    if (!item || typeof item !== "object") continue;
    const value = item as any;
    if (value.type === "function_call") {
      const id = String(value.call_id || value.id || "");
      const name = String(value.name || "");
      const args = String(value.arguments || "{}");
      if (!id || !name) throw malformedAgentResponse("Gemini tool-call history is missing its call ID or function name");
      let parsed: unknown;
      try { parsed = JSON.parse(args); } catch { throw malformedAgentResponse("Gemini tool-call history contains invalid arguments"); }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw malformedAgentResponse("Gemini tool-call arguments must be a JSON object");
      pendingToolCalls.push({ id, type: "function", function: { name, arguments: args }, ...(value.extra_content && typeof value.extra_content === "object" ? { extra_content: value.extra_content } : {}) });
      continue;
    }
    if (value.type === "message" && value.role === "assistant") {
      const text = Array.isArray(value.content)
        ? value.content.map((part: any) => typeof part?.text === "string" ? part.text : "").join("")
        : "";
      pendingAssistantText += text;
      continue;
    }
    if (value.role === "assistant") {
      pendingAssistantText += typeof value.content === "string" ? value.content : JSON.stringify(value.content ?? "");
      continue;
    }
    flushAssistant();
    if (value.type === "function_call_output") {
      const callId = String(value.call_id || "");
      if (!callId) throw malformedAgentResponse("Gemini tool output is missing its call ID");
      messages.push({ role: "tool", tool_call_id: callId, content: typeof value.output === "string" ? value.output : JSON.stringify(value.output ?? "") });
      continue;
    }
    if (value.role === "user" || value.role === "system") {
      const content = typeof value.content === "string" ? value.content : JSON.stringify(value.content ?? "");
      messages.push({ role: value.role, content });
    }
  }
  flushAssistant();
  return messages;
}

export function responsesToolsToChatTools(tools: unknown): any[] {
  return (Array.isArray(tools) ? tools : []).filter((tool: any) => tool?.type === "function").map((tool: any) => ({
    type: "function",
    function: {
      name: String(tool.name || ""),
      description: String(tool.description || ""),
      parameters: tool.parameters && typeof tool.parameters === "object" ? tool.parameters : { type: "object", properties: {} },
    },
  }));
}

/**
 * Convert a Responses-API `tool_choice` to the Chat Completions shape.
 * The runtime forces a tool with the Responses form `{type:"function", name}`;
 * Chat Completions (Gemini through OpenRouter or Google's OpenAI-compatible
 * endpoint) needs `{type:"function", function:{name}}` and rejects the
 * Responses form with HTTP 400 "tool_choice.function must be an object (got
 * undefined)". Passing it through unchanged failed every approved specialist
 * run on its first request (December 2026). Anything unrecognised falls back
 * to "auto": a malformed choice must never escalate into a forced tool call.
 */
export function responsesToolChoiceToChat(choice: unknown): unknown {
  if (typeof choice === "string") return ["auto", "none", "required"].includes(choice) ? choice : "auto";
  if (!choice || typeof choice !== "object" || Array.isArray(choice)) return "auto";
  const value = choice as Record<string, any>;
  if (value.type === "function") {
    const name = typeof value.function?.name === "string" ? value.function.name : typeof value.name === "string" ? value.name : "";
    return name.trim() ? { type: "function", function: { name: name.trim() } } : "auto";
  }
  return ["auto", "none", "required"].includes(value.type) ? value.type : "auto";
}

/** Read an OpenAI-compatible Chat Completions SSE stream and normalise it to the Responses shape JD consumes.
 * Used for Gemini (via Google's OpenAI-compatible endpoint), NVIDIA NIM, Wekoya,
 * and OpenRouter (Gemini models). The error messages say "model provider" because
 * the same function serves multiple providers with different finish_reason values. */
export async function readChatCompletionsStream(body: ReadableStream<Uint8Array>, onTextDelta?: TextDeltaHandler): Promise<any> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finishReason: string | null = null;
  let responseId: string | null = null;
  let model: string | null = null;
  const textFilter = createModelTokenFilter();
  const toolCalls = new Map<number, any>();
  const toolCallIds = new Map<string, number>();
  let nextToolIndex = 0;
  let usage: any = undefined;
  const consumeLine = (raw: string) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let chunk: any;
    try { chunk = JSON.parse(payload); } catch { throw malformedAgentResponse("Model returned a malformed streaming event"); }
    if (chunk.error) throw malformedAgentResponse("Model streamed response failed");
    responseId ||= chunk.id || null;
    model ||= chunk.model || null;
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta || {};
    if (typeof delta.content === "string" && delta.content) {
      content += delta.content;
      const safe = textFilter.push(delta.content);
      if (safe) onTextDelta?.(safe);
    }
    const toolCallParts = delta.tool_calls ?? [];
    if (!Array.isArray(toolCallParts)) throw malformedAgentResponse("Model returned an invalid tool-call fragment list");
    for (const part of toolCallParts) {
      const rawIndex = part?.index;
      let index: number | null = null;
      if ((typeof rawIndex === "number" || (typeof rawIndex === "string" && rawIndex.trim() !== ""))) {
        const parsedIndex = Number(rawIndex);
        if (Number.isInteger(parsedIndex) && parsedIndex >= 0) index = parsedIndex;
      }
      const callId = typeof part?.id === "string" && part.id.trim() ? part.id.trim() : "";
      if (index === null && callId) {
        const knownIndex = toolCallIds.get(callId);
        if (knownIndex !== undefined) index = knownIndex;
        else {
          while (toolCalls.has(nextToolIndex)) nextToolIndex += 1;
          index = nextToolIndex++;
        }
      }
      if (index === null) {
        if (toolCalls.size === 0) {
          while (toolCalls.has(nextToolIndex)) nextToolIndex += 1;
          index = nextToolIndex++;
        } else if (toolCalls.size === 1 && toolCallParts.length === 1) {
          index = toolCalls.keys().next().value as number;
        } else {
          throw malformedAgentResponse("Model returned a tool-call fragment without an index or call ID; parallel calls cannot be correlated safely");
        }
      }
      if (callId) {
        const knownIndex = toolCallIds.get(callId);
        if (knownIndex !== undefined && knownIndex !== index) {
          throw malformedAgentResponse("Model returned conflicting tool-call IDs and indexes");
        }
        toolCallIds.set(callId, index);
      }
      const current = toolCalls.get(index) || { id: "", type: "function", function: { name: "", arguments: "" } };
      // Some providers (e.g. Gemini 3) require this opaque provider payload to be replayed verbatim after tool execution.
      if (part.extra_content && typeof part.extra_content === "object") current.extra_content = part.extra_content;
      if (callId && current.id && current.id !== callId) {
        throw malformedAgentResponse("Model reused a tool-call index for different call IDs");
      }
      if (callId) current.id = callId;
      if (part.function?.name) current.function.name += part.function.name;
      if (part.function?.arguments) current.function.arguments += part.function.arguments;
      toolCalls.set(index, current);
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        consumeLine(line);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeLine(buffer);
    const tail = textFilter.flush();
    if (tail) onTextDelta?.(tail);
    const finalContent = stripModelControlTokens(content);
    if (!finishReason) throw malformedAgentResponse("Model stream ended without a terminal completion marker");
    // Normalise provider-specific finish_reason values to the canonical set.
    // NVIDIA NIM returns "eos" (end of sequence) or "end_turn" instead of "stop".
    // Other providers may return "content_filter" when output is filtered.
    const normalisedFinishReason = finishReason === "eos" || finishReason === "end_turn"
      ? "stop"
      : finishReason === "content_filter" ? "stop" : finishReason;
    if (!["stop", "tool_calls", "length"].includes(normalisedFinishReason)) throw malformedAgentResponse(`Model ended with an unsupported finish reason: ${finishReason}`);
    const calls = [...toolCalls.entries()].sort(([a], [b]) => a - b).map(([, call]) => {
      if (normalisedFinishReason === "length") return call;
      if (!call.id || !call.function.name || !call.function.arguments) throw malformedAgentResponse("Model returned an incomplete tool call");
      let args: unknown;
      try { args = JSON.parse(call.function.arguments); } catch { throw malformedAgentResponse("Model returned invalid tool-call arguments"); }
      if (!args || typeof args !== "object" || Array.isArray(args)) throw malformedAgentResponse("Model tool-call arguments must be a JSON object");
      return call;
    });
    if (!finalContent && !calls.length && normalisedFinishReason !== "length") throw malformedAgentResponse("Model stream ended without a readable response or tool call");
    if (normalisedFinishReason === "tool_calls" && !calls.length) throw malformedAgentResponse("Model reported tool calls but returned none");
    const output: any[] = [];
    if (finalContent) output.push({ type: "message", role: "assistant", content: [{ type: "output_text", text: finalContent }] });
    for (const call of calls) output.push({
      type: "function_call",
      call_id: call.id,
      name: call.function.name,
      arguments: call.function.arguments,
      ...(call.extra_content && typeof call.extra_content === "object" ? { extra_content: call.extra_content } : {}),
    });
    const status = normalisedFinishReason === "length" ? "incomplete" : "completed";
    return {
      id: responseId,
      model,
      status,
      ...(status === "incomplete" ? { incomplete_details: { reason: "max_output_tokens" } } : {}),
      output,
      output_text: finalContent,
      usage: usage ? {
        input_tokens: usage.prompt_tokens || 0,
        output_tokens: usage.completion_tokens || 0,
        total_tokens: usage.total_tokens || 0,
      } : undefined,
    };
  } finally {
    reader.releaseLock();
  }
}

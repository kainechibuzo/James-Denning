// Raw model control tokens (for example <|message|>, <|tool_call_begin|>,
// <| end |>, <|/tool_call|>, <tool_call>, </thinking>) are chat-template
// markers. Some providers leak them as plain text or inside tool-call
// arguments when the gateway does not parse the model's native format. They
// must never reach users, stored previews or saved website files.

const CONTROL_TOKEN_BODY = String.raw`<\|[^<>\n]{0,120}\|>|<\/?(?:tool_call|tool_calls|tool_call_begin|tool_call_end|tool_response|thinking|analysis|h:analysis)\b(?:\s[^<>]{0,120})?>?`;
const MODEL_CONTROL_TOKEN = new RegExp(CONTROL_TOKEN_BODY, "gi");
const MODEL_CONTROL_TOKEN_TEST = new RegExp(CONTROL_TOKEN_BODY, "i");
const CONTROL_TAG_NAMES = ["tool_call", "tool_calls", "tool_call_begin", "tool_call_end", "tool_response", "thinking", "analysis", "h:analysis"];

export function hasModelControlTokens(value, seen = new Set()) {
  if (typeof value === "string") return MODEL_CONTROL_TOKEN_TEST.test(value);
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => hasModelControlTokens(item, seen));
  return Object.values(value).some((item) => hasModelControlTokens(item, seen));
}

export function stripModelControlTokens(value) {
  return String(value ?? "").replace(MODEL_CONTROL_TOKEN, "");
}

/** Index of a trailing fragment that might still grow into a control token. */
function pendingTokenStart(text) {
  const start = text.lastIndexOf("<");
  if (start === -1 || text.length - start > 160) return -1;
  const tail = text.slice(start);
  if (tail.startsWith("<|")) return tail.includes("|>") ? -1 : start;
  if (tail.includes(">")) return -1;
  const tag = tail.match(/^<\/?([a-z_:]*)(?=[\s/]|$)/i);
  if (!tag) return -1;
  const name = tag[1].toLowerCase();
  return CONTROL_TAG_NAMES.some((candidate) => candidate.startsWith(name)) ? start : -1;
}

/**
 * Stateful filter for streaming text deltas. Removes control tokens even when
 * a token is split across streamed chunks, holding back only a plausible
 * prefix until it can be classified.
 */
export function createModelTokenFilter() {
  let pending = "";
  return {
    push(chunk) {
      pending += String(chunk ?? "");
      pending = pending.replace(MODEL_CONTROL_TOKEN, "");
      const start = pendingTokenStart(pending);
      if (start === -1) {
        const out = pending;
        pending = "";
        return out;
      }
      const out = pending.slice(0, start);
      pending = pending.slice(start);
      return out;
    },
    flush() {
      const rest = pending.replace(MODEL_CONTROL_TOKEN, "");
      pending = "";
      if (/^<\/?$/.test(rest)) return rest;
      if (/^<\|/.test(rest) || /^<\/?[a-z_:]+/i.test(rest)) return "";
      return rest;
    },
  };
}

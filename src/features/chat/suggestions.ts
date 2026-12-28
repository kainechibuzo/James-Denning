/** Split a JD reply into its body and the trailing "Recommended next steps" list. */
export function splitRecommendations(text: string): { body: string; steps: string[] } {
  const source = String(text ?? "").trim();
  if (!source) return { body: "", steps: [] };
  const match = source.match(/(?:^|\n)[ \t]*(?:\*\*|__)?[ \t]*recommended next steps[ \t]*(?:\*\*|__)?[ \t]*:?[ \t]*\n([\s\S]*)$/i);
  if (!match) return { body: source, steps: [] };
  const steps = match[1].split("\n")
    .map((line) => line.trim())
    .filter((line) => /^(?:[-*\u2022]|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^(?:[-*\u2022]|\d+[.)])\s+/, "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 3 && line.length <= 140)
    .slice(0, 4);
  if (!steps.length) return { body: source, steps: [] };
  return { body: source.slice(0, match.index).trim(), steps };
}

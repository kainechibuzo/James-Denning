/** Split a JD reply into its body and the trailing "Recommended next steps" list.
 *
 * The model now returns steps as a JSON array in a separate field (nextSteps),
 * not as prose. If that field is missing, fall back to parsing prose; if both
 * are missing, show no chips.
 */
export function splitRecommendations(text: string, nextSteps?: string[]): { body: string; steps: string[] } {
  if (nextSteps && nextSteps.length > 0) {
    const steps = nextSteps
      .map((s) => String(s ?? "").trim())
      .filter((s) => s.length >= 3 && s.length <= 140)
      .slice(0, 4);
    return { body: text, steps };
  }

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

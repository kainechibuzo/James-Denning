// Display-only currency helpers. All agentic-time prices are stored in minor units.
export const USD_NGN_DISPLAY_RATE = 1357.12;
export function formatMinorAsNaira(minor, currency = "NGN") {
  const code = String(currency || "NGN").toUpperCase();
  const value = (Number(minor) || 0) / 100;
  const naira = code === "USD" ? value * USD_NGN_DISPLAY_RATE : value;
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(naira);
}
export function formatNairaPerHourFromMinor(minor, currency = "NGN") {
  return `${formatMinorAsNaira(minor, currency)} / hour`;
}

// App-wide navigation requests from deep inside a screen (a chat card, a hire
// sheet) without threading a callback through every parent. AppDemo listens
// and opens the page; the page itself still checks the member's access.
export const OPEN_BILLING_EVENT = "jd:open-billing";

/** Ask the app to open the Billing page (where owners top up specialist credit). */
export function openBilling() {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof window.CustomEvent !== "function") return false;
  // The window's own CustomEvent, so the event belongs to the page it is sent on.
  window.dispatchEvent(new window.CustomEvent(OPEN_BILLING_EVENT));
  return true;
}

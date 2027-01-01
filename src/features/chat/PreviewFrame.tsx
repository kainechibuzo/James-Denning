// Standalone preview frame: receives HTML from the parent via postMessage,
// writes it into the document, and runs inline scripts under its own CSP.
// Mounted at /preview-frame. The parent posts { type: "set-preview-html", version: 1, html }.
// The CSP for this route is set via vercel.json header rule (allows 'unsafe-inline'
// for scripts because the preview HTML is trusted user-generated content, and
// connect-src is 'none' so scripts cannot make network requests from the preview).
import { useEffect } from "react";

export function PreviewFrame() {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only accept messages from our parent window (the app that owns this iframe).
      if (event.source !== window.parent) return;

      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type !== "set-preview-html") return;
      if (data.version !== 1) return;
      if (typeof data.html !== "string") return;

      // Write the received HTML into this document so inline scripts execute.
      // document.documentElement.innerHTML triggers script execution under the
      // frame's CSP (see vercel.json header rule for /preview-frame), whereas
      // document.write() is blocked by CSP script-src without 'unsafe-eval'.
      document.documentElement.innerHTML = data.html;
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return null;
}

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

      // Extract body content from the received HTML document and replace only
      // the body. Setting document.documentElement.innerHTML replaces the whole
      // document (dropping the message listener context) and scripts inserted
      // via innerHTML never execute. Replacing document.body preserves the
      // window/message listener, and recreating <script> tags via the DOM API
      // makes them execute under this frame's CSP ('unsafe-inline').
      const bodyMatch = data.html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const bodyContent = bodyMatch ? bodyMatch[1] : data.html;
      document.body.innerHTML = bodyContent;

      // Re-create <script> elements so they execute. Scripts inserted by
      // innerHTML are present in the DOM but never run; cloning them through
      // createElement/appendChild makes them execute under 'unsafe-inline'.
      document.querySelectorAll("script").forEach((oldScript) => {
        const script = document.createElement("script");
        if (oldScript.src) script.src = oldScript.src;
        if (oldScript.type) script.type = oldScript.type;
        if (oldScript.nonce) script.nonce = oldScript.nonce;
        script.textContent = oldScript.textContent;
        oldScript.parentNode?.replaceChild(script, oldScript);
      });
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return null;
}

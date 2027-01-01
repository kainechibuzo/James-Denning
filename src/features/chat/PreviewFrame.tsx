// Standalone preview frame: receives HTML from the parent via postMessage,
// writes it into the document, and runs inline scripts under its own CSP.
// Mounted at /preview-frame. The parent posts { type: "set-preview-html", version: 1, html }.
// CSP allows 'unsafe-inline' for scripts because the preview HTML is trusted
// user-generated content (the user's own project files), and connect-src is
// 'none' so scripts cannot make network requests from the preview frame.
import { useEffect, useRef } from "react";

export function PreviewFrame() {
  const initialized = useRef(false);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only accept messages from our parent window (the app that owns this iframe).
      if (event.source !== window.parent) return;

      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type !== "set-preview-html") return;
      if (data.version !== 1) return;
      if (typeof data.html !== "string") return;

      // Write the received HTML into this document. Inline scripts execute
      // under this frame's CSP (see vercel.json header rule for /preview-frame).
      document.open();
      document.write(data.html);
      document.close();
    };

    window.addEventListener("message", onMessage);
    initialized.current = true;
    return () => {
      initialized.current = false;
      window.removeEventListener("message", onMessage);
    };
  }, []);

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src data: blob: https:; connect-src 'none'; frame-src 'none'"
        />
        <title>Preview</title>
      </head>
      <body>
        <div id="preview-root" />
      </body>
    </html>
  );
}

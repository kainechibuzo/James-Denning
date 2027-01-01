/**
 * The in-preview editor bridge: the preview document runs inside a sandboxed
 * iframe (allow-scripts, no allow-same-origin) so the host cannot touch its DOM.
 * The host and the bridge talk only through postMessage with a small protocol.
 */

export const EDITOR_FONTS = [
  "Bricolage Grotesque",
  "Instrument Sans",
  "DM Serif Display",
  "Space Grotesk",
  "Source Serif 4",
  "JetBrains Mono",
] as const;

const FONT_QUERY =
  "family=Bricolage+Grotesque:opsz,wght@12..96,200..800&family=Instrument+Sans:wght@400..700&family=DM+Serif+Display&family=Space+Grotesk:wght@300..700&family=Source+Serif+4:opsz,wght@8..60,200..900&family=JetBrains+Mono:wght@100..800&display=swap";

export const EDITOR_FONT_LINK = `<link rel="stylesheet" data-editor-ui="true" href="https://fonts.googleapis.com/css2?${FONT_QUERY}">`;

/** Injected as the last child of <body> in edit mode. Accepts an optional CSP nonce. */
export function editorBridgeScript(nonce?: string): string {
  const nonceAttr = nonce ? ` nonce="${nonce}"` : "";
  return `<script data-editor-ui="true"${nonceAttr}>
(function () {
  var HOST = "site-editor-host";
  var ME = "site-editor";
  var selected = null;

  function ui(el) { el.setAttribute("data-editor-ui", "true"); return el; }

  var box = ui(document.createElement("div"));
  box.style.cssText = "position:fixed;pointer-events:none;border:2px solid #2563eb;z-index:2147483647;display:none;box-sizing:border-box";
  document.documentElement.appendChild(box);

  var hover = ui(document.createElement("div"));
  hover.style.cssText = "position:fixed;pointer-events:none;border:1px dashed #93c5fd;z-index:2147483646;display:none;box-sizing:border-box";
  document.documentElement.appendChild(hover);

  function pathOf(el) {
    var p = [];
    while (el && el !== document.body) {
      var i = 0, s = el;
      while ((s = s.previousElementSibling)) i++;
      p.unshift(i);
      el = el.parentElement;
    }
    return p;
  }
  function elAt(path) {
    var el = document.body;
    for (var i = 0; i < path.length; i++) {
      el = el && el.children[path[i]];
      if (!el) return null;
    }
    return el;
  }
  function place(node, el) {
    var r = el.getBoundingClientRect();
    node.style.display = "block";
    node.style.left = r.left + "px";
    node.style.top = r.top + "px";
    node.style.width = r.width + "px";
    node.style.height = r.height + "px";
  }
  function info(el) {
    var cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return {
      path: pathOf(el),
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || "").slice(0, 300),
      html: (el.outerHTML || "").slice(0, 6000),
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      styles: {
        fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
        fontStyle: cs.fontStyle, textDecorationLine: cs.textDecorationLine,
        color: cs.color, textAlign: cs.textAlign, backgroundColor: cs.backgroundColor
      }
    };
  }
  function send(type, data) {
    var m = data || {};
    m.source = ME; m.type = type;
    parent.postMessage(m, "*");
  }

  document.addEventListener("mouseover", function (e) {
    if (e.target === document.documentElement || e.target === document.body) { hover.style.display = "none"; return; }
    if (e.target.getAttribute && e.target.getAttribute("data-editor-ui")) return;
    place(hover, e.target);
  }, true);

  document.addEventListener("click", function (e) {
    if (e.target.getAttribute && e.target.getAttribute("data-editor-ui")) return;
    e.preventDefault(); e.stopPropagation();
    selected = e.target;
    place(box, selected);
    send("select", info(selected));
  }, true);

  document.addEventListener("submit", function (e) { e.preventDefault(); }, true);

  document.addEventListener("dblclick", function (e) {
    var el = e.target;
    if (el.children.length > 0) return;
    var old = el.innerText;
    el.setAttribute("contenteditable", "true");
    el.focus();
    function finish(commit) {
      el.removeAttribute("contenteditable");
      el.removeEventListener("blur", onBlur);
      el.removeEventListener("keydown", onKey);
      if (commit) send("text-edit", { path: pathOf(el), text: el.innerText });
      else el.innerText = old;
      place(box, el);
    }
    function onBlur() { finish(true); }
    function onKey(ev) {
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); finish(true); }
      if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
    }
    el.addEventListener("blur", onBlur);
    el.addEventListener("keydown", onKey);
  }, true);

  window.addEventListener("scroll", function () { if (selected) place(box, selected); }, true);
  window.addEventListener("resize", function () { if (selected) place(box, selected); });

  window.addEventListener("message", function (e) {
    if (e.source !== parent) return;
    var m = e.data;
    if (!m || m.source !== HOST || typeof m.type !== "string") return;

    if (m.type === "apply-style") {
      var el = elAt(m.path || []);
      if (!el) return send("error", { reason: "element not found" });
      var allowed = ["fontFamily","fontSize","fontWeight","fontStyle","textDecorationLine","color","textAlign","backgroundColor"];
      for (var k in m.styles) { if (allowed.indexOf(k) !== -1) el.style[k] = String(m.styles[k]); }
      place(box, el);
      send("changed", { path: m.path });
    }
    if (m.type === "replace-html") {
      var t = elAt(m.path || []);
      if (!t) return send("error", { reason: "element not found" });
      t.outerHTML = String(m.html);
      selected = null; box.style.display = "none";
      send("changed", { path: m.path });
    }
    if (m.type === "set-text") {
      var x = elAt(m.path || []);
      if (!x) return send("error", { reason: "element not found" });
      x.innerText = String(m.text);
      send("changed", { path: m.path });
    }
    if (m.type === "serialize") {
      var clone = document.documentElement.cloneNode(true);
      clone.querySelectorAll("[data-editor-ui]").forEach(function (n) { n.remove(); });
      clone.querySelectorAll("[contenteditable]").forEach(function (n) { n.removeAttribute("contenteditable"); });
      send("document", { html: "<!doctype html>\\n" + clone.outerHTML });
    }
  });

  send("ready", {});
})();
</script>`;
}

/** Backward-compatible constant (no nonce). */
export const EDITOR_BRIDGE_SCRIPT = editorBridgeScript();

export type EditorSelection = {
  path: number[];
  tag: string;
  text: string;
  html?: string;
  rect: { x: number; y: number; w: number; h: number };
  styles: Record<string, string>;
};

const ALLOWED_FROM_PREVIEW = ["ready", "select", "text-edit", "changed", "document", "error"];

export function isValidPreviewMessage(event: MessageEvent, iframeEl: HTMLIFrameElement | null): boolean {
  if (!iframeEl || event.source !== iframeEl.contentWindow) return false;
  const m = event.data;
  if (!m || typeof m !== "object") return false;
  if (m.source !== "site-editor") return false;
  if (!ALLOWED_FROM_PREVIEW.includes(m.type)) return false;
  if (m.type === "select" && !Array.isArray(m.path)) return false;
  if (m.type === "document" && typeof m.html !== "string") return false;
  if (m.type === "text-edit" && (!Array.isArray(m.path) || typeof m.text !== "string")) return false;
  return true;
}

export function sendToPreview(iframeEl: HTMLIFrameElement | null, message: Record<string, unknown>) {
  iframeEl?.contentWindow?.postMessage({ source: "site-editor-host", ...message }, "*");
}

/** Reject AI element edits that carry active or dangerous markup. */
export function isUnsafeAiMarkup(html: string): boolean {
  const value = String(html || "");
  return (
    /<\s*(script|iframe|object|embed|link|meta|base|form)\b/i.test(value) ||
    /\son[a-z]+\s*=/i.test(value) ||
    /javascript\s*:/i.test(value) ||
    /data\s*:\s*text\/html/i.test(value)
  );
}

/** Escape text for safe insertion into an attribute or link body. */
export function escapeEditorHtml(value: string): string {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

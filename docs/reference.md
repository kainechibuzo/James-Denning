The agent must follow these as written. Adapt names to the codebase, not behaviour.

### A. Preview CSP (one line, inserted as the first child of `<head>`)
```html
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
```

### A2. Iframe element
```html
<iframe
  title="Site preview"
  sandbox="allow-scripts"
  srcdoc="...full document string, with CSP meta and (in edit mode) the bridge..."
  style="width:100%;height:100%;border:0;background:#fff">
</iframe>
```
Never add `allow-same-origin` together with `allow-scripts`. Together they let the page remove its own sandbox.

### B. Bridge script (injected as the last child of `<body>` in edit mode)
```js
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
    parent.postMessage(m, "*");   // iframe origin is opaque, so "*" is required; never put secrets in messages
  }

  document.addEventListener("mouseover", function (e) {
    if (e.target === document.documentElement || e.target === document.body) { hover.style.display = "none"; return; }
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
    if (el.children.length > 0) return;          // only elements that contain just text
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
      send("document", { html: "<!doctype html>\n" + clone.outerHTML });
    }
  });

  send("ready", {});
})();
```
Note: the CSP meta tag and bridge are added by the host when building `srcdoc`. The serialized document must have the CSP meta stripped too (the host strips it with the same function that inserts it), otherwise it would be saved into the page.

### C. Host-side message validation
```js
const ALLOWED_FROM_PREVIEW = ["ready", "select", "text-edit", "changed", "document", "error"];

function isValidPreviewMessage(event, iframeEl) {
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

function sendToPreview(iframeEl, message) {
  iframeEl.contentWindow.postMessage({ source: "site-editor-host", ...message }, "*"); // opaque origin
}
```

### D. Fonts in the floating toolbar
Use exactly these 6 (they must also be loaded by the page, or the toolbar adds the Google Fonts `<link>` for the chosen one into the document head when applied): Bricolage Grotesque, Instrument Sans, DM Serif Display, Space Grotesk, Source Serif 4, JetBrains Mono. Allowed font URL host: fonts.googleapis.com.

### E. Floating toolbar position
```js
// iframeRect = iframeEl.getBoundingClientRect(); sel = message.rect  (relative to iframe viewport)
const left = iframeRect.left + sel.x;
const topAbove = iframeRect.top + sel.y - toolbarHeight - 8;
const top = topAbove >= iframeRect.top ? topAbove : iframeRect.top + sel.y + sel.h + 8;
// clamp left so the toolbar stays inside the window
```

### F. Unsafe-markup check for AI replacements
Reject the AI's HTML if any of these regular expressions match (case-insensitive):
```
/<\s*(script|iframe|object|embed|link|meta|base|form)\b/i
/\son[a-z]+\s*=/i
/javascript\s*:/i
/data\s*:\s*text\/html/i
```

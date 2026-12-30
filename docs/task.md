Goal: rebuild the website-preview screen of our SaaS so that a business owner can edit a generated website visually, with no code, and so that the sites our AI generates look distinctive instead of like templates.

Read these first, in this order:
1. ./docs/ui/current-editor.png (how it looks today: five stacked bars, blank grey preview)
2. ./docs/ui/target-editor.png (the editing style I want: click an element, floating toolbar)
3. ./docs/ui/target-chat.png (the chat style I want: quiet activity row, rounded composer)
4. ./docs/reference.md (reference code for the risky parts)
Describe each image to me in 3 to 5 lines before you start, so I know you saw it.

Rules for the whole task:
- Work in the phases below, in order. Sub-steps inside a phase are also in order.
- After every sub-step, give the report format from your instructions.
- After every phase, commit, then STOP and wait for me to say "next".
- Keep these working at all times: the Ask / Plan / Execute modes, the model selector, Download HTML, and everything outside the preview screen.
- Keep our app's existing colors and fonts for the app itself. Do not copy another product's logo, icon or name.

=====================================================================
PHASE 0: Verify the repo map (READ-ONLY. Do not edit, create or delete anything.)
=====================================================================
The repo was already explored. Your job is only to CONFIRM the facts below by opening each file, and report any that are wrong. Do not trust this list blindly.

REPO FACTS (project root: James-Denning-master, app name JAMES-DENNING, assistant "JD")
- Stack: React + Vite + TypeScript + Tailwind-style utility classes, Supabase edge functions (Deno) in supabase/functions, tests are Node scripts in scripts/*.mjs run with `node --test` (see package.json "test:*" scripts). Type check: `npm run typecheck`. Build: `npm run build`. Node 22.
- THE PREVIEW CARD: `WebsitePreview` in src/features/chat/LaunchCards.tsx (about lines 73 to 250). It contains, in order: a header (title `${website.title} · website preview`, the subtitle "Live preview only. It isn't published or connected to live services.", the "Hide code / Edit code" button and "Download HTML"), a row with the viewport toggle (`PREVIEW_VIEWPORTS`: desktop, tablet 768, mobile 390) and status text ("Live preview", "Up to 768px"), a split grid with the code pane (`CodeEditor`, header "Code editor · HTML / CSS", "Reset to JD's code", and an "Ask JD" input) and the preview, and inside the preview a fake browser bar (three dots, title, viewport label) above the `<iframe>`. `showCode` defaults to `true`, so the code pane takes about half the width. The iframe has `sandbox=""`, `loading="lazy"`, a fixed height `h-[min(72vh,720px)]`, and a fade-in animation class `jd-preview-iframe-ready` (src/index.css, line ~184).
- PREVIEW SECURITY (two copies that must stay in sync): `PREVIEW_CSP` in src/utils/website-preview.ts, and `policy` inside `createWebsitePreview` in supabase/functions/_shared/jd-website-preview.mjs. Both contain `script-src 'none'; font-src data:; img-src data:`.
- THE SANITIZER: `createWebsitePreview` in supabase/functions/_shared/jd-website-preview.mjs. It removes <script>, <iframe>, <object>, <embed>, <form>, <base>, <meta>, <link>, form inputs, `@import`, every `url(...)` except small data images, every href except "#..." and every src except data images. It also strips <html>, <head>, <body> and <!doctype>, then wraps what is left in a new shell: `<body>${body}</body>`. Because <title> and <style> are not removed, they end up INSIDE <body> (this is the double-title bug). Limit: `WEBSITE_PREVIEW_HTML_LIMIT = 32000` characters; `saveLatestWebsite` in src/utils/website-preview.ts also cuts drafts to 32000.
- THE GENERATION PROMPT: `websiteTurnGuidance` in supabase/functions/_shared/jd-website-preview.mjs. When the user edits a site it forces the tool `create_website_preview`; for a new site request it forces `create_site_project` (files index.html, styles.css, app.js, optional app.json) and it asks for "entrance transitions". It has no design process. The starter template `STARTER_WEBSITE` in src/utils/website-preview.ts is a centered dark header plus three white cards ("What we do", "Why choose us", "Contact").
- TWO PATHS EXIST: (1) the lightweight single-file preview (`WebsitePreview`, sanitized, no scripts, never published); (2) site projects (`CodeStudio` in src/features/chat/CodeStudio.tsx, file tree, preview iframe with `sandbox="allow-scripts"`, Publish via `invoke("sitePublish")`, published at james-denning.com.ng/sites/<slug>, contact forms save to JD Cloud).
- Composer: src/features/chat/ChatPanel.tsx (placeholder "Describe the outcome you want…", note "Execute mode still stops for approval on consequential actions."). "Suggested next steps": ChatPanel.tsx around line 411, parsed by src/features/chat/suggestions.ts from a "Recommended next steps" list in the reply text.
- KNOWN FAILING TESTS BEFORE ANY CHANGE: `node --test scripts/test-website-preview.mjs` gives 2 of 4 failing (test 1 and test 4 expect `create_website_preview` but the code now forces `create_site_project`). These failures existed before you started. Report them, do not "fix" them by weakening the tests; ask me whether the tests or the code should change.
- A SEPARATE BUG: in `WEBSITE_HOW_TO_REQUEST` (jd-website-preview.mjs) the regex literal uses `\\s` (double backslash) so it matches a literal backslash and never matches real text. How-to questions like "how do I make a website" are therefore not excluded. Note it in your report; fix it only when I say so.

0.1 Run `git status` and `git branch --show-current`. If there are uncommitted changes, stop and tell me.
0.2 Open each file named above. For each fact, answer CONFIRMED or WRONG (with the correction and line numbers).
0.3 Run `npm run typecheck` and `node --test scripts/test-website-preview.mjs`. Report the exact results.
0.4 Why did the preview look blank grey in the screenshot? Check the likely causes in this order and report evidence: (a) `loading="lazy"` plus the fade-in animation `jd-preview-iframe-ready` (the screenshot may have been taken before the iframe finished loading), (b) the iframe height or width being zero when `showCode` is open at Tablet width, (c) the srcDoc being empty. Do not fix yet.
0.5 Report as a table and STOP. Wait for "next".

=====================================================================
PHASE 1: One toolbar instead of five bars
=====================================================================
Today five bars sit above the preview. Replace them with ONE toolbar of 48px height, plus the preview, plus the composer.
Where: edit `WebsitePreview` in src/features/chat/LaunchCards.tsx. Keep the `viewport`, `showCode`, `draftHtml`, `previewHtml` state and the `askJd`, `download` functions. Reuse the existing `Button`, `cn` and lucide-react icons. Set `showCode` to `false` by default. Remove `heading ?? \`${website.title} · website preview\`` so only `website.title` is shown. Remove the three-dot fake browser bar and the `jd-preview-frame-pulse` element. Remove `loading="lazy"` from the iframe and replace the fixed `h-[min(72vh,720px)]` with a height that fills the card. Check where else `WebsitePreview` is used (search the repo) before changing its props.

Target layout (desktop):
  [conversation switcher ▾] [+ New]    <Site title> [Draft]    [Desktop | Tablet | Mobile]  <width hint>    [Code] [Download HTML] [Publish]
  --------------------------------------------------------------------------------------------------
  | preview (fills all remaining height)                                                           |
  --------------------------------------------------------------------------------------------------
  [ composer, docked at the bottom, one line tall until the user types more ]

Sub-steps (do them in this order, check after each):
1.1 Make the single toolbar container (a flex row, height 48px, centered vertically, 12px horizontal gap, horizontal padding 12px, bottom border 1px using the app's existing border color). Put the conversation switcher and "New" button in it. Do not delete the old bars yet.
1.2 Move the site title into the toolbar. Show it ONCE. The title today is "NaijaInvoice website preview · website preview". The suffix " website preview" appears twice: find where the title string is built and make it produce only the site name ("NaijaInvoice"). Add a small badge with the text "Draft" next to it (font 12px, rounded 999px, light background).
1.3 Remove the subtitle "Live preview only. It isn't published or connected to live services." from the card. The "Draft" badge replaces it. Put the full sentence in the badge's title attribute (tooltip) and aria-label.
1.4 Move the Desktop / Tablet / Mobile toggle into the toolbar. It stays a segmented control. Show the width hint ("Up to 768px" for Tablet, "Up to 480px" for Mobile, nothing for Desktop) as small muted text right of the toggle, only when that device is selected.
1.5 Move "Download HTML" into the toolbar as a secondary button. Add a "Code" button that toggles the code drawer (built in 1.7). Add a "Publish" button that for now is disabled with the tooltip "Coming in phase 6". Remove the old "Hide code" button.
1.6 Delete the fake browser window bar (three dots, repeated title, device label). The preview iframe should fill its container. If we show a device frame, it is only a thin 1px border with 12px rounded corners, no title bar.
1.7 Turn the code editor into a right-hand drawer, 420px wide, closed by default, opened by the Code button, closed by an X or Esc. Move "Reset to JD's code" into a "…" menu inside the drawer header. Remove the "Code editor · HTML / CSS" bar as a separate row.
1.8 Delete the old, now empty bars and any dead CSS. Make the preview area `flex: 1; min-height: 0` so it fills the remaining height. Dock the composer at the bottom (about 56px tall when empty, auto-grow to at most 160px).
1.9 Responsive: below 900px wide, the toolbar may wrap into two lines, but the title and device toggle must stay visible.
Acceptance (check each one and say PASS or FAIL):
 - At 1366x768 the preview is at least 65% of the viewport height (measure it: report the preview's pixel height and the viewport height).
 - The site title appears exactly once on the screen.
 - There is no fake browser bar.
 - The code drawer is closed on load and opens and closes with the button and with Esc.
 - Tab key reaches every toolbar control in a sensible order, and focus is clearly visible.
 - Build, type check, lint and tests pass.
Commit. STOP. Wait for "next".

=====================================================================
PHASE 2: Let generated sites run, safely
=====================================================================
Problem: the preview CSP has script-src 'none', so generated sites cannot be interactive (menus, toggles, calculators, demos), and font-src data: with the stripped <link> and @import means NO custom font can ever load, so every generated site falls back to system fonts. That is a main reason the sites look generic.
Where: change BOTH copies of the policy (`PREVIEW_CSP` in src/utils/website-preview.ts and `policy` in supabase/functions/_shared/jd-website-preview.mjs), the iframe `sandbox=""` in `WebsitePreview` to `sandbox="allow-scripts"`, and the sanitizer `createWebsitePreview`: keep `<link rel="stylesheet">` and `@import` ONLY when the URL host is exactly fonts.googleapis.com, keep inline <script> (it runs inside the sandbox with no network), and keep removing <iframe>, <object>, <embed>, <base> and remote images. Keep stripping `on*=` attributes only if you cannot keep the sandbox guarantee; I will decide, so STOP and ask me before relaxing the sanitizer. CodeStudio already uses `sandbox="allow-scripts"` for its preview (CodeStudio.tsx line ~351): copy that pattern. Update scripts/test-website-preview.mjs test 2 and 3 to match the new policy and add the tests below. Do not touch tests 1 and 4 without asking.
Sub-steps:
2.1 Locate where the preview HTML is passed to the iframe. Change the iframe so it uses `srcdoc` and `sandbox="allow-scripts"`. It must NOT have allow-same-origin, allow-top-navigation, allow-forms, allow-popups or allow-modals. Add a `title="Site preview"` attribute.
2.2 Change the CSP that is put into the preview document (a <meta http-equiv="Content-Security-Policy"> as the first child of <head>) to exactly the string in reference.md section A. It allows inline scripts and styles, Google Fonts, data: and blob: images, and blocks all network requests, frames, objects, forms and <base>.
2.3 Make sure the CSP meta is inserted by our code, once, even if the generated HTML already has its own CSP meta tag (remove the generated one first).
2.4 Write an automated test (use the repo's test runner) with two fixture pages:
    - page A has an inline script that sets document.title to "ran". Expect the script to run inside the sandbox.
    - page B has an inline script that tries `window.parent.document.body` inside try/catch and writes "blocked" or "allowed" into the page. Expect "blocked".
    If the test runner cannot execute iframes (jsdom limits), instead write the tests as a Playwright or similar browser test ONLY if the repo already uses one. If it does not, do the check manually in the browser with the dev server, and show me what you saw. Do not add a browser-test dependency without asking.
Acceptance:
 - A small interactive test page (a button that toggles a text) works in the preview.
 - The same page cannot read the parent page (the "blocked" result).
 - Fonts from Google Fonts still load in the preview.
Commit. STOP. Wait for "next".

=====================================================================
PHASE 3: Click to select, floating toolbar, retype in place
=====================================================================
Because the iframe has no allow-same-origin, the host page CANNOT read or change the iframe's DOM. All communication goes through postMessage with a small script (the "bridge") that we inject into the preview document. Use the protocol and code in reference.md sections B and C.
Sub-steps:
3.1 Create the bridge script as its own source file (for example `bridge.js` or a string module next to the preview code), following reference.md section B. Inject it into the preview document ONLY in edit mode, as the last child of <body>. Mark it with `data-editor-ui="true"`.
3.2 In the host, add a small module `editorBridge` with: `sendToPreview(message)`, a listener for messages from the preview, and the validation function in reference.md section C. The listener must ignore any message where `event.source !== iframe.contentWindow`, or where `message.source !== "site-editor"`, or whose `type` is not in the allowed list.
3.3 Selection: clicking inside the preview selects the element under the cursor. The bridge draws a 2px blue outline box (`#2563eb`) over it and posts a `select` message with: path (array of child indexes from body), tag name, up to 300 characters of text, the bounding rectangle, and these computed styles: fontFamily, fontSize, fontWeight, fontStyle, textDecorationLine, color, textAlign, backgroundColor. Clicks must not follow links or submit forms inside the preview in edit mode.
3.4 Hover: while the mouse moves, show a 1px dashed light-blue outline on the element under it.
3.5 Floating toolbar (host side, a React/Vue/etc. component in the app's own style): positioned just above the selected element's rectangle (if there is no room above, below it), computed from the iframe's own bounding box plus the element's rectangle. Controls, left to right: font family dropdown (the 6 fonts in reference.md section D), font size (number input, 8 to 200), bold, italic, underline, text color (color input), align (left, center, right), link (prompts for a URL, only for text elements), "Ask AI" button (disabled until phase 4). Each control is a real <button> or <input> with an aria-label, at least 36px hit area, focus visible.
3.6 Applying a change: the host sends `{source:"site-editor-host", type:"apply-style", path, styles:{...}}`. The bridge finds the element by path and sets `element.style[prop] = value`. For bold/italic/underline, toggle fontWeight 700/400, fontStyle italic/normal, textDecorationLine underline/none. The bridge replies with `changed`.
3.7 Retype in place: double-click on an element that contains only text makes it contentEditable and focused. On blur or Enter (without Shift), it stops editing and posts `text-edit` with the new innerText for that element. Escape cancels and restores the old text.
3.8 Saving: when the host needs the final HTML it sends `{type:"serialize"}`; the bridge clones the document, removes every element with `data-editor-ui`, removes `contenteditable` attributes and the selection outline, and replies `{type:"document", html: "<!doctype html>…"}`. The host stores that as the page source. NEVER save the document with the bridge script or outline inside it.
3.9 History: keep an undo stack and a redo stack of full-document HTML strings in the host, capped at 50. After every change (style, text edit), request a serialize and push it. Add Undo and Redo buttons to the toolbar and bind Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (only when focus is not inside a text input). Restoring a state replaces the iframe's srcdoc and re-injects the bridge, then re-selects nothing.
3.10 Edit mode toggle: add an "Edit" / "Preview" switch in the toolbar. In Preview mode the bridge is not injected and the site behaves normally (links work, scripts run). Default is Edit.
Acceptance (do this exact sequence in the browser and report PASS or FAIL for each line):
 - Click the main headline. A blue outline appears around it and the floating toolbar appears above it.
 - Change the color and the size. The headline updates in the preview.
 - Double-click the headline, retype it, press Enter. The new text shows.
 - Press Undo twice. The headline returns to the original text, then the original color.
 - Press Redo once.
 - Switch to Preview mode. Links and the interactive demo work. Switch back to Edit.
 - Open the saved source (Code drawer). It contains the new headline, and does NOT contain `data-editor-ui`, `contenteditable`, or the bridge script.
 - Build, type check, lint, tests pass.
Commit. STOP. Wait for "next".

=====================================================================
PHASE 4: Ask AI on the selected element
=====================================================================
Sub-steps:
4.1 Enable the "Ask AI" button in the floating toolbar. Clicking it opens a small text box under the toolbar: placeholder "What should change?", a send button, Esc to close.
4.2 On send, call our existing generation endpoint (find it in phase 0, item j) with a NEW request type "edit-element" that carries: the selected element's outerHTML (cap at 6000 characters), a one-line description of where it is (build it from the tag name and nearest section id, e.g. "h1 in section#hero"), the user's instruction, and the page's design tokens (the CSS colors and font names used in the page, if you can read them from the saved source). Do NOT send the whole page.
4.3 The server-side prompt for this request type (put it in a separate prompt file next to the generator prompt) must say: "Return ONLY the replacement HTML for this one element. Keep the same tag unless the instruction needs a different one. Keep inline styles. Do not add <html>, <head>, <body>, <style> or <script>. Do not change anything outside this element."
4.4 Apply the result: the host sends `{type:"replace-html", path, html}` to the bridge. The bridge replaces the element's outerHTML. Before applying, the host checks the returned string: it must not contain <script, <iframe, <object, <embed, on*= event attributes, or javascript: URLs. If it does, reject it and show "The AI returned unsafe markup. Nothing was changed."
4.5 Push the change to the undo stack like any other edit.
4.6 Activity row: while waiting, show in the chat panel ONE line: a small icon, the label "Editing h1 in hero", a live timer "4s", and an expand arrow that shows the request and response details. When done, the label changes to "Edited h1 in hero · 6s". On error: "Couldn't edit h1 in hero" and the error reason in the expanded details.
4.7 Handle: network error, empty response, response over 20000 characters, and the user pressing Esc during the wait (cancel the request).
Acceptance:
 - Select a paragraph, ask "make this shorter". Only that paragraph changes. Undo restores it.
 - Select the headline, ask "make it bolder and add a line break after the first sentence". Only the headline changes.
 - A response containing <script> is rejected (test with a mocked response).
Commit. STOP. Wait for "next".

=====================================================================
PHASE 5: Stop wrapping the model's HTML in a page shell
=====================================================================
Problem: the pasted code shows a page shell around the model's output: a second <title> inside <body> and the model's <style> inside <body>.
Where: `createWebsitePreview` in supabase/functions/_shared/jd-website-preview.mjs removes <html>, <head>, <body> and <!doctype>, then builds `<!doctype html><html lang="en"><head>…<title>${cleanTitle}</title></head><body>${body}</body></html>`. Fix it by parsing out the model's <head> content (its <style> blocks, allowed font <link>s) and putting them into the new <head>, and keeping only the body content in <body>. Do not use regex on the whole document for this if the repo already has an HTML parser dependency (check package.json and supabase/functions import maps); if not, write a small, tested function and keep the existing sanitizing rules.
Sub-steps:
5.1 In the code found in phase 0 item i, make the generation step store the model's reply as a COMPLETE HTML document without wrapping it. Extract the document: if the reply is inside a markdown code fence, strip the fence; if there is text before <!doctype or after </html>, drop it.
5.2 Validate the reply: it must contain <!doctype html> (case-insensitive), <html, <head>, <title> inside <head>, and <body>. If not, retry the generation once with the extra instruction "Return one complete HTML document starting with <!doctype html>". If it still fails, show an error to the user and keep the previous version.
5.3 Migration for old saved pages that are fragments (no <!doctype>): wrap them once when loaded, in a valid shell (doctype, html lang, head with meta charset, meta viewport and the fragment's <title> and <style> moved into head if present, body with the rest). Add a unit test with a fragment like the one in the pasted example (a <title> and <style> inside body).
Acceptance:
 - A newly generated page has exactly one <title>, it is inside <head>, and the page's <style> blocks are inside <head>.
 - The migration test passes.
Commit. STOP. Wait for "next".

=====================================================================
PHASE 6: Publish and next steps
=====================================================================
6.1 Publish button: find existing deploy or hosting code. If it exists, wire the button to it with a confirmation dialog: "Publish <site title>? It will be public at <url>." If none exists, build the button, the dialog, and a stub endpoint that returns a fake URL like https://example.invalid/<slug>, and label everything in the UI and in your report as "STUB".
6.2 While publishing show a progress state on the button and disable it. On success show the URL with a Copy button. On failure show the reason.
6.3 "Suggested next steps": the assistant currently ends replies with plain text such as "Create a full site project with index.html, styles.css, app.js", "Add a lead capture form". Replace the text list with 2 or 3 clickable chips under the reply (rounded, 14px font). Clicking a chip puts its text into the composer, focused, ready to send. The model must return the steps as a JSON array in a separate field, not as prose: find where the reply is parsed and add the field. If the field is missing, show no chips.
Acceptance:
 - Publish works (or the stub is clearly labelled).
 - A reply shows chips, not a text list. Clicking a chip fills the composer.
Commit. STOP. Wait for "next".

=====================================================================
PHASE 7: Chat panel look
=====================================================================
Match ./docs/ui/target-chat.png in structure. Keep our own colors, icon and name.
7.1 User messages: right-aligned, max width 80% of the panel, 16px radius, slightly lighter surface than the page, 12px/16px padding.
7.2 Assistant messages: no box, plain text, 16px font, line-height 1.55, max line length about 70 characters.
7.3 Activity line (used for "Creating index.html", "Editing h1 in hero", etc.): a single line, 14px, muted color, with a small icon on the left, label, a live timer ("13s", updating every second, stops when done), and a ">" expand arrow on the right. Expanded, it shows details in a monospace block capped at 240px height with scroll. Never print raw tool logs in the main message flow.
7.4 Composer: large rounded box (radius 20px), soft shadow, send button INSIDE the box at the bottom right, attach/@/mic icons bottom left, the Ask | Plan | Execute segmented control and model selector inside the box bottom row. One line tall when empty, grows to 160px, then scrolls. Enter sends, Shift+Enter adds a line.
7.5 Reduced motion: no animations except the timer text, and respect prefers-reduced-motion.
Acceptance: compare a screenshot to target-chat.png and list each element as PASS or FAIL.
Commit. STOP. Wait for "next".

=====================================================================
PHASE 8: Use the new site-generator prompt
=====================================================================
./prompts/site-generator.md holds the new system prompt for generating sites.
8.1 The generation instructions live in the two long strings in `websiteTurnGuidance` (supabase/functions/_shared/jd-website-preview.mjs): one for editing (`create_website_preview`) and one for new projects (`create_site_project`). Edge functions cannot read arbitrary repo files at runtime, so put the generator prompt in a module (for example supabase/functions/_shared/jd-site-design-prompt.mjs exporting a string) generated from ./prompts/site-generator.md by a small script, and append it to the instruction strings. Keep the tool-call rules from the existing strings (code only in the tool call, never in the chat reply, no questions). Remove the request for "entrance transitions". Note the generator prompt asks for ONE HTML document, while `create_site_project` wants index.html, styles.css and app.js: adapt the output-contract part for the project path (CSS in styles.css, scripts in app.js, fonts via a <link> in index.html) and keep the one-document contract for the preview path. Also replace `STARTER_WEBSITE` in src/utils/website-preview.ts with a start page that is not the three-cards template.
8.2 After generation, run a quality check on the returned HTML and retry ONCE (with the failed rule named in the retry message) if any of these fail:
    - no <title> in <head>
    - contains "lorem ipsum" (any case)
    - contains any of these phrases inside h1, h2 or h3: "Get Paid Faster", "Unlock", "Elevate your", "Seamless", "Supercharge", "Revolutionize"
    - the string "Start Free Trial" appears more than twice
    - fewer than 3 distinct font-size values in inline styles or CSS
    - it contains <img src="http (remote image URLs)
    - no <meta name="viewport">
8.3 Generate one test site from ./docs/ui/test-brief.txt. Show screenshots at 1366px and 390px widths. Compare to the checklist at the end of ./prompts/site-generator.md and report PASS or FAIL for each line.
Acceptance: the test site passes the checklist or you list exactly which lines fail and why.
Commit. Final report: list every phase, what changed, what is stubbed, and what you recommend next.

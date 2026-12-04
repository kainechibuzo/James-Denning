import { useEffect, useState } from "react";
import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import jsonLang from "highlight.js/lib/languages/json";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import cssLang from "highlight.js/lib/languages/css";
import markdownLang from "highlight.js/lib/languages/markdown";
import "highlight.js/styles/github.css";

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("py", python);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("json", jsonLang);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("css", cssLang);
hljs.registerLanguage("markdown", markdownLang);
hljs.registerLanguage("md", markdownLang);

export function renderInlineMarkdown(text, keyPrefix) {
 const nodes = []; const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g; let last = 0; let match;
 while ((match = regex.exec(text)) !== null) {
 if (match.index > last) nodes.push(text.slice(last, match.index));
 const token = match[0]; const key = `${keyPrefix}-${match.index}`;
 if (token.startsWith("**")) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
 else if (token.startsWith("`")) nodes.push(<code key={key} className="jd-inline-code">{token.slice(1, -1)}</code>);
 else nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
 last = match.index + token.length;
 }
 if (last < text.length) nodes.push(text.slice(last));
 return nodes.length ? nodes : text;
}

let katexAssets;
function loadKatexAssets() {
 if(!katexAssets)katexAssets=Promise.all([import("katex"),import("katex/dist/katex.min.css")]).then(([module])=>module.default).catch(error=>{katexAssets=null;throw error;});
 return katexAssets;
}

export function MathBlock({ expression, display = false }) {
 const [rendered, setRendered] = useState(null);
 useEffect(() => {
 let active = true;
 loadKatexAssets().then(katex => { if (active) setRendered(katex.renderToString(expression, { displayMode: display, throwOnError: false })); }).catch(() => { if (active) setRendered(null); });
 return () => { active = false; };
 }, [expression, display]);
 if (!rendered) return <code className="jd-math-fallback">{display ? `$$${expression}$$` : `$${expression}$`}</code>;
 return <span className={display ? "jd-math-display" : "jd-math-inline"} dangerouslySetInnerHTML={{ __html: rendered }} />;
}

export function CodeBlock({ language, code }) {
 const [copied, setCopied] = useState(false);
 const lang = language?.trim().toLowerCase() || "text";
 let highlighted;
 try { highlighted = hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : hljs.highlightAuto(code).value; } catch { highlighted = null; }
 const copy = async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard may be unavailable in embedded previews */ } };
 return (
 <div className="jd-code-block">
 <div className="jd-code-toolbar"><span>{lang}</span><button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button></div>
 <pre><code className={`hljs language-${lang}`} dangerouslySetInnerHTML={highlighted !== null ? { __html: highlighted } : undefined}>{highlighted === null ? code : undefined}</code></pre>
 </div>
 );
}

export function renderMessageContent(content, keyPrefix = "response") {
 const blocks = []; const regex = /```([\w-]+)?\n?([\s\S]*?)```/g; let last = 0; let match;
 while ((match = regex.exec(content)) !== null) {
 if (match.index > last) blocks.push({ type: "text", value: content.slice(last, match.index) });
 blocks.push({ type: "code", language: match[1], value: match[2].replace(/\n$/, "") }); last = match.index + match[0].length;
 }
 if (last < content.length) blocks.push({ type: "text", value: content.slice(last) });
 if (!blocks.length) blocks.push({ type: "text", value: content });
 return blocks.map((block, blockIndex) => {
 const key = `${keyPrefix}-block-${blockIndex}`;
 if (block.type === "code") return <CodeBlock key={key} language={block.language} code={block.value} />;
 const lines = block.value.split("\n"); const elements = []; let paragraph = []; let list = []; let table = []; let quote = [];
 const flushParagraph = () => { if (paragraph.length) { const text = paragraph.join(" "); elements.push(<p key={`${key}-p-${elements.length}`}>{renderInlineMarkdown(text, `${key}-p-${elements.length}`)}</p>); paragraph = []; } };
 const flushList = () => { if (list.length) { const ordered = list[0].ordered; const Tag = ordered ? "ol" : "ul"; elements.push(<Tag key={`${key}-list-${elements.length}`}>{list.map((item, i) => <li key={i}>{renderInlineMarkdown(item.text, `${key}-li-${elements.length}-${i}`)}</li>)}</Tag>); list = []; } };
 const flushQuote = () => { if (quote.length) { elements.push(<blockquote key={`${key}-quote-${elements.length}`}>{quote.map((line, i) => <p key={i}>{renderInlineMarkdown(line, `${key}-quote-${elements.length}-${i}`)}</p>)}</blockquote>); quote = []; } };
 const flushTable = () => {
 if (table.length < 2) { table.forEach(line => paragraph.push(line)); table = []; return; }
 const parseRow = line => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
 const headers = parseRow(table[0]); const rows = table.slice(2).map(parseRow);
 elements.push(<div className="jd-table-wrap" key={`${key}-table-${elements.length}`}><table><thead><tr>{headers.map((cell, i) => <th key={i}>{renderInlineMarkdown(cell, `${key}-th-${i}`)}</th>)}</tr></thead><tbody>{rows.map((row, ri) => <tr key={ri}>{row.map((cell, ci) => <td key={ci}>{renderInlineMarkdown(cell, `${key}-td-${ri}-${ci}`)}</td>)}</tr>)}</tbody></table></div>); table = [];
 };
 const flushAll = () => { flushParagraph(); flushList(); flushQuote(); flushTable(); };
 lines.forEach((line, lineIndex) => {
 const trimmed = line.trim();
 if (!trimmed) { flushAll(); return; }
 if (/^\|.*\|$/.test(trimmed)) { flushParagraph(); flushList(); flushQuote(); table.push(trimmed); return; }
 flushTable();
 const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
 if (heading) { flushParagraph(); flushList(); flushQuote(); const Tag = `h${Math.min(heading[1].length + 2, 6)}`; elements.push(<Tag key={`${key}-h-${lineIndex}`}>{renderInlineMarkdown(heading[2], `${key}-h-${lineIndex}`)}</Tag>); return; }
 const listMatch = trimmed.match(/^([-*]|\d+\.)\s+(.+)$/);
 if (listMatch) { flushParagraph(); flushQuote(); list.push({ text: listMatch[2], ordered: /^\d+\./.test(listMatch[1]) }); return; }
 flushList();
 if (trimmed.startsWith(">")) { flushParagraph(); quote.push(trimmed.replace(/^>\s?/, "")); return; }
 flushQuote();
 const math = trimmed.match(/^\$\$([^$]+)\$\$$/);
 if (math) { flushParagraph(); elements.push(<MathBlock key={`${key}-math-${lineIndex}`} expression={math[1]} display />); return; }
 if (/^\$[^$]+\$$/.test(trimmed)) { flushParagraph(); elements.push(<MathBlock key={`${key}-math-${lineIndex}`} expression={trimmed.slice(1, -1)} />); return; }
 paragraph.push(trimmed);
 });
 flushAll();
 return <div className="jd-rich-response" key={key}>{elements}</div>;
 });
}

export function friendlyActivityLabel(event) {
 const key = event?.tool_name || event?.type || event?.status || "activity";
 const labels = {
 working: "Working on your request",
 complete: "Completed",
 responded: "Response ready",
 failed: "Needs attention",
 awaiting_approval: "Approval needed",
 awaiting_event_approval: "Approval needed",
 approval_granted: "Approval recorded",
 task_updated: "Plan updated",
 };
 if (labels[key]) return labels[key];
 if (event?.tool_name) {
 const name = event.tool_name.replace(/^(jd_agent_|jd_|supabase_)/, "").replaceAll("_", " ");
 return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
 }
 return String(key).replaceAll("_", " ");
}

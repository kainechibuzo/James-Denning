import React, {useEffect, useLayoutEffect, useRef, useState} from "react";
import { Check } from "lucide-react";
import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import jsonLanguage from "highlight.js/lib/languages/json";
import sql from "highlight.js/lib/languages/sql";
import bash from "highlight.js/lib/languages/bash";
import xml from "highlight.js/lib/languages/xml";
import cssLanguage from "highlight.js/lib/languages/css";
for (const [name,language] of Object.entries({javascript,typescript,python,json:jsonLanguage,sql,bash,html:xml,css:cssLanguage})) hljs.registerLanguage(name,language);

function renderInlineMarkdown(value, keyPrefix = "inline") {
  const tokenPattern = /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|~~[^~]+~~|\x60[^\x60]+\x60|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"')]+)/g;
  return String(value || "").split(tokenPattern).filter(Boolean).map((part, index) => {
    const key = keyPrefix + "-" + index;
    if (part.startsWith("$$") && part.endsWith("$$")) return <MathBlock key={key} display value={part.slice(2, -2)} />;
    if (part.startsWith("$") && part.endsWith("$") && part.length > 2) return <MathBlock key={key} value={part.slice(1, -1)} />;
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) return <em key={key}>{part.slice(1, -1)}</em>;
    if (part.startsWith("~~") && part.endsWith("~~")) return <del key={key}>{part.slice(2, -2)}</del>;
    if (part.charCodeAt(0) === 96 && part.charCodeAt(part.length - 1) === 96) return <code key={key} className="jd-inline-code">{part.slice(1, -1)}</code>;
    const markdownLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    const href = markdownLink?.[2] || (/^https?:\/\//i.test(part) ? part : null);
    if (href) return <a key={key} href={href} target="_blank" rel="noopener noreferrer">{markdownLink?.[1] || part}</a>;
    return part;
  });
}

let katexAssets;
function loadKatexAssets() {
  if(!katexAssets)katexAssets=Promise.all([import("katex"),import("katex/dist/katex.min.css")]).then(([module])=>module.default).catch(error=>{katexAssets=null;throw error;});
  return katexAssets;
}
function MathBlock({value,display=false}) {
  const [renderer,setRenderer]=useState(null);
  useEffect(()=>{let active=true;loadKatexAssets().then(value=>{if(active)setRenderer(()=>value);}).catch(()=>{});return()=>{active=false;};},[]);
  const html=renderer?.renderToString(String(value||""),{throwOnError:false,strict:"ignore",trust:false,displayMode:display,maxExpand:200,maxSize:20});
  const Tag=display?"div":"span";
  return <Tag className={display?"jd-math-display":"jd-math-inline"} aria-label={"Mathematical expression: "+value}>{html?<span dangerouslySetInnerHTML={{__html:html}}/>:<code>{value}</code>}</Tag>;
}
function CodeBlock({code,language}) {
  const aliases={js:"javascript",ts:"typescript",py:"python",sh:"bash",jsx:"javascript",tsx:"typescript"};
  const lang=aliases[language]||language;
  const html=lang&&hljs.getLanguage(lang)?hljs.highlight(code,{language:lang,ignoreIllegals:true}).value:null;
  return <pre className="jd-code-block" tabIndex={0} aria-label={(language||"Plain text")+" code"}><code data-language={language||undefined}>{html?<span dangerouslySetInnerHTML={{__html:html}}/>:code}</code></pre>;
}

// "[ ] text" / "[x] text" at the start of a list item (GitHub task lists).
export function taskListItem(item) {
  const match = String(item || "").match(/^\[([ xX])\]\s+(.+)$/);
  return match ? { done: match[1] !== " ", text: match[2] } : null;
}

// A message table. It offers "swipe for more columns" (and becomes a focusable
// scroll region for the arrow keys) only while the table is actually wider
// than the message, so a two-column table that fits reads as a plain table.
function MessageTable({ headers, rows, keyPrefix }) {
  const wrap = useRef(null);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const element = wrap.current;
    if (!element) return undefined;
    const measure = () => setOverflowing(element.scrollWidth - element.clientWidth > 1);
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const region = overflowing ? { role: "region", "aria-label": "Message table — scroll horizontally for more columns", tabIndex: 0 } : {};
  return (
    <div className="jd-table-block">
      {overflowing && <p className="jd-table-hint">More columns are off-screen. Swipe the table sideways, or focus it and use the arrow keys.</p>}
      <div ref={wrap} className="jd-table-wrap" {...region}>
        <table className="jd-table">
          <thead><tr>{headers.map((cell, i) => <th scope="col" key={i}>{renderInlineMarkdown(cell, `th-${keyPrefix}-${i}`)}</th>)}</tr></thead>
          <tbody>{rows.map((row, ri) => <tr key={ri}>{headers.map((_, ci) => <td key={ci}>{renderInlineMarkdown(row[ci] || "", `td-${keyPrefix}-${ri}-${ci}`)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function splitTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim());
}
function isTableDivider(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

export function renderMessageContent(content) {
  const normalized = String(content || "").replace(/\r\n?/g, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/\u00a0/g, " ");
  const lines = normalized.replace(/\|\|\s*(?=\|?\s*:?-{3,})/g, "|\n|").split("\n");
  const nodes = [];
  let paragraph = [];
  const flushParagraph = () => {
    if (!paragraph.length) return;
    nodes.push(<p key={"p-" + nodes.length}>{renderInlineMarkdown(paragraph.join(" "), "p-" + nodes.length)}</p>);
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (!trimmed) { flushParagraph(); continue; }
    const fence = trimmed.match(/^(\x60{3,}|~~~)\s*([\w.+-]*)\s*$/);
    if (fence) {
      flushParagraph();
      const codeLines = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith(fence[1])) codeLines.push(lines[index++]);
      nodes.push(<CodeBlock key={"code-"+index} language={fence[2]} code={codeLines.join("\n")}/>);
      continue;
    }
    if (trimmed === "$$") {
      flushParagraph();
      const mathLines = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== "$$") mathLines.push(lines[index++]);
      nodes.push(<MathBlock key={"math-" + index} display value={mathLines.join("\n")} />);
      continue;
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      const Tag = heading[1].length <= 2 ? "h2" : heading[1].length <= 4 ? "h3" : "h4";
      nodes.push(<Tag key={"h-" + index}>{renderInlineMarkdown(heading[2], "h-" + index)}</Tag>);
      continue;
    }
    if (/^\s*\|?.+\|.+\|?\s*$/.test(trimmed) && index + 1 < lines.length && isTableDivider(lines[index + 1])) {
      flushParagraph();
      const headers = splitTableRow(trimmed);
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].trim().includes("|") && lines[index].trim()) rows.push(splitTableRow(lines[index++]));
      index -= 1;
      nodes.push(<MessageTable key={"table-" + index} headers={headers} rows={rows} keyPrefix={index}/>);
      continue;
    }
    const bullet = trimmed.match(/^[-*+•]\s+(.+)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    const quote = trimmed.match(/^>\s?(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered), items = [];
      while (index < lines.length) {
        const candidate = lines[index].trim();
        const match = ordered ? candidate.match(/^\d+[.)]\s+(.+)$/) : candidate.match(/^[-*+•]\s+(.+)$/);
        if (!match) break;
        items.push(match[1]); index += 1;
      }
      index -= 1;
      const ListTag = ordered ? "ol" : "ul";
      // GitHub task-list items ("- [ ] Draft the plan", "- [x] Done") show a
      // quiet circle instead of the raw "[ ]" brackets. The marker is
      // read-only: ticking happens by asking JD, never by clicking text.
      const tasks = items.map(taskListItem);
      nodes.push(<ListTag key={"list-" + index} className={tasks.some(Boolean) ? "jd-task-list" : undefined}>{items.map((item, itemIndex) => {
        const key = "li-" + index + "-" + itemIndex, task = tasks[itemIndex];
        if (!task) return <li key={itemIndex}>{renderInlineMarkdown(item, key)}</li>;
        return <li key={itemIndex} className={"jd-task-item" + (task.done ? " is-done" : "")}>
          <span className="jd-task-mark" aria-hidden="true">{task.done && <Check size={10} strokeWidth={3}/>}</span>
          <span className="jd-task-state">{task.done ? "Done: " : "To do: "}</span>
          {renderInlineMarkdown(task.text, key)}
        </li>;
      })}</ListTag>);
      continue;
    }
    if (quote) { flushParagraph(); nodes.push(<blockquote key={"q-" + index}>{renderInlineMarkdown(quote[1], "q-" + index)}</blockquote>); continue; }
    if (/^---+$|^\*\*\*+$|^___+$/.test(trimmed)) { flushParagraph(); nodes.push(<hr key={"hr-" + index}/>); continue; }
    paragraph.push(trimmed);
  }
  flushParagraph();
  return <div className="jd-markdown">{nodes}</div>;
}

export function friendlyActivityLabel(name) {
  const labels = {
    get_workspace_overview: "Checking your organisation",
    get_organisation_departments: "Checking your departments",
    get_business_memory: "Checking what JD remembers",
    remember_business_fact: "Remembering a business decision",
    preview_organisation_blueprint: "Designing your business structure",
    submit_organisation_blueprint_for_review: "Sending the business plan for your approval",
    submit_workspace_settings_for_review: "Sending settings changes for your review",
    get_approved_business_context: "Reading approved business context and retained evidence",
    get_ai_workforce_catalogue: "Inspecting draft AI employee definitions",
    preview_business_workspace: "Preparing an industry-specific workspace blueprint",
    preview_saas_agent_team: "Designing a proposed software agent team",
    preview_hiring_vacancy: "Preparing a hiring plan",
    get_people_intelligence: "Reviewing team information",
    get_operations_intelligence: "Reviewing daily operations",
    get_hiring_pipeline: "Checking recruitment progress",
    create_operational_setup_tasks: "Saving your business launch checklist",
    get_billing_snapshot: "Checking billing records",
    get_business_expense_anomalies: "Reviewing recorded business costs",
    get_recent_activity_logs: "Checking recent workspace activity",
    create_business_document_draft: "Preparing your document",
    delegate_to_specialist_agent: "Delegating the requested analysis to a specialist",
    deploy_specialist_workforce: "Assigning work to the specialist team",
    research_analyst: "Research analyst reviewing the assigned task",
    workforce_deployed: "Specialist assignments recorded",
    search_the_web: "Searching the web",
    suggest_business_ideas: "Choosing three business ideas",
    launch_business: "Setting up your business",
    create_business_cloud_table: "Adding a JD Cloud table",
    quote_jd_cloud_plan: "Preparing a JD Cloud plan quote",
    get_jd_capability_inventory: "Checking what JD can do"
  };
  const key = String(name || "").trim();
  if (labels[key]) return labels[key];
  if (!key) return "Processing an execution step";
  return key.replace(/[_\\.]+/g, " ").replace(/\\b\\w/g, character => character.toUpperCase());
}

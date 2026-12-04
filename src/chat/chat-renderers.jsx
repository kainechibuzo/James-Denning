import React from "react";
import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import json from "highlight.js/lib/languages/json";
import bash from "highlight.js/lib/languages/bash";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import yaml from "highlight.js/lib/languages/yaml";

// Load mathematics only when a response actually contains TeX delimiters.
// Both the library and stylesheet remain locally bundled; no CDN is used.
let katexAssets;
function loadKatexAssets() {
  if(!katexAssets)katexAssets=Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css")
  ]).then(([module])=>module.default).catch(error=>{
    katexAssets=null;
    throw error;
  });
  return katexAssets;
}
function hasMathDelimiters(text) {
  const source=String(text||"");
  return /\\\[|\\\(|\$\$[\s\S]+?\$\$/.test(source);
}
hljs.registerLanguage("javascript",javascript);
hljs.registerLanguage("js",javascript);
hljs.registerLanguage("typescript",typescript);
hljs.registerLanguage("ts",typescript);
hljs.registerLanguage("python",python);
hljs.registerLanguage("py",python);
hljs.registerLanguage("sql",sql);
hljs.registerLanguage("json",json);
hljs.registerLanguage("bash",bash);
hljs.registerLanguage("sh",bash);
hljs.registerLanguage("shell",bash);
hljs.registerLanguage("xml",xml);
hljs.registerLanguage("html",xml);
hljs.registerLanguage("css",css);
hljs.registerLanguage("yaml",yaml);
hljs.registerLanguage("yml",yaml);
function CodeBlock({ language, children }) {
  const code=String(children||"").replace(/\n$/,"");
  const [copied,setCopied]=React.useState(false);
  const highlighted=React.useMemo(()=>{
    try{if(language&&hljs.getLanguage(language))return hljs.highlight(code,{language}).value;return hljs.highlightAuto(code).value;}catch{return null;}
  },[code,language]);
  const copy=async()=>{try{await navigator.clipboard.writeText(code);setCopied(true);setTimeout(()=>setCopied(false),1500);}catch{}};
  return <div className="jd-code-block">
    <div className="jd-code-header"><span>{language||"code"}</span><button type="button" onClick={copy}>{copied?"Copied":"Copy"}</button></div>
    <pre tabIndex={0}><code className="hljs" {...(highlighted===null?{}:{dangerouslySetInnerHTML:{__html:highlighted}})}>{highlighted===null?code:null}</code></pre>
  </div>;
}
function InlineMarkdown({text}) {
  const [katex,setKatex]=React.useState(null);
  React.useEffect(()=>{let active=true;if(hasMathDelimiters(text))loadKatexAssets().then(module=>{if(active)setKatex(()=>module);}).catch(()=>{});return()=>{active=false;};},[text]);
  const parts=[];const pattern=/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))/g;
  let last=0,match;
  while((match=pattern.exec(text))){if(match.index>last)parts.push(text.slice(last,match.index));const token=match[0];
    if(token.startsWith("`"))parts.push(<code key={match.index} className="jd-inline-code">{token.slice(1,-1)}</code>);
    else if(token.startsWith("**"))parts.push(<strong key={match.index}>{token.slice(2,-2)}</strong>);
    else if(token.startsWith("[")){const link=token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);const href=link?.[2]||"";const safe=/^(https?:\/\/|mailto:)/i.test(href);parts.push(safe?<a key={match.index} href={href} target="_blank" rel="noopener noreferrer">{link[1]}</a>:link?.[1]||token);}
    else {const display=token.startsWith("$$")||token.startsWith("\\[");const body=token.startsWith("$$")?token.slice(2,-2):token.startsWith("\\[")?token.slice(2,-2):token.startsWith("\\(")?token.slice(2,-2):token;let html="";if(katex){try{html=katex.renderToString(body,{displayMode:display,throwOnError:false,strict:"ignore",trust:false,maxExpand:80,maxSize:8});}catch{html="";}}parts.push(html?<span key={match.index} className={display?"jd-math-block":"jd-math-inline"} dangerouslySetInnerHTML={{__html:html}}/>:<code key={match.index} className="jd-inline-code">{token}</code>);}
    last=match.index+token.length;
  }
  if(last<text.length)parts.push(text.slice(last));
  return <>{parts}</>;
}
function TableView({lines}) {
  const rows=lines.filter(line=>line.trim().startsWith("|")).map(line=>line.trim().replace(/^\||\|$/g,"").split("|").map(cell=>cell.trim()));
  if(rows.length<2||!rows[1].every(cell=>/^:?-{3,}:?$/.test(cell)))return null;
  const header=rows[0],body=rows.slice(2);
  return <div className="jd-table-scroll" role="region" aria-label="Scrollable response table" tabIndex={0}><table><thead><tr>{header.map((cell,i)=><th key={i}><InlineMarkdown text={cell}/></th>)}</tr></thead><tbody>{body.map((row,i)=><tr key={i}>{header.map((_,j)=><td key={j}><InlineMarkdown text={row[j]||""}/></td>)}</tr>)}</tbody></table><small>Scroll horizontally to see all columns.</small></div>;
}
export function renderMessageContent(content) {
  const text=String(content||"");
  const blocks=[];
  const fence=/```([^\n`]*)\n([\s\S]*?)```/g;
  let cursor=0,match;
  while((match=fence.exec(text))){if(match.index>cursor)blocks.push({type:"text",value:text.slice(cursor,match.index)});blocks.push({type:"code",language:match[1].trim().toLowerCase(),value:match[2]});cursor=match.index+match[0].length;}
  if(cursor<text.length)blocks.push({type:"text",value:text.slice(cursor)});
  return <div className="jd-markdown">{blocks.map((block,bi)=>{
    if(block.type==="code")return <CodeBlock key={bi} language={block.language}>{block.value}</CodeBlock>;
    const lines=block.value.split("\n"),elements=[];
    for(let i=0;i<lines.length;){
      const line=lines[i];
      if(!line.trim()){i++;continue;}
      if(line.trim().startsWith("|")&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])){const table=[];while(i<lines.length&&lines[i].trim().startsWith("|")){table.push(lines[i]);i++;}elements.push(<TableView key={`${bi}-${i}`} lines={table}/>);continue;}
      const heading=line.match(/^(#{1,3})\s+(.+)$/);
      if(heading){const Tag=heading[1].length===1?"h2":heading[1].length===2?"h3":"h4";elements.push(<Tag key={`${bi}-${i}`}><InlineMarkdown text={heading[2]}/></Tag>);i++;continue;}
      if(/^\s*(?:[-*]|\d+\.)\s+/.test(line)){const ordered=/^\s*\d+\./.test(line),items=[];while(i<lines.length&&/^\s*(?:[-*]|\d+\.)\s+/.test(lines[i])){items.push(lines[i].replace(/^\s*(?:[-*]|\d+\.)\s+/,""));i++;}const List=ordered?"ol":"ul";elements.push(<List key={`${bi}-${i}`}>{items.map((item,j)=><li key={j}><InlineMarkdown text={item}/></li>)}</List>);continue;}
      const paragraph=[line];i++;while(i<lines.length&&lines[i].trim()&&!/^(#{1,3})\s+/.test(lines[i])&&!/^\s*(?:[-*]|\d+\.)\s+/.test(lines[i])&&!lines[i].trim().startsWith("|")){paragraph.push(lines[i]);i++;}
      elements.push(<p key={`${bi}-${i}`}><InlineMarkdown text={paragraph.join("\n")}/></p>);
    }
    return <React.Fragment key={bi}>{elements}</React.Fragment>;
  })}</div>;
}

const TOOL_LABELS={web_search:"Searched the web",web_fetch:"Read web sources",source_read:"Read source material",code_execute:"Ran analysis code",artifact_create:"Created an artifact",artifact_edit:"Updated an artifact",file_read:"Read a file",file_write:"Wrote a file",knowledge_search:"Searched workspace knowledge",memory_search:"Searched workspace memory",spreadsheet_import:"Imported spreadsheet data",connector_execute:"Used a connected service"};
export function friendlyActivityLabel(name) {
  const key=String(name||"");
  if(TOOL_LABELS[key])return TOOL_LABELS[key];
  if(!key)return "Working step";
  return key.replace(/^[^.]+\./,"").replaceAll("_"," ").replace(/\b\w/g,letter=>letter.toUpperCase());
}

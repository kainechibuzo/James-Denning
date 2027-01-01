import React,{useCallback,useEffect,useRef,useState} from "react";
import {ConnectorLogo} from "../../connectors/ConnectorLogo.jsx";
import {supabase} from "../../supabaseClient.js";
import {connectorForEndpoint,supportsHostedAuth} from "../../connectors/catalogue.mjs";
import {Activity,CheckCircle2,ChevronDown,ChevronRight,Clock,Link2,Loader2,Plus,RefreshCw,ShieldCheck,Unplug,XCircle} from "lucide-react";

const card={background:"var(--jd-card,#fff)",border:"1px solid var(--jd-border,#e5e7eb)",borderRadius:12,padding:16,marginBottom:12};
const field={width:"100%",padding:"10px 12px",border:"1px solid var(--jd-border,#d1d5db)",borderRadius:8,fontSize:13,background:"var(--jd-input,#fff)",color:"var(--jd-text,#17191c)"};
const button={border:0,borderRadius:8,padding:"9px 12px",fontSize:12,fontWeight:700,cursor:"pointer"};
const humanToolName=value=>String(value||"Connector action").split(/[._-]+/).filter(Boolean).map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join(" ");
const executionStatusLabel=status=>status==="outcome_unknown"?"Outcome unknown — check the provider before retrying":status==="succeeded"?"Succeeded":status==="failed"?"Failed":status==="running"?"Running":String(status||"Pending");
export function JDConnectPanel({notify=()=>{},initialName="",initialEndpoint="",openRegistration=false,role,allowCustomSetup=false,onSignIn=()=>{}}){
 const [servers,setServers]=useState([]),[tools,setTools]=useState([]),[approvals,setApprovals]=useState([]),[executions,setExecutions]=useState([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[success,setSuccess]=useState("");
 const [name,setName]=useState(initialName),[endpoint,setEndpoint]=useState(initialEndpoint),[token,setToken]=useState("");
 const preset=connectorForEndpoint(endpoint),authBlocked=Boolean(preset&&!supportsHostedAuth(preset)),tokenRequired=preset?.connection.auth==="bearer";
 const [showRegister,setShowRegister]=useState(allowCustomSetup&&openRegistration),[expanded,setExpanded]=useState(""),[toolArgs,setToolArgs]=useState({}),[argErrors,setArgErrors]=useState({}),[reconnectTokens,setReconnectTokens]=useState({});
 const registrationForm=useRef(null);
 useEffect(()=>{if(!loading&&showRegister)registrationForm.current?.scrollIntoView({block:"start"});},[loading,showRegister]);
 const call=useCallback(async(action,extra={})=>{
  const {data,error}=await supabase.functions.invoke("jd-connect",{body:{action,...extra}});
  if(error)throw new Error(error.message||"JD Connect request failed");
  if(data?.error)throw new Error(data.error);
  return data||{};
 },[]);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{const [s,t,a,e]=await Promise.all([call("servers.list"),call("tools.list"),call("approvals.list"),call("executions.list")]);setServers(s.servers||[]);setTools(t.tools||[]);setApprovals(a.approvals||[]);setExecutions(e.executions||[]);}
  catch(e){setServers([]);setTools([]);setApprovals([]);setExecutions([]);setError(e.message||"Could not load JD Connect");}
  finally{setLoading(false);}
 },[call]);
 useEffect(()=>{load();},[load]);
 const run=async(key,fn)=>{
  setBusy(key);setError("");setSuccess("");
  try{const result=await fn();if(result?.requiresApproval)setSuccess("Approval requested. Nothing has been executed yet.");else if(Array.isArray(result?.warnings)&&result.warnings.length)setSuccess("The tool returned successfully and its result was saved. "+result.warnings.join(" "));else if(result?.executionId)setSuccess("Tool executed and result recorded.");else if(result?.notice)setSuccess(result.notice);await load();return result;}
  catch(e){const message=e.message||"Operation failed";await load();setError(message);return null;}
  finally{setBusy("");}
 };
 const register=()=>run("register",async()=>{
  let url;try{url=new URL(endpoint.trim());}catch{throw new Error("Enter a valid HTTPS MCP endpoint.");}
  if(url.protocol!=="https:"||url.username||url.password)throw new Error("Use an HTTPS endpoint without embedded credentials. Put credentials in the token field.");
  if(authBlocked)throw new Error("This provider's authentication method is not supported by JD yet. Review the connection guide.");
  if(tokenRequired&&!token.trim())throw new Error("Enter the provider token before connecting.");
  const r=await call("servers.register",{name:name.trim(),endpoint:url.toString(),bearerToken:token.trim()});
  if(!r.server?.id||!Array.isArray(r.tools))throw new Error("Connection outcome not confirmed. Refresh connections before retrying.");
  setName("");setEndpoint("");setToken("");setShowRegister(false);setSuccess(r.notice||"Connector registered");return r;
 });
 const refresh=id=>run("refresh:"+id,()=>call("tools.refresh",{serverId:id}));
 const disconnect=id=>run("disconnect:"+id,()=>call("servers.disconnect",{serverId:id}));
 const reconnect=id=>run("reconnect:"+id,()=>call("servers.reconnect",{serverId:id,bearerToken:reconnectTokens[id]||""}));
 const invoke=id=>run("tool:"+id,async()=>{
  let args={};try{args=JSON.parse(toolArgs[id]||"{}");if(!args||typeof args!=="object"||Array.isArray(args))throw new Error("Arguments must be a JSON object");}
  catch(e){setArgErrors(p=>({...p,[id]:e.message||"Invalid JSON"}));throw new Error(e.message||"Invalid JSON");}
  setArgErrors(p=>({...p,[id]:""}));return call("tools.call",{toolId:id,arguments:args});
 });
 const decide=(id,decision)=>run("approval:"+id,()=>call("approvals.resolve",{approvalId:id,decision}));
 const trustTool=(id,enabled)=>run("trust:"+id,()=>call("tools.set_read_only",{toolId:id,enabled}));
 const statusColor=s=>s==="succeeded"||s==="connected"||s==="executed"?"var(--jd-text-soft)":s==="failed"||s==="error"||s==="denied"?"var(--jd-text-soft)":"var(--jd-text-soft)";
 if(loading)return <div style={{padding:28,textAlign:"center",color:"var(--jd-muted,#60616b)"}}><Loader2 className="animate-spin" size={20}/> Loading JD Connect…</div>;
 return <div style={{color:"var(--jd-text,#17191c)"}}>
  <div className="jd-page-header" style={{...card,background:"linear-gradient(135deg,var(--jd-text),var(--jd-text))",color:"var(--jd-card)",border:0}}>
   <div style={{display:"flex",alignItems:"center",gap:10}}><Link2 size={22}/><div style={{fontSize:17,fontWeight:900}}>JD Connect</div><span style={{marginLeft:"auto",fontSize:10,opacity:.75}}>MCP GATEWAY</span></div>
   <p style={{fontSize:12,lineHeight:1.7,opacity:.82,margin:"9px 0 0"}}>Connect through the directory, then review discovered tools. Personal connections require explicit human approval for write-capable actions; signing in never approves a production deployment.</p>
  </div>
  {error&&<div role="alert" style={{...card,borderColor:"var(--jd-border)",background:"var(--jd-soft)",color:"var(--jd-text)",fontSize:12}}>{error}</div>}
  {success&&<div role="status" style={{...card,borderColor:"var(--jd-border)",background:"var(--jd-soft)",color:"var(--jd-text-soft)",fontSize:12}}>{success}</div>}
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",margin:"18px 0 10px",gap:8}}>
   <div><div style={{fontWeight:900,fontSize:14}}>Connected servers</div><div style={{fontSize:11,color:"var(--jd-muted,#60616b)"}}>{servers.length} server(s) registered</div></div>
   <div style={{display:"flex",gap:6}}>
    <button aria-label="Refresh connections" onClick={load} style={{...button,background:"var(--jd-soft,#f3f4f6)",color:"inherit"}}><RefreshCw size={13}/></button>
    {allowCustomSetup&&<button onClick={()=>{setShowRegister(v=>!v);setToken("");}} style={{...button,background:"var(--jd-text)",color:"var(--jd-card)",display:"flex",alignItems:"center",gap:6}}><Plus size={14}/> Add server</button>}
   </div>
  </div>
  {allowCustomSetup&&showRegister&&<div ref={registrationForm} style={{...card,scrollMarginTop:12}}>
   <div style={{fontWeight:800,fontSize:13,marginBottom:12}}>{preset?`Connect ${preset.name}`:'Register remote MCP server'}</div>
   {preset&&<div className="jd-connect-preset"><strong>{authBlocked?'Authentication support required':'Published URL ready'}</strong><p>{preset.connection.note}</p><a href={preset.connection.docsUrl} target="_blank" rel="noopener noreferrer">Provider connection guide</a><p>Opening this form does not connect this service. The operator must allowlist <strong>{new URL(preset.endpoint).hostname}</strong>. Connection is confirmed only after tool discovery succeeds.</p></div>}
   <label style={{display:"block",fontSize:11,fontWeight:700,marginBottom:5}}>Display name</label><input aria-label="MCP server display name" style={field} value={name} onChange={e=>setName(e.target.value)} placeholder="Team knowledge server"/>
   <label style={{display:"block",fontSize:11,fontWeight:700,margin:"12px 0 5px"}}>HTTPS MCP endpoint</label><input aria-label="HTTPS MCP endpoint" type="url" style={field} value={endpoint} onChange={e=>{setEndpoint(e.target.value);setToken("");}} placeholder="https://mcp.example.com/mcp" autoCapitalize="none"/>
   <label style={{display:"block",fontSize:11,fontWeight:700,margin:"12px 0 5px"}}>{preset?.connection.credentialLabel||'Bearer token'} <span style={{fontWeight:400,color:"var(--jd-muted,#60616b)"}}>({authBlocked?'not supported yet':tokenRequired?'required':'optional'})</span></label><input aria-label="MCP bearer token" type="password" autoComplete="new-password" disabled={authBlocked} style={field} value={token} onChange={e=>setToken(e.target.value)} placeholder={authBlocked?'Provider sign-in or header support required':'Stored encrypted; never shown again'}/>
   <p style={{fontSize:11,lineHeight:1.6,color:"var(--jd-muted,#60616b)"}}>The server hostname must be explicitly allowlisted by the JD operator. Use only trusted servers. Credentials are encrypted at rest.</p>
   <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}><button onClick={()=>{setShowRegister(false);setToken("");}} style={{...button,background:"var(--jd-soft,#f3f4f6)",color:"inherit"}}>Cancel</button><button disabled={!!busy||!name.trim()||!endpoint.trim()||authBlocked||(tokenRequired&&!token.trim())} onClick={register} style={{...button,background:"var(--jd-text)",color:"var(--jd-card)"}}>{busy==="register"?"Connecting…":"Connect and discover tools"}</button></div>
  </div>}
  {!servers.length&&!showRegister&&<div style={{...card,textAlign:"center",padding:28}}><Link2 size={25} style={{opacity:.5}}/><div style={{fontWeight:800,marginTop:8}}>No MCP servers connected</div><p style={{fontSize:12,color:"var(--jd-muted,#60616b)"}}>Choose a service in the directory for its token instructions or account sign-in.</p></div>}
  {servers.map(server=>{
   const list=tools.filter(t=>t.server_id===server.id);
   return <div key={server.id} style={card}>
    <div style={{display:"flex",alignItems:"center",gap:9}}>
     <ConnectorLogo id={server.oauth_provider_id?.replace(/^token:/,'')||connectorForEndpoint(server.endpoint_url)?.id} name={server.name}/>
     <div style={{flex:1,minWidth:0}}><div style={{fontWeight:800,fontSize:13}}>{server.name}</div><div style={{fontSize:10,color:"var(--jd-muted,#60616b)",overflowWrap:"anywhere"}}>{server.host}</div></div>
     <span style={{fontSize:10,fontWeight:800,color:statusColor(server.status)}}>{server.status.toUpperCase()}</span>
    </div>
    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginTop:12,padding:"10px 0",borderTop:"1px solid var(--jd-border,#e5e7eb)"}}>
     <div style={{fontSize:11,fontWeight:800}}>JD access</div>{server.oauth_provider_id&&<span style={{fontSize:11}}>{server.oauth_provider_id.startsWith('token:')?'Token':'OAuth'} · {server.access_owner_user_id?"Personal":"Shared with workspace managers"} · write actions require approval</span>}{!["owner","admin"].includes(role)&&<span style={{fontSize:11}}>Only owners and admins can widen access.</span>}
     {!server.oauth_provider_id&&<select aria-label={`JD access for ${server.name}`} value={server.grant?.access_level||"read_only"} disabled={!!busy||!["owner","admin"].includes(role)} onChange={e=>run("grant:"+server.id,()=>call("grants.set",{serverId:server.id,accessLevel:e.target.value}))} style={{...field,width:"auto",minWidth:170,padding:"8px"}}>
      <option value="read_only">Read only</option><option value="read_write">Read and write</option><option value="full_control">Full control</option>
     </select>}
     {server.grant?.access_level&&server.grant.access_level!=="read_only"&&<button onClick={()=>run("revoke-grant:"+server.id,()=>call("grants.revoke",{serverId:server.id}))} disabled={!!busy} style={{...button,background:"var(--jd-soft)",color:"var(--jd-text)"}}>Revoke elevated access</button>}
     <span style={{fontSize:10,color:"var(--jd-muted,#60616b)"}}>{server.grant?.expires_at?("Expires "+new Date(server.grant.expires_at).toLocaleString()):"No expiry set"}</span>
    </div>
    <div style={{display:"flex",gap:7,marginTop:12,flexWrap:"wrap"}}>
     <button onClick={()=>setExpanded(expanded===server.id?"":server.id)} style={{...button,background:"var(--jd-soft,#f3f4f6)",color:"inherit"}}>{list.length} tools {expanded===server.id?"Hide":"View"}</button>
     {server.status==="connected"&&<><button onClick={()=>refresh(server.id)} disabled={!!busy} style={{...button,background:"var(--jd-soft,#f3f4f6)",color:"inherit"}}>{busy==="refresh:"+server.id?"Refreshing…":"Refresh tools"}</button>
     <button onClick={()=>disconnect(server.id)} disabled={!!busy} style={{...button,background:"var(--jd-soft)",color:"var(--jd-text)"}}>{busy==="disconnect:"+server.id?"Disconnecting…":"Disconnect"}</button></>}
     {!server.oauth_provider_id&&allowCustomSetup&&server.status!=="connected"&&<div style={{display:"flex",gap:6,flexBasis:"100%"}}><input type="password" autoComplete="new-password" style={{...field,flex:1}} value={reconnectTokens[server.id]||""} onChange={e=>setReconnectTokens(p=>({...p,[server.id]:e.target.value}))} placeholder="New bearer token (optional for public servers)"/><button onClick={()=>reconnect(server.id)} disabled={!!busy} style={{...button,background:"var(--jd-text-soft)",color:"var(--jd-card)"}}>{busy==="reconnect:"+server.id?"Connecting…":"Reconnect"}</button></div>}
     {server.oauth_provider_id&&<button disabled={!!busy} onClick={()=>onSignIn(server.oauth_provider_id)} style={{...button,background:"var(--jd-soft)",color:"inherit"}}>{server.oauth_provider_id.startsWith('token:')?'Replace token':'Sign in again'}</button>}
     {!allowCustomSetup&&server.status!=="connected"&&<><button disabled={!!busy} onClick={()=>refresh(server.id)} style={{...button,background:"var(--jd-soft)",color:"inherit"}}>Retry discovery</button><button disabled={!!busy} onClick={()=>disconnect(server.id)} style={{...button,background:"var(--jd-soft)",color:"inherit"}}>Disconnect</button></>}
    </div>
    {expanded===server.id&&<div style={{marginTop:12,borderTop:"1px solid var(--jd-border,#e5e7eb)",paddingTop:10}}>
     {!list.length?<div style={{fontSize:11,color:"var(--jd-muted,#60616b)"}}>No tools discovered.</div>:list.map(tool=><div key={tool.id} style={{padding:"10px 0",borderBottom:"1px solid var(--jd-border,#e5e7eb)"}}>
      <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}><strong style={{fontSize:12}}>{tool.name}</strong><span style={{fontSize:9,fontWeight:800,color:tool.read_only?"var(--jd-text-soft)":"var(--jd-text-soft)"}}>{tool.read_only?"AUTO READ-ONLY":tool.annotations?.readOnlyHint===true?"READ-ONLY CANDIDATE · APPROVAL":"APPROVAL REQUIRED"}</span></div>
      {tool.description&&<div style={{fontSize:11,color:"var(--jd-muted,#60616b)",margin:"4px 0 8px"}}>{tool.description}</div>}
      <textarea aria-label={`Arguments for ${tool.name}`} value={toolArgs[tool.id]??"{}"} onChange={e=>setToolArgs(p=>({...p,[tool.id]:e.target.value}))} spellCheck={false} style={{...field,minHeight:68,marginBottom:6,fontFamily:"monospace",fontSize:11}}/>
      {argErrors[tool.id]&&<div role="alert" style={{fontSize:10,color:"var(--jd-text-soft)",marginBottom:5}}>{argErrors[tool.id]}</div>}
      {tool.annotations?.readOnlyHint===true&&<button onClick={()=>trustTool(tool.id,!tool.read_only)} disabled={!!busy} style={{...button,background:tool.read_only?"var(--jd-soft)":"var(--jd-soft)",color:tool.read_only?"var(--jd-text)":"var(--jd-text-soft)",marginRight:6}}>{tool.read_only?"Require approval":"Trust read-only"}</button>}
      <button onClick={()=>invoke(tool.id)} disabled={!!busy} style={{...button,background:"var(--jd-text)",color:"var(--jd-card)"}}>{busy==="tool:"+tool.id?"Running…":tool.read_only?"Run trusted read-only tool":"Request approval"}</button>
     </div>)}
    </div>}
   </div>;
  })}
  <div style={{display:"flex",gap:8,alignItems:"center",margin:"22px 0 10px"}}><ShieldCheck size={17}/><div style={{fontWeight:900,fontSize:14}}>Approval queue</div><span style={{fontSize:10,color:"var(--jd-muted,#60616b)"}}>{approvals.length} pending</span></div>
  {!approvals.length?<div style={{...card,fontSize:12,color:"var(--jd-muted,#60616b)"}}>No actions awaiting approval.</div>:approvals.map(a=><div key={a.id} style={card}><div style={{fontWeight:800,fontSize:12}}>{humanToolName(a.tool_name)}</div><div style={{fontSize:10,color:"var(--jd-muted,#60616b)",margin:"4px 0 8px"}}>Requested by a workspace member · Expires {new Date(a.expires_at).toLocaleString()}</div><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:10,background:"var(--jd-soft,#f3f4f6)",padding:9,borderRadius:7,maxHeight:180,overflow:"auto"}}>{JSON.stringify(a.arguments||{},null,2)}</pre><div style={{display:"flex",gap:8}}><button onClick={()=>decide(a.id,"approve")} disabled={!!busy} style={{...button,background:"var(--jd-text-soft)",color:"var(--jd-card)"}}>Approve and execute</button><button onClick={()=>decide(a.id,"deny")} disabled={!!busy} style={{...button,background:"var(--jd-soft)",color:"var(--jd-text)"}}>Decline</button></div></div>)}
  <div style={{display:"flex",gap:8,alignItems:"center",margin:"22px 0 10px"}}><Activity size={17}/><div style={{fontWeight:900,fontSize:14}}>Recent executions</div></div>
  <div style={card}>{executions.length===0?<div style={{fontSize:12,color:"var(--jd-muted,#60616b)"}}>No connector executions yet.</div>:executions.slice(0,20).map(e=><div key={e.id} style={{display:"flex",gap:8,alignItems:"center",padding:"9px 0",borderBottom:"1px solid var(--jd-border,#e5e7eb)"}}><span style={{color:statusColor(e.status)}}>{e.status==="succeeded"?<CheckCircle2 size={15}/>:e.status==="failed"?<XCircle size={15}/>:<Clock size={15}/>}</span><div style={{flex:1,minWidth:0}}><div style={{fontWeight:700,fontSize:11}}>{humanToolName(e.tool_name)}</div><div style={{fontSize:10,color:"var(--jd-muted,#60616b)"}}>{new Date(e.created_at).toLocaleString()} · {e.duration_ms??"—"} ms</div></div><span style={{fontSize:9,fontWeight:800,color:statusColor(e.status)}}>{executionStatusLabel(e.status)}</span></div>)}</div>
  <div style={{fontSize:10,color:"var(--jd-muted,#60616b)",lineHeight:1.6,marginTop:12}}>OAuth connections always require approval for write-capable tools, regardless of legacy grants. The controls below apply to legacy/custom servers only. Permissions are granted per provider; read-only is the default. Read/write enables ordinary write tools, while destructive and open-world tools still require approval. Full control enables all discovered tools to execute under the provider grant. Revoking elevated access immediately returns the provider to read-only. Approval-required calls are stored as encrypted arguments and executed only after an authorized manager approves.</div>
 </div>;
}

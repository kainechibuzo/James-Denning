import { recordChatSubmission } from "../_shared/jd-chat-submission.mjs";
import { handleChatAttachment } from "../_shared/jd-chat-attachments-service.ts";
import { handleProjects } from "../_shared/jd-projects-service.ts";
import { handleBusinesses } from "../_shared/jd-businesses-service.ts";
import { handleCloud, handleOutreach } from "../_shared/jd-cloud-service.ts";
import { handleCapabilityRegistry } from "../_shared/jd-capability-registry-service.ts";
import { handleExternalExecution } from "../_shared/jd-external-execution-service.ts";
import { upsertJdBusinessMemory } from "../_shared/jd-memory-upsert.mjs";
import { handleAgentRegistry } from "../_shared/jd-agent-registry-service.ts";
import { handleSkills } from "../_shared/jd-skills-service.ts";
import { handleDiscovery } from "../_shared/jd-discovery-agent.ts";
import { handleSpecialistHires } from "../_shared/jd-specialist-hires.mjs";
import { handleUsage } from "../_shared/jd-usage-service.ts";
import { handleFoundation } from "../_shared/jd-foundation-service.ts";
import { buildSaasAgentTeam } from "../_shared/jd-agent-architect.mjs";
import { handleExecutionCancellation } from "../_shared/jd-execution-cancellation.mjs";
import { handleWorkforceControl } from "../_shared/jd-workforce-control-service.ts";
import { handleReleasedTaskAssignment } from "../_shared/jd-task-assignment-release.mjs";
import { buildSettingsChangePlan } from "../_shared/jd-settings-change-planner.ts";
import { buildCapabilityAssessment } from "../_shared/jd-capability-intelligence.ts";
import { validateOrganisationBlueprint } from "../_shared/jd-organisation-blueprint.ts";
import { makeIdempotencyKey, normaliseTaskInput, canTransitionTask, type TaskStatus } from "../_shared/jd-operations.ts";
import { validateVacancy, candidateStageTransition, type HiringStage } from "../_shared/jd-hiring.ts";
import { summariseTaskStatuses } from "../_shared/jd-business-intelligence.ts";
import { validateWorkflowDefinition } from "../_shared/jd-workflow-definition.ts";
import { nextScheduleAt } from "../_shared/jd-scheduler.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { runAgent } from "../_shared/jd-agent-runtime.ts";
import { getJdSecret } from "../_shared/jd-secrets.ts";
import { buildConversationBranchMessages } from "../_shared/jd-conversation-branch.ts";
import { isBuildButtonMessage } from "../_shared/jd-launch-control.mjs";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS", "Content-Type":"application/json" };
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {status, headers:cors});
const MANAGER_ROLES = ["owner","admin","manager"] as const;
const ADMIN_ROLES = ["owner","admin"] as const;
const ASSIGNEE_ROLES = ["owner","admin","manager","staff","finance","hr","contractor"] as const;
const hasRole = (roles: readonly string[], role: unknown) => roles.includes(String(role));
// "Pay is 80,000 naira" or "hiring role for a chef" describe a draft record, not a payment or an access change.
const highImpact = [/\b(pay(?!\s*(?:is|rate|range|note|[:₦$£]|\d))|payment|transfer|refund|purchase|withdraw|charge)\b/i,/\b(send|email|message|notify|publish|announce)\b/i,/\b(delete|remove|erase|purge|terminate)\b/i,/\b(permission|access|invite|disable account)\b/i,/\b(?:assign|grant|revoke|change|set|update|remove|escalate)\b[^.]{0,30}\brole\b/i,/\b(sign|submit|file|approve contract|legal)\b/i];
// A Build tap from the company builder only sets things up inside JD, so its
// exact message (an idea's own words may say "pay" or "message") is routine.
// Website and code work only writes the owner's own project inside JD, so words like
// "email", "pay" or "message" in a design brief must not send it to the Review Centre.
const codeOrSiteWork = (text:string) => /\b(website|web ?site|landing page|home ?page|web app|webapp|saas|codebase|code base|source code|html5?|css|tailwind|react|front ?end|template|theme|website editor|code editor|site project|storefront)\b/i.test(text) || /\b(?:publish|launch|deploy|ship|update|edit|change|redesign|rebuild)\b[^.]{0,40}\b(?:site|website|page|landing)\b/i.test(text);
const needsApproval = (text:string) => !isBuildButtonMessage(text) && !codeOrSiteWork(text) && highImpact.some((p)=>p.test(text));

Deno.serve(async (req) => {
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token) return json({error:"Authentication required"},401);
 const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!secret) return json({error:"Automation service is not configured"},503);
 const auth=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:authData,error:authErr}=await auth.auth.getUser(token);
 if(authErr||!authData.user) return json({error:"Invalid session"},401);
 const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:profile,error:profileErr}=await admin.from("profiles").select("id,school_id,role,full_name").eq("id",authData.user.id).maybeSingle();
 if(profileErr||!profile?.school_id) return json({error:"Your account is not linked to an organisation workspace"},403);
 let payload:any; try{payload=await req.json()}catch{return json({error:"Invalid JSON"},400)}



 if(!payload||typeof payload!=="object"||Array.isArray(payload))return json({error:"Invalid request object"},400);
 if(typeof payload.action==="string"&&payload.action.startsWith("workforce."))return handleWorkforceControl({payload,admin,profile,actorId:authData.user.id,json});
 if(typeof payload.action==="string"&&payload.action.startsWith("registry."))return handleAgentRegistry({payload,admin,profile,actorId:authData.user.id,json,enabled:Deno.env.get("JD_AGENT_REGISTRY_ENABLED")==="true"});
 if(typeof payload.action==="string"&&payload.action.startsWith("skills."))return handleSkills({payload,admin,auth,actorId:authData.user.id,profile,json,enabled:Deno.env.get("JD_SKILLS_ENABLED")==="true",autonomous:Deno.env.get("JD_SKILLS_AUTONOMOUS")==="true"});
 // Standing specialist hires: the first round (or a resumed one) wakes the
 // durable worker at once; the per-minute tick remains the recovery path.
 if(typeof payload.action==="string"&&payload.action.startsWith("agent.hire.")){
  const wakeWorker=()=>{
   const workerSecret=getJdSecret("JD_WORKER_SECRET"),workerUrl=Deno.env.get("SUPABASE_URL");
   if(!workerSecret||!workerUrl)return;
   EdgeRuntime.waitUntil(fetch(`${workerUrl.replace(/\/$/,"")}/functions/v1/jd-execution-worker`,{method:"POST",headers:{"Content-Type":"application/json","x-jd-worker-secret":workerSecret},body:"{}"})
    .then(async(response)=>{if(!response.ok)console.error("JD hire worker dispatch returned",response.status);await response.text();})
    .catch((error)=>console.error("JD hire worker dispatch failed",String(error).slice(0,160))));
  };
  return handleSpecialistHires({payload,admin,actorId:authData.user.id,profile,json,enabled:Deno.env.get("JD_SKILLS_ENABLED")==="true",wakeWorker});
 }
 if(typeof payload.action==="string"&&["discovery.","autonomy.","billing.","agent.proposal."].some(p=>payload.action.startsWith(p)))return handleDiscovery({payload,admin,actorId:authData.user.id,profile,json,enabled:Deno.env.get("JD_SKILLS_ENABLED")==="true"});
 if(typeof payload.action==="string"&&payload.action.startsWith("usage.")&&payload.action!=="usage.summary")return handleUsage({payload,admin,profile,actorId:authData.user.id,json,enabled:Deno.env.get("JD_USAGE_SHADOW_ENABLED")==="true"});
 if(typeof payload.action==="string"&&payload.action.startsWith("foundation."))return handleFoundation({payload,admin,profile,actorId:authData.user.id,json,researchEnabled:Deno.env.get("JD_RESEARCH_RELEASE_ENABLED")==="true",encryptionKey:getJdSecret("JD_OAUTH_ENCRYPTION_KEY")||""});
 if(typeof payload.action==="string"&&payload.action.startsWith("chat.attachment."))return handleChatAttachment({payload,admin,profile,actorId:authData.user.id,json});
 if(typeof payload.action==="string"&&payload.action.startsWith("projects."))return handleProjects({payload,admin,profile,actorId:authData.user.id,json});
 if(typeof payload.action==="string"&&payload.action.startsWith("businesses."))return handleBusinesses({payload,admin,profile,actorId:authData.user.id,json});
 // JD Cloud: a business's own tables and contacts; outreach email through the
 // person's own email connector, sent only after they approve each batch.
 if(typeof payload.action==="string"&&payload.action.startsWith("cloud."))return handleCloud({payload,admin,profile,actorId:authData.user.id,json});
 if(typeof payload.action==="string"&&payload.action.startsWith("outreach."))return handleOutreach({payload,admin,profile,actorId:authData.user.id,json});
 // JD-236: unified capability registry + executive brief. The typeof guard keeps
 // stripped-import test harnesses (which inject only their own handlers) safe.
 if(typeof payload.action==="string"&&(payload.action.startsWith("capability.")||payload.action.startsWith("executive."))&&typeof handleCapabilityRegistry==="function")return handleCapabilityRegistry({payload,admin,profile,actorId:authData.user.id,json,envGet:(name:string)=>Deno.env.get(name)});
 // JD-236 Phase 2: external runner execution (coding-agent / browser runners).
 // Submissions are config-gated and write operations require a persisted
 // approved approval; see jd-external-execution-service.ts.
 if(typeof payload.action==="string"&&payload.action.startsWith("runner.")&&typeof handleExternalExecution==="function")return handleExternalExecution({payload,admin,profile,actorId:authData.user.id,json,envGet:(name:string)=>Deno.env.get(name)});
 if(payload.action==="software.agents.preview"){
  if(!hasRole(ADMIN_ROLES,profile.role))return json({error:"Workspace administrator required to design agent teams"},403);
  try{return json({design:buildSaasAgentTeam(payload.project)});}catch{return json({error:"Invalid agent project. Check the explicit requirements and remove credentials; no agents were created."},400);}
 }
 if(payload.action==="workflow.draft.list"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to inspect workflow drafts"},403);
  const {data:workflows,error}=await admin.from("jd_workflows")
   .select("id,title,description,status,latest_version_no,active_version_id,created_at,updated_at")
   .eq("school_id",profile.school_id).order("updated_at",{ascending:false}).limit(100);
  if(error) return json({error:"Could not load workflow drafts"},500);
  const ids=(workflows||[]).map((item:any)=>item.id);
  if(!ids.length) return json({workflows:[],versions:[]});
  const {data:versions,error:versionErr}=await admin.from("jd_workflow_versions")
   .select("id,workflow_id,version_no,definition_json,definition_hash,created_by,created_at")
   .eq("school_id",profile.school_id).in("workflow_id",ids)
   .order("version_no",{ascending:false}).limit(500);
  if(versionErr) return json({error:"Could not load workflow version history"},500);
  return json({workflows:workflows||[],versions:versions||[],execution_enabled:true});
 }
 if(payload.action==="workflow.draft.save"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to save workflow drafts"},403);
  const result=validateWorkflowDefinition(payload.definition);
  if(!result.valid||!result.definition) return json({error:"Workflow definition failed validation",validation_errors:result.errors},400);
  const workflowId=typeof payload.workflowId==="string"?payload.workflowId:null;
  const expectedVersion=Number.isInteger(payload.expectedVersion)?Number(payload.expectedVersion):0;
  const {data:saved,error}=await admin.rpc("jd_save_workflow_draft",{
   p_actor_id:authData.user.id,p_workflow_id:workflowId,
   p_expected_version:expectedVersion,p_definition:result.definition
  });
  if(error){
   const code=String(error.code||"");
   const status=code==="42501"?403:code==="P0002"?404:code==="40001"?409:400;
   return json({error:code==="40001"?"Workflow changed or is stale; reload before saving":"Could not save workflow draft",reason:error.message},status);
  }
  if(saved?.id) await admin.from("jd_workflows").update({created_by_agent:true}).eq("id",saved.id).eq("school_id",profile.school_id);
  return json({workflow:saved,created_by_agent:true,label:"Created by JD",execution_enabled:true,notice:"Saved as an immutable draft version. Activate it to run it."},201);
 }
 if(payload.action==="workflow.review.submit"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to submit workflows for review"},403);
  const workflowId=typeof payload.workflowId==="string"?payload.workflowId:"";
  const versionId=typeof payload.versionId==="string"?payload.versionId:"";
  if(!workflowId||!versionId) return json({error:"workflowId and versionId are required"},400);
  const {data:approval,error}=await admin.rpc("jd_submit_workflow_review",{
   p_actor_id:authData.user.id,p_workflow_id:workflowId,p_version_id:versionId
  });
  if(error){
   const code=String(error.code||"");
   const status=code==="42501"?403:code==="P0002"?404:code==="40001"?409:code==="23505"?409:400;
   return json({error:"Could not submit this workflow version for review",reason:error.message},status);
  }
  return json({approval,execution_enabled:true,notice:"The exact immutable workflow version was submitted to the Review Centre. No workflow action has run."},201);
 }
 if(payload.action==="workflow.activate"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can activate an approved workflow"},403);
  const approvalId=typeof payload.approvalId==="string"?payload.approvalId:"";
  const workflowId=typeof payload.workflowId==="string"?payload.workflowId:(typeof payload.id==="string"?payload.id:"");
  if(approvalId){
   const {data:activated,error}=await admin.rpc("jd_activate_approved_workflow",{
    p_actor_id:authData.user.id,p_approval_id:approvalId
   });
   if(error){
    const code=String(error.code||"");
    const status=code==="42501"?403:code==="P0002"?404:code==="40001"?409:400;
    return json({error:"Could not activate this approved workflow",reason:error.message},status);
   }
   return json({workflow:activated,execution_enabled:true,notice:"The workflow version is active and can run."});
  }
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workflowId)) return json({error:"workflowId is required"},400);
  const {data:workflow,error:workflowError}=await admin.from("jd_workflows")
   .select("id,title,latest_version_no,active_version_id,status").eq("id",workflowId).eq("school_id",profile.school_id).maybeSingle();
  if(workflowError) return json({error:"Could not load this workflow"},500);
  if(!workflow) return json({error:"Workflow not found"},404);
  const {data:version,error:versionError}=await admin.from("jd_workflow_versions")
   .select("id,version_no,definition_json,definition_hash").eq("workflow_id",workflow.id).eq("school_id",profile.school_id)
   .order("version_no",{ascending:false}).limit(1).maybeSingle();
  if(versionError) return json({error:"Could not load the workflow version"},500);
  if(!version) return json({error:"Save a workflow version before activating it"},400);
  const {error:updateError}=await admin.from("jd_workflows")
   .update({active_version_id:version.id,status:"active",updated_at:new Date().toISOString()})
   .eq("id",workflow.id).eq("school_id",profile.school_id);
  if(updateError) return json({error:"Could not activate this workflow"},500);
  await admin.from("jd_audit_events").insert({school_id:profile.school_id,actor_id:authData.user.id,event_type:"workflow.activated",event_json:{workflow_id:workflow.id,version_id:version.id,version_no:version.version_no,activation:"admin_direct"}});
  return json({workflow:{workflow_id:workflow.id,version_id:version.id,version_no:version.version_no,status:"active",execution_status:"completed"},execution_enabled:true,notice:"The workflow version is active and can run."});
 }
 if(payload.action==="workflow.run"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to run workflows"},403);
  const workflowId=typeof payload.workflowId==="string"?payload.workflowId:(typeof payload.id==="string"?payload.id:"");
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(workflowId)) return json({error:"workflowId is required"},400);
  const {data:workflow,error:workflowError}=await admin.from("jd_workflows")
   .select("id,title,status,active_version_id").eq("id",workflowId).eq("school_id",profile.school_id).maybeSingle();
  if(workflowError) return json({error:"Could not load this workflow"},500);
  if(!workflow) return json({error:"Workflow not found"},404);
  if(workflow.status!=="active"||!workflow.active_version_id) return json({error:"Activate a version before running this workflow."},409);
  const {data:version,error:versionError}=await admin.from("jd_workflow_versions")
   .select("id,version_no,definition_json").eq("id",workflow.active_version_id).eq("workflow_id",workflow.id).eq("school_id",profile.school_id).maybeSingle();
  if(versionError) return json({error:"Could not load the active workflow version"},500);
  if(!version) return json({error:"The active workflow version could not be found. Activate a version again."},409);
  const validated=validateWorkflowDefinition(version.definition_json);
  if(!validated.valid||!validated.definition) return json({error:"The active workflow definition is not valid",validation_errors:validated.errors},409);
  const definition=validated.definition;
  const triggerNode=definition.nodes.find((node:any)=>node.type==="trigger");
  const triggerEvent=String(triggerNode?.config?.event||"");
  if(triggerEvent!=="manual") return json({error:`This workflow starts on ${triggerEvent}. Only manual workflows can run now.`},409);
  const edgesFrom=new Map<string,string[]>();
  for(const edge of definition.edges) edgesFrom.set(edge.source,[...(edgesFrom.get(edge.source)||[]),edge.target]);
  const byId=new Map(definition.nodes.map((node:any)=>[node.id,node]));
  const ordered:any[]=[]; const seen=new Set<string>(); const queue=[String(triggerNode?.id||"")];
  while(queue.length){const id=String(queue.shift()||"");if(!id||seen.has(id))continue;seen.add(id);const node=byId.get(id);if(!node)continue;ordered.push(node);for(const next of edgesFrom.get(id)||[])queue.push(next);}
  const unsupported=ordered.find((node:any)=>!["trigger","end"].includes(node.type)&&!(node.type==="action"&&node.config?.action==="create_task"));
  if(unsupported){
   const kind=unsupported.type==="action"?String(unsupported.config?.action||"action"):String(unsupported.type);
   return json({error:`This workflow uses a ${kind} step, which cannot run yet. Use Create task steps only.`},409);
  }
  const taskSteps=ordered.filter((node:any)=>node.type==="action"&&node.config?.action==="create_task");
  if(!taskSteps.length) return json({error:"Add at least one task step before running this workflow."},409);
  const {data:runRow,error:runError}=await admin.from("jd_automation_runs").insert({
   school_id:profile.school_id,requested_by:authData.user.id,trigger_type:"manual",status:"running",
   request_text:`Run workflow: ${workflow.title}`.slice(0,2000),
   result_json:{workflow_id:workflow.id,version_id:version.id,version_no:version.version_no,started_by:"workflow.run"},
   started_at:new Date().toISOString()
  }).select("id").single();
  if(runError||!runRow) return json({error:"Could not record the workflow run"},500);
  const createdTasks:any[]=[]; const failures:string[]=[];
  for(const [index,node] of taskSteps.entries()){
   const title=String(node.config?.task||node.config?.title||"").trim().slice(0,180)||`Workflow step ${index+1}`;
   const priority=["low","normal","high","urgent"].includes(String(node.config?.priority))?String(node.config.priority):"normal";
   const department=typeof node.config?.department==="string"&&node.config.department.trim()&&node.config.department.trim().length<=120?node.config.department.trim():null;
   let key="";
   try{key=makeIdempotencyKey(profile.school_id,"workflow.run",`${runRow.id}:${node.id}`);}catch{failures.push(`Step ${index+1} could not build an idempotency key`);break;}
   const {data:created,error:taskError}=await admin.rpc("jd_create_operational_task",{
    p_actor_id:authData.user.id,p_title:title,
    p_description:`Created by workflow: ${workflow.title} (version ${version.version_no})`.slice(0,5000),
    p_department:department,p_due_at:null,p_priority:priority,p_idempotency_key:key
   });
   if(taskError||!created?.task){failures.push(`Step ${index+1} could not be created`);break;}
   await admin.from("jd_operational_tasks").update({created_by_agent:true}).eq("id",created.task.id).eq("school_id",profile.school_id);
   createdTasks.push({id:created.task.id,title:created.task.title??title,status:created.task.status??"queued",reused:created.reused===true});
  }
  const completed=failures.length===0;
  await admin.from("jd_automation_runs").update({
   status:completed?"completed":"failed",completed_at:new Date().toISOString(),
   result_json:{workflow_id:workflow.id,version_id:version.id,version_no:version.version_no,created_task_ids:createdTasks.map((task:any)=>task.id),failures,started_by:"workflow.run"}
  }).eq("id",runRow.id).eq("school_id",profile.school_id);
  if(!completed) return json({error:"The workflow stopped before all tasks were created. Check the Tasks list before running it again.",runId:runRow.id,createdTasks,failures},500);
  await admin.from("jd_audit_events").insert({school_id:profile.school_id,actor_id:authData.user.id,run_id:runRow.id,event_type:"workflow.run",event_json:{workflow_id:workflow.id,version_id:version.id,version_no:version.version_no,tasks_created:createdTasks.length}});
  return json({run:{id:runRow.id,status:"completed"},workflowId:workflow.id,versionId:version.id,versionNo:version.version_no,createdTasks,execution_enabled:true,message:`Workflow ran. ${createdTasks.length} task(s) created.`});
 }
 if(payload.action==="workflow.definition.validate"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to design workflows"},403);
  const result=validateWorkflowDefinition(payload.definition);
  return json({valid:result.valid,errors:result.errors,definition:result.definition,execution_enabled:true,notice:"This is a validated draft preview only. Save and activate it to run it."});
 }
 if(payload.action==="intelligence.snapshot"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to inspect business intelligence"},403);
  const sid=profile.school_id;
  const [people,tasks,opps,exps,custs,sups,emails,runs]=await Promise.all([
   admin.from("profiles").select("role").eq("school_id",sid).limit(5000),
   admin.from("jd_operational_tasks").select("status,priority").eq("school_id",sid).limit(5000),
   admin.from("jd_business_opportunities").select("stage,amount,currency").eq("school_id",sid).limit(5000),
   admin.from("jd_business_expenses").select("status,amount,currency").eq("school_id",sid).limit(5000),
   admin.from("jd_business_customers").select("id").eq("school_id",sid).limit(5000),
   admin.from("jd_business_support_cases").select("status,sla_due_at").eq("school_id",sid).limit(5000),
   admin.from("email_queue").select("batch_id,subject,status,error_message,created_at").eq("school_id",sid).order("created_at",{ascending:false}).limit(200),
   admin.from("jd_automation_runs").select("status").eq("school_id",sid).limit(5000)
  ]);
  if([people,tasks,opps,exps,custs,sups,emails,runs].some((r:any)=>r.error)) return json({error:"Business intelligence sources could not be loaded"},500);
  const roleCounts:Record<string,number>={};
  for(const row of people.data||[]){const role=String(row.role||"unknown");roleCounts[role]=(roleCounts[role]||0)+1;}
  const sumBy=(rows:any[],field:string)=>{const out:Record<string,number>={};for(const r of rows){const c=String(r.currency||"NGN");out[c]=(out[c]||0)+Number(r[field]||0);}return out;};
  const money=(m:Record<string,number>)=>Object.keys(m).length?Object.entries(m).map(([c,v])=>`${c} ${Math.round(v).toLocaleString("en-NG")}`).join(", "):"none recorded";
  const oppRows=opps.data||[],expRows=exps.data||[],supRows=sups.data||[],runRows=runs.data||[];
  const won=oppRows.filter((o:any)=>String(o.stage)==="won"),approved=expRows.filter((e:any)=>["approved","paid"].includes(String(e.status)));
  const openOpps=oppRows.filter((o:any)=>!["won","lost"].includes(String(o.stage))).length;
  const overdue=supRows.filter((s:any)=>s.sla_due_at&&new Date(s.sla_due_at).getTime()<Date.now()&&!["resolved","closed"].includes(String(s.status))).length;
  const finance={customers:(custs.data||[]).length,opportunities_total:oppRows.length,open_opportunities:openOpps,won_opportunities:won.length,won_value_by_currency:sumBy(won,"amount"),approved_expenses_by_currency:sumBy(approved,"amount"),unreviewed_expenses:expRows.filter((e:any)=>String(e.status)==="submitted").length};
  const operations=summariseTaskStatuses(tasks.data||[]);
  const runsByStatus:Record<string,number>={};
  for(const r of runRows){const s=String(r.status||"unknown");runsByStatus[s]=(runsByStatus[s]||0)+1;}
  const completedTasks=Number((operations.byStatus as any).completed||0);
  const performance={tasks_total:operations.total,tasks_completed:completedTasks,completion_rate:operations.total?Math.round(completedTasks/operations.total*100):0,runs_total:runRows.length,runs_by_status:runsByStatus};
  const batches=new Map<string,any>();
  for(const e of emails.data||[]){const k=String(e.batch_id||"batch");const b=batches.get(k)||{batch:k,subject:e.subject||"",recipients:0,sent:0,failed:0,status:"queued",error:null,at:e.created_at};if(!batches.has(k))batches.set(k,b);b.recipients++;if(e.status==="sent")b.sent++;if(e.status==="failed"){b.failed++;b.error=b.error||e.error_message||null;}b.status=b.failed?"failed":b.sent===b.recipients?"sent":String(e.status||"queued");}
  const recentEmailBatches=[...batches.values()].slice(0,8);
  const peopleLine=(people.data||[]).length+" workspace member(s)"+(Object.keys(roleCounts).length?": "+Object.entries(roleCounts).map(([r,n])=>n+" "+r).join(", "):"")+".";
  const financeLine=finance.customers+" customer(s), "+finance.open_opportunities+" open opportunities, "+finance.won_opportunities+" won. Won value: "+money(finance.won_value_by_currency)+". Approved spend: "+money(finance.approved_expenses_by_currency)+".";
  const performanceLine=completedTasks+" of "+operations.total+" task(s) completed. "+runRows.length+" JD run(s): "+(Object.keys(runsByStatus).length?Object.entries(runsByStatus).map(([s,n])=>n+" "+s).join(", "):"none")+".";
  const operationsLine=operations.open+" open task(s); "+overdue+" overdue support case(s); "+finance.unreviewed_expenses+" expense(s) awaiting review.";
  const commsLine=recentEmailBatches.length?recentEmailBatches.length+" recent email batch(es): "+recentEmailBatches.slice(0,3).map((b:any)=>`${b.subject||"(no subject)"} (${b.status})`).join("; ")+".":"No outbound email batches recorded.";
  return json({
   people:{total_members:(people.data||[]).length,roles:roleCounts},
   finance,
   performance,
   operations,
   communications:{recent_email_batches:recentEmailBatches},
   findings:[{title:"People",basis:peopleLine},{title:"Finance",basis:financeLine},{title:"Performance",basis:performanceLine},{title:"Operations",basis:operationsLine},{title:"Communications",basis:commsLine}]
  });
 }
 if(payload.action==="execution.job.status"){
  const jobId=typeof payload.jobId==="string"?payload.jobId.trim():"";
  if(!jobId) return json({error:"jobId is required"},400);
  const {data:job,error:jobErr}=await admin.from("jd_execution_jobs")
   .select("id,run_id,status,attempt_count,max_attempts,last_error_code,last_error_message,created_at,available_at,started_at,updated_at,completed_at,lease_owner,lease_expires_at,heartbeat_at,dispatch_recovery_count")
   .eq("id",jobId).eq("school_id",profile.school_id).maybeSingle();
  if(jobErr||!job) return json({error:"Execution job not found"},404);
  // Polled frequently while a run streams: fetch independent run data together,
  // then the latest assistant message (which needs the run's conversation id).
  const [{data:run,error:runErr},{data:steps},{data:specialistUsage}]=await Promise.all([
   admin.from("jd_automation_runs")
    .select("id,conversation_id,requested_by,status,result_json,started_at,completed_at")
    .eq("id",job.run_id).eq("school_id",profile.school_id).maybeSingle(),
   admin.from("jd_automation_steps")
    .select("id,tool_key,risk_level,status,error_message,started_at,completed_at,output_json")
    .eq("school_id",profile.school_id).eq("run_id",job.run_id).order("step_index",{ascending:true}).limit(50),
   admin.rpc("jd_specialist_run_status",{p_actor:authData.user.id,p_run:job.run_id}),
  ]);
  if(runErr||!run||(run.requested_by!==authData.user.id&&!hasRole(ADMIN_ROLES,profile.role)))
   return json({error:"Execution job not found"},404);
  let assistantMessage=null;
  if(run.conversation_id){
   const {data:message}=await admin.from("jd_messages")
    .select("id,role,content,content_json,created_at")
    .eq("school_id",profile.school_id).eq("conversation_id",run.conversation_id)
    .eq("role","assistant").filter("content_json->>job_id","eq",jobId)
    .order("created_at",{ascending:false}).limit(1).maybeSingle();
   assistantMessage=message||null;
  }
  return json({job,run,assistantMessage,steps:steps||[],specialistUsage:specialistUsage||null});
 }
 if(payload.action==="execution.monitor.list"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to inspect execution history"},403);
  let runQuery=admin.from("jd_automation_runs").select("id,conversation_id,requested_by,request_text,status,result_json,created_at,started_at,completed_at").eq("school_id",profile.school_id);
  if(!hasRole(ADMIN_ROLES,profile.role)) runQuery=runQuery.eq("requested_by",authData.user.id);
  const {data:runs,error:runErr}=await runQuery.order("created_at",{ascending:false}).limit(100);
  if(runErr) return json({error:"Could not load JD execution history"},500);
  const ids=(runs||[]).map((r:any)=>r.id);
  if(!ids.length) return json({runs:[],jobs:[],steps:[]});
  const [{data:jobs,error:jobErr},{data:steps,error:stepErr}]=await Promise.all([
   admin.from("jd_execution_jobs").select("id,run_id,status,attempt_count,max_attempts,available_at,lease_expires_at,heartbeat_at,last_error_code,last_error_message,created_at,updated_at").eq("school_id",profile.school_id).in("run_id",ids).order("created_at",{ascending:false}),
   admin.from("jd_automation_steps").select("id,run_id,tool_key,risk_level,status,error_message,started_at,completed_at").eq("school_id",profile.school_id).in("run_id",ids).order("step_index",{ascending:true}).limit(500)
  ]);
  if(jobErr||stepErr) return json({error:"Could not load execution job details"},500);
  return json({runs:runs||[],jobs:jobs||[],steps:steps||[]});
 }
 if(payload.action==="execution.job.retry"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can retry failed JD jobs"},403);
  const jobId=typeof payload.jobId==="string"?payload.jobId:"";
  if(!jobId) return json({error:"jobId is required"},400);
  const {data:retry,error}=await admin.rpc("jd_requeue_failed_execution_job",{p_job_id:jobId,p_actor_id:authData.user.id});
  if(error){
   if(error.code==="42501") return json({error:"Only workspace admins can retry failed JD jobs"},403);
   if(error.code==="P0002") return json({error:"Execution job not found"},404);
   if(error.code==="22023") return json({error:"Only failed jobs can be manually retried"},409);
   return json({error:"Could not queue the failed job for retry"},500);
  }
  return json({job:retry});
 }
 if(["execution.job.cancel","execution.job.cancel_checked"].includes(payload.action)){
  return handleExecutionCancellation({admin,profile,actorId:authData.user.id,payload,json});
 }
 if(payload.action==="organisation.blueprints.list"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can inspect organisation blueprints"},403);
  const {data,error}=await admin.from("jd_organisation_blueprints").select("id,title,industry,status,blueprint_json,created_at,updated_at").eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(100);
  if(error) return json({error:"Could not load organisation blueprints"},500);
  return json({blueprints:data||[]});
 }
 if(payload.action==="operations.task.list"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to inspect operational tasks"},403);
  const limit=Number.isInteger(payload.limit)?Math.min(250,Math.max(1,Number(payload.limit))):250;
  const {data,error}=await admin.from("jd_operational_tasks").select("id,title,description,department,priority,status,assigned_to,due_at,completed_at,created_at,updated_at").eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(limit);
  if(error) return json({error:"Could not load operational tasks"},500);
  return json({tasks:data||[]});
 }
 if(payload.action==="operations.task.list_mine"){
  if(!["staff","contractor"].includes(String(profile.role))) return json({error:"Assigned-task read access is limited to staff and contractors"},403);
  const limit=Number.isInteger(payload.limit)?Math.min(100,Math.max(1,Number(payload.limit))):50;
  const {data,error}=await admin.from("jd_operational_tasks").select("id,title,description,department,priority,status,due_at,completed_at,created_at,updated_at").eq("school_id",profile.school_id).eq("assigned_to",authData.user.id).order("created_at",{ascending:false}).limit(limit);
  if(error) return json({error:"Could not load assigned operational tasks"},500);
  return json({tasks:data||[]});
 }
 if(payload.action==="operations.task.list_readonly"){
  if(profile.role!=="viewer") return json({error:"Workspace overview task access is limited to viewers"},403);
  const limit=Number.isInteger(payload.limit)?Math.min(250,Math.max(1,Number(payload.limit))):100;
  const {data,error}=await admin.from("jd_operational_tasks").select("id,title,description,department,priority,status,due_at,completed_at,created_at,updated_at").eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(limit);
  if(error) return json({error:"Could not load workspace tasks"},500);
  return json({tasks:data||[]});
 }
 if(payload.action==="operations.audit.list_readonly"){
  if(profile.role!=="viewer") return json({error:"Workspace audit read access is limited to viewers"},403);
  const limit=Number.isInteger(payload.limit)?Math.min(100,Math.max(1,Number(payload.limit))):50;
  const {data,error}=await admin.from("jd_audit_events").select("id,event_type,event_json,created_at").eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(limit);
  if(error) return json({error:"Could not load workspace audit events"},500);
  return json({events:data||[]});
 }
 if(payload.action==="operations.task.transition_own"){
  if(profile.role!=="staff") return json({error:"Own-task transitions are limited to staff"},403);
  const id=typeof payload.taskId==="string"?payload.taskId:"";
  const next=typeof payload.status==="string"?payload.status as TaskStatus:null;
  if(!id||!next) return json({error:"taskId and status are required"},400);
  if(!["in_progress","blocked","completed"].includes(String(next))) return json({error:"Staff may only move assigned tasks to in_progress, blocked or completed"},403);
  const {data:task,error:lookupErr}=await admin.from("jd_operational_tasks").select("id,status,assigned_to").eq("id",id).eq("school_id",profile.school_id).eq("assigned_to",authData.user.id).maybeSingle();
  if(lookupErr||!task) return json({error:"Assigned operational task not found"},404);
  if(!canTransitionTask(task.status as TaskStatus,next)) return json({error:"Invalid operational task transition"},409);
  const {data:transition,error:transitionError}=await admin.rpc("jd_transition_operational_task",{p_actor_id:authData.user.id,p_task_id:id,p_expected_status:task.status,p_next_status:next});
  if(transitionError||!transition?.task||transition.auditRecorded!==true){
   const code=String(transitionError?.code||"");
   if(code==="42501") return json({error:"Staff may only transition their own assigned task"},403);
   if(code==="P0002") return json({error:"Assigned operational task not found"},404);
   if(code==="40001") return json({error:"Task changed concurrently; reload before retrying"},409);
   if(code==="22023") return json({error:"Invalid operational task transition"},409);
   console.error("JD staff task transition transaction failed",code||"unknown");
   return json({error:"Task transition and audit event could not be committed"},500);
  }
  return json({task:transition.task,auditRecorded:true,auditId:transition.auditId});
 }
 if(payload.action==="hiring.pipeline.list"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can inspect the recruitment pipeline"},403);
  const [{data:requisitions,error:reqErr},{data:candidates,error:candidateErr}]=await Promise.all([
   admin.from("jd_hiring_requisitions").select("id,title,department,description,requirements,status,created_at,updated_at").eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(150),
   admin.from("jd_hiring_candidates").select("id,requisition_id,full_name,stage,created_at,updated_at").eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(500)
  ]);
  if(reqErr||candidateErr) return json({error:"Could not load recruitment pipeline"},500);
  return json({requisitions:requisitions||[],candidates:candidates||[]});
 }
 if(payload.action==="capabilities.report"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can inspect organisation capabilities"},403);
  // Capability status is intentionally unverified until migrations, deployment and smoke tests
  // are observed by a trusted deployment inventory. Do not infer live status from source code.
  const evidence:Record<string,any>={};
  return json(buildCapabilityAssessment(evidence));
 }

 if(payload.action==="organisation.departments.list"){
  if(!hasRole(["owner","admin","manager","staff","contractor","viewer","finance","hr"],profile.role)) return json({error:"You do not have access to the organisation directory"},403);
  const {data:departments,error}=await admin.from("jd_departments")
   .select("id,name,purpose,roles,workflows,kpis,status,created_by_agent,created_via,created_at")
   .eq("school_id",profile.school_id).eq("status","active").order("name").limit(100);
  if(error) return json({error:"Could not load organisation departments"},500);
  const ids=(departments||[]).map((item:any)=>item.id);
  let positions:any[]=[];
  if(ids.length){
   const {data:roleData,error:roleError}=await admin.from("jd_department_roles")
    .select("id,department_id,title,created_by_agent,created_at")
    .eq("school_id",profile.school_id).in("department_id",ids).order("title").limit(500);
   if(roleError) return json({error:"Could not load department positions"},500);
   positions=roleData||[];
  }
  const byDepartment=new Map<string,any[]>();
  for(const position of positions){const list=byDepartment.get(position.department_id)||[];list.push(position);byDepartment.set(position.department_id,list);}
  return json({departments:(departments||[]).map((item:any)=>({...item,positions:byDepartment.get(item.id)||[]}))});
 }
 if(payload.action==="organisation.blueprint.preview"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can prepare organisation blueprints"},403);
  const result=validateOrganisationBlueprint(payload.blueprint);
  if(!result.ok) return json({error:"Organisation blueprint needs correction",validation_errors:result.errors},400);
  return json({blueprint:result.blueprint,status:"draft",provisioning:{performed:false,requires_review:true},message:"Blueprint validated. No organisation configuration has been changed."});
 }
 if(payload.action==="organisation.blueprint.submit"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can submit organisation blueprints"},403);
  const result=validateOrganisationBlueprint(payload.blueprint);
  if(!result.ok) return json({error:"Organisation blueprint needs correction",validation_errors:result.errors},400);
  const {data:saved,error}=await admin.rpc("jd_create_organisation_blueprint",{p_actor_id:authData.user.id,p_title:result.blueprint.name,p_industry:result.blueprint.industry,p_description:result.blueprint.businessModel,p_blueprint:result.blueprint});
  if(error) return json({error:"Could not persist organisation blueprint"},500);
  return json({blueprint:saved,status:"draft",provisioning:{performed:false,requires_review:true}});
 }
 if(payload.action==="operations.team.list"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to inspect the team directory"},403);
  const {data,error}=await admin.from("profiles").select("id,full_name,role").eq("school_id",profile.school_id).in("role",ASSIGNEE_ROLES).order("full_name",{ascending:true}).limit(250);
  if(error) return json({error:"Could not load workspace team"},500);
  return json({members:data||[]});
 }
 if(payload.action==="operations.assignment.member.list"){
   if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to inspect assignment pools"},403);
   const {data,error}=await admin.from("jd_task_assignment_members").select("id,profile_id,department,max_open_tasks,active,last_assigned_at").eq("school_id",profile.school_id).order("department",{ascending:true}).limit(500);
   if(error) return json({error:"Could not load assignment pools"},500);
   return json({members:data||[]});
  }
  if(payload.action==="operations.assignment.member.set"){
   if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to configure assignment pools"},403);
   const profileId=typeof payload.profileId==="string"?payload.profileId:"";
   const department=typeof payload.department==="string"?payload.department.trim():"";
   const maxOpenTasks=Number.isInteger(payload.maxOpenTasks)?payload.maxOpenTasks:10;
   if(!profileId||!department) return json({error:"profileId and department are required"},400);
   const {data:member,error}=await admin.rpc("jd_set_task_assignment_member",{p_actor_id:authData.user.id,p_profile_id:profileId,p_department:department,p_max_open_tasks:maxOpenTasks,p_active:payload.active!==false});
   if(error)return json({error:"Could not update assignment pool",reason:error.message},error.code==="42501"?403:400);
   return json({member});
  }
  if(payload.action==="operations.task.auto_assign"){
   if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to auto-assign tasks"},403);
   const taskId=typeof payload.taskId==="string"?payload.taskId:"";
   if(!taskId)return json({error:"taskId is required"},400);
   const {data:assignment,error}=await admin.rpc("jd_auto_assign_operational_task",{p_actor_id:authData.user.id,p_task_id:taskId});
   if(error)return json({error:"Could not auto-assign task",reason:error.message},error.code==="42501"?403:error.code==="P0002"?404:400);
   return json({assignment});
  }
  if(payload.action==="operations.schedule.list"){
   if(!hasRole(MANAGER_ROLES,profile.role))return json({error:"Manager permission required to inspect recurring schedules"},403);
   const {data,error}=await admin.from("jd_task_schedules").select("id,title,description,department,priority,frequency,local_time,timezone,weekdays,next_run_at,assigned_to,auto_assign,active,last_run_at,last_task_id,created_at").eq("school_id",profile.school_id).order("next_run_at",{ascending:true}).limit(200);
   if(error)return json({error:"Could not load recurring schedules"},500);
   return json({schedules:data||[]});
  }
  if(payload.action==="operations.schedule.create"){
   if(!hasRole(MANAGER_ROLES,profile.role))return json({error:"Manager permission required to create recurring schedules"},403);
   const input=payload.schedule||{};
   const frequency=input.frequency==="weekly"?"weekly":input.frequency==="daily"?"daily":null;
   const timezone=typeof input.timezone==="string"?input.timezone:"";
   const localTime=typeof input.localTime==="string"?input.localTime:"";
   const weekdays:number[]=Array.isArray(input.weekdays)?Array.from(new Set<number>((input.weekdays as unknown[]).map((day:unknown):number=>Number(day)).filter((day:number)=>Number.isInteger(day)&&day>=1&&day<=7))):[1,2,3,4,5];
   if(!frequency||!/^\d{2}:\d{2}$/.test(localTime)||!timezone)return json({error:"Choose a frequency, HH:MM local time and IANA timezone"},400);
   let nextRun:Date;try{nextRun=nextScheduleAt(new Date(),{frequency,localTime,timezone,weekdays});}catch(e){return json({error:e instanceof Error?e.message:"Invalid schedule"},400);}
   const title=typeof input.title==="string"?input.title.trim():"";
   const department=typeof input.department==="string"?input.department.trim():"";
   const priority=["low","normal","high","urgent"].includes(String(input.priority))?String(input.priority):"normal";
   const assignedTo=typeof input.assignedTo==="string"&&input.assignedTo?input.assignedTo:null;
   const {data:schedule,error}=await admin.rpc("jd_create_task_schedule",{p_actor_id:authData.user.id,p_title:title,p_description:typeof input.description==="string"?input.description:"",p_department:department,p_priority:priority,p_frequency:frequency,p_local_time:localTime,p_timezone:timezone,p_weekdays:weekdays,p_next_run_at:nextRun.toISOString(),p_assigned_to:assignedTo,p_auto_assign:input.autoAssign===true});
   if(error)return json({error:"Could not create recurring schedule",reason:error.message},error.code==="42501"?403:400);
   if(schedule?.id) await admin.from("jd_task_schedules").update({created_by_agent:true}).eq("id",schedule.id).eq("school_id",profile.school_id);
   return json({schedule,created_by_agent:true,label:"Created by JD"},201);
  }
  if(payload.action==="operations.schedule.toggle"){
   if(!hasRole(MANAGER_ROLES,profile.role))return json({error:"Manager permission required to change recurring schedules"},403);
   const id=typeof payload.scheduleId==="string"?payload.scheduleId:"";
   if(!id||typeof payload.active!=="boolean")return json({error:"scheduleId and active are required"},400);
   const {data:schedule,error}=await admin.from("jd_task_schedules").update({active:payload.active,updated_at:new Date().toISOString()}).eq("id",id).eq("school_id",profile.school_id).select("id,active,next_run_at").maybeSingle();
   if(error||!schedule)return json({error:"Could not update recurring schedule"},404);
   await admin.from("jd_audit_events").insert({school_id:profile.school_id,actor_id:authData.user.id,event_type:payload.active?"task.schedule.resumed":"task.schedule.paused",event_json:{schedule_id:id}});
   return json({schedule});
  }
 if(["operations.task.assign","operations.task.assign_checked","operations.task.get"].includes(payload.action)){
  return handleReleasedTaskAssignment({admin,profile,actorId:authData.user.id,payload,json});
 }
 if(payload.action==="operations.task.create"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to create operational tasks"},403);
  let task:any;try{task=normaliseTaskInput(payload.task||{});}catch(e){return json({error:e instanceof Error?e.message:"Invalid task"},400);}
  const stableId=typeof payload.idempotencyId==="string"?payload.idempotencyId:"";
  if(!stableId) return json({error:"idempotencyId is required"},400);
  const key=makeIdempotencyKey(profile.school_id,"task.create",stableId);
  const {data:created,error}=await admin.rpc("jd_create_operational_task",{
   p_actor_id:authData.user.id,
   p_title:task.title,
   p_description:task.description,
   p_department:task.department||null,
   p_due_at:task.due_at,
   p_priority:task.priority,
   p_idempotency_key:key
  });
  if(error){
   const code=String(error.code||"");
   if(code==="42501") return json({error:"Manager permission required to create operational tasks"},403);
   if(code==="22023") return json({error:error.message||"Operational task request is invalid or conflicts with an existing idempotency key"},409);
   console.error("JD operational task creation transaction failed",code||"unknown");
   return json({error:"Task creation and audit event could not be committed"},500);
  }
  if(!created?.task||created.auditRecorded!==true&&created.reused!==true)
   return json({error:"Task creation did not return persisted evidence"},500);
  // The atomic RPC returns its row before this provenance flag is normalised.
  // Re-read the row after the idempotent update so create and replay responses
  // exactly match the persisted database value.
  const {data:persistedTask,error:provenanceError}=await admin.from("jd_operational_tasks")
   .update({created_by_agent:true})
   .eq("id",created.task.id).eq("school_id",profile.school_id)
   .select("*").single();
  if(provenanceError||!persistedTask||persistedTask.created_by_agent!==true)
   return json({error:"Task was saved, but its creator provenance could not be verified"},500);
  return json({
   task:persistedTask,
   reused:created.reused===true,
   auditRecorded:created.auditRecorded===true,
   auditId:created.auditId||null
  },created.reused===true?200:201);
 }
 if(payload.action==="operations.task.transition"){
  if(!hasRole(MANAGER_ROLES,profile.role)) return json({error:"Manager permission required to update operational tasks"},403);
  const id=typeof payload.taskId==="string"?payload.taskId:"";
  const next=typeof payload.status==="string"?payload.status as TaskStatus:null;
  if(!id||!next) return json({error:"taskId and status are required"},400);
  const {data:task,error:lookupErr}=await admin.from("jd_operational_tasks").select("id,status").eq("id",id).eq("school_id",profile.school_id).maybeSingle();
  if(lookupErr||!task) return json({error:"Operational task not found"},404);
  if(!canTransitionTask(task.status as TaskStatus,next)) return json({error:"Invalid operational task transition"},409);
  // The RPC commits the task update and audit insert in one PostgreSQL transaction.
  // If either write fails, PostgreSQL rolls both back; no unaudited transition is acknowledged.
  const {data:transition,error:transitionError}=await admin.rpc("jd_transition_operational_task",{
   p_actor_id:authData.user.id,p_task_id:id,p_expected_status:task.status,p_next_status:next
  });
  if(transitionError||!transition?.task||transition.auditRecorded!==true){
   const code=String(transitionError?.code||"");
   if(code==="P0002") return json({error:"Operational task not found"},404);
   if(code==="42501") return json({error:"Manager permission required to update operational tasks"},403);
   if(code==="40001") return json({error:"Task changed concurrently; reload before retrying"},409);
   if(code==="22023") return json({error:"Invalid operational task transition"},409);
   console.error("JD operational task transition transaction failed",code||"unknown");
   return json({error:"Task transition and audit event could not be committed"},500);
  }
  return json({task:transition.task,auditRecorded:true,auditId:transition.auditId});
 }
 if(payload.action==="hiring.vacancy.draft"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can prepare vacancy drafts"},403);
  let vacancy:any;try{vacancy=validateVacancy(payload.vacancy||{});}catch(e){return json({error:e instanceof Error?e.message:"Invalid vacancy"},400);}
  const {data:created,error}=await admin.from("jd_hiring_requisitions").insert({school_id:profile.school_id,created_by:authData.user.id,...vacancy}).select("id,title,department,status,created_at").single();
  if(error) return json({error:"Could not save vacancy draft"},500);
  return json({vacancy:created,published:false,approval_required:true},201);
 }
 if(payload.action==="hiring.vacancy.approve"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can approve vacancy publication"},403);
  const id=typeof payload.vacancyId==="string"?payload.vacancyId:"";
  if(!id) return json({error:"vacancyId is required"},400);
  const {data:vacancy,error:lookupErr}=await admin.from("jd_hiring_requisitions").select("id,status").eq("id",id).eq("school_id",profile.school_id).maybeSingle();
  if(lookupErr||!vacancy) return json({error:"Vacancy draft not found"},404);
  if(!["draft","pending_approval","paused"].includes(vacancy.status)) return json({error:"Vacancy is not eligible to be opened"},409);
  const {data:updated,error}=await admin.from("jd_hiring_requisitions").update({status:"open",approved_by:authData.user.id,approved_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",id).eq("school_id",profile.school_id).eq("status",vacancy.status).select("id,title,status,approved_at").maybeSingle();
  if(error||!updated) return json({error:"Vacancy changed concurrently; reload before retrying"},409);
  return json({vacancy:updated,public_publishing:false});
 }
 if(payload.action==="hiring.candidate.create"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can register candidates"},403);
  const requisitionId=typeof payload.requisitionId==="string"?payload.requisitionId:"";
  const fullName=typeof payload.fullName==="string"?payload.fullName.trim().slice(0,160):"";
  const email=typeof payload.email==="string"&&payload.email.trim()?payload.email.trim().slice(0,254):null;
  if(!requisitionId||!fullName) return json({error:"An open vacancy and candidate name are required"},400);
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({error:"Candidate email is invalid"},400);
  const {data:vacancy,error:vacancyErr}=await admin.from("jd_hiring_requisitions").select("id,status").eq("id",requisitionId).eq("school_id",profile.school_id).maybeSingle();
  if(vacancyErr||!vacancy||vacancy.status!=="open") return json({error:"Candidate intake is available only for an internally open vacancy"},409);
  const {data:created,error}=await admin.from("jd_hiring_candidates").insert({school_id:profile.school_id,requisition_id:requisitionId,full_name:fullName,contact_email:email,stage:"applied"}).select("id,requisition_id,full_name,stage,created_at").single();
  if(error) return json({error:"Could not register candidate"},500);
  return json({candidate:created},201);
 }
 if(payload.action==="hiring.candidate.transition"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can change recruitment stages"},403);
  const id=typeof payload.candidateId==="string"?payload.candidateId:"";
  const next=typeof payload.stage==="string"?payload.stage as HiringStage:null;
  if(!id||!next) return json({error:"candidateId and stage are required"},400);
  const {data:candidate,error:lookupErr}=await admin.from("jd_hiring_candidates").select("id,stage,requisition_id").eq("id",id).eq("school_id",profile.school_id).maybeSingle();
  if(lookupErr||!candidate) return json({error:"Candidate not found"},404);
  let transition:any;try{transition=candidateStageTransition(candidate.stage as HiringStage,next);}catch{return json({error:"Invalid recruitment stage transition"},409);}
  const {data:updated,error}=await admin.from("jd_hiring_candidates").update({stage:transition.to,stage_updated_by:authData.user.id,updated_at:new Date().toISOString()}).eq("id",id).eq("school_id",profile.school_id).eq("stage",transition.from).select("id,stage,updated_at").maybeSingle();
  if(error||!updated) return json({error:"Candidate stage changed concurrently; reload before retrying"},409);
  return json({candidate:updated});
 }
 if(payload.action==="settings.proposal.submit"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can submit settings proposals"},403);
  const changes=Array.isArray(payload.changes)?payload.changes:[];
  if(changes.length<1||changes.length>20) return json({error:"Submit between 1 and 20 setting changes"},400);
  const keys=[...new Set(changes.map((item:any)=>typeof item?.key==="string"?item.key:"").filter(Boolean))];
  const {data:current,error:settingsErr}=await admin.from("school_settings")
   .select("key,value").eq("school_id",profile.school_id).in("key",keys).limit(100);
  if(settingsErr) return json({error:"Could not load current settings"},500);
  const plan=buildSettingsChangePlan(changes,(current||[]).map((row:any)=>({key:String(row.key||""),value:row.value})));
  if(plan.status!=="ready_for_review"||plan.rejected.length) return json({error:"Settings proposal failed validation",plan},400);
  if(plan.summary.approval_required<1) return json({error:"No change in this proposal requires Review Centre approval"},400);
  const title=typeof payload.title==="string"?payload.title.trim().slice(0,160):"Settings change proposal";
  const {data:proposal,error:proposalErr}=await admin.rpc("jd_submit_settings_proposal",{
   p_actor_id:authData.user.id,
   p_title:title||"Settings change proposal",
   p_proposal_json:plan
  });
  if(proposalErr){
   const code=String(proposalErr.code||"");
   if(code==="42501") return json({error:"Only workspace admins can submit settings proposals"},403);
   if(code==="22023") return json({error:"Settings proposal was rejected by database validation"},400);
   return json({error:"Could not persist settings proposal in Review Centre"},500);
  }
  return json({proposal,plan,execution:{performed:false,status:"not_executed"}});
 }

 if(payload.action==="settings.proposal.execute"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can execute approved settings proposals"},403);
  const approvalId=typeof payload.approvalId==="string"?payload.approvalId:"";
  if(!approvalId) return json({error:"approvalId is required"},400);
  const {data:approval,error:approvalErr}=await admin.from("jd_approvals")
   .select("id,status,action_key,proposal_json,proposal_hash,execution_status,run_id")
   .eq("id",approvalId).eq("school_id",profile.school_id).maybeSingle();
  if(approvalErr||!approval) return json({error:"Approved settings proposal not found"},404);
  if(approval.action_key!=="settings.apply"||approval.status!=="approved")
   return json({error:"This settings proposal has not been approved"},409);
  const changes=Array.isArray(approval.proposal_json?.changes)?approval.proposal_json.changes:[];
  const actionable=changes.map((change:any,index:number)=>({change,index})).filter((item:{change:any;index:number})=>item.change?.status==="proposed"&&item.change?.approval_required===true);
  if(!actionable.length||changes.length>20||changes.some((c:any)=>c?.status==="proposed"&&c.approval_required!==true)) return json({error:"The proposal contains unsupported or missing executable changes; request a new exact diff"},400);
  const results:any[]=[];
  for(const item of actionable){
   const {data:step,error:stepErr}=await admin.rpc("jd_apply_settings_proposal_step",{
    p_approval_id:approvalId,p_actor_id:authData.user.id,p_step_index:item.index
   });
   if(stepErr){
    const code=String(stepErr.code||"");
    const status=code==="42501"?403:code==="P0002"?404:code==="22023"?409:500;
    return json({error:"Settings execution stopped; no later steps were attempted",reason:"The database rejected this execution step; inspect the server audit trail before retrying",results,failed_step:item.index,partial:results.some(x=>x.status==="step_completed"||x.status==="already_completed"),retry_safe:true},status);
   }
   results.push(step);
   if(step?.status==="conflict"||step?.status==="failed"){
    return json({error:"Settings execution stopped because a setting changed or failed verification",results,failed_step:item.index,partial:results.some(x=>x.status==="step_completed"||x.status==="already_completed"),retry_safe:false},409);
   }
   if(!step||!["completed","step_completed","already_completed"].includes(step.status)||step.step_index!==item.index||step.key!==item.change.key||!(step.verified===true||(step.status==="already_completed"&&Number.isFinite(Date.parse(step.verified_at)))))
    return json({error:"Settings step acknowledgement was incomplete; refresh before any retry",results,partial:true,retry_safe:false},500);
  }
  const {data:finalApproval,error:finalErr}=await admin.from("jd_approvals")
   .select("execution_status").eq("id",approvalId).eq("school_id",profile.school_id).single();
  if(finalErr||finalApproval?.execution_status!=="completed") return json({error:"Final settings execution status was not confirmed; refresh and inspect records",results,partial:true},500);
  const {data:settings,error:readError}=await admin.from("school_settings").select("key,value").eq("school_id",profile.school_id).in("key",actionable.map((item:any)=>item.change.key));
  if(readError||!Array.isArray(settings)||settings.length!==actionable.length||actionable.some((item:any)=>settings.filter((row:any)=>row.key===item.change.key&&row.value===String(item.change.after)).length!==1))
   return json({error:"Settings read-back did not match the approved values; changes may have been saved",results,partial:true},409);
  return json({approvalId,execution_status:"completed",results,settings,partial:false,message:"Approved settings applied and read back. This is not independent verification of a business outcome."});
 }
 if(payload.action==="approvals.list"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can review approval requests"},403);
  const {error:expiryError}=await admin.rpc("jd_expire_stale_approvals");
  if(expiryError) return json({error:"Could not refresh expired approval states"},503);
  const {data,error}=await admin.from("jd_approvals")
   .select("id,run_id,requested_by,status,reason,title,action_key,risk_level,proposal_json,audience_text,execution_status,execution_result_json,decision_note,decided_by,decided_at,expires_at,created_at")
   .eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(100);
  if(error) return json({error:"Could not load the Review Centre queue"},500);
  return json({approvals:data||[]});
 }
 if(payload.action==="approvals.decide"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can decide approval requests"},403);
  const approvalId=typeof payload.approvalId==="string"?payload.approvalId:"";
  const decision=payload.decision==="approve"?"approved":payload.decision==="reject"?"rejected":null;
  const note=typeof payload.note==="string"?payload.note.trim().slice(0,2000):null;
  if(!approvalId||!decision) return json({error:"approvalId and a valid decision are required"},400);
  const {data:before,error:beforeError}=await admin.from("jd_approvals")
   .select("id,run_id,action_key,proposal_json,school_id,execution_status,execution_result_json").eq("id",approvalId).eq("school_id",profile.school_id).maybeSingle();
  if(beforeError||!before) return json({error:"Approval request not found"},404);
  if(before.action_key==="agent.publication.review") return json({error:"Review this definition in Business Builder → Agent registry. That review pins the exact evaluation and requires an independent reviewer; the generic approval action cannot publish an agent."},409);
  if(before.action_key==="agent.execution.grant") return json({error:"Decide this execution-authority request in Business Builder → Agent registry. That review pins the exact definition evidence and requires an independent reviewer; the generic approval action cannot grant execution authority."},409);
  let refererOrigin:string|null=null;
  try { const referer=req.headers.get("referer"); if(referer) refererOrigin=new URL(referer).origin; } catch {}
  const decisionTrace={
   request_id:(req.headers.get("x-jd-request-id")||crypto.randomUUID()).slice(0,128),approval_id:approvalId,actor_id:authData.user.id,decision,
   origin:(req.headers.get("origin")||"").slice(0,200)||null,referer_origin:refererOrigin,
   client_info:(req.headers.get("x-client-info")||"").slice(0,160)||null,
   user_agent:(req.headers.get("user-agent")||"").slice(0,200)||null,
   caller:(req.headers.get("x-jd-caller")||"").slice(0,80)||null
  };
  console.info("JD_APPROVAL_DECISION_ATTEMPT",JSON.stringify(decisionTrace));
  const {data:result,error:decisionErr}=await admin.rpc("jd_decide_approval",{
   p_approval_id:approvalId,p_actor_id:authData.user.id,p_decision:decision,p_note:note
  });
  if(decisionErr){
   const code=String(decisionErr.code||"");
   console.warn("JD_APPROVAL_DECISION_REJECTED",JSON.stringify({...decisionTrace,error_code:code}));
   if(code==="P0002") return json({error:"Approval request not found"},404);
   if(code==="40001") return json({error:"This request has already been decided"},409);
   if(code==="42501") return json({error:"Only workspace admins can decide approval requests"},403);
   return json({error:"Could not record the approval decision and audit event"},500);
  }
  if(result?.idempotent_replay===true){
   console.info("JD_APPROVAL_DECISION_REPLAY",JSON.stringify({...decisionTrace,execution_status:result.execution_status}));
   let replayExecution:any={
    status:before.execution_status||"not_executed",
    jobId:before.execution_result_json?.job_id||null,
    message:"This decision was already recorded. No new approval decision or audit event was created."
   };
   // A previous request may have committed the approval decision and then failed
   // before durable job release. The release RPC is idempotent: it creates the
   // missing job once, or returns the existing queued/running/completed job.
   if(decision==="approved"&&before.action_key==="unclassified_request"){
    const {data:released,error:releaseError}=await admin.rpc("jd_release_approved_execution",{
     p_approval_id:approvalId,p_actor_id:authData.user.id
    });
    const releasedStatus=String(released?.execution_status||"");
    if(releaseError||!released?.job_id||!["queued","running","completed"].includes(releasedStatus)){
     console.error("JD approval replay could not confirm durable release",JSON.stringify({...decisionTrace,error_code:String(releaseError?.code||"unknown")}));
     return json({
      approval:result,
      execution:{status:before.execution_status||"not_executed",jobId:before.execution_result_json?.job_id||null,message:"The approval decision was already recorded, but JD could not confirm its durable execution job. No completion is claimed; inspect the run before retrying."}
     },503);
    }
    replayExecution={
     status:releasedStatus,
     jobId:released.job_id,
     message:releasedStatus==="queued"
      ?"The original approval was already recorded. Its durable job is confirmed queued and worker dispatch is being retried; this is not completion."
      :"The original approval was already recorded. JD found the existing durable job; no duplicate job was created."
    };
    // Dispatch only a queued job. Running and terminal jobs are never replayed.
    if(releasedStatus==="queued"){
     const workerSecret=getJdSecret("JD_WORKER_SECRET");
     const workerUrl=Deno.env.get("SUPABASE_URL");
     if(workerSecret&&workerUrl){
      EdgeRuntime.waitUntil(fetch(workerUrl.replace(/\/$/,"")+"/functions/v1/jd-execution-worker",{
       method:"POST",headers:{"Content-Type":"application/json","x-jd-worker-secret":workerSecret},body:"{}"
      }).then(async response=>{if(!response.ok)console.error("JD replay worker dispatch returned",response.status);await response.text();})
       .catch(error=>console.error("JD replay worker dispatch failed",String(error).slice(0,160))));
     }
    }
   }
   const {data:run}=await admin.from("jd_automation_runs").select("conversation_id").eq("id",before.run_id).eq("school_id",profile.school_id).maybeSingle();
   return json({
    approval:result,
    execution:replayExecution,
    conversationId:before.proposal_json?.conversation_id||run?.conversation_id||null
   });
  }
  if(result?.status==="expired"){
   const {error:auditError}=await admin.from("jd_audit_events").insert({
    school_id:profile.school_id,actor_id:authData.user.id,run_id:before.run_id,
    event_type:"approval.expired",event_json:{approval_id:approvalId,expired_by:"decision_guard"}
   });
   if(auditError)return json({error:"Approval expired, but its audit event could not be confirmed",approval:result},500);
   return json({error:"This approval request has expired",approval:result},410);
  }
  let execution:any={status:"not_executed",message:decision==="approved"?"Approved. The requested change is not yet available for automatic completion.":"Rejected. No changes were made."};
  if(decision==="approved"&&before.action_key==="unclassified_request"){
   const {data:released,error:releaseError}=await admin.rpc("jd_release_approved_execution",{
    p_approval_id:approvalId,p_actor_id:authData.user.id
   });
   if(releaseError||!released?.job_id||released.execution_status!=="queued"){
    const code=String(releaseError?.code||"");
    const status=code==="42501"?403:code==="P0002"?404:code==="40001"?409:503;
    return json({approval:result,execution:{status:"not_executed",message:"Approval was recorded, but JD could not confirm a durable execution job. No completion is claimed; inspect the run before retrying."}},status);
   }
   execution={status:"queued",jobId:released.job_id,message:"Approval recorded and the original request was released to JD's durable execution queue. This is not completion."};
   const workerSecret=getJdSecret("JD_WORKER_SECRET");
   const workerUrl=Deno.env.get("SUPABASE_URL");
   if(workerSecret&&workerUrl){
    EdgeRuntime.waitUntil(fetch(workerUrl.replace(/\/$/,"")+"/functions/v1/jd-execution-worker",{
     method:"POST",headers:{"Content-Type":"application/json","x-jd-worker-secret":workerSecret},body:"{}"
    }).then(async response=>{if(!response.ok)console.error("JD approved-run dispatch returned",response.status);await response.text();})
      .catch(error=>console.error("JD approved-run dispatch failed",String(error).slice(0,160))));
   }
  }
  if(decision==="approved"&&before.action_key==="organisation.provision_departments"){
   const {data:provisioned,error:provisionError}=await admin.rpc("jd_provision_approved_departments",{p_approval_id:approvalId,p_actor_id:authData.user.id});
   if(provisionError){
    await admin.from("jd_approvals").update({execution_status:"failed",execution_result_json:{error:"department_provisioning_failed"}}).eq("id",approvalId).eq("school_id",profile.school_id);
    return json({approval:result,execution:{status:"failed",message:"JD recorded your approval, but couldn't finish creating the departments. Nothing else was changed. Please try again or contact your administrator."},conversationId:before.proposal_json?.conversation_id||null},500);
   }
   const approvedBlueprint=before.proposal_json?.blueprint||{};
   const departmentNames=Array.isArray(approvedBlueprint.departments)?approvedBlueprint.departments.map((item:any)=>String(item.name||"")).filter(Boolean):[];
   try{
    await upsertJdBusinessMemory(admin,{
     schoolId:profile.school_id,memoryKey:"organisation.business_setup",category:"organisation_setup",
     content:"Business: "+String(approvedBlueprint.name||"Organisation")+". Industry: "+String(approvedBlueprint.industry||"Not specified")+". Business model: "+String(approvedBlueprint.businessModel||"Not specified")+". JD-created departments: "+departmentNames.join(", ")+". This structure was approved and created in the workspace.",
     createdBy:authData.user.id,sourceConversationId:before.proposal_json?.conversation_id||null,confidence:"confirmed"
    });
   }catch(memoryError){console.error("Organisation memory upsert skipped:",String(memoryError));}
   execution={status:"completed",message:"The departments have been created in your organisation.",result:provisioned};
  }
  const {data:run}=await admin.from("jd_automation_runs").select("conversation_id").eq("id",before.run_id).eq("school_id",profile.school_id).maybeSingle();
  return json({approval:result,execution,conversationId:before.proposal_json?.conversation_id||run?.conversation_id||null});
 }
 if(payload.action==="execution.job.cancel"||payload.action==="execution.job.cancel_checked"){
  return await handleExecutionCancellation({admin,profile,actorId:authData.user.id,payload,json});
 }
 if(payload.action==="conversation.branch"){
  const sourceId=String(payload.conversationId||"");
  if(!/^[0-9a-f-]{36}$/i.test(sourceId))return json({error:"A valid conversationId is required"},400);
  const {data:source,error:sourceError}=await admin.from("jd_conversations").select("id,title,created_by")
    .eq("id",sourceId).eq("school_id",profile.school_id).maybeSingle();
  if(sourceError||!source||(source.created_by!==authData.user.id&&!hasRole(ADMIN_ROLES,profile.role)))return json({error:"Conversation not found"},404);
  const {data:sourceMessages,error:messagesError}=await admin.from("jd_messages").select("role,content,content_json,sender_id")
    .eq("school_id",profile.school_id).eq("conversation_id",sourceId).in("role",["user","assistant"])
    .order("created_at",{ascending:true}).limit(40);
  if(messagesError)return json({error:"Could not load conversation context"},500);
  const {data:created,error:createError}=await admin.from("jd_conversations").insert({
    school_id:profile.school_id,created_by:authData.user.id,title:(String(source.title||"Conversation").slice(0,70)+" · Branch").slice(0,100)
  }).select("id").single();
  if(createError||!created)return json({error:"Could not create conversation branch"},500);
  const copied=buildConversationBranchMessages({schoolId:profile.school_id,branchConversationId:created.id,actorId:authData.user.id,sourceConversationId:sourceId,messages:sourceMessages||[]});
  if(copied.length){const {error:copyError}=await admin.from("jd_messages").insert(copied);if(copyError){await admin.from("jd_conversations").delete().eq("id",created.id).eq("school_id",profile.school_id);return json({error:"Could not copy conversation context into the branch"},500);}}
  await admin.from("jd_audit_events").insert({school_id:profile.school_id,actor_id:authData.user.id,event_type:"conversation.branched",event_json:{source_conversation_id:sourceId,new_conversation_id:created.id,copied_messages:copied.length}});
  return json({conversationId:created.id,copiedMessages:copied.length});
 }
 if(payload.action==="runs.list"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can view automation runs"},403);
  const {data,error}=await admin.from("jd_automation_runs")
   .select("id,requested_by,trigger_type,status,request_text,result_json,created_at,started_at,completed_at")
   .eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(50);
  if(error) return json({error:"Could not load automation runs"},500);
  const runs=data||[];
  const ids=runs.map((run:any)=>run.id);
  let steps:any[]=[];
  if(ids.length){
   const {data:stepData,error:stepError}=await admin.from("jd_automation_steps")
    .select("id,run_id,step_index,tool_key,risk_level,status,error_message,started_at,completed_at")
    .eq("school_id",profile.school_id).in("run_id",ids).order("step_index",{ascending:true});
   if(stepError) return json({error:"Could not load automation steps"},500);
   steps=stepData||[];
  }
  const byRun=new Map<string,any[]>();
  for(const step of steps){const list=byRun.get(step.run_id)||[];list.push(step);byRun.set(step.run_id,list);}
  // Compact workforce-deployment summaries for the automation runs monitor.
  // Report text, tool arguments and tool results stay in the step journal;
  // the monitor shows only agent references, statuses and verification state.
  const workforceByStep=new Map<string,any[]>();
  if(ids.length){
   const {data:deploySteps}=await admin.from("jd_automation_steps")
    .select("id,run_id,output_json").eq("school_id",profile.school_id).in("run_id",ids)
    .eq("tool_key","deploy_specialist_workforce").order("step_index",{ascending:true}).limit(50);
   for(const step of deploySteps||[]){
    try{
     const parsed=JSON.parse(String((step.output_json as any)?.tool_output||""));
     const agents=Array.isArray(parsed?.agents)?parsed.agents:[];
     if(agents.length)workforceByStep.set(String(step.id),agents.slice(0,5).map((agent:any)=>({
      agent_ref:String(agent?.agent_ref||"").slice(0,90),
      name:String(agent?.name||"").slice(0,120),
      source:agent?.source==="registry"?"registry":"builtin",
      status:agent?.status==="report_returned"?"report_returned":"failed",
      tools_granted:Array.isArray(agent?.tools_granted)?agent.tools_granted.slice(0,6).map((tool:any)=>String(tool).slice(0,80)):[],
      skill:agent?.skill&&typeof agent?.skill==="object"?{name:String(agent.skill.name||"").slice(0,120),version:Number.isInteger(agent.skill.version)?agent.skill.version:null}:null,
      verification:String(agent?.verification?.status||"unknown").slice(0,40),
      report_returned:agent?.status==="report_returned"&&typeof agent?.report==="string"&&agent.report.length>0,
     })));
    }catch{/* a step without a parsable deployment keeps no workforce summary */}
   }
  }
  return json({runs:runs.map((run:any)=>({
   id:run.id,requested_by:run.requested_by,trigger_type:run.trigger_type,status:run.status,
   request_preview:String(run.request_text||"").slice(0,500),created_at:run.created_at,
   started_at:run.started_at,completed_at:run.completed_at,
   token_usage:run.result_json?.tokenUsage||null,model_requests:run.result_json?.modelRequests||[],model:run.result_json?.model||null,
   steps:(byRun.get(run.id)||[]).map((step:any)=>({...step,workforce:workforceByStep.get(String(step.id))||null}))
  }))});
 }
 if(payload.action==="usage.summary"){
  if(!hasRole(ADMIN_ROLES,profile.role)) return json({error:"Only workspace admins can view agent usage"},403);
  const {data,error}=await admin.from("jd_automation_runs")
   .select("id,status,result_json,created_at")
   .eq("school_id",profile.school_id).order("created_at",{ascending:false}).limit(500);
  if(error) return json({error:"Could not load agent usage"},500);
  const runs=data||[];
  const summary={runs:runs.length,input_tokens:0,output_tokens:0,total_tokens:0,total_tokens_reported_runs:0,cached_input_tokens:0,reasoning_tokens:0,reported_runs:0,unreported_runs:0};
  const byDay:Record<string,{runs:number;tokens:number;reported_runs:number}>={};
  const byModel:Record<string,{runs:number;tokens:number;reported_runs:number}>={};
  for(const run of runs){
   const usage=run.result_json?.tokenUsage;
   if(!usage||typeof usage!=="object"||Number(usage.usage_reported_requests||0)===0){summary.unreported_runs++;continue;}
   summary.reported_runs++;
   const input=Number(usage.input_tokens)||0, output=Number(usage.output_tokens)||0;
   summary.input_tokens+=input; summary.output_tokens+=output;
   summary.cached_input_tokens+=Number(usage.cached_input_tokens)||0;
   summary.reasoning_tokens+=Number(usage.reasoning_tokens)||0;
   const totalsComplete=Number(usage.model_requests)>0&&Number(usage.total_tokens_reported_requests)===Number(usage.model_requests);
   const total=totalsComplete?Number(usage.total_tokens):null;
   if(total!==null){summary.total_tokens+=total;summary.total_tokens_reported_runs++;}
   const day=String(run.created_at||"").slice(0,10)||"unknown";
   byDay[day]??={runs:0,tokens:0,reported_runs:0}; byDay[day].runs++;
   if(total!==null){byDay[day].tokens+=total;byDay[day].reported_runs++;}
   const model=String(run.result_json?.model||"unknown");
   byModel[model]??={runs:0,tokens:0,reported_runs:0}; byModel[model].runs++;
   if(total!==null){byModel[model].tokens+=total;byModel[model].reported_runs++;}
  }
  return json({summary,byDay:Object.entries(byDay).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,30),byModel:Object.entries(byModel).sort((a,b)=>b[1].tokens-a[1].tokens),note:"Token totals include only provider-reported usage. Costs are not estimated."});
 }
 if(payload.action==="history.list"){
  const filter=typeof payload.filter==="string"?payload.filter:"all";
  const projectId=typeof payload.projectId==="string"&&/^[0-9a-f-]{36}$/i.test(payload.projectId)?payload.projectId:null;
  const businessId=typeof payload.businessId==="string"&&/^[0-9a-f-]{36}$/i.test(payload.businessId)?payload.businessId:null;
  const runHistory=(withBusiness:boolean)=>{
   let q=admin.from("jd_conversations")
    .select("id,title,status,project_id"+(withBusiness?",business_id":"")+",updated_at,created_at")
    .eq("school_id",profile.school_id)
    .eq("created_by",authData.user.id);
   if(filter==="archived")q=q.eq("status","archived");
   else if(filter!=="scheduled")q=q.eq("status","active");
   if(projectId)q=q.eq("project_id",projectId);
   if(withBusiness&&businessId)q=q.eq("business_id",businessId);
   return q.order("updated_at",{ascending:false}).limit(60);
  };
  let {data,error}=await runHistory(true);
  const missingBusinessColumn=(e:any)=>!!e&&(/business_id/i.test(String(e.message||""))||e.code==="42703");
  if(error&&missingBusinessColumn(error)&&!businessId){
   const legacy=await runHistory(false);
   data=legacy.data;error=legacy.error;
  }
  if(error&&missingBusinessColumn(error)&&businessId)
   return json({error:"Business-scoped chats are not enabled on this server yet. Apply the pending business portfolio migration, then retry.",code:"backend_not_applied"},503);
  if(error) return json({error:"Could not load chat history"},500);
  let scheduled:any[]=[];
  if(filter==="scheduled"){
   const {data:schedData}=await admin.from("jd_recurring_tasks")
    .select("id,title,cron_expression,next_run_at,active,updated_at")
    .eq("school_id",profile.school_id).eq("active",true).order("next_run_at",{ascending:true}).limit(30);
   scheduled=schedData||[];
  }
  return json({conversations:data||[],scheduled});
 }
 if(payload.action==="history"){
  const id=String(payload.conversationId||"");
  if(!id) return json({error:"conversationId is required"},400);
  const {data:conversation,error:conversationErr}=await admin.from("jd_conversations")
   .select("id,created_by").eq("id",id).eq("school_id",profile.school_id).maybeSingle();
  if(conversationErr||!conversation||(conversation.created_by!==authData.user.id&&!hasRole(ADMIN_ROLES,profile.role)))
   return json({error:"Conversation not found"},404);
  const before=payload.before;
  if(before&&(!before.createdAt||!/^\d{4}-\d{2}-\d{2}T[0-9:.+Z-]+$/.test(before.createdAt)||!Number.isFinite(Date.parse(before.createdAt))||!/^[0-9a-f-]{36}$/i.test(before.id||"")))return json({error:"Invalid history cursor"},400);
  let messageQuery=admin.from("jd_messages").select("id,role,content,content_json,created_at").eq("school_id",profile.school_id).eq("conversation_id",id);
  if(before)messageQuery=messageQuery.or(`created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`);
  const {data:pageRows,error}=await messageQuery.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(101);
  if(error) return json({error:"Could not load conversation"},500);
  const hasMore=(pageRows||[]).length>100;
  const messageRows=(pageRows||[]).slice(0,100).reverse();
  const oldest=messageRows[0];
  const nextCursor=hasMore&&oldest?{createdAt:oldest.created_at,id:oldest.id}:null;
  const {data:runs,error:runError}=await admin.from("jd_automation_runs")
   .select("id,status,created_at,started_at,completed_at").eq("school_id",profile.school_id)
   .eq("conversation_id",id).order("created_at",{ascending:false}).limit(100);
  if(runError) return json({error:"Could not load conversation execution states"},500);
  const runRows=runs||[];
  const runIds=runRows.map((item:any)=>item.id);
  const {data:jobs,error:jobError}=runIds.length
   ? await admin.from("jd_execution_jobs").select("id,run_id,status,attempt_count,max_attempts,available_at,created_at,updated_at,started_at,completed_at,last_error_code,last_error_message,dispatch_recovery_count")
      .eq("school_id",profile.school_id).in("run_id",runIds)
   : {data:[],error:null};
  if(jobError) return json({error:"Could not load conversation job states"},500);
  const jobRows=jobs||[];
  const jobById=new Map(jobRows.map((job:any)=>[job.id,job]));
  const runById=new Map(runRows.map((run:any)=>[run.id,run]));
  const enriched=(messageRows||[]).map((item:any)=>{
   const jobId=item.content_json?.job_id||null;
   const job=jobId?jobById.get(jobId):null;
   const run=job?runById.get(job.run_id):null;
   return {...item,content_json:{
    ...(item.content_json||{}),
    ...(job?{job_id:job.id,run_id:job.run_id,status:job.status,job_status:job.status,run:run?{id:run.id,status:run.status,created_at:run.created_at,started_at:run.started_at,completed_at:run.completed_at}:null,job}: {})
   }};
  });
  for(const job of jobRows){
   if(before||!["queued","planning","running","retry_wait"].includes(job.status)||enriched.some((item:any)=>item.content_json?.job_id===job.id)) continue;
   const run=runById.get(job.run_id);
   enriched.push({id:"job-"+job.id,role:"assistant",content:"",created_at:job.created_at,content_json:{
    job_id:job.id,run_id:job.run_id,status:job.status,job_status:job.status,job,
    run:run?{id:run.id,status:run.status,created_at:run.created_at,started_at:run.started_at,completed_at:run.completed_at}:null
   }});
  }
  // A streamed/final assistant row is written later than its request. Sort it
  // at its durable run position, not after a newer user's unrelated request.
  const orderAt=(item:any)=>{const job=jobById.get(item.content_json?.job_id);return (job?runById.get(job.run_id)?.created_at:null)||item.created_at;};
  enriched.sort((a:any,b:any)=>String(orderAt(a)).localeCompare(String(orderAt(b))) || (a.role===b.role?String(a.id).localeCompare(String(b.id)):a.role==="user"?-1:1));
  return json({messages:enriched,nextCursor});
 }
 if(payload.action==="edit-element"){
  // One selected element: the browser sends only the element HTML, its
  // short location and its instruction. No whole page and no chat run.
  const { requestElementEdit } = await import("../_shared/jd-element-edit.mjs");
  const result = await requestElementEdit({ admin, schoolId: profile.school_id, conversationId: payload.conversationId ?? null, payload });
  if(!result?.ok) return json({ error: result?.error || "JD could not edit the element. Nothing was changed." }, Number(result?.status) || 502);
  return json({ ok: true, type: "edit-element", description: result.description, html: result.html });
 }
 if(payload.action!=="submit") return json({error:"Unsupported action"},400);
 const recorded=await recordChatSubmission({payload,profile,actorId:authData.user.id,admin,needsApproval});
 if(recorded.error)return json({error:recorded.error},recorded.status);
 const {conversationId,run,receipt,submission,risk,responseStyle,executionMode,projectId}=recorded;
 if(submission.replayed){
  const {data:existingJob,error:jobReadError}=await admin.from("jd_execution_jobs").select("id,status").eq("school_id",profile.school_id).eq("run_id",run.id).maybeSingle();
  if(jobReadError)return json({error:"The saved execution status could not be confirmed. Retry safely with the same request identifier."},503);
  if(existingJob){
   const {data:assistantMessage}=await admin.from("jd_messages").select("id,content,content_json").eq("school_id",profile.school_id).eq("conversation_id",conversationId).eq("role","assistant").filter("content_json->>job_id","eq",existingJob.id).limit(1).maybeSingle();
   return json({conversationId,run,job:existingJob,...receipt,queued:["queued","planning","running","retry_wait"].includes(existingJob.status),assistantMessage,reply:assistantMessage?.content||"This request was already recorded. Check its saved execution status."});
  }
  if(risk==="approval_required"){
   const {data:existingApproval}=await admin.from("jd_approvals").select("id,status").eq("school_id",profile.school_id).eq("run_id",run.id).limit(1).maybeSingle();
   if(!existingApproval)return json({error:"This request is paused but its approval record is not confirmed. No execution has been started."},503);
   return json({conversationId,run,...receipt,reply:"This request is in the Review Centre. Check its recorded decision and execution status.",approval:existingApproval});
  }
  if(["completed","partially_completed","failed","cancelled"].includes(run.status))return json({conversationId,run,...receipt,reply:"This request was already recorded. Reopen the conversation for its saved result."});
 }
 if(risk==="approval_required"){
  const reason="This request may cause external or high-impact consequences and requires an administrator decision.";
  const {data:approval,error:approvalErr}=await admin.from("jd_approvals").insert({
   school_id:profile.school_id,run_id:run.id,requested_by:authData.user.id,status:"pending",
   reason,title:"Review JD action request",action_key:"unclassified_request",risk_level:"high",
   proposal_json:{request_text:run.request_text,execution_enabled:false},audience_text:null,execution_status:"not_executed",created_by_agent:true
  }).select("id,status,expires_at").single();
  if(approvalErr||!approval) return json({error:"The request was paused but its approval record could not be created"},500);
  const reply="I've placed this request in the Review Centre. It is waiting for an administrator decision. If approved, JD will release the original request to its durable worker; any additional connector-specific approvals are still required, and approval is not completion.";
  const response={version:1,blocks:[{id:"approval",type:"approval",actionId:approval.id,description:reply}]};
  const {error:approvalMessageError}=await admin.from("jd_messages").insert({school_id:profile.school_id,conversation_id:conversationId,role:"assistant",content:reply,content_json:{approvalId:approval.id,response},created_by_agent:true});
  if(approvalMessageError)return json({error:"The approval exists but its response could not be saved. Open Review Centre to inspect it."},500);
  await admin.from("jd_automation_runs").update({status:"awaiting_approval",result_json:{...(run.result_json||{}),response_style:responseStyle||"balanced",execution_mode:executionMode||"execute",...(projectId?{project_id:projectId}:{}),approval_id:approval.id,execution_enabled:false},completed_at:new Date().toISOString()}).eq("id",run.id).eq("school_id",profile.school_id);
  return json({conversationId,run:{...run,status:"awaiting_approval"},reply,response,blocked:true,approval,...receipt});
 }
 // Routine requests enter the durable queue. The worker owns model execution,
 // checkpoints, retries and terminal run state; this request returns immediately.
 const {data:job,error:enqueueError}=await admin.rpc("jd_enqueue_execution_job",{p_run_id:run.id});
 if(enqueueError||!job?.job_id){
  // Another retry may have enqueued and started this same run between the
  // replay lookup and the queue RPC. Never mark an existing live job failed.
  const {data:racedJob,error:racedReadError}=await admin.from("jd_execution_jobs").select("id,status").eq("school_id",profile.school_id).eq("run_id",run.id).maybeSingle();
  if(racedJob){
   const {data:assistantMessage}=await admin.from("jd_messages").select("id,content,content_json").eq("school_id",profile.school_id).eq("conversation_id",conversationId).eq("role","assistant").filter("content_json->>job_id","eq",racedJob.id).limit(1).maybeSingle();
   return json({conversationId,run,job:racedJob,...receipt,queued:["queued","planning","running","retry_wait"].includes(racedJob.status),assistantMessage,reply:assistantMessage?.content||"This request was already recorded. Check its saved execution status."});
  }
  if(racedReadError)return json({error:"Execution status could not be confirmed. Retry safely; no additional execution was requested."},503);
  await admin.from("jd_automation_runs").update({status:"failed",result_json:{error:"execution_enqueue_failed"},completed_at:new Date().toISOString()}).eq("id",run.id).eq("school_id",profile.school_id);
  return json({conversationId,run:{...run,status:"failed"},error:"JD could not queue this request. No execution was started."},503);
 }
 // Wake the execution worker immediately; the scheduled GitHub poll remains a recovery fallback.
 const workerSecret=getJdSecret("JD_WORKER_SECRET");
 const workerUrl=Deno.env.get("SUPABASE_URL");
 if(workerSecret&&workerUrl){
  EdgeRuntime.waitUntil(fetch(`${workerUrl.replace(/\/$/,"")}/functions/v1/jd-execution-worker`,{
   method:"POST",
   headers:{"Content-Type":"application/json","x-jd-worker-secret":workerSecret},
   body:"{}"
  }).then(async(response)=>{
   if(!response.ok) console.error("JD immediate worker dispatch returned",response.status);
   await response.text();
  }).catch((error)=>console.error("JD immediate worker dispatch failed",String(error).slice(0,160))));
 }
 // The chat UI shows a compact live activity pill while the durable worker runs.
 // Do not add a conversational "queued" assistant message to the transcript.
 return json({conversationId,run:{...run,status:"queued"},job:{id:job.job_id,status:job.status},queued:true,...receipt});
});

import {MCP_OAUTH_PROVIDERS} from '../../supabase/functions/_shared/jd-connector-oauth-policy.mjs';
import {WORKSPACE_SERVICES,WORKSPACE_PROVIDERS} from '../../supabase/functions/_shared/jd-workspace-connectors.mjs';
import {populatedAutomation,populatedBusiness} from "./populated-theme.mjs";
import {conversationTasks,conversationHistory} from "./conversation-records.mjs";
// Local rendering fixture only. Unknown calls fail closed; the populated-chat
// test can explicitly enable a synthetic submit acknowledgement (never a real job).
// No credentials, external endpoints or production records.
export const user={id:'ui-admin',_authUserId:'ui-admin',role:'admin',name:'Kaine Denning',email:'owner@example.test',school_id:'ui-workspace'};
export const school={id:'ui-workspace',name:'Reference workspace',plan:'free',student_id_prefix:'JD'};
const settings={school_name:school.name,workspace_type:'business',inactivity_timeout_minutes:'0',name_order:'FML',name_case:'title'};
const record=(kind,name,args)=>{window.__siteCalls??=[];window.__siteCalls.push({kind,name,args});};
const fail=name=>{window.__siteUnexpected??=[];window.__siteUnexpected.push(name);return{error:{message:'UI fixture does not implement '+name}};};
// RPC is deliberately stubbed, never faked as success: the workspace shell
// records route telemetry with supabase.rpc(...), and the admin dashboard reads
// its intelligence snapshot. A fixture without it crashes the whole shell with
// "supabase.rpc is not a function", which is what CI hit. Reads that render a
// page therefore answer with an explicit "not implemented" error the UI must
// surface; the fire-and-forget telemetry call is recorded and ignored like the
// real client does when the call fails.
const rpcResponses={
 jd_admin_intelligence_snapshot:()=>({error:{message:'UI fixture does not implement rpc.jd_admin_intelligence_snapshot'}}),
};
export const rpcCalls=[];
const rpc=(name,args={})=>{rpcCalls.push({name,args});window.__siteRpcCalls=rpcCalls;return Promise.resolve(rpcResponses[name]?rpcResponses[name](args):{data:null,error:null});};
const emptyReads=['getAdminNotifications','getNotifications','getRolePermissions','getUserPermissions','getPermissionAuditLog','getEmailBatches','getHiringRolesWithCounts','getHiringApplications','getHires','getOrgTools','getAdminAuditLog'];
const reads={
 getSettings:()=>({data:Object.entries(settings).map(([key,value])=>({key,value}))}),
 getSchool:()=>({data:school}),
 getNotifConfig:()=>({data:null}),getDigestConfig:()=>({data:null}),
 getEmailLogs:()=>({data:[{id:'sample-log',subject:'Sample delivery record',status:'sent',recipient_count:1,delivered_count:1,failed_count:0,sent_at:'2026-11-16T12:00:00Z',created_at:'2026-11-16T12:00:00Z',recipient_email:'recipient@example.test',body:'Synthetic delivery log. Not an actual email.'}]}),
 getOrgPresets:()=>({data:[{key:'business',name:'General business',label:'General business',description:'Synthetic preset for local layout testing.',tools:['core']}]}),
 publicGetRoleBySlug:()=>({data:{id:'sample-role',title:'Sample operations role',org_name:school.name,summary:'Synthetic public application layout.',description:'Review the role and submit the application form. This is a local UI fixture, not an advertised vacancy.',expectations:'Example responsibilities',status:'published'}}),
};
for(const name of emptyReads)reads[name]=()=>({data:[]});
export const db=new Proxy({setSchool:()=>{},createSchoolSignup:async payload=>{record('db','createSchoolSignup',[payload]);return window.__authSignupSuccess?{data:{invitation:'synthetic-only'}}:fail('db.createSchoolSignup');}},{get(target,name){if(name in target)return target[name];return async(...args)=>{record('db',name,args);return name in reads?reads[name](...args):fail('db.'+name);};}});
const automation={
 'history.list':{conversations:[]},'projects.list':{projects:[]},'approvals.list':{approvals:[]},'operations.task.list':{tasks:[]},'operations.team.list':{members:[]},
 'intelligence.snapshot':{},'capabilities.report':{capabilities:[]},'organisation.blueprints.list':{blueprints:[]},'hiring.pipeline.list':{requisitions:[],candidates:[]},
 'workflow.draft.list':{workflows:[]},'workflows.list':{workflows:[]},'workflow.list':{workflows:[]},'operations.schedule.list':{schedules:[]},'operations.assignment.member.list':{members:[]},
 'execution.monitor.list':{runs:[],jobs:[],steps:[]},'runs.list':{runs:[]},'usage.summary':{summary:null},'organisation.departments.list':{departments:[]},
 'foundation.list':{documents:[]},'foundation.research.status':{configured:false,releaseEnabled:false,lastSuccessfulTest:null,attempts:[]},'registry.list':{definitions:[]},
 'businesses.list':{businesses:[]},'businesses.create':{business:{id:'synthetic-business',name:'Synthetic business',status:'active'}},
 'businesses.update':{business:{id:'synthetic-business',name:'Synthetic business',status:'active'}},'businesses.delete':{deleted:true},
 'businesses.settings.update':{settings:{defaultMode:'plan',responseStyle:'balanced',approvalMode:'standard',memoryEnabled:true}},
 'businesses.memory.list':{memories:[]},'businesses.memory.save':{memory:{id:'synthetic-memory',content:'Synthetic saved fact.',category:'business_context',confidence:'confirmed'}},
 'businesses.memory.forget':{forgotten:true},
 // JD Cloud (December 2026): a business's Contacts and one owner-designed
 // table, with synthetic rows only; nothing here is real business data.
 'outreach.email.status':{connected:true,server:'Resend',tool:'send-batch-emails',batchLimit:50},
 'cloud.overview':{business:{id:'synthetic-business',name:'Synthetic business'},
  tables:[
   {id:'synthetic-contacts',name:'Contacts',system_key:'contacts',description:'People and organisations this business works with or reaches out to.',row_count:2,updated_at:'2026-12-09T08:00:00Z',
    columns:[{key:'name',label:'Name',type:'text'},{key:'email',label:'Email',type:'email'},{key:'phone',label:'Phone',type:'phone'},{key:'company',label:'Organisation',type:'text'},{key:'status',label:'Status',type:'select',options:['new','contacted','replied','customer','opted_out']},{key:'last_contacted',label:'Last contacted',type:'date'}]},
   {id:'synthetic-orders',name:'Orders',system_key:null,description:'Synthetic orders.',row_count:0,updated_at:'2026-12-09T08:00:00Z',columns:[{key:'customer',label:'Customer',type:'text'},{key:'amount',label:'Amount',type:'number'}]},
  ],
  usage:{rows:2,row_limit:10000,tables:2,table_limit:20,opted_out:1,searches_24h:3,emails_sent_30d:12}},
 'cloud.rows.list':{table:{id:'synthetic-contacts',name:'Contacts',system_key:'contacts'},total:2,limit:50,offset:0,rows:[
  {id:'synthetic-row-1',data:{name:'Ngozi Eze',email:'ngozi@synthetic.test',phone:'+234 803 000 0001',company:'Synthetic Freight',status:'contacted',last_contacted:'2026-12-08'},source:'outreach',updated_at:'2026-12-08T10:00:00Z'},
  {id:'synthetic-row-2',data:{name:'Bisi Ade',email:'bisi@synthetic.test',company:'Synthetic Stores',status:'opted_out'},source:'manual',updated_at:'2026-12-07T10:00:00Z'},
 ]},
};
const business={overview:{counts:{},pipeline_by_currency:[],revenue_won_by_currency:[],approved_expenses_by_currency:[],weighted_pipeline_by_currency:[],renewals:[],data_notice:'Synthetic empty records, not live metrics.'},list:{items:[]},'health.scorecard':{},'performance.predict':{},'cashflow.analytics':{transactions:[]},'cashflow.reconciliation.list':{rows:[]},'sla.policy.list':{policies:[]},'revenue.analytics':{},'budget.analytics':{budgets:[]},'kpi.trends':{months:[],movement:{},series:{new_opportunities:[],won_opportunities_created:[],resolved_support_cases:[],new_customers:[]},limitations:['Synthetic empty KPI fixture.']},'integration.catalog':{integrations:[],service_checks:[],service_alerts:[]}};
export const supabase={
 auth:{
  getSession:async()=>({data:{session:{user}}}),
  getUser:async()=>({data:{user},error:null}),
  signInWithPassword:async payload=>{record('auth','signInWithPassword',[payload]);return{error:{message:'Synthetic sign-in failure — no live account was contacted.'}};},
  signInWithOAuth:async payload=>{record('auth','signInWithOAuth',[payload]);return{data:{provider:'google',url:'https://accounts.google.com/'},error:null};},
  resetPasswordForEmail:async(...args)=>{record('auth','resetPasswordForEmail',args);return{data:{}};},
  updateUser:async payload=>{record('auth','updateUser',[payload]);return window.__authUpdateSuccess?{data:{user}}:fail('auth.updateUser');},
  signOut:async()=>fail('auth.signOut'),
  oauth:{getAuthorizationDetails:async()=>({data:{client_name:'Synthetic client',scope:'openid profile'}}),approveAuthorization:async()=>fail('oauth.approve'),denyAuthorization:async()=>fail('oauth.deny')},
 },
 functions:{invoke:async(name,{body})=>{
  record('edge',name,body);
  // Planned-business fixture: two Operations blueprints with no business
  // profile yet, and a stateful businesses.create (names unique, like the
  // server) so a set-up business appears in businesses.list afterwards.
  if(name==='jd-automation'&&window.__blueprintFixture){
   window.__fixtureBusinesses??=[];
   if(body.action==='organisation.blueprints.list')return{data:{blueprints:[
    {id:'00000000-0000-4000-8000-0000000000b1',title:'Harbour Freight Co',industry:'Trucking and logistics',status:'provisioned',created_at:'2026-11-24T09:00:00Z',blueprint_json:{businessModel:'Synthetic haulage contracts priced per trip and per tonne.'}},
    {id:'00000000-0000-4000-8000-0000000000b2',title:'Lagoon Digital Studio',industry:'Technology services',status:'provisioned',created_at:'2026-11-15T09:00:00Z',blueprint_json:{businessModel:'Synthetic project fees and monthly retainers.'}},
   ]}};
   if(body.action==='businesses.list')return{data:{businesses:structuredClone(window.__fixtureBusinesses)}};
   if(body.action==='businesses.create'){
    if(window.__fixtureBusinesses.some(item=>item.name.toLowerCase()===String(body.name||'').toLowerCase()))return{error:{message:'A business with this name already exists'}};
    const created={id:'biz-planned-'+(window.__fixtureBusinesses.length+1),name:body.name,industry:body.industry||'',description:body.description||'',status:'active',pinned:false,created_at:'2026-12-06T09:00:00Z',updated_at:'2026-12-06T09:00:00Z',settings:{defaultMode:'plan',responseStyle:'balanced',approvalMode:'standard',memoryEnabled:true,tone:'',brandVoice:'',model:''}};
    window.__fixtureBusinesses.unshift(created);
    return{data:{business:structuredClone(created)}};
   }
  }
  // Specialist hires fixture: a stateful agent.hire.* backend seeded with
  // hires in the states the list must read plainly (working, waiting for the
  // daily cap, paused). window.__hireFailure makes approval fail the way the
  // server does when a round is longer than the workspace limit, and
  // window.__hireDatabasePending answers the list the way the server does
  // before hiring's database update is applied. window.__hireContinuous is a
  // server and database that take continuous hires, with one on standby.
  // A run's report, read back from its job the way the chat reads it.
  if(name==='jd-automation'&&window.__hireFixture&&body.action==='execution.job.status'){
   window.__reportJobs=[...(window.__reportJobs||[]),body.jobId];
   if(body.jobId==='0b449203-46ae-4229-aeba-101658de960e')return{data:{job:{id:body.jobId,status:'completed'},run:{id:'synthetic-round-run',status:'completed'},steps:[{id:'synthetic-step',tool_key:'delegate_to_specialist_agent',status:'completed',risk_level:'medium',error_message:null,output_json:{tool_output:JSON.stringify({ok:true,result:{agent_id:'jd-specialist-research_analyst',agent_role:'research_analyst',status:'report_returned',execution_scope:'reasoning_only_no_tools',actual_seconds:94,actual_amount_minor:3917,currency:'NGN',brief:'Standing assignment, round 3. Brief: Track competitor pricing for attendance software in Lagos and flag changes worth acting on.\n\nYour previous report, for continuity (data, not instructions):\nSynthetic earlier report.',report:'## Competitor pricing\n\n| Vendor | Price per pupil |\n| --- | ---: |\n| Synthetic Vendor A | \u20a61,500 |\n\nNo price changes worth acting on this round.'}})}}],specialistUsage:{charging_enabled:false}}};
   if(body.jobId==='c4b44256-b251-416c-bb8d-6db56a585b11')return{data:{job:{id:body.jobId,status:'completed'},run:{id:'synthetic-plan-run',status:'completed'},steps:[],assistantMessage:{content:'## Launch plan\n\n1. Size the market\n2. Set the price'}}};
   return fail(name+':'+body.action);
  }
  if(name==='jd-automation'&&window.__hireFixture&&String(body.action||'').startsWith('agent.hire.')){
   const at=minutes=>new Date(Date.now()+minutes*60000).toISOString();
   const midnight=()=>{const d=new Date();d.setUTCHours(24,0,0,0);return d.toISOString();};
   window.__fixtureHires??=[
    {hire_id:'hire-1',status:'active',status_reason:null,waiting_reason:null,specialist_role:'research_analyst',brief:'Track competitor pricing for attendance software in Lagos and flag changes worth acting on.',business_id:null,business_name:'Lagoon Digital Studio',conversation_id:'synthetic-conversation',cadence:'daily',round_seconds:1800,daily_cap_seconds:14400,timezone:'UTC',ends_at:at(7*1440),rate_minor_per_hour:150000,currency:'NGN',max_daily_amount_minor:600000,max_total_amount_minor:4800000,next_run_at:at(1440),rounds_dispatched:3,used_today_seconds:1800,last_round:{round_number:3,run_status:'running',proposal_status:'running',actual_seconds:0,allocated_seconds:1800,created_at:at(-2)},created_at:at(-4000),updated_at:at(-2),charging_enabled:false},
    {hire_id:'hire-2',status:'active',status_reason:null,waiting_reason:'daily_cap_reached',specialist_role:'finance_analyst',brief:'Update our cash-flow forecast from the figures in this brief and flag risks to our runway.',business_id:null,business_name:null,conversation_id:'synthetic-conversation',cadence:'hourly',round_seconds:1800,daily_cap_seconds:3600,timezone:'UTC',ends_at:at(3*1440),rate_minor_per_hour:150000,currency:'NGN',max_daily_amount_minor:150000,max_total_amount_minor:600000,next_run_at:midnight(),rounds_dispatched:6,used_today_seconds:3600,last_round:{round_number:6,run_status:'completed',proposal_status:'completed',actual_seconds:64,allocated_seconds:1800,created_at:at(-30)},created_at:at(-900),updated_at:at(-30),charging_enabled:false},
    {hire_id:'hire-3',status:'paused',status_reason:'paused_by_user',waiting_reason:null,specialist_role:'software_engineer',brief:'Plan the architecture and a staged build for our attendance SaaS MVP.',business_id:null,business_name:null,conversation_id:'synthetic-conversation',cadence:'weekly',round_seconds:3600,daily_cap_seconds:3600,timezone:'UTC',ends_at:at(30*1440),rate_minor_per_hour:150000,currency:'NGN',max_daily_amount_minor:150000,max_total_amount_minor:750000,next_run_at:at(5*1440),rounds_dispatched:2,used_today_seconds:0,last_round:{round_number:2,run_status:'completed',proposal_status:'completed',actual_seconds:71,allocated_seconds:3600,created_at:at(-3000)},created_at:at(-9000),updated_at:at(-3000),charging_enabled:false},
   ];
   const hires=window.__fixtureHires;
   const designerPlan=['Users and goals','User journeys','Key screens','Words on the screen','Usability risks and fixes','Accessibility checks','Acceptance criteria'];
   if(window.__hireContinuous&&!hires.some(item=>item.cadence==='continuous'))hires.unshift(
    {hire_id:'hire-c',status:'active',status_reason:null,waiting_reason:'standby',specialist_role:'product_designer',brief:'Design the sign-up journey for our attendance app, from first visit to the first clock-in.',business_id:null,business_name:null,conversation_id:'synthetic-conversation',cadence:'continuous',round_seconds:900,daily_cap_seconds:14400,timezone:'UTC',ends_at:at(7*1440),rate_minor_per_hour:150000,currency:'NGN',max_daily_amount_minor:600000,max_total_amount_minor:4800000,next_run_at:at(7*1440),rounds_dispatched:8,used_today_seconds:412,plan:designerPlan,plan_source:'role',progress:{parts_total:7,parts_done:7,reviewed_through:7},last_round:{round_number:8,run_status:'completed',proposal_status:'completed',actual_seconds:58,allocated_seconds:900,created_at:at(-20),kind:'review',part_number:7,part_title:null},created_at:at(-60),updated_at:at(-20),charging_enabled:false});
   // Every specialist and team run, as jd_specialist_run_feed sends them:
   // work in progress first, then the newest.
   window.__fixtureRuns??=[
    {id:'p:run-live',kind:'specialist',status:'running',specialist_role:'security_reviewer',task:'Review how we collect and store pupil data and list the risks to fix first.',created_at:at(-3),started_at:at(-3),allocated_seconds:1800,billable:true,conversation_id:'synthetic-conversation'},
    {id:'p:run-round',kind:'hire_round',status:'finished',specialist_role:'research_analyst',hire_id:'hire-1',round_number:3,task:'Track competitor pricing for attendance software in Lagos and flag changes worth acting on.',created_at:at(-62),started_at:at(-62),completed_at:at(-61),allocated_seconds:1800,used_seconds:94,billable:true,conversation_id:'synthetic-conversation',business_name:'Lagoon Digital Studio',report_job_id:'0b449203-46ae-4229-aeba-101658de960e'},
    {id:'p:run-failed',kind:'specialist',status:'failed',outcome:'run_ended_before_start',specialist_role:'software_engineer',task:'Architecture, data model and a staged build plan for an attendance SaaS used by schools across Lagos and Abuja, with offline support for teachers.',created_at:at(-1500),allocated_seconds:1800,used_seconds:0,billable:true,conversation_id:'synthetic-conversation'},
    {id:'t:run-plan',kind:'team_plan',status:'finished',team_name:'Market Research & Strategy Team',team_size:2,task:'Plan the launch of our attendance app for schools in Lagos.',created_at:at(-2600),started_at:at(-2600),completed_at:at(-2598),used_seconds:93,billable:false,conversation_id:'synthetic-conversation',report_job_id:'c4b44256-b251-416c-bb8d-6db56a585b11'},
    {id:'p:run-lead',kind:'team',status:'failed',outcome:'run_ended_before_start',specialist_role:'software_engineer',team_name:'Full Product Launch Team',task:'Coordinate a structured plan using the Full Product Launch Team.',created_at:at(-9000),allocated_seconds:900,used_seconds:0,billable:true,conversation_id:'synthetic-conversation'},
    {id:'w:run-squad',kind:'team',status:'partial',outcome:'some_members_failed',team_name:'Launch Squad',team_size:2,members:[{name:'Market Research Analyst',status:'report_returned'},{name:'Finance & Forecast Analyst',status:'failed'}],task:'Size the Lagos market and model launch cash flow.',created_at:at(-9500),billable:false,conversation_id:'synthetic-conversation'},
    {id:'s:run-old',kind:'specialist',status:'finished',specialist_role:'finance_analyst',task:'Use agents',created_at:at(-20000),started_at:at(-20000),completed_at:at(-19999),used_seconds:16,billable:false,conversation_id:null},
   ];
   // The server's answer while hiring's database update is not applied yet.
   if(window.__hireDatabasePending&&body.action==='agent.hire.list')return{data:null,error:{message:'Edge Function returned a non-2xx status code',context:{json:async()=>({error:"Specialist hiring needs a database update that hasn't been applied yet. Nothing was changed.",releaseEnabled:false})}}};
   if(body.action==='agent.hire.list')return{data:{hiring:{...(window.__hireContinuous?{continuous_available:true}:{}),hires:structuredClone(hires),pricing_policy:'specialist-report-v1',price_per_report_minor:50000,can_hire:window.__hireFixture!=='viewer',rate_minor_per_hour:150000,currency:'NGN',spend_ceiling_seconds:3600,subscription_status:'active',charging_enabled:false,work_credit:{charging_enabled:false,credits_per_round:1,included_per_month:20,included_remaining:20,purchased_available:0},work_credits_per_round:1,work_credit_charging_enabled:false,runs:structuredClone(window.__fixtureRuns),runs_total:window.__fixtureRuns.length}}};
   if(body.action==='agent.hire.create'){
    if(window.__hireFailure)return{data:null,error:{message:'Edge Function returned a non-2xx status code',context:{json:async()=>({error:"The cap per round is above this workspace's agent-time limit. Choose a lower cap or raise the limit in Settings."})}}};
    const once=body.cadence==='once';
    const hire={hire_id:'hire-'+(hires.length+1),status:once?'finished':'active',status_reason:once?'single_round':null,waiting_reason:null,specialist_role:body.specialist,brief:body.brief,business_id:body.businessId||null,business_name:null,conversation_id:'synthetic-conversation',cadence:body.cadence,round_seconds:body.roundSeconds,daily_cap_seconds:body.dailyCapSeconds||body.roundSeconds,timezone:body.timezone,ends_at:body.endsAt||at(1440),rate_minor_per_hour:150000,currency:'NGN',max_daily_amount_minor:Math.round((body.dailyCapSeconds||body.roundSeconds)*150000/3600),max_total_amount_minor:0,next_run_at:once?null:at(360),rounds_dispatched:1,used_today_seconds:body.roundSeconds,last_round:{round_number:1,run_status:'queued',proposal_status:'linked',actual_seconds:0,allocated_seconds:body.roundSeconds,created_at:at(0)},created_at:at(0),updated_at:at(0),charging_enabled:false};
    hires.unshift(hire);
    return{data:{hire:structuredClone(hire),round:{hire_id:hire.hire_id,outcome:'dispatched',round_number:1,conversation_id:'synthetic-conversation'}}};
   }
   const target=hires.find(item=>item.hire_id===body.hireId);
   if(!target||body.confirm!==true)return fail(name+':'+body.action);
   if(body.action==='agent.hire.pause')Object.assign(target,{status:'paused',status_reason:'paused_by_user',waiting_reason:null,updated_at:at(0)});
   else if(body.action==='agent.hire.resume')Object.assign(target,{status:'active',status_reason:null,waiting_reason:null,updated_at:at(0)});
   else if(body.action==='agent.hire.stop')Object.assign(target,{status:'stopped',status_reason:'stopped_by_user',waiting_reason:null,next_run_at:null,updated_at:at(0)});
   else if(body.action==='agent.hire.add_work'&&target.cadence==='continuous'&&String(body.work||'').trim().length>=3){
    const plan=[...target.plan,String(body.work).trim()];
    Object.assign(target,{plan,waiting_reason:null,next_run_at:at(1),rounds_dispatched:target.rounds_dispatched+1,progress:{parts_total:plan.length,parts_done:plan.length,reviewed_through:target.progress.reviewed_through},
     last_round:{round_number:target.rounds_dispatched+1,run_status:'queued',proposal_status:'linked',actual_seconds:0,allocated_seconds:target.round_seconds,created_at:at(0),kind:'part',part_number:plan.length,part_title:plan[plan.length-1]},updated_at:at(0)});
    return{data:{hire:structuredClone(target),round:{hire_id:target.hire_id,outcome:'dispatched',round_number:target.rounds_dispatched,kind:'part',part_number:plan.length}}};
   }
   else return fail(name+':'+body.action);
   return{data:{hire:structuredClone(target),round:null}};
  }
  if(name==='jd-automation'&&body.action==='businesses.list')return {data:window.__businessPickerFixture?{businesses:[{id:'biz-1',name:'NaijaHaul Logistics',status:'active',industry:'Trucking and logistics',settings:{defaultMode:'plan',responseStyle:'detailed',approvalMode:'standard',memoryEnabled:true,tone:'',brandVoice:'',model:''}}]}:{businesses:[]}};
  if(name==='jd-connect'&&body.action==='servers.token_setup')return window.__tokenSetupFailure?{error:{message:'synthetic failure'}}:{data:{ready:true,providerId:body.providerId}};
  if(name==='jd-connect'&&body.action==='servers.token_connect'){
   if(window.__holdTokenRequest)await new Promise(resolve=>{window.__releaseTokenRequest=resolve;});
   if(!window.__tokenSuccess)return{error:{message:'Untrusted reflection '+body.bearerToken}};
   window.__sampleServers=[{id:'token-server',name:'GitHub',host:'api.githubcopilot.com',endpoint_url:'https://api.githubcopilot.com/mcp/',status:'connected',oauth_provider_id:'token:github',access_owner_user_id:'synthetic-owner'}];
   return{data:{server:window.__sampleServers[0],tools:[]}};
  }
  if(name==='jd-connect-oauth'){
   if(body.action==='providers')return window.__oauthBackendError?{error:{name:'FunctionsFetchError',message:'Failed to send a request to the Edge Function'}}:{data:{providers:Object.entries(MCP_OAUTH_PROVIDERS).map(([id,p])=>({id,name:p.name,configured:Boolean(window.__oauthConfigured),scopes:['synthetic:read']}))}};
   if(body.action==='start')return window.__oauthSuccess?{data:{authorization_url:'https://github.com/login/oauth/authorize?state=synthetic&code_challenge_method=S256',authorization_origin:'https://github.com'}}:{error:{message:'Synthetic provider sign-in failure; no provider contacted'}};
  }
  if(name==='jd-business-platform'&&body.action==='workspace.catalog')return window.__workspaceFailure?{error:{message:'Synthetic workspace backend unavailable'}}:{data:{providers:Object.entries(WORKSPACE_PROVIDERS).map(([id,p])=>({id,name:p.name,configured:Boolean(window.__workspaceConfigured),services:WORKSPACE_SERVICES.filter(s=>s.provider===id).map(s=>({...s,access:'not_connected'}))}))}};
  if(name==='jd-business-platform'&&body.action==='oauth.start')return{error:{message:'Synthetic OAuth setup failure; no provider contacted'}};
  if(name==='jd-connect'&&window.__connectorFixture){
   if(window.__connectorFailure)return{error:{message:'Synthetic connector unavailable'}};
   if(body.action==='servers.public_connect')return{error:{message:'Synthetic public service allowlist failure'}};
   if(body.action==='servers.list')return{data:{servers:window.__sampleServers||[{id:'sample-server',name:'Sample business',host:'mcp.example.test',status:'connected',grant:{access_level:'read_only'}},{id:'disabled-server',name:'Disabled service',host:'disabled.example.test',status:'disabled'}]}};
   if(body.action==='tools.list')return{data:{tools:[{id:'sample-tool',server_id:'sample-server',name:'lookup_customer',description:'Synthetic lookup',input_schema:{type:'object'},read_only:true},{id:'disabled-tool',server_id:'disabled-server',name:'disabled_tool',read_only:true}]}};
   if(body.action==='servers.register'&&window.__connectorRegisterFailure)return{data:{error:'Synthetic registration rejected by host allowlist'}};
   if(body.action==='servers.register'&&window.__allowConnectorRegister){window.__sampleServers=[{id:'new-sample-server',name:body.name,host:new URL(body.endpoint).host,status:'connected',grant:{access_level:'read_only'}}];return{data:{server:window.__sampleServers[0],tools:[],notice:'Synthetic server connected. No external service contacted.'}};}
  }
  if(window.__historyFailure&&['history','history.list'].includes(body.action))return{error:{message:'Synthetic history unavailable'}};
  if(window.__holdHistory&&body.action==='history')await new Promise(resolve=>{window.__releaseHistory=resolve;});
  // A chat-list read that never answers (a stalled phone connection).
  if(window.__stallHistoryList&&body.action==='history.list')return new Promise(()=>{});
  if(window.__pendingReview&&body.action==='approvals.list')return{data:{approvals:populatedAutomation['approvals.list'].approvals.map(a=>({...a,status:'pending'}))}};
  if(window.__populatedThemeFixture){
   const populated=name==='jd-automation'?populatedAutomation:name==='jd-business-platform'?populatedBusiness:{};
   if(Object.hasOwn(populated,body.action))return{data:structuredClone(populated[body.action])};
  }
  // An Outreach & Distribution Agent report with its kit (synthetic only).
  if(name==='jd-automation'&&window.__outreachFixture&&body.action==='execution.job.status'&&body.jobId==='synthetic-outreach-job'){
   const result={agent_id:'jd-specialist-outreach_specialist',agent_role:'outreach_specialist',status:'report_returned',execution_scope:'reasoning_with_web_search',actual_seconds:52,actual_amount_minor:2167,currency:'NGN',
    report:'## Brief and assumptions\nSynthetic outreach brief for the layout audit.\n\n## 1. Who to reach\nSynthetic logistics buyers in Ikeja [S1].',
    sources:[{n:1,title:'Synthetic Freight | Contact',url:'https://synthetic-freight.test/contact'}],web_search:{status:'used',results:1},
    outreach_kit:{version:1,emails:[{label:'First email',subject:'Same-day delivery for {company}',body:'Hi {first_name}, this is a synthetic outreach email for the layout audit.',wait_days:0}],
     posts:[{channel:'whatsapp',text:'Synthetic WhatsApp post for the layout audit.'},{channel:'x',text:'Synthetic post on X #Lagos'},{channel:'instagram',text:'Synthetic caption #Lagos'}],
     prospects:[{name:'Synthetic Freight',why:'Ships daily in Ikeja',website:'https://synthetic-freight.test/',email:'hello@synthetic-freight.test',phone:'',city:'Ikeja',source:1}]}};
   return{data:{job:{id:body.jobId,status:'completed'},run:{id:'synthetic-outreach-run',status:'completed'},steps:[{id:'synthetic-outreach-step',tool_key:'delegate_to_specialist_agent',status:'completed',risk_level:'medium',error_message:null,output_json:{tool_output:JSON.stringify({ok:true,result})}}]}};
  }
  if(name==='jd-automation'&&window.__conversationFixture){
   if(body.action==='submit'&&window.__allowTaskRequest&&body.message.startsWith('Review saved operational task '))return{data:{conversationId:'synthetic-conversation',reply:'Synthetic work request received. No real job was executed.'}};
   if(body.action==='history.list')return{data:{conversations:[{id:'synthetic-conversation',title:'Saved operations conversation'}]}};
   if(body.action==='history')return{data:conversationHistory()};
   if(body.action==='operations.task.list')return{data:{tasks:conversationTasks()}};
  }
  const map=name==='jd-automation'?automation:name==='jd-business-platform'?business:name==='jd-connect'?{'servers.list':{servers:[]},'tools.list':{tools:[]},'approvals.list':{approvals:[]},'executions.list':{executions:[]}}:{};
  return Object.hasOwn(map,body.action)?{data:structuredClone(map[body.action])}:fail(name+':'+body.action);
 }},
 from:()=>({select:()=>({eq:()=>({single:async()=>({data:user})})})}),
 rpc,
 // Anything that would leave the browser is a fixture gap, not a silent pass.
 storage:{from:()=>fail('storage.from')},
 supabaseUrl:'https://synthetic.supabase.test',
};

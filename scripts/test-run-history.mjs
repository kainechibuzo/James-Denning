import test from 'node:test';
import assert from 'node:assert/strict';
import {friendlyTool,friendlyStatus,readRunHistory,friendlyRunFailure,RUN_FAILURE_COPY} from '../src/chat/run-history.mjs';
import {readFileSync} from 'node:fs';
const id='00000000-0000-4000-8000-000000000001';
const run=()=>({id,status:'queued',request_preview:'Synthetic request',steps:[]});
const client=result=>({functions:{invoke:async(name,{body})=>{assert.equal(name,'jd-automation');assert.deepEqual(body,{action:'runs.list'});return result;}}});
test('tool labels never invent completion, including unknown/prototype property names',()=>{
 for(const key of ['unknown','constructor','__proto__','create_operational_setup_tasks','get_workspace_overview'])assert.doesNotMatch(friendlyTool(key),/completed|reviewed|saved/i);
 assert.match(friendlyTool('unknown'),/unavailable/);
});
test('pending, skipped, partial and unknown states are not successful completion',()=>{
 assert.equal(friendlyStatus('pending'),'Pending');assert.equal(friendlyStatus('skipped'),'Skipped');assert.equal(friendlyStatus('partially_completed'),'Partially completed');assert.equal(friendlyStatus('completed'),'Completed record');assert.equal(friendlyStatus('constructor'),'Unrecognised status');assert.equal(friendlyStatus('unknown'),'Unrecognised status');
});
test('valid persisted history and genuine empty history are distinguishable from failure',async()=>{
 for(const runs of [[],[run()]])assert.deepEqual(await readRunHistory(client({data:{runs}})),runs);
});
for(const [label,response] of [['missing response',undefined],['missing rows',{data:{}}],['API body error',{data:{error:'PRIVATE_TOKEN'}}],['invalid row',{data:{runs:[{}]}}],['duplicate rows',{data:{runs:[run(),run()]}}],['missing steps',{data:{runs:[{...run(),steps:undefined}]}}],['bad step',{data:{runs:[{...run(),steps:[{id:'fake'}]}]}}]])test(`run history rejects ${label} without private diagnostics`,async()=>{
 await assert.rejects(readRunHistory(client(response)),error=>{assert.doesNotMatch(error.message,/PRIVATE_TOKEN/);return true;});
});
for(const status of [401,403,500])test(`run history handles HTTP ${status} without raw error text`,async()=>{
 await assert.rejects(readRunHistory(client({error:{context:{status},message:'PRIVATE_TOKEN'}})),error=>{assert.doesNotMatch(error.message,/PRIVATE_TOKEN/);return true;});
});
test('transport rejection is sanitised and never retried',async()=>{
 let calls=0;await assert.rejects(readRunHistory({functions:{invoke:async()=>{calls++;throw Error('PRIVATE_TOKEN');}}}),/Check your connection/);assert.equal(calls,1);
});
for(const patch of [{model:{}},{model_requests:'bad'},{model_requests:[null]},{token_usage:[]}])test(`optional run metrics cannot crash the UI: ${JSON.stringify(patch)}`,async()=>{
 await assert.rejects(readRunHistory(client({data:{runs:[{...run(),...patch}]}})),/incomplete records/);
});
const deployStep=skill=>({id:'00000000-0000-4000-8000-000000000002',status:'completed',tool_key:'deploy_specialist_workforce',
 workforce:[{agent_ref:'builtin:finance_analyst',name:'Finance Analyst',source:'builtin',status:'report_returned',tools_granted:['get_billing_snapshot'],skill,verification:'pending_jd_verification',report_returned:true}]});
test('workforce skill references must be an exact name/version pair or absent',async()=>{
 const valid=deployStep({name:'xlsx',version:1});
 assert.deepEqual(await readRunHistory(client({data:{runs:[{...run(),steps:[valid]}]}})),[{...run(),steps:[valid]}]);
 for(const bad of ['xlsx',{name:'xlsx'},{name:'xlsx',version:'1'},{name:'xlsx',version:1.5},[],42]){
  if(bad===null)continue;
  await assert.rejects(readRunHistory(client({data:{runs:[{...run(),steps:[deployStep(bad)]}]}})),/incomplete records/);
 }
 assert.deepEqual(await readRunHistory(client({data:{runs:[{...run(),steps:[deployStep(null)]}]}})),[{...run(),steps:[deployStep(null)]}]);
});

test('failed runs read with the worker\'s current sentence, even if they were stored before it changed',()=>{
 // Stored on 6 December 2026 by the worker that was live before the fix.
 const stale='The model provider rejected JD\u2019s request. The run was stopped without retrying; review the provider configuration and start a new request after the issue is fixed.';
 assert.equal(friendlyRunFailure('provider_request_rejected',stale),RUN_FAILURE_COPY.provider_request_rejected);
 assert.doesNotMatch(friendlyRunFailure('provider_request_rejected',stale),/provider configuration/);
 // JD's AI credit running out is said plainly, not as a settings problem.
 assert.match(friendlyRunFailure('provider_out_of_credit','Stored.'),/^JD can\u2019t answer right now because its AI credit has run out/);
 assert.doesNotMatch(RUN_FAILURE_COPY.provider_out_of_credit,/settings|provider|admin/i);
 assert.equal(friendlyRunFailure('worker_execution_failed','Kept as stored.'),'Kept as stored.');
 assert.equal(friendlyRunFailure(null,'Normal reply.'),'Normal reply.');
 assert.equal(friendlyRunFailure('toString','Normal reply.'),'Normal reply.','only own keys are copy');
 // The client must never override a newer worker sentence with an older one.
 const worker=readFileSync('supabase/functions/jd-execution-worker/index.ts','utf8');
 for(const [code,copy] of Object.entries(RUN_FAILURE_COPY)){
  assert.ok(worker.includes(JSON.stringify(copy)),`${code}: the worker writes exactly this sentence`);
  assert.ok(worker.includes(`"${code}"`),`${code}: the worker still uses this error code`);
 }
});

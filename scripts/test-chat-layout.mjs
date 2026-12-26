// Real Chromium layout of the actual ChatHome component, with a synthetic
// history API. No credentials, external network or production records.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {build} from 'vite';
import {chromium} from 'playwright-core';

const evidence=process.env.JD_LAYOUT_EVIDENCE_DIR;
if(evidence)mkdirSync(evidence,{recursive:true});
const executablePath=process.env.CHROMIUM_EXECUTABLE_PATH||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
assert.ok(executablePath,'Set CHROMIUM_EXECUTABLE_PATH to a local Chromium binary. This test never downloads a browser.');
const headers=['Capability','What it does','Verification','Limits'];
const row=['Operations intelligence','Reads saved task records','Not verified','No independent end-to-end verification evidence has been supplied. This does not mean the tool is disabled.'];
const content=['## Capability information',`| ${headers.join(' | ')} |`,'| --- | --- | --- | --- |',...Array.from({length:20},()=>`| ${row.join(' | ')} |`),'','## Approval and completion','Approval is not execution. Record status is not proof of a business outcome.','', '```text','long_unbroken_diagnostic_reference_'.repeat(25),'```','', 'Read the final explanation.'].join('\n');
// A specialist run approved before the December 2026 tool_choice fix: the
// worker stored the sentence it had then, which blamed the provider settings.
const approvedTask='Architecture, data model and a staged build plan for: An attendance SaaS for Nigerian schools.';
const failedSpecialist=[
 {id:'m1',role:'user',content:'An attendance saas'},
 {id:'m2',role:'assistant',content:'This is a strong pivot. Here is the first plan for your attendance SaaS.'},
 {id:'m3',role:'user',content:'[JD APPROVED SPECIALIST RUN] Execute the exact approved task below. Do not reinterpret it, add another approval request, or ask the user to repeat it.\n\nSpecialist: software_engineer\nApproved allocation: 30 minutes\n\nApproved task:\n'+approvedTask},
 {id:'m4',role:'assistant',content:'The model provider rejected JD\u2019s request. The run was stopped without retrying; review the provider configuration and start a new request after the issue is fixed.',content_json:{job_id:'job-failed',status:'failed',streaming:false,error_code:'provider_request_rejected'}},
];
// A finished specialist run, reopened. The stored message keeps only each
// step's name and status; the report comes back from the run's steps.
const specialistReport=['## 1. Findings','Build an offline-first register that syncs when the network returns.','','## 7. What to check before relying on this','- SMS delivery prices in Nigeria.'].join('\n');
const specialistToolOutput=JSON.stringify({ok:true,result:{agent_id:'jd-specialist-software_engineer',agent_role:'software_engineer',status:'report_returned',execution_scope:'reasoning_only_no_tools',allocated_seconds:1800,actual_seconds:4,actual_amount_minor:167,currency:'NGN',report:specialistReport,coverage:{requested:10,covered:[1,2,3,4,5,6,7,8,9,10],missing:[],filled:[]}}});
const finishedSpecialist=[
 {id:'f1',role:'user',content:'An attendance saas'},
 {id:'f2',role:'user',content:failedSpecialist[2].content},
 {id:'f3',role:'assistant',content:'Start with the offline register.\n\n| Part | Choice |\n| --- | --- |\n| App | PWA |\n\nWhich would you like to prioritise?',content_json:{job_id:'job-done',status:'completed',job_status:'completed',streaming:false,toolEvents:[{name:'delegate_to_specialist_agent',status:'started'},{name:'delegate_to_specialist_agent',status:'completed'}]}},
];
const stub=`export const supabase={functions:{invoke:async(_name,{body})=>{
 window.__requests.push(body.action);
 if(window.__finishedSpecialist){
  if(body.action==='history.list')return{data:{conversations:[{id:'finished-specialist',title:'Attendance SaaS report',updated_at:'2026-12-07T06:52:21Z'}]}};
  if(body.action==='history')return{data:{messages:${JSON.stringify(finishedSpecialist)}}};
  if(body.action==='approvals.list')return{data:{approvals:[]}};
  if(body.action==='runs.list')return{data:{runs:[]}};
  if(body.action==='execution.job.status'){window.__statusJobs=[...(window.__statusJobs||[]),body.jobId];return{data:{job:{id:body.jobId,status:'completed'},run:{id:'run-done',status:'completed'},steps:[{tool_key:'delegate_to_specialist_agent',status:'completed',risk_level:'low',error_message:null,output_json:{tool_output:${JSON.stringify(specialistToolOutput)}}}],specialistUsage:{role:'software_engineer',status:'completed',elapsed_seconds:4,allocated_seconds:1800,actual_amount_minor:167,currency:'NGN',charging_enabled:false}}};}
  throw Error('Unexpected API action: '+body.action);
 }
 if(window.__failedSpecialist){
  if(body.action==='history.list')return{data:{conversations:[{id:'failed-specialist',title:'Attendance SaaS plan',updated_at:'2026-12-06T18:07:57Z'}]}};
  if(body.action==='history')return{data:{messages:${JSON.stringify(failedSpecialist)}}};
  if(body.action==='approvals.list')return{data:{approvals:[]}};
  if(body.action==='runs.list')return{data:{runs:[]}};
  if(body.action==='agent.proposal.create'){window.__quoteBodies=[...(window.__quoteBodies||[]),body];return{data:{proposal:{proposal_id:'prop-retry',role:body.specialist,status:'awaiting_approval',rate_minor_per_hour:150000,allocated_seconds:body.seconds,spend_cap_seconds:body.spendCapSeconds,estimated_amount_minor:75000,currency:'NGN'}}};}
  throw Error('Unexpected API action: '+body.action);
 }
 if(body.action==='history.list')return{data:{conversations:[{id:'synthetic',title:'Synthetic capability report',updated_at:'2026-11-16T12:00:00Z'}]}};
 if(body.action==='history')return{data:{messages:[{role:'assistant',content:${JSON.stringify(content)}}]}};
 if(body.action==='approvals.list')return{data:{approvals:[]}};
  if(body.action==='runs.list')return{data:{runs:[]}};
 throw Error('Unexpected API action: '+body.action);
}}};`;
const entry=`import '${resolve('src/styles/app.css').replaceAll('\\','/')}';import React from 'react';import {createRoot} from 'react-dom/client';import {ChatHome} from '${resolve('src/chat/ChatHome.jsx').replaceAll('\\','/')}';window.__requests=[];const navigationRequest={view:'history'};createRoot(document.getElementById('root')).render(<ChatHome navigationRequest={navigationRequest} user={{id:'synthetic-owner',school_id:'synthetic-workspace',role:'owner',name:'Test owner'}}/>);`;
const bundle=await build({configFile:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'synthetic-chat',enforce:'pre',resolveId(id){if(id.endsWith('virtual:chat-fixture'))return '\0chat-fixture.jsx';if(id.endsWith('supabaseClient.js'))return '\0synthetic-client';},load(id){if(id==='\0chat-fixture.jsx')return entry;if(id==='\0synthetic-client')return stub;}}],build:{write:false,minify:false,lib:{entry:'virtual:chat-fixture',formats:['es']},rollupOptions:{output:{codeSplitting:false}}}});
const output=(Array.isArray(bundle)?bundle[0]:bundle).output;
const script=output.find(o=>o.type==='chunk').code;
const css=output.filter(o=>o.type==='asset'&&o.fileName.endsWith('.css')).map(o=>o.source).join('\n');
const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
const results=[];
console.log(`Browser: ${browser.version()}`);
try{
 for(const [width,height] of [[320,740],[360,800],[393,852],[708,900],[1280,900],[393,460]]){
  const page=await browser.newPage({viewport:{width,height}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0}#shell-header{height:49px}#root{min-width:0}</style></head><body><header id="shell-header">Synthetic workspace shell · JD Assistant</header><main id="root"></main></body></html>');
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:script,type:'module'});
  await page.getByRole('button',{name:/Synthetic capability report/}).waitFor({state:'visible'});
  await page.getByRole('button',{name:/Synthetic capability report/}).click();
  await page.locator('.jd-table').waitFor();
  const responseChoices=page.locator('.jd-response-style button');
  assert.equal(await responseChoices.count(),3,'three response styles are visible');
  assert.deepEqual(await responseChoices.allTextContents(),['A · Concise','B · Balanced','C · Detailed']);
  await page.getByRole('button',{name:'A · Concise'}).click();
  assert.equal(await page.getByRole('button',{name:'A · Concise'}).getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'C · Detailed'}).click();
  assert.equal(await page.getByRole('button',{name:'C · Detailed'}).getAttribute('aria-pressed'),'true');
  const measure=()=>page.evaluate(()=>{
   const rect=sel=>{const e=document.querySelector(sel),r=e.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,client:e.clientWidth,scroll:e.scrollWidth};};
   return{viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,thread:rect('.jd-thread'),table:rect('.jd-table-wrap'),scroll:rect('.jd-scroll'),utility:rect('.jd-utility'),composer:rect('.jd-compose-wrap'),requests:window.__requests};
  });
  const initial=await measure();
  if(evidence)await page.screenshot({path:resolve(evidence,`chat-${width}x${height}-initial.png`)});
  await page.locator('.jd-scroll').evaluate(el=>{el.scrollTop=350;});
  const scrolled=await measure();
  if(evidence)await page.screenshot({path:resolve(evidence,`chat-${width}x${height}-table.png`)});
  await page.locator('.jd-table-wrap').evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  const tableScroll=await page.locator('.jd-table-wrap').evaluate(el=>({left:el.scrollLeft,max:el.scrollWidth-el.clientWidth}));
  await page.locator('.jd-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const finalText=await page.getByText('Read the final explanation.').boundingBox();
  const item={width,height,initial,scrolled,tableScroll,finalText,errors};results.push(item);
  if(evidence)await page.screenshot({path:resolve(evidence,`chat-${width}x${height}.png`)});
  if(!process.env.JD_LAYOUT_OBSERVE_ONLY){
   assert.equal(errors.length,0,JSON.stringify(errors));
   assert.ok(initial.documentWidth<=width,`page overflow at ${width}`);
   assert.ok(initial.thread.left>=0&&initial.thread.right<=width+1,`thread clipped at ${width}`);
   assert.ok(initial.table.left>=0&&initial.table.right<=width+1,`table wrapper clipped at ${width}`);
   assert.ok(scrolled.utility.bottom<=scrolled.scroll.top+1,`utility overlays scrolled messages at ${width}`);
   assert.ok(scrolled.composer.top>=scrolled.scroll.bottom-1,`composer covers scroll area at ${width}`);
   assert.ok(finalText.y+finalText.height<=scrolled.composer.top+1,`last message hidden by composer at ${width}`);
   if(height<=520){
    const composerHeight=initial.composer.bottom-initial.composer.top;
    const scrollHeight=initial.scroll.bottom-initial.scroll.top;
    assert.ok(composerHeight<=height*0.45,`pinned composer stays compact at ${width}x${height} (${composerHeight.toFixed(0)}px)`);
    assert.ok(scrollHeight>=height*0.25,`chat keeps usable height at ${width}x${height} (${scrollHeight.toFixed(0)}px)`);
   }
   assert.ok(tableScroll.max===0||tableScroll.left>0,`table cannot be scrolled at ${width}`);
   const region=page.getByRole('region',{name:'Message table — scroll horizontally for more columns'});
   const hint=page.locator('.jd-table-hint');
   if(tableScroll.max>0){
    // Wider than the message: say so, and let the arrow keys scroll it.
    assert.equal(await hint.count(),1,`swipe hint shown for an overflowing table at ${width}`);
    await region.focus();assert.equal(await region.evaluate(el=>el===document.activeElement),true);
    await region.evaluate(el=>{el.scrollLeft=0;});await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.querySelector('.jd-table-wrap').scrollLeft>0);
   }else{
    assert.equal(await hint.count(),0,`no swipe hint when the table fits at ${width}`);
    assert.equal(await region.count(),0,`a table that fits is not announced as scrollable at ${width}`);
   }
   assert.ok(initial.requests.every(a=>['history.list','history','approvals.list','runs.list'].includes(a)), 'reading messages must not execute writes');
  }
  console.log(`Layout ${width}x${height}: ${process.env.JD_LAYOUT_OBSERVE_ONLY?'observed':'PASS'}`);await page.close();
 }
 // A failed approved specialist run reads with today's sentence and offers the
 // same specialist, task and time again behind a fresh quote.
 for(const [width,height] of [[320,740],[393,852]]){
  const page=await browser.newPage({viewport:{width,height}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0}#shell-header{height:49px}#root{min-width:0}</style></head><body><header id="shell-header">Synthetic workspace shell</header><main id="root"></main></body></html>');
  await page.evaluate(()=>{window.__failedSpecialist=true;});
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:script,type:'module'});
  await page.getByRole('button',{name:/Attendance SaaS plan/}).click();
  const retry=page.getByRole('region',{name:'Try the specialist again'});
  await retry.waitFor();
  const text=await page.locator('.jd-thread').innerText();
  assert.doesNotMatch(text,/provider configuration/,'the stale stored sentence is not shown');
  assert.match(text,/JD\u2019s AI service turned this request down, so nothing was done/);
  assert.match(text,/Approved: Frontend Developer Agent/);
  assert.doesNotMatch(text,/30 min cap/);
  assert.match(await retry.innerText(),/Try the Frontend Developer Agent again[\s\S]*no specialist time was used/);
  const fits=await retry.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth;});
  assert.ok(fits,`retry card fits at ${width}px`);
  if(evidence)await page.screenshot({path:resolve(evidence,`chat-failed-specialist-${width}x${height}.png`)});
  assert.deepEqual(await page.evaluate(()=>window.__requests.filter(a=>!['history.list','history','approvals.list','runs.list'].includes(a))),[],'opening the chat starts nothing');
  await retry.getByRole('button',{name:'Get a new quote'}).click();
  await page.getByText('Frontend Developer Agent: your quote').waitFor();
  assert.equal(await page.getByRole('button',{name:'Approve & run'}).count(),1,'the new quote waits for approval');
  const [quote]=await page.evaluate(()=>window.__quoteBodies);
  assert.deepEqual({specialist:quote.specialist,task:quote.task,seconds:quote.seconds,spendCapSeconds:quote.spendCapSeconds,confirm:quote.confirm},{specialist:'software_engineer',task:approvedTask,seconds:75,spendCapSeconds:75,confirm:true},'the exact approved task is re-quoted as one short report');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log(`Failed specialist retry ${width}x${height}: PASS`);await page.close();
 }
 // Reopening a chat brings back the specialist's full report (it was only
 // ever shown live), names the specialist as the quote did, puts the report
 // before JD's short take and states the cost honestly.
 for(const [width,height] of [[360,800],[1280,900]]){
  const page=await browser.newPage({viewport:{width,height}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0}#shell-header{height:49px}#root{min-width:0}</style></head><body><header id="shell-header">Synthetic workspace shell</header><main id="root"></main></body></html>');
  await page.evaluate(()=>{window.__finishedSpecialist=true;});
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:script,type:'module'});
  await page.getByRole('button',{name:/Attendance SaaS report/}).click();
  const card=page.getByRole('region',{name:'Report from the Frontend Developer Agent'});
  await card.waitFor();
  const cardText=await card.innerText();
  assert.match(cardText,/Frontend Developer Agent[\s\S]*Specialist report/);
  assert.match(cardText,/What to check before relying on this/);
  assert.match(cardText,/Covers all 10 points in the brief · Reasoning only: no outside research and no actions taken · 4s of specialist time · about ₦2 \(not charged yet\)/);
  assert.equal(await card.locator('.jd-agent-avatar').innerText(),'</>');
  const thread=await page.locator('.jd-thread').innerText();
  assert.doesNotMatch(thread,/Software Engineer|report returned|Agent output|linked/,'no internal names or states');
  const order=await card.evaluate(el=>{const take=[...el.closest('.jd-message').querySelectorAll('p')].find(p=>p.textContent.includes('Which would you like to prioritise?'));return Boolean(take&&(el.compareDocumentPosition(take)&Node.DOCUMENT_POSITION_FOLLOWING));});
  assert.ok(order,'the report comes first and JD\u2019s question last');
  assert.equal(await page.locator('.jd-table-hint').count(),0,`a two-column table that fits has no swipe hint at ${width}`);
  assert.equal(await page.getByRole('region',{name:/Message table/}).count(),0);
  const fits=await card.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth;});
  assert.ok(fits,`report card fits at ${width}px`);
  assert.deepEqual(await page.evaluate(()=>window.__statusJobs),['job-done'],'the report is read back from its own run');
  // The report downloads as a PDF straight from its card, from what the chat
  // already holds: no further request.
  const save=card.getByRole('button',{name:'Download PDF of the report from the Frontend Developer Agent'});
  const saveBox=await save.evaluate(button=>{const r=button.getBoundingClientRect(),c=button.closest('.jd-agent-deliverable').getBoundingClientRect();return{height:Math.round(r.height),inside:r.left>=c.left&&r.right<=c.right};});
  assert.ok(saveBox.inside&&saveBox.height>=24,`Download PDF fits its card at ${width}px: ${JSON.stringify(saveBox)}`);
  const [download]=await Promise.all([page.waitForEvent('download'),save.click()]);
  assert.match(download.suggestedFilename(),/^frontend-developer-agent-\d{4}-\d{2}-\d{2}\.pdf$/,'the file is named for the specialist');
  const pdf=await new Promise((resolvePdf,reject)=>{download.createReadStream().then(stream=>{const chunks=[];stream.on('data',chunk=>chunks.push(chunk));stream.on('end',()=>resolvePdf(Buffer.concat(chunks).toString('latin1')));stream.on('error',reject);},reject);});
  assert.ok(pdf.startsWith('%PDF-1.4\n')&&pdf.endsWith('%%EOF\n'),'the download is a PDF');
  assert.ok(pdf.includes('(1. Findings)')&&pdf.includes('Build an offline-first register')&&pdf.includes('(Frontend Developer Agent)'),'the PDF holds the report under the specialist\u2019s name');
  assert.match(pdf,/\(Covers all 10 points in the brief\)/,'with the facts its card shows');
  await save.filter({hasText:'Download PDF'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__requests.filter(a=>!['history.list','history','approvals.list','execution.job.status','runs.list'].includes(a))),[],'reopening a chat only reads');
  if(evidence)await page.screenshot({path:resolve(evidence,`chat-specialist-report-${width}x${height}.png`),fullPage:true});
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log(`Reopened specialist report ${width}x${height}: PASS`);await page.close();
 }
}finally{
 if(evidence)writeFileSync(resolve(evidence,'layout-results.json'),JSON.stringify(results,null,2)+'\n');
 await browser.close();
}

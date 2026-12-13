// Soft-geometry regression in real Chromium: production components, the
// synthetic read-only site fixture, no credentials or external network.
//
// The soft-geometry layer rounds whole class families (rows, tab strips,
// cards, drawers, dialogs…). On phones that also caught elements that cannot
// carry a large radius, and the December 2026 audit found four failure shapes:
//   a · a one-sided rule (a row divider, a tab underline, a modal head) bent
//       into a smile or frown that fades out at both ends;
//   b · a rounded outline cutting through its own text (the Operations stats
//       grid, clamped into a full ellipse, sliced through its corner figures);
//   c · a rounded corner sitting on a corner of the screen (scrims, sheets,
//       the navigation drawer, the shell itself);
//   d · a full-width page drawn as a rounded card (JD Connect on phones).
// This suite measures all four on every surface the audit covered, at two
// phone widths and one desktop width, and exercises the planned-business flow:
// Operations blueprints must be selectable in the chat business picker and
// open as businesses from the Businesses hub.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,mkdirSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {build} from 'vite';
import {chromium} from 'playwright-core';
import {contrastAudit} from './fixtures/contrast-audit.mjs';

const executablePath=process.env.CHROMIUM_EXECUTABLE_PATH||['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
assert.ok(executablePath,'Set CHROMIUM_EXECUTABLE_PATH; no browser download occurs.');
const dir=process.env.JD_GEOMETRY_EVIDENCE_DIR;if(dir)mkdirSync(dir,{recursive:true});
const buildResult=await build({configFile:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'site-ui-fixture',enforce:'pre',resolveId(id){if(id.endsWith('supabaseClient.js'))return resolve('scripts/fixtures/site-ui-client.mjs');}}],build:{write:false,minify:false,lib:{entry:resolve('scripts/fixtures/site-ui.jsx'),formats:['es']},rollupOptions:{output:{codeSplitting:false}}}});
const outputs=(Array.isArray(buildResult)?buildResult[0]:buildResult).output;
const js=outputs.find(o=>o.type==='chunk').code,css=outputs.filter(o=>o.fileName.endsWith('.css')).map(o=>o.source).join('\n');

// Runs inside the page. Lists every visible element whose rounded corners
// produce one of the four failure shapes. The workspace and landing headers
// are exempt: their arched bottom edge is soft-geometry rule 4, by design.
function geometryArtifacts(){
  const W=innerWidth,H=innerHeight,found=[];
  const clear=c=>!c||c==='transparent'||/rgba\([^)]*,\s*0\)$/.test(c);
  const fillBehind=el=>{for(let n=el;n;n=n.parentElement){const c=getComputedStyle(n).backgroundColor;if(!clear(c))return c;}return 'rgb(255, 255, 255)';};
  const name=el=>el.tagName.toLowerCase()+[...el.classList].slice(0,2).map(c=>'.'+c).join('');
  for(const el of document.querySelectorAll('body *')){
    if(el.matches('.reference-workspace-header,.reference-site-header'))continue;
    const r=el.getBoundingClientRect();if(r.width<8||r.height<8)continue;
    if(r.bottom<=0||r.top>=H||r.right<=0||r.left>=W)continue;
    const s=getComputedStyle(el);if(s.visibility!=='visible'||Number(s.opacity)===0)continue;
    const corners=['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius'].map(k=>Math.min(parseFloat(s[k])||0,r.height/2,r.width/2));
    const largest=Math.max(...corners);if(largest<6)continue;
    const [tl,tr,br,bl]=corners;
    const sides={top:[tl,tr],right:[tr,br],bottom:[br,bl],left:[bl,tl]};
    const ruled=Object.keys(sides).filter(side=>{const k=side[0].toUpperCase()+side.slice(1);return (parseFloat(s[`border${k}Width`])||0)>0&&s[`border${k}Style`]!=='none'&&!clear(s[`border${k}Color`]);});
    const filled=!clear(s.backgroundColor)||s.backgroundImage!=='none';
    const shadow=s.boxShadow!=='none';
    // a · a strip whose only visible shape is a one-sided rule
    if(ruled.length&&ruled.length<4&&r.height<=160&&!(filled&&s.backgroundColor!==fillBehind(el.parentElement))){
      const bent=ruled.find(side=>Math.max(...sides[side])>=6);
      if(bent)found.push(`a · ${name(el)} bends its ${bent} rule (r=${Math.round(Math.max(...sides[bent]))}px)`);
    }
    // b · a visible rounded outline cutting through its own text: a text box
    //     corner inside the element's box but outside its rounded outline
    //     (text that overflows or scrolls out of the box is not this failure)
    if(largest>=12&&(filled||shadow||ruled.length)){
      const inBox=(x,y)=>x>r.left+1&&x<r.right-1&&y>r.top+1&&y<r.bottom-1;
      const inShape=(x,y)=>{const rad=x<r.left+r.width/2?(y<r.top+r.height/2?tl:bl):(y<r.top+r.height/2?tr:br);const cx=Math.min(Math.max(x,r.left+rad),r.right-rad),cy=Math.min(Math.max(y,r.top+rad),r.bottom-rad);return Math.hypot(x-cx,y-cy)<=rad+2;};
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let cut=null;
      for(let i=0,t;!cut&&i<600&&(t=walker.nextNode());i++){
        if(!t.textContent.trim())continue;
        const range=document.createRange();range.selectNodeContents(t);
        for(const b of range.getClientRects())if(b.width>=1&&[[b.left,b.top],[b.right,b.top],[b.right,b.bottom],[b.left,b.bottom]].some(([x,y])=>inBox(x,y)&&!inShape(x,y))){cut=t.textContent.trim().slice(0,32);break;}
      }
      if(cut)found.push(`b · ${name(el)} cuts through its text "${cut}" (r=${Math.round(largest)}px)`);
    }
    // c · a rounded corner on a corner of the screen
    if(filled||shadow){
      const onEdgeX=x=>Math.abs(x)<=1||Math.abs(x-W)<=1,onEdgeY=y=>Math.abs(y)<=1||Math.abs(y-H)<=1;
      if([[r.left,r.top,tl],[r.right,r.top,tr],[r.right,r.bottom,br],[r.left,r.bottom,bl]].some(([x,y,rad])=>rad>=6&&onEdgeX(x)&&onEdgeY(y)))found.push(`c · ${name(el)} notches a corner of the screen`);
    }
    // d · a full-width page (not a dialog or sheet) drawn as a rounded card
    const role=el.getAttribute('role');
    if((filled||shadow)&&role!=='dialog'&&role!=='alertdialog'&&r.left<=1&&r.right>=W-1&&r.height>=H*.4&&Math.max(tl,tr)>=6)found.push(`d · ${name(el)} spans the screen width but rounds its top corners`);
  }
  return [...new Set(found)];
}

const BLUEPRINT_ONE='00000000-0000-4000-8000-0000000000b1',BLUEPRINT_TWO='00000000-0000-4000-8000-0000000000b2';
const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
const results=[];
try{for(const width of [360,393,1280]){
  const page=await browser.newPage({viewport:{width,height:860},timezoneId:'UTC'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')console.error('Browser console:',msg.text());});
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());if(u.hostname!=='site.test')return route.abort();
    if(u.pathname.startsWith('/design/')||u.pathname.startsWith('/fonts/')||u.pathname.startsWith('/connectors/')){
      const path=resolve('public','.'+u.pathname);assert.ok(existsSync(path),path);
      return route.fulfill({body:readFileSync(path),contentType:({'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'})[extname(path)]});
    }
    return route.fulfill({body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>',contentType:'text/html'});
  });
  await page.goto('http://site.test/');
  await page.evaluate(()=>{window.__blueprintFixture=true;});
  await page.addStyleTag({content:css});await page.addScriptTag({content:js,type:'module'});
  await page.locator('.reference-workspace-header').waitFor();
  const settle=()=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>setTimeout(r,120));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
  const audit=async(name)=>{
    await settle();
    assert.deepEqual(await page.evaluate(geometryArtifacts),[],`${width}px ${name}: soft-geometry artifacts`);
    assert.deepEqual(errors,[],`${width}px ${name}: page errors`);
    assert.deepEqual(await page.evaluate(()=>window.__siteUnexpected||[]),[],`${width}px ${name}: missing fixture reads or unexpected writes`);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${width}px ${name}: page overflow`);
    if(dir)await page.screenshot({path:resolve(dir,`${name}-${width}.png`)});
    results.push({name,width,result:'PASS'});
  };
  const calls=action=>page.evaluate(action=>(window.__siteCalls||[]).filter(c=>c.name==='jd-automation'&&c.args?.action===action).map(c=>c.args),action);
  const menuToggle=page.locator('[data-tour="workspace-menu"]');
  const navigate=async(label)=>{
    if(await menuToggle.getAttribute('aria-expanded')==='false')await menuToggle.click();
    await page.getByRole('searchbox',{name:'Search workspace navigation'}).fill(label);
    await page.locator('#workspace-navigation').getByRole('button',{name:label,exact:true}).click();await settle();
  };

  await audit('chat-home');

  // Planned businesses in the chat picker: both blueprints are offered under
  // their own label, and one tap sets the business up and scopes the chat.
  const picker=page.locator('.jd-business-picker-chip');
  await picker.click();
  const plannedGroup=page.getByRole('group',{name:'Planned businesses from Operations blueprints'});
  await plannedGroup.waitFor();
  assert.deepEqual(await plannedGroup.getByRole('menuitem').allInnerTexts(),['Harbour Freight Co','Lagoon Digital Studio'],'both planned businesses are offered in the picker');
  await audit('business-picker');
  await plannedGroup.getByRole('menuitem',{name:'Set up Harbour Freight Co and scope this chat to it'}).click();
  await page.waitForFunction(()=>document.querySelector('.jd-business-picker-chip')?.textContent.includes('Harbour Freight Co'));
  assert.equal(await page.locator('.jd-business-picker-menu').count(),0,'the picker closes once the business is ready');
  assert.deepEqual(await calls('businesses.create'),[{action:'businesses.create',name:'Harbour Freight Co',industry:'Trucking and logistics',description:'Synthetic haulage contracts priced per trip and per tonne.',sourceBlueprintId:BLUEPRINT_ONE}],'the blueprint becomes a business profile carrying its business model');
  assert.ok((await calls('history.list')).some(c=>c.businessId==='biz-planned-1'),'conversation history is re-scoped to the new business');
  await picker.click();
  assert.equal(await page.locator('.jd-business-picker-menu').getByRole('menuitem',{name:'Harbour Freight Co',exact:true}).count(),1,'the new business is listed as a regular business');
  assert.deepEqual(await plannedGroup.getByRole('menuitem').allInnerTexts(),['Lagoon Digital Studio'],'only the remaining blueprint is still planned');
  await picker.click();
  assert.equal(await page.locator('.jd-business-picker-menu').count(),0);

  // Businesses hub: straight row dividers, and no business listed twice.
  await navigate('Businesses');
  await page.locator('.jd-business-row').nth(2).waitFor();
  // Current workspace first, then newest first: the new business, then the
  // remaining blueprint. Harbour Freight Co appears once — as a business.
  assert.deepEqual(await page.locator('.jd-business-name').allInnerTexts(),['Reference workspace','Harbour Freight Co','Lagoon Digital Studio'],'a blueprint that became a business is listed once, as that business');
  assert.deepEqual([...new Set(await page.locator('.jd-business-row').evaluateAll(rows=>rows.map(r=>getComputedStyle(r).borderBottomLeftRadius)))],['0px'],'row dividers stay straight');
  await audit('businesses-hub');

  // Operations overview (reached from the planned row's menu): the stats
  // grid is a contained oval panel and every figure sits inside its arcs.
  await page.getByRole('button',{name:'More options for Lagoon Digital Studio'}).click();
  await page.getByRole('menuitem',{name:'Open in Operations'}).click();
  await page.locator('.jd-figure-row').waitFor();
  const panel=await page.locator('.jd-figure-row').evaluate(row=>{
    const r=row.getBoundingClientRect(),rad=Math.min(parseFloat(getComputedStyle(row).borderTopLeftRadius)||0,r.height/2,r.width/2);
    const inside=(x,y)=>{const cx=Math.min(Math.max(x,r.left+rad),r.right-rad),cy=Math.min(Math.max(y,r.top+rad),r.bottom-rad);return Math.hypot(x-cx,y-cy)<=rad+.5;};
    const clipped=[...row.querySelectorAll('.jd-figure-label,.jd-figure-value,.jd-figure-note')].filter(t=>{const range=document.createRange();range.selectNodeContents(t);return [...range.getClientRects()].some(b=>[[b.left,b.top],[b.right,b.top],[b.right,b.bottom],[b.left,b.bottom]].some(([x,y])=>!inside(x,y)));}).map(t=>t.textContent.trim());
    return {rad,clipped,borderTop:getComputedStyle(row).borderTopWidth};
  });
  assert.ok(panel.rad>0&&panel.rad<=40,`${width}px operations: stats panel radius ${panel.rad}px`);
  assert.deepEqual(panel.clipped,[],`${width}px operations: figures reach outside the rounded panel`);
  assert.equal(panel.borderTop,'0px','the panel edge is the hairline ring, not a border');
  assert.equal(await page.locator('.jd-page-tabs').evaluate(e=>getComputedStyle(e).borderBottomLeftRadius),'0px','the tab underline stays straight');
  await audit('operations-overview');

  // Opening a planned business from the hub sets it up and opens it.
  await navigate('Businesses');
  await page.getByRole('button',{name:'Open business: Lagoon Digital Studio'}).click();
  await page.locator('.business-workspace').waitFor();
  assert.equal((await calls('businesses.create')).at(-1).sourceBlueprintId,BLUEPRINT_TWO,'the hub sets the planned business up from its blueprint');
  await audit('business-workspace');

  // The business page (December 2026 audit): one way back, labelled actions,
  // the initials as a circle beside the name, no orphaned ornament, ring-edged
  // panels, and the chat inside it scoped to the business (not a second home
  // screen in a box).
  const businessPage=await page.evaluate(()=>{
    const ws=document.querySelector('.business-workspace'),chat=ws.querySelector('.business-workspace-chat'),side=ws.querySelector('.business-workspace-side');
    const style=e=>getComputedStyle(e),box=e=>e.getBoundingClientRect();
    const visible=e=>e.offsetParent!==null&&box(e).width>0;
    const avatar=ws.querySelector('.business-workspace-avatar'),title=ws.querySelector('h1');
    const scrollers=[...ws.querySelectorAll('*')].filter(e=>/(auto|scroll)/.test(style(e).overflowY)&&e.scrollHeight>e.clientHeight+1).map(e=>e.className);
    return{
      backs:[...document.querySelectorAll('button')].filter(b=>visible(b)&&/back|all businesses/i.test(`${b.getAttribute('aria-label')||''} ${b.textContent}`)).map(b=>b.textContent.trim()),
      actions:[...ws.querySelectorAll('.jd-hub-header button')].filter(visible).map(b=>b.textContent.trim()),
      ornaments:ws.querySelectorAll('.jd-rule').length,
      avatar:avatar&&{radius:style(avatar).borderTopLeftRadius,beside:Math.abs((box(avatar).top+box(avatar).bottom)/2-(box(title).top+box(title).bottom)/2)<box(avatar).height,left:box(avatar).right<=box(title).left},
      side:{border:style(side).borderTopWidth,radius:style(side).borderTopLeftRadius,ring:/inset/.test(style(side).boxShadow)},
      chat:{border:style(chat).borderTopWidth,radius:style(chat).borderTopLeftRadius,ring:/inset/.test(getComputedStyle(chat,'::after').boxShadow),left:Math.round(box(chat).left),right:Math.round(box(chat).right)},
      chip:chat.querySelector('.jd-business-picker-chip')?.textContent.trim(),
      status:chat.querySelector('.jd-utility-status')?.textContent.trim(),
      headings:[...chat.querySelectorAll('h1,h2')].map(h=>`${h.tagName} ${h.textContent.trim()}`),
      greeting:/Good (morning|afternoon|evening)/.test(chat.textContent),
      scrollers,pageScroll:[ws.scrollHeight,ws.clientHeight],
    };
  });
  assert.deepEqual(businessPage.backs,['All businesses'],`${width}px business page: exactly one way back`);
  assert.deepEqual(businessPage.actions,['Cloud','Memory','Settings'],'the header actions say what they do');
  assert.equal(businessPage.ornaments,0,'no orphaned ornament under the header');
  assert.deepEqual(businessPage.avatar,{radius:'50%',beside:true,left:true},'the initials are a circle beside the business name');
  assert.deepEqual(businessPage.side,{border:'0px',radius:'36px',ring:true},'the chats panel is a ring-edged oval, not a bordered box');
  assert.equal(businessPage.chat.border,'0px');assert.ok(businessPage.chat.ring,'the chat panel edge is a hairline drawn above the chat');
  if(width<=760)assert.deepEqual([businessPage.chat.radius,businessPage.chat.left,businessPage.chat.right],['0px',0,width],'on phones the chat runs edge to edge, like the main chat');
  else assert.equal(businessPage.chat.radius,'36px');
  assert.equal(businessPage.chip,'Lagoon Digital Studio','the chat names the business it is scoped to');
  assert.equal(businessPage.status,'Ready');
  assert.deepEqual(businessPage.headings,['H2 What should we work on for Lagoon Digital Studio?'],'the chat asks its question; the page keeps the only h1');
  assert.equal(businessPage.greeting,false,'no second home-screen greeting inside the business page');
  assert.ok(businessPage.scrollers.every(c=>/jd-hub|jd-scroll/.test(c)),`${width}px business page: no box scrolls inside the page (${businessPage.scrollers})`);
  if(width>=1101)assert.ok(businessPage.pageScroll[0]<=businessPage.pageScroll[1]+1,`desktop business page fits one screen (${businessPage.pageScroll})`);

  // JD Cloud (December 2026): the business's own data opens in place of the
  // chats, ring-edged and tappable at every width, then hands the page back.
  await page.getByRole('button',{name:"JD Cloud: this business's data"}).click();
  await page.locator('.jd-cloud-scroll tbody tr').nth(1).waitFor();
  await audit('jd-cloud');
  const cloud=await page.evaluate(()=>{
    const style=e=>getComputedStyle(e),box=e=>e.getBoundingClientRect();
    const visible=e=>e.offsetParent!==null&&box(e).width>0;
    const panel=document.querySelector('.jd-cloud-table'),usage=document.querySelector('.jd-cloud-usage');
    return{
      title:document.querySelector('.jd-cloud h1')?.textContent.trim(),
      panel:{border:style(panel).borderTopWidth,ring:/inset/.test(style(panel).boxShadow)},
      usage:{border:style(usage).borderTopWidth,ring:/inset/.test(style(usage).boxShadow)},
      small:[...document.querySelectorAll('.jd-cloud button,.jd-cloud input')].filter(visible).filter(e=>box(e).height<43.5).map(e=>`${e.tagName} ${(e.textContent||e.placeholder||'').trim().slice(0,24)} ${Math.round(box(e).height)}px`),
      muted:document.querySelector('.jd-cloud-scroll tbody tr:nth-child(2)')?.className,
      chatsHidden:style(document.querySelector('.business-workspace-grid')).display==='none',
    };
  });
  assert.equal(cloud.title,"Lagoon Digital Studio's data",'JD Cloud names the business it belongs to');
  assert.deepEqual(cloud.panel,{border:'0px',ring:true},'the table panel edge is a hairline ring, not a border');
  assert.deepEqual(cloud.usage,{border:'0px',ring:true},'the usage strip edge is a hairline ring');
  assert.deepEqual(cloud.small,[],`${width}px JD Cloud: every control is at least 44 px tall`);
  assert.equal(cloud.muted,'is-muted','an opted-out contact is shown muted');
  assert.ok(cloud.chatsHidden,'the chats step aside while JD Cloud is open');
  await page.locator('.jd-cloud-header').getByRole('button',{name:'Chats'}).click();
  await page.locator('.business-workspace-chat').waitFor();
  await page.getByRole('button',{name:'All businesses',exact:true}).click();
  await page.locator('.jd-business-row').first().waitFor();

  // Specialists (December 2026): customers hire a specialist directly with a
  // brief, once or on a schedule approved once with hard caps. Phones reach it
  // from the dock, whose four tabs keep their labels inside the screen.
  await page.evaluate(()=>{window.__hireFixture=true;window.__hireDatabasePending=true;});
  if(width<=760){
    const tabs=await page.locator('.jd-dock .jd-dock-btn').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return{text:b.textContent.trim(),left:r.left,right:r.right};}));
    assert.deepEqual(tabs.map(t=>t.text),['Home','Businesses','Specialists','Chats'],`${width}px dock tabs`);
    assert.ok(tabs.every(t=>t.left>=0&&t.right<=width),`${width}px every dock tab is on screen: ${JSON.stringify(tabs)}`);
    await page.locator('.jd-dock').getByRole('button',{name:'Specialists'}).click();
  }else await navigate('Specialists');
  await page.getByRole('heading',{name:'Hire a specialist',level:1}).waitFor();
  // Before its database update is applied, the page names that half of the
  // release (it once blamed the server update, which was already live) and
  // Check again picks the fix up without a reload.
  const unavailable=page.locator('.jd-specialists-notice[role="status"]');
  await unavailable.waitFor();
  assert.match(await unavailable.innerText(),/waiting for its database update, which hasn't been applied yet/);
  assert.doesNotMatch(await unavailable.innerText(),/server update/);
  assert.ok(await page.locator('.jd-specialist-hire').evaluateAll(buttons=>buttons.length===9&&buttons.every(b=>b.disabled)),'Hire waits for the update');
  const recheck=await unavailable.getByRole('button',{name:'Check again'}).evaluate(b=>{const r=b.getBoundingClientRect();return{height:r.height,right:r.right};});
  assert.ok(recheck.height>=36&&recheck.right<=width,`${width}px Check again is on screen and tappable: ${JSON.stringify(recheck)}`);
  await audit('specialists-unavailable');
  await page.evaluate(()=>{window.__hireDatabasePending=false;});
  await unavailable.getByRole('button',{name:'Check again'}).click();
  await unavailable.waitFor({state:'detached'});
  await page.locator('.jd-hire-card').nth(2).waitFor();
  assert.equal(await page.locator('.jd-specialist-card').count(),9,'all nine specialists can be hired');
  assert.deepEqual(await page.locator('.jd-hire-status').allInnerTexts(),['Working now','Daily cap reached','Paused'],'each hire says what it is doing');
  assert.match(await page.locator('.jd-hire-card').nth(1).innerText(),/Resumes (tomorrow at|in) /,'a capped hire says when it resumes');
  const hireButtons=await page.locator('.jd-specialist-hire').evaluateAll(buttons=>buttons.map(b=>({name:b.getAttribute('aria-label'),height:b.getBoundingClientRect().height})));
  assert.ok(hireButtons.every(b=>/^Hire .+/.test(b.name)&&b.height>=44),`hire buttons are named and touch-sized: ${JSON.stringify(hireButtons)}`);
  await audit('specialists');
  // Every specialist and team run sits between the hires and the roster: work
  // in progress first, five at a time, each with its status, when it ran and
  // its chat. The status never collides with the name, at any width.
  const runFeed=page.locator('section[aria-labelledby="jd-run-feed-title"]');
  await runFeed.locator('.jd-run-card').first().waitFor();
  assert.deepEqual(await page.locator('h2.jd-specialists-heading').evaluateAll(hs=>hs.map(h=>h.textContent)),['Working for you','Specialist and team runs','Hire another specialist'],'runs sit between the hires and the roster');
  assert.equal(await runFeed.locator('.jd-run-feed-summary').innerText(),'7 runs · 1 working now');
  assert.deepEqual(await runFeed.locator('.jd-run-status').allInnerTexts(),['Working now','Finished',"Didn't finish",'Finished',"Didn't finish"],'five runs show at first, work in progress on top');
  const runCards=async()=>runFeed.locator('.jd-run-card').evaluateAll(cards=>cards.map(card=>{
    const r=card.getBoundingClientRect(),status=card.querySelector('.jd-run-status').getBoundingClientRect(),title=card.querySelector('h3').getBoundingClientRect(),button=card.querySelector('.jd-run-actions button');
    const task=card.querySelector('.jd-run-task');
    return{left:Math.round(r.left),right:Math.round(r.right),statusInside:status.left>=r.left&&status.right<=r.right-8,
      overlap:!(status.left>=title.right-1||status.top>=title.bottom-1||status.bottom<=title.top+1||status.right<=title.left+1),
      button:button?Math.round(button.getBoundingClientRect().height):null,taskLines:task?Math.round(task.getBoundingClientRect().height/parseFloat(getComputedStyle(task).lineHeight)):0};
  }));
  const firstFive=await runCards();
  assert.ok(firstFive.every(c=>c.left>=0&&c.right<=width&&c.statusInside&&!c.overlap),`${width}px run cards fit and the status never overlaps the name: ${JSON.stringify(firstFive)}`);
  assert.ok(firstFive.every(c=>c.button===null||c.button>=44),`${width}px Open chat is touch-sized: ${JSON.stringify(firstFive)}`);
  assert.ok(firstFive.every(c=>c.taskLines<=2),`${width}px a long task is clamped to two lines: ${JSON.stringify(firstFive)}`);
  const runFilter=runFeed.getByRole('group',{name:'Show runs'});
  assert.deepEqual((await runFilter.getByRole('button').allInnerTexts()).map(t=>t.replace(/\s+/g,' ').trim()),['All 7','Specialists 4','Teams 3']);
  const filterTops=await runFilter.getByRole('button').evaluateAll(buttons=>buttons.map(b=>Math.round(b.getBoundingClientRect().top)));
  assert.equal(new Set(filterTops).size,1,`${width}px the run filters sit in one row: ${filterTops}`);
  const glyphs=await runFeed.locator('.jd-run-card').evaluateAll(cards=>cards.map(card=>card.querySelector('.jd-run-status svg')?.getAttribute('class')?.match(/lucide-([a-z-]+)/)?.[1]||'dot'));
  assert.deepEqual(glyphs,['dot','circle-check','circle-alert','circle-check','circle-alert'],'each status has its own shape, not just its own colour');
  await runFeed.getByRole('button',{name:'Show all 7 runs'}).click();
  assert.equal(await runFeed.locator('.jd-run-card').count(),7);
  assert.equal(await runFeed.locator('.jd-run-card').last().locator('.jd-run-actions').count(),0,'a run whose chat is gone has no Open chat button');
  await audit('specialists-runs');
  // A run that returned a report downloads it as a PDF, read from its own
  // job. The button is touch-sized, named for its run, and stays in its card.
  const downloadButtons=runFeed.getByRole('button',{name:/^Download PDF of the report from /});
  assert.equal(await downloadButtons.count(),2,'the hire round and the team plan returned reports; no other run offers one');
  const downloadBoxes=await downloadButtons.evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect(),card=b.closest('.jd-run-card').getBoundingClientRect();return{height:Math.round(r.height),inside:r.left>=card.left&&r.right<=card.right-8}}));
  assert.ok(downloadBoxes.every(b=>b.height>=44&&b.inside),`${width}px Download PDF is touch-sized and inside its card: ${JSON.stringify(downloadBoxes)}`);
  const [download]=await Promise.all([page.waitForEvent('download'),runFeed.getByRole('button',{name:/^Download PDF of the report from Market Research Analyst, round 3, /}).click()]);
  assert.match(download.suggestedFilename(),/^market-research-analyst-round-3-\d{4}-\d{2}-\d{2}\.pdf$/,`${width}px the file is named for the run`);
  const pdf=await new Promise((resolvePdf,reject)=>{download.createReadStream().then(stream=>{const chunks=[];stream.on('data',chunk=>chunks.push(chunk));stream.on('end',()=>resolvePdf(Buffer.concat(chunks).toString('latin1')));stream.on('error',reject);},reject);});
  assert.ok(pdf.startsWith('%PDF-1.4\n')&&pdf.endsWith('%%EOF\n'),`${width}px the download is a PDF`);
  assert.ok(pdf.includes('(Competitor pricing)')&&pdf.includes('Track competitor pricing')&&!pdf.includes('Synthetic earlier report'),`${width}px the PDF holds the report and the owner's brief, not the round's wrapping`);
  assert.deepEqual(await page.evaluate(()=>window.__reportJobs),['0b449203-46ae-4229-aeba-101658de960e'],`${width}px the report is read from the run's own job`);
  await runFeed.getByRole('button',{name:/^Download PDF of the report from Market Research Analyst, round 3, /}).filter({hasText:'Download PDF'}).waitFor();
  await audit('specialists-runs-download');
  // Both themes keep every line of the runs at AA contrast.
  const setTheme=async theme=>{
    const toggle=page.locator('.reference-workspace-header').getByRole('button',{name:theme==='dark'?'Switch to dark mode':'Switch to light mode',exact:true});
    if(await toggle.count())await toggle.evaluate(el=>el.click());
    else await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.body.dataset.theme=theme;},theme);
    await settle();
  };
  for(const theme of ['light','dark']){
    await setTheme(theme);
    if(theme==='dark')await runFilter.getByRole('button',{name:/^Teams/}).click();
    const contrast=await contrastAudit(page,'.jd-run-feed');
    assert.deepEqual(contrast.findings,[],`${width}px ${theme} runs contrast`);
    assert.ok(contrast.checked>10,`${width}px ${theme}: the audit read the runs (${contrast.checked} checked)`);
    if(dir)await page.screenshot({path:resolve(dir,`specialists-runs-${theme}-${width}.png`),fullPage:false});
  }
  await setTheme('light');
  await runFilter.getByRole('button',{name:/^All/}).click();
  await runFeed.getByRole('button',{name:'Show fewer'}).click();
  assert.equal(await runFeed.locator('.jd-run-card').count(),5);
  await page.getByRole('button',{name:'Hire Market Research Analyst'}).click();
  const sheet=page.getByRole('dialog',{name:'Market Research Analyst'});
  await sheet.waitFor();
  const head=await sheet.locator('.jd-sheet-head').evaluate(h=>{const close=h.querySelector('button[aria-label="Close"]').getBoundingClientRect(),title=h.querySelector('.jd-sheet-title').getBoundingClientRect();return{closeTop:close.top,titleTop:title.top,closeRight:close.right,sheetRight:h.getBoundingClientRect().right};});
  assert.ok(head.closeTop<=head.titleTop+4&&head.closeRight<=head.sheetRight+1,`the close button stays beside the title: ${JSON.stringify(head)}`);
  assert.equal(await sheet.getByRole('button',{name:'Approve schedule'}).isEnabled(),true);
  await sheet.getByRole('button',{name:'Approve schedule'}).click();
  assert.match(await sheet.locator('#jd-hire-brief-help').innerText(),/at least 20 characters/,'an empty brief is explained, not sent');
  assert.equal((await calls('agent.hire.create')).length,0);
  assert.equal(await sheet.getByLabel('For a business (optional)').evaluate(select=>select.selectedOptions[0].textContent),'Harbour Freight Co','a hire defaults to the business the workspace is scoped to');
  await sheet.getByRole('button',{name:'Use the example brief'}).click();
  await sheet.getByRole('radio',{name:'Every 6 hours'}).check();
  await sheet.getByRole('radio',{name:'1 hour',exact:true}).first().check();
  await sheet.getByRole('radio',{name:'2 weeks'}).check();
  const cost=await sheet.locator('.jd-hire-cost').innerText();
  assert.match(cost,/Most it can cost: ₦2,000 a day \(up to 4 reports\) · ₦\d{2},\d{3} in total, until /,'the most it can use is shown before approval');
  assert.match(cost,/Each round uses 1 work credit/);
  assert.match(cost,/Specialist charging is switched off/);
  await sheet.locator('.jd-hire-cost').scrollIntoViewIfNeeded();
  await audit('specialists-hire-sheet');
  await sheet.getByRole('button',{name:'Approve schedule'}).click();
  await sheet.waitFor({state:'detached'});
  const [created]=await calls('agent.hire.create');
  assert.deepEqual({...created,requestId:undefined,endsAt:undefined},{action:'agent.hire.create',confirm:true,requestId:undefined,specialist:'research_analyst',
    brief:'Track competitor pricing for attendance software in Lagos and flag changes worth acting on.',businessId:'biz-planned-1',cadence:'every_6_hours',roundSeconds:3600,dailyCapSeconds:14400,endsAt:undefined,timezone:'UTC',rateMinorPerHour:150000},'the approval carries exactly the caps on screen');
  assert.match(created.requestId,/^[0-9a-f-]{36}$/);
  const days=(Date.parse(created.endsAt)-Date.now())/86400000;assert.ok(days>13.9&&days<=14,`ends in two weeks (${days})`);
  await page.waitForFunction(()=>document.querySelectorAll('.jd-hire-card').length===4);
  assert.equal(await page.locator('.jd-hire-status').first().innerText(),'Working now','the new hire is working at the top of the list');
  await audit('specialists-hired');
  await page.getByRole('button',{name:'Pause Market Research Analyst'}).first().click();
  // The new hire's first round is still running: pausing lets it finish.
  await page.waitForFunction(()=>document.querySelector('.jd-hire-card .jd-hire-status')?.textContent==='Pausing after this round');
  assert.equal(await page.getByRole('button',{name:'Resume Market Research Analyst'}).count(),1,'a paused hire offers Resume');
  assert.equal((await calls('agent.hire.pause')).length,1);
  await page.getByRole('button',{name:'Stop Frontend Developer Agent'}).click();
  await page.getByRole('dialog',{name:'Stop Frontend Developer Agent?'}).getByRole('button',{name:'Stop',exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('.jd-hire-status')].some(s=>s.textContent==='Stopped'));
  assert.equal((await calls('agent.hire.stop')).length,1);
  // Continuous work (8 December 2026): with the server and the database both
  // taking it, a hire works through a plan one part per round, waits on
  // standby when the plan is done, and starts again when work is added.
  await page.evaluate(()=>{window.__hireContinuous=true;});
  await navigate('Businesses');
  await page.locator('.jd-business-row').first().waitFor();
  if(width<=760)await page.locator('.jd-dock').getByRole('button',{name:'Specialists'}).click();
  else await navigate('Specialists');
  const continuousCard=page.locator('.jd-hire-card').filter({hasText:'Product & UX Designer'});
  await continuousCard.waitFor();
  assert.equal(await continuousCard.locator('.jd-hire-status').innerText(),'Plan done · on standby');
  assert.match(await continuousCard.locator('.jd-hire-meta').innerText(),/^Continuously · until /);
  const planSummary=continuousCard.locator('.jd-hire-plan summary');
  assert.equal(await planSummary.innerText(),'Plan: all 7 parts done and pulled together');
  await planSummary.click();
  assert.deepEqual(await continuousCard.locator('.jd-hire-plan-title').allInnerTexts(),['Users and goals','User journeys','Key screens','Words on the screen','Usability risks and fixes','Accessibility checks','Acceptance criteria'],'the plan lists every part');
  assert.ok(await planSummary.evaluate(e=>e.getBoundingClientRect().height>=32),'the plan opens from a tappable line');
  await audit('specialists-continuous');
  await continuousCard.getByRole('button',{name:'Add work for Product & UX Designer'}).click();
  const workForm=continuousCard.getByRole('form',{name:'Add work for Product & UX Designer'});
  await workForm.getByLabel('What should it work on next?').fill('Design the forgot-password screens and their error states.');
  const workButtons=await workForm.locator('button').evaluateAll(buttons=>buttons.map(b=>({text:b.textContent.trim(),height:b.getBoundingClientRect().height,right:b.getBoundingClientRect().right})));
  assert.ok(workButtons.length===2&&workButtons.every(b=>b.height>=44&&b.right<=width),`${width}px the form's buttons are touch-sized and on screen: ${JSON.stringify(workButtons)}`);
  await audit('specialists-add-work');
  for(const theme of ['light','dark']){
    await setTheme(theme);
    const contrast=await contrastAudit(page,'.jd-hire-list');
    assert.deepEqual(contrast.findings,[],`${width}px ${theme} hire cards, plan and form contrast`);
    if(dir)await page.screenshot({path:resolve(dir,`specialists-continuous-${theme}-${width}.png`),fullPage:false});
  }
  await setTheme('light');
  await workForm.getByRole('button',{name:'Add to plan'}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('.jd-hire-status')].some(s=>s.textContent==='Working on part 8 of 8'));
  const [added]=await calls('agent.hire.add_work');
  assert.deepEqual({...added,requestId:undefined},{action:'agent.hire.add_work',confirm:true,requestId:undefined,hireId:'hire-c',work:'Design the forgot-password screens and their error states.'},'the work goes to the server as typed, with its own request');
  assert.match(added.requestId,/^[0-9a-f-]{36}$/);
  assert.equal(await continuousCard.locator('.jd-hire-work').count(),0,'the form closes once the work is added');
  // New hires now start continuous by default, with the plan previewed.
  await page.getByRole('button',{name:/^Hire Quality Assurance/}).click();
  const continuousSheet=page.getByRole('dialog',{name:/Quality Assurance/});
  await continuousSheet.waitFor();
  assert.equal(await continuousSheet.getByRole('radio',{name:'Continuously'}).isChecked(),true,'continuous work is the default');
  assert.match(await continuousSheet.locator('.jd-hire-choice').first().innerText(),/one part per round, back to back/);
  assert.match(await continuousSheet.locator('#jd-hire-brief-help').innerText(),/^The plan: its 6 standard parts/);
  assert.equal(await continuousSheet.getByRole('button',{name:'Approve and start'}).count(),1);
  await audit('specialists-hire-sheet-continuous');
  await continuousSheet.getByRole('button',{name:'Cancel'}).click();
  await continuousSheet.waitFor({state:'detached'});
  await page.evaluate(()=>{window.__hireContinuous=false;});
  await navigate('Businesses');
  await page.locator('.jd-business-row').first().waitFor();

  // JD Connect: without the desktop navigation beside it the page spans the
  // screen width, so it is a page, not a rounded card with a ring along the
  // screen edges; beside the navigation only its free top-left corner arches.
  await navigate('Connectors');
  await page.getByRole('heading',{name:'Your business, connected.'}).waitFor();
  const connect=await page.locator('.jd-connectors').evaluate(e=>{const s=getComputedStyle(e);return {shadow:s.boxShadow,corners:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius]};});
  if(width<1024){assert.equal(connect.shadow,'none','the full-width connectors page carries no card ring');assert.deepEqual(connect.corners,['0px','0px','0px','0px'],'the full-width connectors page is square');}
  else assert.deepEqual(connect.corners,['36px','0px','0px','0px'],'beside the desktop navigation only the free top-left corner arches');
  await audit('connectors');
  await page.getByRole('button',{name:/^Back to JD/}).click();await settle();

  // A tool overlay (scrim) and the header's account sheet.
  await navigate('AI usage');await page.locator('.jd-usage').waitFor();
  await audit('ai-usage-overlay');
  await page.locator('.jd-usage').getByRole('button',{name:/^Back/}).click();await settle();
  await page.locator('.reference-workspace-header').getByRole('button',{name:'My profile',exact:true}).click();
  await page.getByRole('dialog').waitFor();
  await audit('account-sheet');
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();await settle();

  // The composer's mode sheet docks to the bottom edge on phones.
  await page.locator('.jd-exec-modes--trigger').click();
  await page.locator('.jd-mode-sheet').waitFor();
  await audit('mode-sheet');
  await page.keyboard.press('Escape');await settle();

  // The navigation drawer is anchored to the left edge; the profile modal
  // (a bottom sheet on phones) and the workspace switcher open from it.
  const openDrawer=async()=>{if(await menuToggle.getAttribute('aria-expanded')==='false')await menuToggle.click();await page.locator('#workspace-navigation').waitFor();};
  await openDrawer();
  await audit('navigation-drawer');
  await page.locator('#workspace-navigation').getByRole('button',{name:'My profile',exact:true}).click();
  await page.locator('.jd-ui-modal').waitFor();
  await audit('profile-modal');
  await page.locator('.jd-ui-modal').getByRole('button',{name:'Close dialog',exact:true}).click();await settle();
  await openDrawer();
  await page.locator('#workspace-navigation').getByRole('button',{name:'Switch organisation',exact:true}).click();
  await page.getByRole('dialog').waitFor();
  await audit('workspace-switch-dialog');
  await page.getByRole('button',{name:'Stay here'}).click();
  await page.close();
}}finally{await browser.close();}
console.log(JSON.stringify({suite:'soft-geometry-layout',results},null,2));

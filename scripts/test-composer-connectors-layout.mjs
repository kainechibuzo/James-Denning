import {tokenConnector} from '../supabase/functions/_shared/jd-connector-token-policy.mjs';
import {oauthProviderId} from '../supabase/functions/_shared/jd-connector-oauth-policy.mjs';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {build} from 'vite';
import {chromium} from 'playwright-core';
import {contrastAudit} from './fixtures/contrast-audit.mjs';
import {CONNECTOR_CATALOGUE} from '../src/connectors/catalogue.mjs';
const executablePath=process.env.CHROMIUM_EXECUTABLE_PATH||['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);assert.ok(executablePath);
const dir=process.env.JD_CONNECTOR_EVIDENCE_DIR;if(dir)mkdirSync(dir,{recursive:true});
const result=await build({configFile:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'connector-ui-fixture',enforce:'pre',resolveId(id){if(id.endsWith('supabaseClient.js'))return resolve('scripts/fixtures/site-ui-client.mjs');}}],build:{write:false,minify:false,lib:{entry:resolve('scripts/fixtures/site-ui.jsx'),formats:['es']},rollupOptions:{output:{codeSplitting:false}}}});
const output=(Array.isArray(result)?result[0]:result).output,js=output.find(o=>o.type==='chunk').code,css=output.filter(o=>o.fileName.endsWith('.css')).map(o=>o.source).join('\n');
const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});const results=[];
try{for(const width of [320,393,1280])for(const theme of ['light','dark']){
 const page=await browser.newPage({viewport:{width,height:860}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname!=='connectors.test')return route.abort();if(u.pathname.startsWith('/design/')||u.pathname.startsWith('/fonts/')||u.pathname.startsWith('/connectors/')){const p=resolve('public','.'+u.pathname);return route.fulfill({body:readFileSync(p),contentType:({'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'})[extname(p)]});}return route.fulfill({body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>',contentType:'text/html'});});
 await page.goto('http://connectors.test');await page.evaluate(()=>{window.__connectorFixture=true;});await page.addStyleTag({content:css});await page.addScriptTag({content:js,type:'module'});try{await page.locator('.reference-workspace-header').waitFor({timeout:10000});await page.getByRole('button',{name:'Add tools and connectors'}).waitFor({timeout:10000});}catch(error){const state=await page.locator('body').innerText().catch(()=>'<body unavailable>');throw new Error(`Composer fixture failed to mount at ${width}px/${theme}. Browser errors: ${errors.join(' | ')||'none'}. Visible page: ${state.slice(0,1600)}. Original: ${error.message}`);}if(theme==='dark')await page.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
 const settle=()=>page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
 const check=async(name,scope)=>{await settle();assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.__siteUnexpected),[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' page overflow');const audit=await contrastAudit(page,scope);assert.ok(audit.checked>0);assert.deepEqual(audit.findings,[],name+' contrast');if(name==='plus-menu'||name==='mention-menu'){const box=await page.locator('.jd-tool-picker').boundingBox();assert.ok(box.x>=0&&box.y>=49&&box.x+box.width<=width&&box.y+box.height<=860,JSON.stringify(box));}results.push({name,width,theme,...audit});if(dir&&width===393)await page.screenshot({path:resolve(dir,`${name}-${theme}-${width}.png`)});};
 const input=page.getByLabel('Message JD',{exact:true});
 await page.getByRole('button',{name:'Add tools and connectors'}).click();await page.getByRole('option',{name:/lookup_customer/}).waitFor();await check('plus-menu','.jd-tool-picker');
 assert.equal(await page.getByRole('option',{name:/disabled_tool/}).count(),0);
 const toolSearch=page.getByRole('combobox',{name:'Search JD tools'});
 await toolSearch.press('ArrowDown');assert.match(await page.locator('[role="option"][aria-selected="true"]').innerText(),/lookup_customer/);
 await toolSearch.press('ArrowUp');assert.match(await page.locator('[role="option"][aria-selected="true"]').innerText(),/lookup_customer/);
 await page.mouse.click(2,100);assert.equal(await page.locator('.jd-tool-picker').count(),0);
 await page.getByRole('button',{name:'Add tools and connectors'}).click();await page.getByRole('option',{name:/lookup_customer/}).waitFor();
 await page.getByRole('combobox',{name:'Search JD tools'}).fill('Billing');await page.getByText('No matching tools. Try another name.',{exact:true}).waitFor();assert.equal(await input.inputValue(),'');assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='submit').length),0);await page.getByRole('button',{name:'Close tools menu'}).click();
 await input.fill('Please @People');await page.getByText('No matching tools. Try another name.',{exact:true}).waitFor();assert.equal(await input.inputValue(),'Please @People');await input.fill('');
 await input.fill('contact@example.com');assert.equal(await page.locator('.jd-tool-picker').count(),0);
 await input.fill('@lookup');await page.getByRole('option',{name:/lookup_customer/}).waitFor();await input.press('Tab');assert.match(await input.inputValue(),/tool reference sample-tool/);assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='tools.call').length),0);
 await input.fill('@');await input.press('Escape');assert.equal(await page.locator('.jd-tool-picker').count(),0);
 await page.evaluate(()=>{window.__connectorFailure=true;});await page.getByRole('button',{name:'Add tools and connectors'}).click();await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('option',{name:/lookup_customer/}).count(),0);await check('tool-load-error','.jd-tool-picker');await page.evaluate(()=>{window.__connectorFailure=false;});await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('option',{name:/lookup_customer/}).waitFor();
 await page.getByRole('button',{name:/Connectors Explore apps/}).click();await page.getByRole('heading',{name:'Your business, connected.'}).waitFor();assert.equal(await page.locator('.jd-connectors-grid article').count(),23);await check('directory','.jd-connectors');
 await page.getByRole('searchbox',{name:'Search connectors'}).fill('Supabase');assert.equal(await page.locator('.jd-connectors-grid article').count(),1);await page.getByLabel('Connector category',{exact:true}).selectOption('Finance & accounting');assert.equal(await page.locator('.jd-connectors-grid article').count(),0);await page.getByRole('button',{name:'Clear filters'}).click();await page.getByLabel('Sort connectors',{exact:true}).selectOption('category');
 await page.getByRole('searchbox',{name:'Search connectors'}).fill('Notion');await page.getByRole('button',{name:'View setup for Notion',exact:true}).click();await check('setup-details','.jd-connector-setup');
 assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='servers.register').length),0);
 await page.getByRole('button',{name:'Set up sign-in'}).click();await page.getByText('Operator setup required.',{exact:true}).waitFor();await check('oauth-operator-setup','.jd-connector-setup');
 assert.equal(await page.locator('input[type="password"]').count(),0);
 await page.evaluate(()=>{window.__oauthConfigured=true;window.open=()=>{const popup={opener:window,location:{replace:url=>{window.__oauthDestination=url;}},close:()=>{window.__popupClosed=true;}};return popup;};});
 await page.getByRole('button',{name:'Close sign-in setup'}).click();await page.getByRole('button',{name:'Connect Notion',exact:true}).click();
 const consent=page.getByRole('checkbox',{name:/I authorise this connection/}),continueNotion=page.getByRole('button',{name:'Continue with Notion',exact:true});await consent.waitFor();
 assert.equal(await page.getByLabel('Connection sharing').inputValue(),'personal');assert.equal(await continueNotion.isDisabled(),true);
 assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.name==='jd-connect-oauth'&&c.args.action==='start').length),0);
 await consent.check();await check('github-oauth-consent','.jd-connector-setup');await continueNotion.click();await page.getByText('Synthetic provider sign-in failure; no provider contacted',{exact:true}).waitFor();await check('oauth-failure','.jd-connector-setup');assert.equal(await page.evaluate(()=>window.__popupClosed),true);
 await page.evaluate(()=>{window.__oauthSuccess=true;});await continueNotion.click();await page.getByText(/Finish sign-in in the new tab/).waitFor();assert.match(await page.evaluate(()=>window.__oauthDestination),/^https:\/\/github.com\/login\/oauth\/authorize/);
 const startCalls=await page.evaluate(()=>window.__siteCalls.filter(c=>c.name==='jd-connect-oauth'&&c.args.action==='start'));assert.deepEqual(startCalls.at(-1).args,{action:'start',providerId:'notion',sharing:'personal',confirm:true});
 await page.getByRole('button',{name:'Back to JD',exact:true}).click();assert.match(await input.inputValue(),/^@/);
 const toggle=page.locator('[data-tour="workspace-menu"]');if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();await page.locator('#workspace-navigation').getByRole('button',{name:'Connectors',exact:true}).click();await page.locator('.jd-connectors-grid').waitFor();
 // The logo is loading="lazy": decode() rejects ("The source image cannot be decoded") when it runs before the
 // scrolled-in image has started loading. Wait for the load to settle first; a broken logo still fails here.
 const githubLogo=page.getByRole('img',{name:'GitHub logo',exact:true});await githubLogo.scrollIntoViewIfNeeded();
 await githubLogo.evaluate(img=>new Promise((resolve,reject)=>{const done=()=>img.naturalWidth>0?resolve():reject(new Error('GitHub logo did not load: '+img.currentSrc));if(img.complete)return done();img.addEventListener('load',done,{once:true});img.addEventListener('error',done,{once:true});setTimeout(done,10000);}));
 await githubLogo.evaluate(img=>img.decode());assert.ok(await githubLogo.evaluate(img=>img.naturalWidth>0));
 await page.getByLabel('Connector setup',{exact:true}).selectOption('signin');assert.equal(await page.locator('.jd-connectors-grid article').count(),22);
 await page.getByLabel('Connector setup',{exact:true}).selectOption('public');assert.equal(await page.locator('.jd-connectors-grid article').count(),2);
 await page.getByRole('button',{name:'View setup for Exa',exact:true}).click();await page.getByRole('button',{name:'Connect limited public access'}).click();await page.getByText('Synthetic public service allowlist failure',{exact:true}).waitFor();
 await page.getByLabel('Connector setup',{exact:true}).selectOption('all');await page.getByRole('searchbox',{name:'Search connectors'}).fill('Bankstatemently');await page.getByRole('button',{name:'View setup for Bankstatemently',exact:true}).click();await page.getByText('No supported token connection yet.',{exact:true}).waitFor();await check('key-only-unavailable','.jd-connector-setup');assert.equal(await page.locator('input[type="password"]').count(),0);
 await page.getByRole('button',{name:'Work apps',exact:true}).click();await page.getByRole('checkbox',{name:/Gmail/}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),true);await check('workspace-setup-required','.jd-workspace-apps');
 await page.evaluate(()=>{window.__workspaceFailure=true;});await page.getByRole('button',{name:'Close app setup'}).click();await page.getByRole('button',{name:'Work apps',exact:true}).click();await page.getByRole('alert').waitFor();await check('workspace-backend-error','.jd-workspace-apps');
 await page.evaluate(()=>{window.__workspaceFailure=false;window.__workspaceConfigured=true;});await page.getByRole('button',{name:'Retry app setup'}).click();await page.getByRole('checkbox',{name:/Gmail/}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Continue with Google'}).isDisabled(),true);
 await page.getByRole('checkbox',{name:/Gmail/}).check();await check('workspace-app-selection','.jd-workspace-apps');
 await page.getByRole('button',{name:'Continue with Google'}).click();await page.getByText('Synthetic OAuth setup failure; no provider contacted',{exact:true}).waitFor();
 const oauth=await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='oauth.start'));assert.deepEqual(oauth.at(-1).args,{action:'oauth.start',providerId:'google-workspace',services:['gmail']});
 assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='workspace.read').length),0);
 await page.getByRole('button',{name:'Close app setup'}).click();

 // Every OAuth provider hands off to sign-in, never a PAT form.
 if(width===393&&theme==='light')for(const entry of CONNECTOR_CATALOGUE.filter(e=>oauthProviderId(e.id)&&!tokenConnector(e.id))){
  await page.getByRole('button',{name:/^Explore/}).click();await page.getByLabel('Connector setup',{exact:true}).selectOption('all');await page.getByRole('searchbox',{name:'Search connectors'}).fill(entry.name);
  await page.getByRole('button',{name:`Connect ${entry.name}`,exact:true}).click();await page.getByRole('checkbox',{name:/I authorise this connection/}).waitFor();assert.equal(await page.locator('input[type="password"]').count(),0);
 }
 assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='servers.register').length),0);
 assert.equal(await page.evaluate(()=>window.__siteCalls.filter(c=>c.args?.action==='grants.set'||c.args?.action==='tools.call'||c.args?.action==='submit').length),0);
 // Standalone role fixtures use real components with the same fail-closed API.
 await page.evaluate(()=>{window.__mountConnectorRole('manager');});await page.getByRole('button',{name:'My connections',exact:true}).click();await page.getByLabel('JD access for Sample business').waitFor();assert.equal(await page.getByLabel('JD access for Sample business').isDisabled(),true);
 await page.getByRole('button',{name:/^Explore/}).click();await page.getByRole('button',{name:'Connect Notion',exact:true}).click();await page.getByLabel('Connection sharing').waitFor();assert.equal(await page.getByRole('option',{name:'Share with authorised workspace managers'}).count(),0);
 await page.evaluate(()=>{window.__mountConnectorRole('owner');});await page.getByRole('button',{name:'My connections',exact:true}).click();await page.getByLabel('JD access for Sample business').waitFor();assert.equal(await page.getByLabel('JD access for Sample business').isDisabled(),false);
 await page.evaluate(()=>{window.__siteCalls=[];window.__mountConnectorRole('viewer');});await page.getByRole('button',{name:'My connections',exact:true}).click();await page.getByText('Managed by your workspace',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Custom MCP server'}).count(),0);assert.equal(await page.evaluate(()=>window.__siteCalls.length),0);
 await page.evaluate(()=>{window.__mountComposerRole('viewer');});await page.getByRole('button',{name:'Add tools and connectors'}).click();await page.getByText('Connected tools require a workspace owner, admin or manager.').waitFor();assert.equal(await page.evaluate(()=>window.__siteCalls.length),0);
 await page.close();
}}finally{if(dir)writeFileSync(resolve(dir,'browser-results.json'),JSON.stringify(results,null,2)+'\n');await browser.close();}
console.log(`${results.length} composer/connector theme states passed, plus navigation, no-write and role checks.`);

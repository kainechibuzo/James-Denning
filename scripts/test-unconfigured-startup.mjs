// Real entrypoint regression: no Supabase credentials, no service stub and no
// external network. Public content must render; account operations fail closed.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,mkdirSync,writeFileSync,statSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {build} from 'vite';
import {chromium} from 'playwright-core';

const executablePath=process.env.CHROMIUM_EXECUTABLE_PATH||['/usr/bin/chromium','/usr/bin/google-chrome'].find(existsSync);
assert.ok(executablePath,'Set CHROMIUM_EXECUTABLE_PATH; no browser is downloaded by this test.');
const evidence=process.env.JD_STARTUP_EVIDENCE_DIR;
if(evidence)mkdirSync(evidence,{recursive:true});

const bundle=await build({
 configFile:false,
 logLevel:'error',
 define:{
  'process.env.NODE_ENV':'"production"',
  'import.meta.env.VITE_SUPABASE_URL':'undefined',
  'import.meta.env.VITE_SUPABASE_ANON_KEY':'undefined',
 },
 plugins:[{name:'unconfigured-startup-probe',enforce:'pre',resolveId(id){if(id.endsWith('virtual:unconfigured-startup'))return '\0unconfigured-startup';},load(id){if(id==='\0unconfigured-startup')return `
  import {supabase,db} from '${resolve('src/supabaseClient.js').replaceAll('\\','/')}';
  window.__startupConfiguration={configured:db.isConfigured,message:db.configurationError};
  window.__startupServiceProbe=async()=>{try{await supabase.auth.getSession();return '';}catch(error){return error?.message||String(error);}};
  import '${resolve('src/main.jsx').replaceAll('\\','/')}';
 `;}}],
 build:{write:false,minify:false,lib:{entry:'virtual:unconfigured-startup',formats:['es']},rollupOptions:{output:{codeSplitting:false}}},
});
const output=(Array.isArray(bundle)?bundle[0]:bundle).output;
const script=output.find(item=>item.type==='chunk').code;
const css=output.filter(item=>item.type==='asset'&&item.fileName.endsWith('.css')).map(item=>item.source).join('\n');
const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
const results=[];

try{
 for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:860},timezoneId:'UTC'});
  const errors=[],external=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname!=='startup.test'){external.push(url.href);return route.abort();}
   const publicRoot=resolve('public');
   const file=resolve(publicRoot,'.'+url.pathname);
   if(file.startsWith(publicRoot+sep)&&existsSync(file)&&statSync(file).isFile()){
    const types={'.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.html':'text/html'};
    return route.fulfill({body:readFileSync(file),contentType:types[extname(file)]||'application/octet-stream'});
   }
   return route.fulfill({body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>',contentType:'text/html'});
  });
  await page.goto('http://startup.test/');
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:script,type:'module'});
  await page.locator('.reference-landing').waitFor({timeout:15000});
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(image=>image.decode()));});

  const configuration=await page.evaluate(()=>window.__startupConfiguration);
  assert.equal(configuration.configured,false,'the real client must report missing configuration');
  assert.match(configuration.message,/No fallback credentials are used/);
  assert.equal(await page.evaluate(()=>window.__startupServiceProbe()),configuration.message,'service operations must fail closed with the configuration error');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'unconfigured landing must not overflow');
  assert.equal(await page.evaluate(()=>[...document.images].filter(image=>!image.naturalWidth).length),0,'landing artwork must load');

  await page.getByRole('button',{name:'Create your workspace',exact:true}).first().click();
  await page.locator('.jd-auth-card').waitFor();
  const notice=page.locator('.jd-auth-notice[role="alert"]');
  await notice.waitFor();
  assert.equal(await notice.textContent(),configuration.message);
  assert.equal(await page.getByRole('button',{name:'Send verification email',exact:true}).isDisabled(),true,'unconfigured signup must not submit');
  if(evidence)await page.screenshot({path:resolve(evidence,`unconfigured-auth-${width}.png`),fullPage:true});

  await page.locator('.jd-auth-card-top').getByRole('button',{name:'Back to site',exact:true}).click();
  await page.locator('.reference-landing').waitFor();
  assert.deepEqual(errors,[],'unconfigured startup must produce no browser errors');
  assert.deepEqual(external,[],'unconfigured startup must make no external requests');
  results.push({width,result:'PASS',externalRequests:external.length,browserErrors:errors.length});
  console.log(`${width} unconfigured landing, auth and fail-closed service probe: PASS`);
  await page.close();
 }
}finally{
 if(evidence)writeFileSync(resolve(evidence,'unconfigured-startup-results.json'),JSON.stringify(results,null,2)+'\n');
 await browser.close();
}

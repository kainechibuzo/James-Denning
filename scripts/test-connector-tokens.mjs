import test from 'node:test';
import assert from 'node:assert/strict';
import {AGENT200_MCP_ENDPOINT,TOKEN_CONNECTORS,tokenConnector,tokenEndpoint,validateConnectorToken} from '../supabase/functions/_shared/jd-connector-token-policy.mjs';
import {CONNECTOR_CATALOGUE} from '../src/connectors/catalogue.mjs';
import {readFileSync} from 'node:fs';
const sql=readFileSync('supabase/migrations/20261118113318_jd_connector_pasted_tokens.sql','utf8');
test('Agent200 is a fixed remote MCP gateway with server-side key auth',()=>{
 assert.equal(AGENT200_MCP_ENDPOINT,'https://api.agent200.com/mcp/');
 assert.equal(tokenEndpoint(AGENT200_MCP_ENDPOINT),true);
 assert.equal(tokenEndpoint(AGENT200_MCP_ENDPOINT+'?key=secret'),false);
 assert.equal(CONNECTOR_CATALOGUE.find(e=>e.id==='agent200').endpoint,null);
 assert.equal(CONNECTOR_CATALOGUE.find(e=>e.id==='agent200').connection.auth,'server_secret');
 const source=readFileSync('supabase/functions/jd-connect/index.ts','utf8');
 assert.match(source,/body\.action===\"servers\.agent200_connect\"/);
 assert.match(source,/Deno\.env\.get\(\"AGENT200_API_KEY\"\)/);
 assert.match(source,/endpoint_url===AGENT200_MCP_ENDPOINT/);
 assert.doesNotMatch(source,/body\.agent200ApiKey/);
});
for(const [id,p] of Object.entries(TOKEN_CONNECTORS))test(`${id}: pinned endpoint and sourced token instructions`,()=>{
 assert.equal(CONNECTOR_CATALOGUE.find(e=>e.id===id).endpoint,p.endpoint);
 assert.ok(sql.includes(`('${id}','${p.endpoint}'`),'DB and UI endpoint map agree');
 for(const u of [p.endpoint,p.credentialUrl,p.docsUrl]){const url=new URL(u);assert.equal(url.protocol,'https:');assert.equal(url.username,'');assert.equal(url.password,'');}
 assert.equal(p.steps.length,3);assert.ok(p.warning);assert.equal(tokenEndpoint(p.endpoint),true);assert.equal(tokenEndpoint(p.endpoint+'?token=secret'),false);
});
for(const id of ['notion','slack','gmail','vercel','constructor','__proto__',null])test(`${id}: no fabricated token route`,()=>assert.equal(tokenConnector(id),null));
for(const value of ['',null,'short','Bearer abcdefghijkl','https://example.com/key','abc\r\ndefghijkl','a'.repeat(8001)])test('reject malformed token '+String(value).slice(0,20),()=>assert.throws(()=>validateConnectorToken(value)));
test('accept opaque token and trim surrounding whitespace only',()=>assert.equal(validateConnectorToken('  SYNTHETIC_TOKEN_12345  '),'SYNTHETIC_TOKEN_12345'));
test('token dialog never persists credentials or renders provider errors',()=>{
 const ui=readFileSync('src/connectors/TokenConnectDialog.jsx','utf8');
 assert.doesNotMatch(ui,/localStorage|sessionStorage|console\.|JSON\.stringify|data\.error\s*\|\|/);
 assert.match(ui,/type="password"/);assert.match(ui,/setToken\(''\)/);assert.match(ui,/\.showModal\(\)/);assert.match(ui,/previous\.focus/);assert.match(ui,/rel="noopener noreferrer"/);
});

import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,cpSync,readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),local=resolve(root,'supabase/functions'),script=resolve(root,'scripts/jd-edge-function-sync.mjs');
const temp=mkdtempSync(join(tmpdir(),'jd-edge-sync-'));
test('source planner skips identical deployed sources, catches changed and missing functions, and never prunes remote-only functions',()=>{
 const remote=resolve(temp,'remote/supabase/functions');mkdirSync(remote,{recursive:true});
 const localNames=readdirSync(local,{withFileTypes:true}).filter(x=>x.isDirectory()&&!x.name.startsWith('_')).map(x=>x.name);
 cpSync(resolve(local,'_shared'),resolve(remote,'_shared'),{recursive:true});
 for(const name of localNames){
  const dest=resolve(remote,name);mkdirSync(dest,{recursive:true});
  cpSync(resolve(local,name),dest,{recursive:true});
  const entry=resolve(dest,'index.ts');
  if(existsSync(entry))writeFileSync(entry,readFileSync(entry,'utf8').replaceAll('../_shared/','./_shared/'));
 }
 mkdirSync(resolve(remote,'retired-function'),{recursive:true});
 const run=()=>JSON.parse(execFileSync(process.execPath,[script,'--plan','--remote-dir',remote],{cwd:root,encoding:'utf8'}));
 const same=run();assert.deepEqual(same.deploy,[]);assert.equal(same.remoteOnly.includes('retired-function'),true);
 const changed=localNames.find(n=>existsSync(resolve(remote,n,'index.ts')));writeFileSync(resolve(remote,changed,'index.ts'),'// drift');
 assert.ok(run().deploy.includes(changed));
 rmSync(resolve(remote,changed),{recursive:true,force:true});
 assert.ok(run().deploy.includes(changed));
});
after(()=>rmSync(temp,{recursive:true,force:true}));

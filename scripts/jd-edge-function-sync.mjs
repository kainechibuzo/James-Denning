import {readdirSync,readFileSync,statSync} from 'node:fs';
import {resolve,relative,dirname,join} from 'node:path';

const root=process.cwd();
const localRoot=resolve(root,'supabase/functions');
const args=process.argv.slice(2);
const remoteFlag=args.indexOf('--remote-dir');
if(!args.includes('--plan')||remoteFlag<0||!args[remoteFlag+1])throw new Error('Usage: node scripts/jd-edge-function-sync.mjs --plan --remote-dir <downloaded-functions-dir>');
const remoteRoot=resolve(args[remoteFlag+1]);
const names=dir=>readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()&&!x.name.startsWith('_')).map(x=>x.name).sort();
const exists=p=>{try{return statSync(p).isFile();}catch{return false;}};
const localNames=names(localRoot);
if(!localNames.length)throw new Error('No local Edge Functions were found.');
const remoteNames=new Set(names(remoteRoot));
function localDependencyPath(fromFile,specifier){
 let base;
 if(specifier.startsWith('../_shared/'))base=resolve(localRoot,'_shared',specifier.slice('../_shared/'.length));
 else if(specifier.startsWith('./_shared/'))base=resolve(localRoot,'_shared',specifier.slice('./_shared/'.length));
 else if(specifier.startsWith('./'))base=resolve(dirname(fromFile),specifier.slice(2));
 else return null;
 const rel=relative(localRoot,base);
 if(rel.startsWith('..'))throw new Error('Function import escapes supabase/functions: '+specifier);
 const candidates=[base,base+'.ts',base+'.tsx',base+'.js',base+'.mjs',join(base,'index.ts'),join(base,'index.mjs')];
 const found=candidates.find(exists);
 if(!found)throw new Error('Cannot resolve local Edge Function import '+specifier+' from '+relative(localRoot,fromFile));
 return found;
}
function collectExpected(functionName){
 const entry=resolve(localRoot,functionName,'index.ts');
 if(!exists(entry))throw new Error('Missing entrypoint: '+functionName);
 const files=new Map(),visited=new Set(),queue=[entry];
 while(queue.length){
  const file=queue.pop();if(visited.has(file))continue;visited.add(file);
  const raw=readFileSync(file,'utf8');
  const sharedRoot=resolve(localRoot,'_shared');
  const sharedRel=relative(sharedRoot,file);
  const isShared=sharedRel!==''&&!sharedRel.startsWith('..');
  const key=isShared?'_shared/'+sharedRel.split('\\').join('/'):'./'+relative(resolve(localRoot,functionName),file).split('\\').join('/');
  files.set(key,raw.replaceAll('../_shared/','./_shared/'));
  const imports=[...raw.matchAll(/(?:from\s*|import\s*(?:\(\s*)?)["']([^"']+)["']/g)].map(m=>m[1]);
  for(const specifier of imports){const dependency=localDependencyPath(file,specifier);if(dependency)queue.push(dependency);}
 }
 return files;
}
function readRemote(functionName,key){
 const path=key.startsWith('_shared/')?resolve(remoteRoot,key):resolve(remoteRoot,functionName,key.slice(2));
 if(relative(remoteRoot,path).startsWith('..'))throw new Error('Remote path escaped download directory.');
 return exists(path)?readFileSync(path,'utf8'):null;
}
const deploy=[],upToDate=[],missing=[],unverified=[];
// A checkout may store CRLF while the platform keeps LF. Line endings do not change behaviour.
const normalize=text=>text.replace(/\r\n/g,'\n');
// These deployed handlers were previously returned only as inlined bundles by
// the platform source API. Do not redeploy them on a packaging-only mismatch.
const bundledSourceOnly=new Set(['jd-business-platform','jd-connect-oauth','jd-business-oauth-callback']);
for(const name of localNames){
 if(!remoteNames.has(name)){deploy.push(name);missing.push(name);continue;}
 const expected=collectExpected(name);
 let different=false;
 for(const [path,content] of expected){const deployed=readRemote(name,path);if(deployed===null||normalize(deployed.replaceAll('../_shared/','./_shared/'))!==normalize(content)){different=true;break;}}
 if(different){if(bundledSourceOnly.has(name))unverified.push(name);else deploy.push(name);}else upToDate.push(name);
}
const report={target:'thklwiybjuhrjqrrxyid',deploy,missing,upToDate,unverified,remoteOnly:[...remoteNames].filter(n=>!localNames.includes(n)).sort(),note:'Remote-only functions are never deleted. Comparison follows each local entrypoint import graph. Known bundled-source handlers are reported unverified rather than redeployed on packaging-only differences.'};
process.stdout.write(JSON.stringify(report,null,2)+'\n');

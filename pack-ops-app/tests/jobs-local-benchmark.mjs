// Run from pack-ops-app with Node 24. No app initialization, network or database.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes as strip} from 'node:module';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
const {QueryClient,QueryObserver}=createRequire(import.meta.url)('@tanstack/query-core');
const read=(path,old)=>old?execFileSync('git',['show','090e3f8:pack-ops-app/'+path],{encoding:'utf8'}):readFileSync(path,'utf8');
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)].toFixed(2);
const rows=n=>Array.from({length:n},(_,i)=>({id:String(i),jobId:String(i%400),entityId:String(i%400),entityType:i%2?'time_entries':'jobs',tags:[],kind:i%3?'used':'needed',quantity:i+1}));
const data=[rows(400),rows(800),rows(12000),rows(3000),[],rows(20000),[],rows(800),rows(900),rows(400),{data:rows(300).map(r=>({job_id:r.jobId}))}];
let baseline;
for(const old of [true,false]){
 const service=read('src/services/workbench/workbench-service.ts',old);
 const body=service.slice(service.indexOf('    const contactsById',service.indexOf('private async listOnlineJobCards')),service.indexOf('  async getJobDetail')).trim().slice(0,-1);
 const cards=Function('data',strip(`const [jobs, assignments, timeEntries, actionItems, contacts, jobMaterials, catalogItems, manualCosts, notes, documents, invoicesResponse]=data;
 const console={info(){}}, canViewWorkbenchJob=()=>true,canCreateWorkbenchTimeEntry=()=>true,canAssignCurrentUserToWorkbenchJob=()=>true,canCreateWorkbenchActionItem=()=>true,isTsbcPermitLine=()=>false,isWorkbenchEntityRef=()=>true,deriveJobWorkflowFlags=({now,...rest})=>rest;
 function run(){${body}}
 run.call({currentUser:{role:'owner'}});`).replace("run.call(", "return run.call("));
 const result=cards(data).map(({neededMaterialsPreview, ...card}) => card);
 if(old)baseline=result;else assert.deepEqual(result,baseline);
 const timings=[];
 for(let i=0;i<9;i++){const t=performance.now();cards(data);timings.push(performance.now()-t)}
 console.log(old?'before':'after','Jobs processing ms',median(timings));
 const hooks=read('src/features/workbench/hooks/use-workbench-slice.ts',old);
 const block=hooks.slice(hooks.indexOf('  const createJobMaterial ='),hooks.indexOf('  const updateJobMaterial ='));
 const callback=block.slice(block.indexOf('async (createdLine'),block.indexOf(',\n    onError:'));
 const saves=[];
 for(let i=0;i<5;i++){
  const client=new QueryClient(),key=['workbench','job-workspace','user','job'];
  let reads=0;
  client.setQueryData(key,[]);
  const observer=new QueryObserver(client,{queryKey:key,staleTime:Infinity,queryFn:async()=>{reads++;await delay(80);return ['confirmed']}});
  const stop=observer.subscribe(()=>{});
  const success=Function('queryClient','activeWorkspaceKey','updateWorkspaceMaterialCollection','setFeedback','return '+callback)(client,key,()=>client.setQueryData(key,['confirmed']),()=>{});
  const start=performance.now();await delay(40);await success({id:'line'},{kind:'used'});
  saves.push(performance.now()-start);
  assert.deepEqual(client.getQueryData(key),['confirmed']);
  assert.equal(reads,old?2:1);
  while(client.isFetching())await delay(5);
  stop();client.clear();
 }
 console.log('save ready ms',median(saves));
 const shell=read('src/features/shell/components/AppShell.tsx',old);
 const branding=shell.slice(shell.indexOf('    function buildLogoDataUrl'),shell.indexOf('    void loadBranding();\n    window'));
 const load=Function('client','sessionStorage',strip(`return async function run(){const orgId='org',currentUser={user:{id:'u'}},isMounted=true,setLogoDataUrl=()=>{},setCompanyName=()=>{};${branding}
 await loadBranding();return handleSettingsUpdated;}` .replace('return async function run','async function run')+'; run;').replace(/run;\s*$/, 'return run;'));
 const storage=new Map();storage.setItem=storage.set;storage.getItem=storage.get;storage.removeItem=storage.delete;
 let calls=0;
 const fake={from(){return this},select(){return this},eq(){return this},async maybeSingle(){calls++;await delay(100);return {data:{logo_b64:'a'.repeat(100000),name:'Pack'}}}};
 const run=load(fake,storage);const settingsChanged=await run();calls=0;
 const warm=[];
 for(let i=0;i<5;i++){const t=performance.now();await run();warm.push(performance.now()-t)}
 assert.equal(calls,old?10:0);
 console.log('warm branding ms',median(warm),'requests per reload',calls/5);
 if(!old){
   settingsChanged();
   assert.equal(calls,2);
   await delay(120);
   await run();
   assert.equal(calls,2);
   const key=[...storage.keys()][0];
   storage.set(key,JSON.stringify({expires:0,name:'expired',logo:null}));
   await run();
   assert.equal(calls,4);
   storage.getItem=()=>{throw Error('blocked')};
   await run();
   assert.equal(calls,6);
 }
}

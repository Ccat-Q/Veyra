'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID:id}=require('node:crypto');
const {open}=require('./session-store.cjs');
const {registry}=require('./tasks.cjs');
function temp(t){
 const root=fs.realpathSync(os.tmpdir());const dir=fs.mkdtempSync(path.join(root,'veyra-sessions-'));
 t.after(()=>{assert.equal(fs.realpathSync(dir),dir);assert.equal(path.dirname(dir),root);assert(path.basename(dir).startsWith('veyra-sessions-'));fs.rmSync(dir,{recursive:true})});return dir;
}
const make=()=>({task:id(),branch:id(),turn:id(),logical:id(),budget:1000});
const record=task=>({schema:'veyra.request.v1',id:id(),instance:id(),stage:'completed',transport:'ws',mode:'full',model:'sample',task,usage:{input:400,output:8,cached:0}});
test('restart: stable aliases, no raw identifiers, no ticket replay, budget resumes once',t=>{
 const dir=temp(t),first=make(),scope='PRIVATE_AUTH_SCOPE';let store=open(dir),tasks=registry(Date.now,store);
 const ticket=tasks.issue(first),old=tasks.issue(first),a=tasks.claim(ticket,scope),event=record(a);
 assert.equal(store.append(event).attempts,1);assert.equal(store.append(event).attempts,1);store.close();
 const file=path.join(dir,'sessions.sqlite');assert.equal(fs.statSync(file).mode&0o077,0);
 const raw=fs.readFileSync(file);for(const v of [first.task,first.branch,first.turn,first.logical,scope,ticket,old])assert(!raw.includes(v));
 store=open(dir);tasks=registry(Date.now,store);assert.equal(tasks.claim(old,scope),null);
 const next={...first,turn:id(),logical:id(),parent:first.turn};const b=tasks.claim(tasks.issue(next),scope);
 assert.equal(b.group,a.group);assert.equal(b.parent,a.turn);assert.equal(b.store,a.store);
 const result=store.append(record(b));assert.equal(result.input,800);assert.equal(result.alerts[0].kind,'budget');
 const retry=tasks.claim(tasks.issue(next),scope);assert.equal(retry.attempt,2);assert.equal(store.append(record(retry)).alerts.length,0);
 const other=tasks.claim(tasks.issue(next),'different');assert.notEqual(other.group,a.group);assert.equal(other.parent,null);
 store.close();
});
test('retention, cursor ordering, invalid filters and private directory guard',t=>{
 const dir=temp(t);let time=Date.now();const now=()=>time;
 for(const days of [0,91,1.2,NaN])assert.throws(()=>open(dir,{days}));
 fs.chmodSync(dir,0o755);assert.throws(()=>open(dir));fs.chmodSync(dir,0o700);
 const store=open(dir,{days:1,now}),tasks=registry(now,store),first=make();
 const a=tasks.claim(tasks.issue(first),'a');for(let n=0;n<3;n++)store.append(record(a));
 const b=tasks.claim(tasks.issue(make()),'b');store.append(record(b));
 const q=params=>store.history(new URLSearchParams(params));
 const page=q({limit:1});assert.equal(page.items[0].group,b.group);assert.equal(q({limit:1,before:page.next}).items[0].requests,3);
 const selected=q({group:a.group,limit:2});assert.equal(selected.rows.length,2);assert.equal(q({group:a.group,before:selected.next}).rows.length,1);
 for(const opts of [{group:'bad'},{before:-1},{limit:101}])assert.equal(q(opts),null);
 time+=86400001;store.prune();assert.equal(q({}).items.length,0);assert.notEqual(tasks.claim(tasks.issue(first),'a').group,a.group);store.close();
});
test('two separate bridge processes resume task evidence but not the transport',t=>{
 const dir=temp(t),v=make();const {execFileSync}=require('node:child_process');
 const run=(event)=>JSON.parse(execFileSync(process.execPath,['-e',`
  const store=require('./session-store.cjs').open(process.argv[1]);
  const tasks=require('./tasks.cjs').registry(Date.now,store);
  const {telemetry}=require('./standalone.cjs');
  const ticket=tasks.issue(JSON.parse(process.argv[2]));
  const app=require('./bridge.cjs').createBridge({standalone:true,tasks,storeId:store.namespace,
   profile:{id:'local',models:['test'],baseUrl:'https://example.org/v1',transport:'sse'},
   fetch:async()=>new Response('data: {"type":"response.completed","response":{"usage":{"input_tokens":400,"output_tokens":8}}}\\n\\n',{headers:{'content-type':'text/event-stream'}}),
   onFinish:r=>{const data=telemetry(r);console.log(JSON.stringify({...data,health:store.append(data)}))}
  });app.listen(0);app.server.once('listening',async()=>{
   const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/v1/responses',{method:'POST',headers:{authorization:'Bearer synthetic','x-veyra-ticket':ticket},body:JSON.stringify({model:'test',input:[],stream:true})});
   await r.text();app.server.once('close',()=>store.close());app.close();
  });`,dir,JSON.stringify(event)],{cwd:__dirname,encoding:'utf8',timeout:8000}));
 const first=run(v),second=run({...v,turn:id(),logical:id(),parent:v.turn});
 assert.notEqual(first.instance,second.instance);assert.equal(first.task.group,second.task.group);
 assert.equal(second.task.parent,first.task.turn);assert.equal(second.parentId,null);assert.equal(second.mode,'full');
 assert.equal(second.health.input,800);assert.equal(second.health.alerts[0].kind,'budget');
});

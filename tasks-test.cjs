'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {once}=require('node:events'),{randomUUID:id}=require('node:crypto');
const {registry,start}=require('./tasks.cjs');
const event=()=>({task:id(),branch:id(),turn:id(),logical:id()});
test('tickets expire and cannot cross-link different principals, branches or conflicting turns',()=>{
 let now=0;const store=registry(()=>now),v=event(),take=(x,scope='a')=>store.claim(store.issue(x),scope);
 const ticket=store.issue(v);now+=60000;assert.equal(store.claim(ticket,'a'),null);
 const a=take(v);assert.equal(take(v).attempt,2);assert.equal(take({...v,logical:id()}),null);
 const next={...v,parent:v.turn,turn:id(),logical:id()};assert.equal(take(next).parent,a.turn);
 for(const other of [take(next,'b'),take({...next,branch:id()})]){assert.notEqual(other.group,a.group);assert(other.orphan);assert.equal(other.parent,null)}
 assert.equal(store.issue({...v,parent:v.turn}),null);assert.equal(store.issue({...v,prompt:'private'}),null);
 now+=3600001;assert.notEqual(take(v).group,a.group);
});
test('private socket -> local bridge -> simulated SSE: tasks cross full sends, never forwarded upstream',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-task-')),socket=path.join(dir,'identity.sock');const tasks=registry(),server=start(socket,tasks);
 await once(server,'listening');assert.equal(fs.statSync(socket).mode&0o077,0);
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));assert.equal(fs.realpathSync(dir),dir);fs.rmdirSync(dir)});
 const issue=v=>new Promise((ok,no)=>{const q=http.request({socketPath:socket,path:'/tickets',method:'POST'},res=>{let s='';res.on('data',b=>s+=b);res.on('end',()=>ok(JSON.parse(s).ticket))});q.on('error',no);q.end(JSON.stringify(v))});
 const rows=[];let count=0;
 const bridge=require('./bridge.cjs').createBridge({tasks,standalone:true,profile:{id:'one',models:['a','b'],transport:'sse',baseUrl:'https://example.org/v1'},onFinish:r=>rows.push(require('./standalone.cjs').telemetry(r)),fetch:async(url,init)=>{
  count++;assert(!init.headers['x-veyra-ticket']);return new Response('data: {"type":"response.completed","response":{"id":"PRIVATE_RESPONSE"}}\n\n',{headers:{'content-type':'text/event-stream'}});
 }});
 bridge.listen(0);await once(bridge.server,'listening');t.after(()=>bridge.close());
 const send=async(ticket,model)=>{const r=await fetch(`http://127.0.0.1:${bridge.server.address().port}/v1/responses`,{method:'POST',headers:{authorization:'Bearer local-test','x-veyra-ticket':ticket},body:JSON.stringify({model,stream:true,input:[]})});await r.text();return r.status};
 const v=event(),a=await issue(v);assert.equal(await send(a,'a'),200);
 assert.equal(await send(await issue({...v,turn:id(),logical:id(),parent:v.turn}),'b'),200);
 assert.equal(rows[1].task.group,rows[0].task.group);assert.equal(rows[1].task.parent,rows[0].task.turn);assert.equal(rows[1].parentId,null);
 assert.equal(await send(a,'a'),400);assert.equal(count,2);
 for(const key of [...Object.values(v),a,'PRIVATE_RESPONSE','local-test'])assert(!JSON.stringify(rows).includes(key));
});
test('only new paired calls during work can signal repetition; progress and polling break streaks',()=>{
 const tasks=registry(),base={...event(),budget:25000};let parent=null;
 function round(activity='work',call_id=id(),result='private-tool-text',extra={}){
  const turn=id(),ticket=tasks.issue({...base,activity,turn,logical:id(),parent,...extra});
  const input=[{type:'function_call',name:'lookup',arguments:'{"x":1}',call_id},{type:'function_call_output',call_id,output:result}];
  const row=tasks.claim(ticket,'A',input);parent=turn;
  assert(!JSON.stringify(row).includes(result));assert(!JSON.stringify(row).includes(call_id));return row;
 }
 const first=id();assert.equal(round('work',first).repeated,false);assert.equal(round().repeated,true);assert.equal(round().repeated,true);
 assert.equal(round('work',first).repeated,false);
 for(const kind of ['poll','progress','approval','backoff']){assert.equal(round(kind).repeated,false);assert.equal(round().repeated,false)}
 assert.equal(round('work',id(),'changed').repeated,false);
 assert.equal(round('work',id(),'changed',{branch:id()}).repeated,false);
 assert.equal(tasks.issue({...base,budget:-1}),null);assert.equal(tasks.issue({...base,activity:'invalid'}),null);
});

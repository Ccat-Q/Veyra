'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {native}=require('./native.cjs');
const {nativeSnapshot}=require('./standalone.cjs');
const {createBridge}=require('./bridge.cjs');
const {createInterface}=require('node:readline');
const {Readable}=require('node:stream');
async function start(t,snapshot){
 const panel=native(snapshot);panel.server.listen(0,'127.0.0.1');await once(panel.server,'listening');t.after(()=>panel.close());
 return 'http://127.0.0.1:'+panel.server.address().port;
}
test('native dashboard only serves viewer assets and same-origin read-only events',async t=>{
 const url=await start(t,()=>({active:[],recent:[]}));
 for(const p of ['/','/viewer.js','/viewer.css','/log.js']){const r=await fetch(url+p);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');await r.text()}
 for(const p of ['/state','/cancel','/v1/responses','/native.cjs'])assert.equal((await fetch(url+p)).status,404);
 assert.equal((await fetch(url+'/events',{method:'POST'})).status,405);
 assert.equal((await fetch(url+'/events',{headers:{origin:'https://other.example'}})).status,403);
});
test('in-flight becomes history over SSE, without bearer, input, output or upstream IDs',{timeout:8000},async t=>{
 let release;const wait=new Promise(resolve=>{release=resolve});
 const app=createBridge({standalone:true,profile:{id:'test',models:['demo'],transport:'sse',baseUrl:'https://example.com/v1'},fetch:async()=>{
  await wait;return new Response('data: {"type":"response.output_text.delta","delta":"PRIVATE_OUTPUT"}\n\ndata: {"type":"response.completed","response":{"id":"PRIVATE_ID"}}\n\n',{headers:{'content-type':'text/event-stream'}});
 }});
 app.listen(0);await once(app.server,'listening');t.after(()=>{release();app.close()});
 const url=await start(t,()=>nativeSnapshot(app));
 const stream=await fetch(url+'/events',{signal:AbortSignal.timeout(6000)});
 assert.match(stream.headers.get('content-type'),/event-stream/);
 const events=createInterface({input:Readable.fromWeb(stream.body),crlfDelay:Infinity});
 const req=fetch(`http://127.0.0.1:${app.server.address().port}/v1/responses`,{method:'POST',headers:{authorization:'Bearer PRIVATE_AUTH'},body:JSON.stringify({model:'demo',stream:true,input:[{role:'user',content:'PRIVATE_INPUT'}]})});
 let id,done=false;
 for await(const line of events){
  if(!line.startsWith('data: '))continue;
  assert(!line.includes('PRIVATE'));const {active,recent}=JSON.parse(line.slice(6));
  if(active.length){id=active[0].id;assert.equal(active[0].totalMs,null);release()}
  if(recent.length){assert(id);assert.equal(active.length,0);assert.equal(recent[0].id,id);assert.equal(recent[0].stage,'completed');assert.equal(recent[0].transport,'sse');done=true;break}
 }
 assert(done);assert.match(await (await req).text(),/PRIVATE_OUTPUT/);
});

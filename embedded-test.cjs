'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Server}=require('node:net');
const {setImmediate:tick}=require('node:timers/promises');
const model='demo-model',baseURL='https://example.com/v1';
const first=[{role:'user',content:'hello'}];
const answer={type:'message',role:'assistant',id:'msg_demo',content:[{type:'output_text',text:'ok'}]};
const next=[...first,answer,{role:'user',content:'continue'}];
const request=(client,input=first)=>client.responses.stream({model,input});
const complete=id=>({type:'response.completed',response:{id,output:[answer]}});
const headers={'content-type':'text/event-stream'};
const line=ev=>Buffer.from(`data: ${JSON.stringify(ev)}\n\n`);

async function setup(t,{fetch,send}={}){
 const sockets=[],frames=[],calls=[],clients=[];
 const listen=t.mock.method(Server.prototype,'listen',()=>{throw Error('Unexpected listener')});
 const original=globalThis.WebSocket;
 t.after(async()=>{
  try{for(const client of clients)await client.close()}
  finally{globalThis.WebSocket=original}
  assert.equal(listen.mock.callCount(),0);
 });
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push({url:String(url),init});
  if(!fetch)throw Error('Unexpected HTTP replay');
  return fetch(init);
 });
 globalThis.WebSocket=class FixtureSocket{
  constructor(){
   sockets.push(this);this.readyState=0;
   setImmediate(()=>{if(this.readyState===0){this.readyState=1;this.onopen()}});
  }
  send(data){
   frames.push(JSON.parse(data));const n=frames.length;
   setImmediate(()=>{
    if(this.readyState!==1)return;
    if(send)return send(this);
    this.onmessage({data:JSON.stringify(complete('resp_'+n))});
   });
  }
  close(){this.readyState=3}
 };
 const {createEmbeddedVeyra}=await import('./sdk/embedded.mts');
 function create(transport='auto'){
  const client=createEmbeddedVeyra({apiKey:'synthetic',baseURL,models:[model],transport});
  clients.push(client);return client;
 }
 return {create,sockets,frames,calls};
}

function pendingSSE({signal}){
 return new Response(new ReadableStream({start(controller){
  controller.enqueue(line({type:'response.created',response:{id:'resp_open'}}));
  signal.addEventListener('abort',()=>controller.error(new Error('aborted')),{once:true});
 }}),{headers});
}

test('embedded cancel aborts upstream without opening a local port; the client remains usable',{timeout:5000},async t=>{
 let count=0;
 const {create,calls}=await setup(t,{fetch:init=>++count===1?pendingSSE(init):new Response(line(complete('resp_next')),{headers})});
 const client=create('sse'),stream=await request(client);
 assert.equal(stream.transport,'sse');assert.equal(calls[0].url,baseURL+'/responses');
 assert.equal((await stream.events.next()).value.type,'response.created');
 const ended=assert.rejects(stream.events.next());
 stream.cancel();await ended;await tick();
 assert.equal(calls[0].init.signal.aborted,true);
 assert.notEqual(client.recent()[0].stage,'completed');
 assert.deepEqual(await Array.fromAsync((await request(client)).events),[complete('resp_next')]);
 assert.equal(calls.length,2);
});

test('embedded close interrupts pending reads, is idempotent and rejects new requests',{timeout:5000},async t=>{
 const {create,calls}=await setup(t,{fetch:pendingSSE});
 const client=create('sse'),stream=await request(client);
 assert.equal((await stream.events.next()).value.type,'response.created');
 const ended=assert.rejects(stream.events.next());
 await client.close();await client.close();await ended;
 assert.equal(calls[0].init.signal.aborted,true);
 await assert.rejects(async()=>request(client));assert.equal(calls.length,1);
});

test('embedded WS loss after send never replays on HTTP or another socket',{timeout:5000},async t=>{
 const {create,frames,calls,sockets}=await setup(t,{send:ws=>{ws.readyState=3;ws.onclose({code:1006})}});
 const client=create();
 await assert.rejects(async()=>Array.fromAsync((await request(client)).events));
 await tick();assert.equal(frames.length,1);assert.equal(sockets.length,1);assert.equal(calls.length,0);
});

test('embedded clients with identical credentials keep separate WS pools and close independently',{timeout:5000},async t=>{
 const {create,frames,sockets,calls}=await setup(t);
 const a=create(),b=create();
 async function run(client,input,id){
  const stream=await request(client,input);assert.equal(stream.transport,'ws');
  assert.deepEqual(await Array.fromAsync(stream.events),[complete(id)]);
 }
 await run(a,first,'resp_1');await run(b,next,'resp_2');
 assert.equal(sockets.length,2);assert.equal(frames[1].previous_response_id,undefined);
 assert.deepEqual(frames[1].input,next);
 await b.close();assert.equal(sockets[1].readyState,3);assert.equal(sockets[0].readyState,1);
 await run(a,next,'resp_3');assert.equal(frames[2].previous_response_id,'resp_1');
 assert.deepEqual(frames[2].input,next.slice(-1));assert.equal(sockets.length,2);assert.equal(calls.length,0);
 await a.close();assert.equal(sockets[0].readyState,3);
});


test('embedded ticket is scoped, single use, and never sent upstream',async t=>{
 const {create,calls}=await setup(t,{fetch:()=>new Response(line(complete('resp_ticket')),{headers})});
 const a=create('sse'),b=create('sse');
 const turn={task:crypto.randomUUID(),branch:crypto.randomUUID(),turn:crypto.randomUUID(),logical:crypto.randomUUID(),parent:null};
 const ticket=a.registerTurn(turn);
 const run=client=>client.responses.stream({model,input:first},{ticket});
 await assert.rejects(run(b),/400/);
 await Array.fromAsync((await run(a)).events);
 const snapshot=a.recent();
 assert.equal(snapshot[0].stage,'completed');assert.ok(snapshot[0].task.group);
 snapshot[0].task.group='modified';assert.notEqual(a.recent()[0].task.group,'modified');
 await assert.rejects(run(a),/400/);assert.equal(calls.length,1);
 for(const value of [ticket,turn.task,turn.turn]){
  assert(!JSON.stringify(a.recent()).includes(value));
  assert(!JSON.stringify(calls[0].init.headers).includes(value));
  assert(!String(calls[0].init.body).includes(value));
 }
});

test('embedded close before dispatch cannot send and invalid destinations fail closed',async t=>{
 const {create,calls,sockets}=await setup(t);
 const {createEmbeddedVeyra}=await import('./sdk/embedded.mts');
 for(const url of ['http://example.com/v1','https://user@example.com/v1','https://example.com/v1?param=1']){
  assert.throws(()=>createEmbeddedVeyra({baseURL:url,apiKey:'synthetic',models:[model]}),TypeError);
 }
 const a=create();const pending=request(a);a.close();await assert.rejects(pending);await tick();
 assert.equal(calls.length+sockets.length,0);
});

test('embedded failed terminal is retained even when upstream leaves the stream open',async t=>{
 const failed={type:'response.failed'};
 const {create}=await setup(t,{fetch:()=>new Response(new ReadableStream({start(c){c.enqueue(line(failed))}}),{headers})});
 const client=create('sse');
 assert.deepEqual(await Array.fromAsync((await request(client)).events),[failed]);
 assert.equal(client.recent()[0].stage,'failed');
});

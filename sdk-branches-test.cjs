'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const handoff=require('./viewer/handoff.js');
const model='demo-model';
const request={model,input:[{role:'user',content:'private-input-marker'}]};
const apiKey='synthetic-credential-marker';
const headers={'content-type':'text/event-stream'};
const line=event=>Buffer.from(`data: ${JSON.stringify(event)}\n\n`);
const completed=(input,output)=>line({type:'response.completed',response:{id:'resp_private_output',
 output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'private-answer-marker'}]}],
 usage:{input_tokens:input,output_tokens:output}}});

async function setup(t,respond){
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push(init);
  return new Response(respond(calls.length),{headers});
 });
 const original=globalThis.WebSocket;
 globalThis.WebSocket=class {constructor(){throw Error('Unexpected WebSocket')}};
 t.after(()=>{globalThis.WebSocket=original});
 const {createEmbeddedVeyra}=await import('./sdk/embedded.mts');
 const agent=createEmbeddedVeyra({apiKey,baseURL:'https://fixture.invalid/v1',models:[model],transport:'sse'});
 t.after(()=>agent.close());
 return {calls,task:agent.tasks.create({budget:1000})};
}
async function consume(stream,type='response.completed'){
 const run=await stream,events=await Array.fromAsync(run.events);
 assert.equal(events.at(-1).type,type);
 return run.id;
}

test('a pending branch rejects concurrent sends while a sibling can finish independently',{timeout:5000},async t=>{
 let finish;
 const {task,calls}=await setup(t,n=>n===1?new ReadableStream({start(controller){
  controller.enqueue(line({type:'response.created',response:{id:'resp_pending'}}));
  finish=()=>{controller.enqueue(completed(750,50));controller.close()};
 }}):completed(12,3));
 const left=task.branch(),right=task.branch();
 assert.equal(left.health(),null);assert.equal(right.health(),null);
 const run=await left.responses.stream(request,{activity:'work'});
 assert.equal((await run.events.next()).value.type,'response.created');
 await assert.rejects(async()=>left.responses.stream(request));
 assert.equal(calls.length,1);
 const otherId=await consume(right.responses.stream(request));
 assert.equal(calls.length,2);
 assert.deepEqual(right.recent().map(row=>row.id),[otherId]);
 assert.deepEqual(right.health(),{input:12,output:3,attempts:1,coverage:1,alerts:[]});
 finish();await consume(run);
 assert.deepEqual(left.recent().map(row=>row.id),[run.id]);
 assert.notEqual(left.recent()[0].task.group,right.recent()[0].task.group);
 assert.deepEqual(left.health(),{input:750,output:50,attempts:1,coverage:1,alerts:[{kind:'budget',before:1000,after:800}]});
 assert.equal(right.health().attempts,1);assert.deepEqual(right.health().alerts,[]);
});

test('explicit retry of response.failed reuses the turn; the next turn points to that alias',{timeout:5000},async t=>{
 const {task,calls}=await setup(t,n=>n===1?line({type:'response.failed',response:{id:'resp_rejected'}}):completed(100,25));
 const branch=task.branch();
 const failed=await consume(branch.responses.stream(request),'response.failed');
 assert.equal(calls.length,1);
 await assert.rejects(async()=>branch.responses.retry(request));
 await assert.rejects(async()=>branch.responses.retry(request,{confirm:false}));
 assert.equal(calls.length,1);
 await assert.rejects(branch.responses.retry({model,input:'changed'},{confirm:true}));
 assert.equal(calls.length,1);
 const retry=await consume(branch.responses.retry(request,{confirm:true}));
 assert.equal(calls.length,2);
 assert.deepEqual(JSON.parse(calls[0].body),JSON.parse(calls[1].body));
 const next=await consume(branch.responses.stream({model,input:[{role:'user',content:'continue'}]}));
 const rows=branch.recent();
 assert.deepEqual(rows.map(r=>r.id),[next,retry,failed]);
 assert.deepEqual(rows.map(r=>r.stage),['completed','completed','failed']);
 const [child,second,first]=rows.map(r=>r.task);
 assert.ok(first.group&&first.turn);
 assert.equal(first.group,second.group);assert.equal(child.group,first.group);
 assert.equal(first.turn,second.turn);assert.notEqual(child.turn,second.turn);
 assert.deepEqual([first.attempt,second.attempt,child.attempt],[1,2,1]);
 assert.equal(first.parent,null);assert.equal(second.parent,null);assert.equal(child.parent,second.turn);
 assert.deepEqual(branch.health(),{input:200,output:50,attempts:3,coverage:2,alerts:[]});
});

test('checkpoint round-trips through the viewer and excludes private payloads and credentials',{timeout:5000},async t=>{
 const {task,calls}=await setup(t,()=>completed(500,310));
 const branch=task.branch();
 await consume(branch.responses.stream(request));
 const notes={goal:'Review transport',next:'Check timings'};
 const packet=branch.checkpoint(notes);
 assert.equal(packet.schema_version,'veyra.handoff.v1');assert.equal(packet.requires_review,true);
 assert.deepEqual(handoff.parse(JSON.stringify(packet)),packet);
 const row=branch.recent()[0];
 assert.equal(packet.branch,row.task.group);assert.equal(packet.last_completed.turn,row.task.turn);
 assert.equal(packet.window.input,500);assert.equal(packet.window.output,310);
 assert.equal(packet.notes.goal,notes.goal);assert.equal(packet.notes.next,notes.next);
 const exported=JSON.stringify([packet,branch.health(),branch.recent()]);
 for(const value of [apiKey,'private-input-marker','private-answer-marker','resp_private_output'])assert(!exported.includes(value));
 assert.equal(new Headers(calls[0].headers).has('x-veyra-ticket'),false);
 assert.throws(()=>branch.checkpoint({...notes,next:'Authorization: Bearer synthetic-value'}));
 assert.equal(calls.length,1);
});


test('expired registry entry cannot silently change the branch alias',async t=>{
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const {task,calls}=await setup(t,()=>completed(40,10));
 const branch=task.branch();
 await consume(branch.responses.stream(request));
 const before=branch.recent();
 now+=3600001;
 await assert.rejects(branch.responses.stream(request),/400/);
 assert.equal(calls.length,1);
 assert.deepEqual(branch.recent(),before);
 await consume(task.branch().responses.stream(request));
 assert.equal(calls.length,2);
});

test('aborted, cancelled and invalid inputs cannot silently retry or affect sibling branches',async t=>{
 const {task,calls}=await setup(t,n=>n===1?new ReadableStream({start(c){c.enqueue(line({type:'response.created'}))}}):completed(20,10));
 const branch=task.branch();
 await assert.rejects(branch.responses.stream(request,{signal:AbortSignal.abort()}));
 await assert.rejects(branch.responses.stream({...request,input:null}));
 assert.equal(calls.length,0);
 const run=await branch.responses.stream(request);
 await run.events.next();
 assert.throws(()=>branch.checkpoint({goal:'test',next:'wait'}));
 run.cancel();
 await new Promise(resolve=>setImmediate(resolve));
 await assert.rejects(branch.responses.retry(request,{confirm:true}));
 assert.equal(calls.length,1);
 await consume(branch.responses.stream(request));
 assert.equal(branch.recent()[0].task.parent,null);
 const h=branch.health();h.input=-1;
 const rows=branch.recent();rows[0].task.group='changed';
 assert.equal(branch.health().input,20);
 assert.notEqual(branch.recent()[0].task.group,'changed');
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {setImmediate:tick}=require('node:timers/promises');
const {buildEmbedded}=require('./sdk/internal/embedded.mts');
const request={model:'fixture',input:'hello'};
const headers={'content-type':'text/event-stream; charset=UTF-8'};
const terminal='data: {"type":"response.completed"}';
const ok=()=>new Response(terminal+'\n\n',{headers});
function setup(t,first){
 let calls=0;
 const agent=buildEmbedded({models:['fixture'],apiKey:'local-only',baseURL:'https://fixture.invalid/v1',transport:'sse'},
  {fetch:async()=>++calls===1?first():ok()});
 t.after(()=>agent.close());
 const branch=agent.tasks.create().branch();
 return {agent,branch,count:()=>calls};
}
for(const [status,mime] of [[429,'application/json'],[200,'application/json'],[200,'text/event-stream-invalid']]){
 test(`embedded ${status} ${mime}: failed synchronously and explicitly retryable`,async t=>{
  const {agent,branch,count}=setup(t,()=>new Response('sensitive',{status,headers:{'content-type':mime}}));
  await assert.rejects(branch.responses.stream(request),status===429?/HTTP 429/:/Invalid Veyra stream/);
  assert.deepEqual(branch.recent(),agent.recent());
  const [row]=branch.recent();assert.equal(row.stage,'failed');assert.equal(row.status,status);
  assert.equal(count(),1);assert(!JSON.stringify(row).includes('sensitive'));
  const retry=await branch.responses.retry(request,{confirm:true});await Array.fromAsync(retry.events);
  const [next]=branch.recent();assert.equal(next.stage,'completed');assert.equal(next.task.attempt,2);
  assert.equal(next.task.turn,row.task.turn);assert.equal(count(),2);assert.deepEqual(branch.recent(),agent.recent());
 });
}
for(const delimiter of ['\r','\r\n','\n']){
 test(`delayed consumption: multiline SSE ${JSON.stringify(delimiter)} and split UTF-8`,async t=>{
  const raw=['\ufeffdata: {"type":"response.completed",','data: "response":{"id":"中文","usage":{"input_tokens":42,"output_tokens":8}}}','',''].join(delimiter);
  const {agent,branch}=setup(t,()=>new Response(new ReadableStream({start(c){
   for(const byte of Buffer.from(raw))c.enqueue(Uint8Array.of(byte));c.close();
  }}),{headers}));
  const run=await branch.responses.stream(request);await tick();await tick();
  assert.equal(branch.recent()[0].stage,'completed');assert.equal(branch.health().input,42);
  assert.equal((await Array.fromAsync(run.events))[0].type,'response.completed');
  assert.deepEqual(branch.recent(),agent.recent());assert.equal(branch.health().attempts,1);
 });
}
for(const suffix of ['', '\n','\r\n']){
 test(`terminal without empty dispatch line at EOF ${JSON.stringify(suffix)} stays failed`,async t=>{
  const {agent,branch}=setup(t,()=>new Response(terminal+suffix,{headers}));
  const run=await branch.responses.stream(request);await assert.rejects(Array.fromAsync(run.events));
  assert.deepEqual(branch.recent(),agent.recent());assert.equal(branch.recent()[0].stage,'failed');
  assert.equal(branch.recent()[0].reason,'incomplete_stream');
 });
}

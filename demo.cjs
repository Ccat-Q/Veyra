'use strict';
// Real loopback client and bridge. Both outbound transports are in-memory fixtures.
const {once}=require('node:events');
const assert=require('node:assert/strict');
const {createBridge}=require('./bridge.cjs');
const {telemetry}=require('./standalone.cjs');

async function demo({sdk=false,embedded=false,checkpoint=false}={}){
 const rows=[],frames=[],httpBodies=[];
 const {randomUUID}=require('node:crypto');
 const tasks=require('./tasks.cjs').registry(),task=randomUUID(),branch=randomUUID();let parent=null;
 const answer={type:'message',role:'assistant',id:'msg_demo',content:[{type:'output_text',text:'demo reply'}]};
 const first=[{role:'user',content:'Synthetic question. '.repeat(80)}];
 const follow=[...first,answer,{role:'user',content:'Continue.'}];
 const events=id=>[
  {type:'response.created',response:{id}},
  {type:'response.output_text.delta',delta:'demo reply'},
  {type:'response.completed',response:{id,output:[answer],usage:{input_tokens:id==='resp_1'?400:432,output_tokens:8,input_tokens_details:{cached_tokens:id==='resp_1'?0:320}}}}
 ];
 class FixtureSocket{
  constructor(){this.readyState=0;setImmediate(()=>{this.readyState=1;this.onopen()})}
  send(payload){
   const frame=JSON.parse(payload);frames.push(frame);
   setImmediate(()=>{
    if(frames.length===3){this.onmessage({data:JSON.stringify({type:'error',error:{code:'previous_response_not_found'}})});return}
    for(const e of events('resp_'+frames.length))this.onmessage({data:JSON.stringify(e)});
   });
  }
  close(){this.readyState=3}
 }
 const fixtures={
  WebSocket:FixtureSocket,fetch:async(_,init)=>{
   httpBodies.push(JSON.parse(init.body));
   return new Response(events('resp_3').map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
  },onFinish:r=>rows.push(telemetry(r))};
 const profile={id:'demo',baseUrl:'https://fixture.invalid/v1',models:['demo-model'],transport:'auto'};
 const bridge=embedded?null:createBridge({...fixtures,tasks,standalone:true,profile});
 const direct=embedded?(await import('./sdk/internal/embedded.mts')).buildEmbedded({
  baseURL:profile.baseUrl,models:profile.models,apiKey:'local-fixture'
 },fixtures):null;
 bridge?.listen(0);
 try{
  if(bridge)await once(bridge.server,'listening');
  const url=bridge&&`http://127.0.0.1:${bridge.server.address().port}/v1/responses`;
  const client=direct||(sdk?(await import('./sdk/index.mts')).createVeyra({baseURL:url.slice(0,-'/responses'.length),apiKey:'local-fixture'}):null);
  const managed=direct?.tasks.create({budget:1000}).branch();
  const last=[...follow,answer,{role:'user',content:'Finish.'}];
  for(const input of [first,follow,last]){
   const turn=randomUUID();
   const ticket=direct?undefined:tasks.issue({task,branch,turn,parent,logical:randomUUID(),budget:1000});parent=turn;
   if(client){
    const stream=await (managed??client).responses.stream({model:'demo-model',input},{ticket,signal:AbortSignal.timeout(5000)});
    const received=await Array.fromAsync(stream.events);
    assert.deepEqual(received,events('resp_'+(rows.length)));
    assert.equal(stream.id,rows.at(-1).id);assert.equal(stream.transport,rows.at(-1).transport);
    continue;
   }
   const response=await fetch(url,{method:'POST',headers:{'x-veyra-ticket':ticket,authorization:'Bearer local-fixture','content-type':'application/json'},body:JSON.stringify({model:'demo-model',stream:true,input}),signal:AbortSignal.timeout(5000)});
   assert.equal(response.status,200);assert.match(await response.text(),/response.completed/);
   const row=rows.at(-1);assert.equal(response.headers.get('x-veyra-bridge-id'),row.id);
   assert.equal(response.headers.get('x-veyra-bridge-transport'),row.transport);
  }
  assert.deepEqual(rows.map(r=>[r.transport,r.mode,r.fallback]),[['ws','full',null],['ws','delta',null],['sse','full','missing']]);
  assert.equal(frames[1].previous_response_id,'resp_1');assert.deepEqual(frames[1].input,[follow.at(-1)]);
  assert.equal(frames[2].previous_response_id,'resp_2');assert.equal(httpBodies.length,1);assert.deepEqual(httpBodies[0].input,last);
  if(direct)assert.deepEqual(direct.recent().reverse(),rows);
  if(managed){
   const packet=managed.checkpoint({goal:'Review transport',next:'Check the fallback before continuing.'});
   assert.equal(packet.window.turns,3);
   assert.equal(managed.health().attempts,3);
   assert.deepEqual(managed.recent().flatMap(r=>r.health.alerts),[{kind:'budget',before:1000,after:848}]);
   if(checkpoint)return packet;
  }
  return rows;
 }finally{bridge?.close();direct?.close()}
}
module.exports={demo};
if(require.main===module)demo({sdk:process.argv.includes('--sdk'),embedded:process.argv.includes('--embedded')||process.argv.includes('--checkpoint'),checkpoint:process.argv.includes('--checkpoint')}).then(rows=>{
 console.error('Veyra demo | simulated upstream, no credentials, no billable requests');
 if(process.argv.includes('--checkpoint'))console.log(JSON.stringify(rows,null,2));
 else if(process.argv.includes('--jsonl'))for(const row of rows)console.log(JSON.stringify(row));
 else{
  console.table(rows.map(({transport,mode,fallback,bytesIn,bytesOut,firstEventMs,textMs,totalMs})=>({transport,mode,fallback:fallback||'-',bytesIn,bytesOut,firstEventMs,textMs,totalMs})));
  console.log('1. Full history.  2. Verified suffix only.  3. Missing upstream state: full SSE fallback.');
  console.log('Bytes describe the last send, not token savings. Timings are local, not a benchmark.');
 }
}).catch(e=>{console.error(e.message);process.exitCode=1});

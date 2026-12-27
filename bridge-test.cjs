'use strict';
// node --test bridge-test.cjs : only synthetic requests,
// ephemeral localhost ports and a private temporary Unix socket. No upstream access.
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('crypto');
const http=require('http'),fs=require('fs'),{once}=require('events'),os=require('os'),path=require('path');
const {createBridge}=require('./bridge.cjs');
const model='gpt-6.1-sol';
const request={model,stream:true,input:[{role:'user',content:'PRIVATE_PROMPT'}]};
const events=[{type:'response.created',response:{id:'resp_fixture'}},{type:'response.reasoning_summary_text.delta',delta:'PRIVATE_REASON'},{type:'response.output_text.delta',delta:'PRIVATE_TEXT'},{type:'response.output_item.added',output_index:1,item:{id:'fc_test',type:'function_call',arguments:'{}'}},{type:'response.completed',response:{id:'resp_fixture',output:[]}}];
async function harness(t,managed=true,profile){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-test-'));const ctl=path.join(dir,'control.sock'),keyFile=path.join(dir,'secret'),modes=path.join(dir,'modes');
 const key=crypto.randomBytes(32).toString('hex');fs.writeFileSync(keyFile,key+'\n',{mode:0o600});
 let now=Date.now(),ws=[],calls=[],notifyWS,notifyHTTP;
 class MockSocket {
  constructor(url){this.url=url;this.readyState=0;this.closed=false;ws.push(this);setImmediate(()=>{if(!this.closed){this.readyState=1;this.onopen()}})}
  send(data){this.payload=JSON.parse(data);notifyWS?.(this)}
  emit(x){this.onmessage?.({data:JSON.stringify(x)})}
  close(){this.closed=true;this.readyState=3}
 }
 async function fakeFetch(url,opts){
  const current={url,opts,payload:JSON.parse(opts.body)};calls.push(current);notifyHTTP?.(current);
  if(current.payload.hold)return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('cancelled'))));
  if(current.payload.bad)return new Response('private upstream error',{status:503});
  const bytes=Buffer.from(': keepalive\n\n'+events.map(x=>'data: '+JSON.stringify(x)+'\r\n\r\n').join(''));
  return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=7)c.enqueue(bytes.subarray(i,i+7));c.close()}}),{headers:{'content-type':'text/event-stream','x-veyra-bridge-id':'spoof'}})
 }
 const app=createBridge({profile,ctl:managed?ctl:undefined,modes,keyFile,now:()=>now,WebSocket:MockSocket,fetch:fakeFetch});
 app.listen(0);await once(app.server,'listening');
 t.after(()=>{app.server.closeAllConnections();app.close();for(const f of [modes,keyFile])if(fs.existsSync(f)&&path.dirname(f)===dir)fs.unlinkSync(f);if(!fs.readdirSync(dir).length)fs.rmdirSync(dir)});
 function issue(route,when=now,forModel=model){const nonce=crypto.randomBytes(16).toString('hex');const mac=crypto.createHmac('sha256',key).update(`${when}-${nonce}-${route}-${forModel}`).digest('hex');return `veyra-${when}-${nonce}-${mac}-${route}`}
 function req(url,body,control=false){return new Promise((resolve,reject)=>{
  const q=http.request({...(control?{socketPath:ctl}:{host:'127.0.0.1',port:app.server.address().port}),method:body?'POST':'GET',path:url,agent:false,headers:{'Content-Type':'application/json',Authorization:'Bearer PRIVATE_TOKEN'},timeout:3000},r=>{let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve({code:r.statusCode,id:r.headers['x-veyra-bridge-id'],transport:r.headers['x-veyra-bridge-transport'],data:control?JSON.parse(text):text}));r.on('aborted',()=>resolve({code:'aborted'}))});q.on('timeout',()=>q.destroy(Error('timeout')));q.on('error',reject);q.end(body?JSON.stringify(body):undefined)
 })}
 return {ws,calls,ctl,modes,key,issue,req,now:()=>now,advance:n=>now+=n,run:(x={})=>req('/v1/responses',{...request,...x}),state:async()=> (await req('/state',null,true)).data,post:(p,args)=>req(p,args,true),waitWS:()=>new Promise(r=>notifyWS=r),waitHTTP:()=>new Promise(r=>notifyHTTP=r)};
}
test('private control, WS stages and terminal metadata; no raw content',async t=>{
 const h=await harness(t);assert.equal(fs.statSync(h.ctl).mode&0o777,0o660);assert.equal((await h.req('/state')).code,404);
 const wait=h.waitWS(),pending=h.run(),socket=await wait;const row=(await h.state()).active[0];assert.equal(row.stage,'sent');assert.equal(row.transport,'ws');assert.ok(row.bytesIn&&row.bytesOut);
 for(const [i,stage] of ['sent','reasoning','text','tool'].entries()){h.advance(50);socket.emit(events[i]);assert.equal((await h.state()).active[0].stage,stage)}
 socket.emit(events[4]);const result=await pending,state=await h.state();assert.equal(state.active.length,0);assert.equal(state.recent.length,1);assert.equal(result.id,row.id);assert.equal(result.transport,'ws');assert.equal(row.instance,state.instance);
 const x=state.recent[0];assert.equal(x.stage,'completed');assert.equal(x.status,200);assert.equal(x.responseId,'resp_fixture');assert.deepEqual([x.firstEventMs,x.reasoningMs,x.textMs,x.toolMs],[50,100,150,200]);assert.equal(x.end,x.start+200);assert.ok(!JSON.stringify(state).includes('PRIVATE'));
});
test('drain leaves active WS open; stale, young and duplicate cancels rejected',async t=>{
 const h=await harness(t),wait=h.waitWS(),pending=h.run(),s=await wait,{active:[{instance,id}]}=await h.state();
 assert.equal((await h.post('/drain',{draining:'false'})).code,400);assert.equal((await h.post('/drain',{draining:true})).code,200);assert.equal((await h.run()).code,503);assert.equal(s.closed,false);
 assert.equal((await h.post('/cancel',{instance:'old',id})).code,409);h.advance(59999);assert.equal((await h.post('/cancel',{instance,id})).code,409);h.advance(1);assert.equal((await h.post('/cancel',{instance,id})).code,200);
 assert.equal((await pending).code,499);assert.equal(s.closed,true);assert.equal((await h.post('/cancel',{instance,id})).code,404);assert.equal((await h.state()).recent[0].stage,'cancelled');assert.equal((await h.post('/drain',{draining:false})).data.draining,false)
});
test('per-model SSE, split frames, upstream error, abort, reload modes',async t=>{
 const h=await harness(t);fs.writeFileSync(h.modes,JSON.stringify({[model]:'sse'}));const result=await h.run();assert.equal(result.code,200);assert.notEqual(result.id,'spoof');assert.equal(result.transport,'sse');assert.ok(result.data.includes('PRIVATE_TEXT'));
 const s=await h.state(),r=s.recent[0];assert.equal(r.transport,'sse');assert.equal(r.responseId,'resp_fixture');for(const k of ['toolMs','textMs','reasoningMs'])assert.notEqual(r[k],null);
 assert.equal((await h.run({bad:true})).code,503);assert.equal((await h.state()).recent[0].stage,'failed');
 const wait=h.waitHTTP(),q=h.run({hold:true}),c=await wait;let {active:[{id,instance}]}=await h.state();h.advance(61000);await h.post('/cancel',{id,instance});assert.equal((await q).code,499);assert.equal(c.opts.signal.aborted,true);
 fs.writeFileSync(h.modes,'{}');const w=h.waitWS(),p=h.run();(await w).emit(events[4]);assert.equal((await p).code,200)
});
test('signed test transport stripped; reject replay, stale, wrong model and bad MAC',async t=>{
 const h=await harness(t);const marker=h.issue('sse');assert.equal((await h.run({prompt_cache_key:marker})).code,200);assert.ok(!('prompt_cache_key' in h.calls[0].payload));
 for(const k of [marker,h.issue('ws',h.now()-60001),h.issue('ws',h.now()+60001),h.issue('sse',h.now(),'other'),h.issue('ws').replace(/-ws$/,'-sse')])assert.equal((await h.run({prompt_cache_key:k})).code,403);
 assert.equal(h.calls.length,1);assert.equal(h.ws.length,0);assert.equal((await h.state()).recent.find(r=>r.test).probeNonce,marker.split('-')[2]);const w=h.waitWS(),p=h.run({model:'other',prompt_cache_key:h.issue('ws',h.now(),'other')}),s=await w;assert.ok(!s.payload.prompt_cache_key);s.emit(events[4]);assert.equal((await p).code,200);const state=await h.state();assert.equal(state.recent[0].test,true);assert.equal(state.recent[0].model,'other');assert.ok(!JSON.stringify(state).includes(marker));assert.ok(!JSON.stringify(state).includes(h.key));
});
test('unmanaged ignores local modes, stale socket errors do not double-complete',async t=>{
 const h=await harness(t,false);assert.equal(fs.existsSync(h.ctl),false);fs.writeFileSync(h.modes,JSON.stringify({[model]:'sse'}));const w=h.waitWS(),p=h.run({prompt_cache_key:'normal'}),s=await w;assert.equal(s.payload.prompt_cache_key,'normal');s.emit(events[4]);assert.equal((await p).code,200);assert.equal(h.calls.length,0)
});
test('failed signed WS does not silently fall back to SSE',async t=>{
 const h=await harness(t);const w=h.waitWS(),p=h.run({prompt_cache_key:h.issue('ws')}),s=await w;
 s.onerror();s.onclose();assert.equal((await p).code,502);const state=await h.state();assert.equal(state.recent.length,1);assert.equal(state.recent[0].transport,'ws');assert.equal(state.recent[0].stage,'failed');assert.equal(h.calls.length,0);
});
test('delta telemetry and active connection reuse',async t=>{
 const h=await harness(t),w=h.waitWS(),p=h.run(),s=await w;
 const output={type:'message',id:'msg_01',role:'assistant',content:[{type:'output_text',text:'ok'}]};
 s.emit({type:'response.completed',response:{id:'resp_01',output:[output]}});await p;
 const follow=h.waitWS(),reply=h.run({input:[...request.input,output,{role:'user',content:'next'}]});
 const second=await follow;assert.equal(second,s);assert.equal(s.payload.previous_response_id,'resp_01');assert.equal(s.payload.input.length,1);
 s.emit(events[4]);await reply;assert.equal((await h.state()).recent[0].mode,'delta');
});
test('profile pins SSE endpoint and rejects unlisted models before sending',async t=>{
 const h=await harness(t,true,{id:'alpha',baseUrl:'https://api.example.com/openai/v1',models:[model],transport:'sse'});
 assert.equal((await h.run()).code,200);assert.equal(h.calls[0].url,'https://api.example.com/openai/v1/responses');
 assert.equal((await h.run({model:'other'})).code,403);assert.equal((await h.run({model:''})).code,403);assert.equal(h.calls.length,1);assert.equal(h.ws.length,0);
});
test('profile pins WebSocket endpoint for configured model',async t=>{
 const h=await harness(t,true,{id:'beta',baseUrl:'https://api.example.com/v2',models:['other'],transport:'ws'});
 const w=h.waitWS(),p=h.run({model:'other'}),socket=await w;
 assert.equal(socket.url,'wss://api.example.com/v2/responses');socket.emit(events.at(-1));assert.equal((await p).code,200);
});
test('a busy parent cannot be borrowed and a closed parent is diagnosed',async t=>{
 const h=await harness(t),other=await harness(t);
 const output={type:'message',id:'msg_busy',role:'assistant',content:[]};
 const next={input:[...request.input,output,{role:'user',content:'next'}]};
 const w=h.waitWS(),first=h.run(),s=await w;
 s.emit({type:'response.completed',response:{id:'resp_busy',output:[output]}});await first;
 const ow=other.waitWS(),parallel=other.run(next),isolated=await ow;
 assert.notEqual(isolated,s);assert.equal(isolated.payload.previous_response_id,undefined);
 isolated.emit(events[4]);await parallel;
 const dw=h.waitWS(),delta=h.run(next);assert.equal(await dw,s);
 const fw=h.waitWS(),fork=h.run(next),second=await fw;
 assert.notEqual(second,s);second.emit(events[4]);await fork;
 assert.equal((await h.state()).recent[0].fullReason,'chain_busy');
 const out={...output,id:'msg_close'};
 s.emit({type:'response.completed',response:{id:'resp_next',output:[out]}});await delta;s.onclose();
 const rw=h.waitWS(),retry=h.run({input:[...next.input,out,{role:'user',content:'after close'}]}),fresh=await rw;
 fresh.emit(events[4]);await retry;
 assert.equal((await h.state()).recent[0].fullReason,'chain_closed');
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {once}=require('node:events');
const {load,telemetry}=require('./standalone.cjs');
const {createBridge}=require('./bridge.cjs');
const config={baseUrl:'https://api.example.com/custom/v2',models:['alpha','beta'],transport:'auto',port:19082};
function setup(t,overrides={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-local-'));
 const file=path.join(dir,'config.json');
 t.after(()=>{for(const name of ['modes.json','config.json']){const f=path.resolve(dir,name);assert.equal(path.dirname(f),dir);if(fs.existsSync(f))fs.unlinkSync(f)}fs.rmdirSync(dir)});
 fs.writeFileSync(file,JSON.stringify({...config,...overrides}));return file;
}
test('requires explicit HTTPS upstream, model allowlist, port and valid modes',t=>{
 for(const invalid of [{baseUrl:'http://api.example.com'},{baseUrl:'https://u:p@example.com/v1'},{baseUrl:'https://api.example.com/v1?key=123'},{port:0},{models:[]},{transport:'chat'},{modesFile:'missing.json'},{apiKey:'ignored'}]){
  const file=setup(t,invalid);assert.throws(()=>load(file,{}));
 }
 const file=setup(t);assert.equal(load(file,{}).host,'127.0.0.1');assert.equal(load(file,{VEYRA_LISTEN:'0.0.0.0'}).host,'0.0.0.0');
});
test('independent Responses bridge: full, delta, isolation, fallback, no replay and stage timing',{timeout:8000},async t=>{
 const file=setup(t,{modesFile:'modes.json'});
 fs.writeFileSync(path.join(path.dirname(file),'modes.json'),JSON.stringify({beta:'sse'}));
 const rows=[],sent=[],calls=[];let behavior='ok';
 const input=[{role:'user',content:'PRIVATE_INPUT'}],output={type:'message',id:'msg_1',role:'assistant',content:[{type:'output_text',text:'PRIVATE_OUTPUT'}]};
 const complete={type:'response.completed',response:{id:'resp_1',output:[output]}};
 class MockSocket{
  constructor(url){this.readyState=0;this.url=url;setImmediate(()=>{if(behavior==='handshake')return this.onerror();this.readyState=1;this.onopen()})}
  send(body){sent.push([this.url,JSON.parse(body)]);setImmediate(()=>{
   if(behavior==='disconnect')return this.onclose();
   for(const ev of [{type:'response.reasoning.delta'},{type:'response.output_text.delta',delta:'PRIVATE_OUTPUT'},complete])this.onmessage({data:JSON.stringify(ev)});
  })}
  close(){this.readyState=3}
 }
 const app=createBridge({...load(file,{}),standalone:true,WebSocket:MockSocket,onFinish:r=>rows.push(telemetry(r)),fetch:async(url,opts)=>{
  calls.push(url);return new Response('data: '+JSON.stringify(complete)+'\n\n',{headers:{'content-type':'text/event-stream'}});
 }});
 app.listen(0);await once(app.server,'listening');t.after(()=>app.close());
 const run=async(items=input,token='PRIVATE_A',model='alpha')=>{
  const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/v1/responses',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({model,stream:true,input:items})});await r.text();return r.status;
 };
 assert.equal(await run(),200);assert.equal(rows[0].mode,'full');assert.equal(sent[0][0],'wss://api.example.com/custom/v2/responses');
 for(const key of ['firstEventMs','reasoningMs','textMs','totalMs'])assert.equal(typeof rows[0][key],'number');
 const follow=[...input,output,{role:'user',content:'again'}];
 await run(follow,'PRIVATE_B');assert.equal(rows[1].mode,'full');assert.equal(rows[1].parentId,null);assert.equal(rows[1].usage,null);assert(!sent[1][1].previous_response_id);
 await run(follow);assert.equal(rows[2].mode,'delta');assert.equal(rows[2].parentId,rows[0].id);assert.equal(sent[2][1].previous_response_id,'resp_1');assert.equal(sent[2][1].input.length,1);
 behavior='disconnect';assert.equal(await run(input,'PRIVATE_C'),502);assert.equal(calls.length,0);assert.equal(rows[3].fallback,null);
 behavior='handshake';assert.equal(await run(input,'PRIVATE_D'),200);assert.equal(rows[4].transport,'sse');assert.equal(rows[4].fallback,'error');
 assert.equal(await run(input,'PRIVATE_A','beta'),200);assert.equal(rows[5].reason,'sse');assert.equal(rows[5].fallback,null);
 assert.equal(await run(input,'PRIVATE_A','PRIVATE_MODEL'),403);assert.equal(rows.length,7);
 assert.deepEqual(calls,Array(2).fill('https://api.example.com/custom/v2/responses'));
 assert(!JSON.stringify(rows).includes('PRIVATE_'));assert(rows.every(r=>r.schema==='veyra.request.v1'));
});
test('CLI: real config file, health, missing authorization and graceful exit',{timeout:6000},async t=>{
 const server=require('node:net').createServer().listen(0,'127.0.0.1');await once(server,'listening');
 const {port}=server.address();server.close();await once(server,'close');
 const child=require('node:child_process').spawn(process.execPath,[path.join(__dirname,'standalone.cjs'),setup(t,{port})],{env:{}});
 t.after(()=>{if(child.exitCode===null)child.kill('SIGTERM')});
 const [start]=await once(child.stderr,'data');assert.match(String(start),/Veyra ready/);
 const url='http://127.0.0.1:'+port;
 assert.equal(await (await fetch(url+'/ready')).text(),'ok');
 assert.equal((await fetch(url+'/v1/responses',{method:'POST'})).status,401);
 child.kill('SIGTERM');assert.equal((await once(child,'exit'))[0],0);
});

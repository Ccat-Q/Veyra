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
test('flat shared asset routes: native PWA, authenticated Magpie shell, offline CSP',async t=>{
 const fs=require('node:fs'),path=require('node:path');
 const original=fs.readFileSync(path.join(__dirname,'viewer','index.html'),'utf8');
 assert.match(original,/connect-src 'none'/);assert.match(original,/\.\.\/console\/shell\.js/);
 const local=await start(t,()=>({active:[],recent:[]}));
 const request=global.fetch;
 const oldAccess=process.env.VEYRA_ACCESS, oldOrigin=process.env.VEYRA_ORIGIN;
 process.env.VEYRA_ACCESS='observe';process.env.VEYRA_ORIGIN='https://example.org';
 global.fetch=async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:9080/api/state');
  assert.equal(options.headers.cookie,['magpie_web_3430','fixture'].join('='));
  return {status:200};
 };
 t.after(()=>{global.fetch=request;for(const [k,v] of [['VEYRA_ACCESS',oldAccess],['VEYRA_ORIGIN',oldOrigin]]){if(v==null)delete process.env[k];else process.env[k]=v}});
 const panel=require('./server.cjs');panel.listen(0,'127.0.0.1');await once(panel,'listening');t.after(()=>panel.close());
 const base=`http://127.0.0.1:${panel.address().port}/veyra/`,login={headers:{cookie:['magpie_web_3430','fixture'].join('=')}};
 for(const [entry,options,scope] of [[local+'/',{},'/'],[base,login,'/veyra/']]){
  const response=await request(entry,options),html=await response.text();
  assert.equal(response.status,200);assert.doesNotMatch(html,/\.\.\/console\//);
  for(const asset of ['style.css','shell.js','manifest.webmanifest','icon-180.png','icon-192.png'])assert(html.includes('./'+asset));
  if(scope==='/')for(const directive of ['manifest-src','img-src','connect-src']){
   assert(response.headers.get('content-security-policy').includes(directive+" 'self'"));
   assert(html.includes(directive+" 'self'"));
  }
  const offline=await request(entry+'offline',options);
  assert.equal(offline.status,200);
  assert.match(offline.headers.get('content-security-policy'),/connect-src 'none'/);
  assert.equal(offline.headers.get('content-disposition'),null);
  const page=await offline.text();
  assert(page.includes(`data-offline="${scope==='/'?'native':'magpie'}"`));
  assert.doesNotMatch(page,/<script[^>]+src=|<link rel="stylesheet"|<html data-native|unsafe-inline/);
  const file=await request(entry+'veyra-offline.html',options);
  assert.equal(file.status,200);
  assert.match(file.headers.get('content-disposition'),/^attachment; filename="veyra-offline.html"$/);
  assert.equal(await file.text(),require('./offline.cjs').offline().html);
  const manifest=await request(entry+'manifest.webmanifest');
  assert.match(manifest.headers.get('content-type'),/^application\/manifest\+json/);
  const m=await manifest.json();assert.equal(m.scope,scope);assert.equal(m.start_url,scope);assert.equal(m.id,scope);
  for(const [asset,mime] of Object.entries({'shell.js':'text/javascript','style.css':'text/css','icon-180.png':'image/png','icon-192.png':'image/png','icon-512.png':'image/png'})){
   const r=await request(entry+asset,asset.endsWith('.png')?{}:options);
   assert.equal(r.status,200);assert.equal(r.headers.get('content-type').split(';')[0],mime);
   assert.deepEqual(Buffer.from(await r.arrayBuffer()),fs.readFileSync(path.join(__dirname,'console',asset)));
  }
  for(const name of ['console/style.css','console/shell.js','server.cjs','constructor','__proto__','%2e%2e%2fserver.cjs'])assert.equal((await request(entry+name,options)).status,404);
 }
 for(const asset of ['app.js','style.css','shell.js','offline','veyra-offline.html'])assert.equal((await request(base+asset)).status,401);
});

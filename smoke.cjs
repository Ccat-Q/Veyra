// Run only from the host; no model generation or configuration mutation.
const assert=require('node:assert/strict');
(async()=>{
 assert(process.env.VEYRA_ORIGIN?.startsWith('https://') && new URL(process.env.VEYRA_ORIGIN).origin===process.env.VEYRA_ORIGIN);
 const base=process.argv[2]||'http://127.0.0.1:19084/veyra/';assert(['http://127.0.0.1:19084/veyra/',process.env.VEYRA_ORIGIN+'/veyra/'].includes(base));
 let a=await fetch('http://127.0.0.1:9080/?k='+encodeURIComponent(process.env.MAGPIE_WEB_KEY),{redirect:'manual'});let cookie=a.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');assert(cookie);const get=(url,c=cookie)=>fetch(base+url,{headers:{cookie:c},redirect:'manual',signal:AbortSignal.timeout(18000)});
 for(const route of ['','api/state','api/events','api/archive?id=bogus123'])assert.equal((await get(route,'')).status,401);
 assert.equal((await get('api/state','magpie_web_3430=expired')).status,401);
 for(const route of ['','style.css','app.js']){let res=await get(route);assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);await res.body.cancel()}
 let state=await get('api/state?minutes=1440');let x=await state.json();if(!state.ok){console.log('state',state.status,x.error);process.exitCode=1;return}assert(x.csrf&&x.routes.version&&x.stats);console.log('state',x.ops.stage,x.rows.length,x.stats.total,x.bridges.map(b=>b.ok),x.testReady,'archive available',x.rows.filter(r=>r.archive).length,'linked',x.rows.filter(r=>r.instance).length);
 const post=(name,b,csrf=x.csrf,origin=process.env.VEYRA_ORIGIN)=>fetch(base+'api/'+name,{method:'POST',headers:{cookie,origin,'content-type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(b),redirect:'manual'});
 assert.equal((await post('quote',{},'fake')).status,403);assert.equal((await post('quote',{},x.csrf,'https://example.org')).status,403);
 let q=await post('quote',{kind:'short',model:'gpt-6.1-sol'});let data=await q.json();console.log('quote',q.status,data.estimate,data.error);assert.equal(q.status,200);assert(data.estimate<=1);
 let e=await get('api/events');assert.equal(e.status,200);let reader=e.body.getReader();let l=await reader.read();assert(/data:/.test(Buffer.from(l.value).toString()));await reader.cancel();console.log('anonymous, expired, CSRF, origin, stream and quote: OK')
})().catch(e=>{console.log('smoke failed',e.name,e.code,e.actual,e.expected,e.stack?.split('\n').find(l=>l.includes('smoke.cjs')));process.exitCode=1})

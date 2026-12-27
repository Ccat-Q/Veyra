'use strict';
const provider=process.env.VEYRA_PROVIDER||'ovone';
const http=require('node:http'),net=require('node:net'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {ids,invalid,quote,probe}=require('./probe.cjs');
const DATA='/run/veyra-data/data.sock',OPS='/run/veyra-ops/ops.sock',origin=process.env.VEYRA_ORIGIN,base='http://127.0.0.1:9080/';
if(!origin || !origin.startsWith('https://') || new URL(origin).origin!==origin)throw Error('Set VEYRA_ORIGIN to the public HTTPS origin without a path');
const secret=crypto.randomBytes(32),credentials=process.env.CREDENTIALS_DIRECTORY;
const readCred=n=>fs.readFileSync(path.join(credentials,n),'utf8').trim();
const db=new DatabaseSync('/var/lib/veyra-panel/panel.sqlite');db.exec(`pragma journal_mode=WAL;create table if not exists audit(time integer,action text,result text);create table if not exists tests(id text primary key,time integer,data text);`);
const audit=(action,result)=>db.prepare('insert into audit values(?,?,?)').run(Date.now(),action,result);
const jobs=()=>db.prepare('select data from tests order by time desc limit 20').all().map(r=>JSON.parse(r.data));
const save=t=>db.prepare('insert or replace into tests values(?,?,?)').run(t.id,t.time,JSON.stringify(t));
for(let job of jobs())if(['running','queued'].includes(job.status)){job.status='failed';save(job)}
const cache=new Map(),quotes=new Map(),streams=new Set();let running=null;
function clean(){for(let table of ['audit','tests'])db.prepare(`delete from ${table} where time<?`).run(Date.now()-2592000000);for(const map of [cache,quotes])for(const [k,v]of map)if(v.exp<Date.now())map.delete(k)}clean();setInterval(clean,60000).unref();
function rpc(socketPath,data){return new Promise((resolve,reject)=>{let s=net.connect({path:socketPath}),buf='';s.setEncoding('utf8');s.setTimeout(15000,()=>s.destroy(Error('rpc timeout')));s.on('connect',()=>s.write(JSON.stringify(data)+'\n'));s.on('error',reject);s.on('end',()=>reject(Error('eof')));s.on('data',d=>{buf+=d;if(buf.length>8e6)return s.destroy(Error('limit'));if(buf.includes('\n')){s.destroy();try{let v=JSON.parse(buf);if(!v.ok)invalid(String(v.error||'操作失败').slice(0,180),v.status||409);resolve(v.data)}catch(e){reject(e)}}})})}
const ctl=(port,url,body)=>new Promise((resolve,reject)=>{const q=http.request({socketPath:`/run/veyra-bridge-${port}/ctl.sock`,path:url,method:body?'POST':'GET',headers:{'content-type':'application/json'},timeout:2200},r=>{let b='';r.setEncoding('utf8');r.on('data',d=>b+=d);r.on('end',()=>{try{if(r.statusCode!==200)invalid('请求已结束、未满 60 秒或实例已变化',r.statusCode);resolve(JSON.parse(b))}catch(e){reject(e)}})});q.on('error',reject);q.on('timeout',()=>q.destroy());q.end(body?JSON.stringify(body):undefined)});
const snap=()=>Promise.all([19082,19083].map(async port=>{try{return {...await ctl(port,'/state'),port,ok:true}}catch{return {port,ok:false,active:[],recent:[]}}}));
const visible=({responseId,probeNonce,...r})=>r;
let current={active:[],bridges:[]},syncing=false,lastSeen=new Map();
async function poll(){if(syncing)return;syncing=true;try{let states=await snap();let active=states.flatMap(x=>x.active).filter(v=>ids.includes(v.model)).map(visible),bridges=states.map(({port,ok,draining,instance})=>({port,ok,draining,instance}));current={active,bridges};let packet='data: '+JSON.stringify(current)+'\n\n';for(let res of streams){if(res.writableLength>1000000)res.destroy();else res.write(packet)}
 let all=states.flatMap(x=>x.recent).filter(v=>ids.includes(v.model)),fresh=all.filter(x=>!lastSeen.has(x.id));for(let i=0;i<fresh.length;i+=40)await rpc(DATA,{op:'sync',rows:fresh.slice(i,i+40)});lastSeen=new Map(all.map(x=>[x.id,true]));
 }catch{}finally{syncing=false}}
poll();setInterval(poll,1500).unref();
const json=(res,v,status=200)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(v));
async function auth(cookie){if(!cookie)return false;try{let r=await fetch(base+'api/state',{method:'HEAD',headers:{cookie},redirect:'manual',signal:AbortSignal.timeout(3000)});return r.status===200}catch{return false}}
async function prices(cookie,model){let r=await fetch(base+'api/providers',{headers:{cookie},redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)invalid('价格不可用',503);let p=(await r.json()).providers.find(p=>p.id===provider);let m=p?.models?.find(m=>m.id===model&&m.on);if(p?.off||!m||m.api!=='responses'||p.responses!=='http://127.0.0.1:19082/v1')invalid('当前模型非直达主桥的 Responses 路由，不能定向测试',409);return m.price}
async function launch(t){let controller=new AbortController();running={id:t.id,controller};let persist=()=>save(t);persist();try{await probe(t,{key:readCred('probe'),secret:readCred('test-hmac'),save:persist,signal:controller.signal,lookup:async nonce=>{let found=(await snap()).flatMap(x=>x.recent).filter(x=>x.test&&x.probeNonce===nonce);if(found.length===1)return found[0]}});t.status='completed'}catch{t.status=controller.signal.aborted?'cancelled':'failed';for(let r of t.results)if(r.status==='running')r.status=t.status}finally{save(t);audit('测速 '+t.model,t.status);running=null}}
const {catalog,importPreview}=require('./providers.cjs');
const providers=catalog(db,process.env.VEYRA_PROFILE);
const actions={provider:'保存提供商配置',providerPreview:'预览提供商导入',route:'切换模型路由',rollback:'回滚路由',restart:'排空重启',cancel:'中断请求',run:'启动测速',stop:'停止测速',quote:'测算费用'};
async function serve(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 const u=new URL(req.url,origin),route=u.pathname.slice('/veyra/'.length),api=route.startsWith('api/'),op=route.slice(4);
 if(!u.pathname.startsWith('/veyra/')||!['GET','POST'].includes(req.method))invalid('无此接口',404);
 const installAssets={'manifest.webmanifest':'application/manifest+json','icon-180.png':'image/png','icon-192.png':'image/png','icon-512.png':'image/png'};
 if(req.method==='GET' && Object.hasOwn(installAssets,route)){
  const asset=fs.readFileSync(path.join(__dirname,'public',route));
  return res.writeHead(200,{'content-type':installAssets[route]}).end(asset);
 }
 const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>/^magpie_web_3430=[^;\s]+$/.test(s));
 if(!await auth(cookie)){if(!api)return res.writeHead(401,{'content-type':'text/html; charset=utf-8'}).end('<meta name="viewport" content="width=device-width"><h2>请先登录 Magpie 管理站</h2><a href="/">登录后返回 Veyra 运维台</a>');invalid('请登录 Magpie',401)}
 const csrf=crypto.createHmac('sha256',secret).update(cookie).digest('hex');
 if(req.method==='GET'){
  if(!api){let file={'':'index.html','index.html':'index.html','style.css':'style.css','app.js':'app.js'}[route];if(typeof file!=='string')invalid('未找到页面',404);return res.writeHead(200,{'content-type':({'html':'text/html','css':'text/css','js':'text/javascript'}[file.split('.').at(-1)])+'; charset=utf-8'}).end(fs.readFileSync(path.join(__dirname,'public',file)))}
  if(op==='events'){
   if(streams.size>=24)invalid('实时连接过多',429);res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});res.write('retry: 3500\ndata: '+JSON.stringify(current)+'\n\n');streams.add(res);let timer=setInterval(async()=>{if(!await auth(cookie))res.end()},15000);res.once('close',()=>{clearInterval(timer);streams.delete(res)});return
  }
  if(op==='state'){
   const minutes=Number(u.searchParams.get('minutes')||60);if(![15,60,1440,10080,43200].includes(minutes))invalid('无效时间范围');
   const [data,state]=await Promise.all([rpc(DATA,{op:'state',minutes}),rpc(OPS,{op:'state'})]);return json(res,{...data,providers:providers.state(),rows:data.rows.map(visible),...state,...current,csrf,audit:db.prepare('select * from audit order by time desc limit 50').all(),tests:jobs(),testReady:!!current.bridges.find(b=>b.port===19082&&b.ok&&!b.draining)&&!running&&!!credentials});
  }
  if(op==='archive'){
   const id=u.searchParams.get('id');if(!/^[a-zA-Z0-9_-]{8,96}$/.test(id||''))invalid('记录无效');audit('查看脱敏归档',id);return json(res,await rpc(DATA,{op:'body',id}))
  }
  invalid('未知操作',404)
 }
 if(!api||!Object.hasOwn(actions,op))invalid('未知操作',404);
 if(req.headers.origin!==origin||req.headers['x-csrf-token']!==csrf||!/^application\/json\b/.test(req.headers['content-type']||''))invalid('来源或会话校验失败',403);
 const limit=op==='providerPreview'?278528:op==='provider'?32768:4096;req.setEncoding('utf8');let raw='';for await(let chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>limit)invalid('参数过长',413)}let b;try{b=JSON.parse(raw)}catch{invalid('参数无效')}
 if(!b||Array.isArray(b)||typeof b!=='object')invalid('参数无效');
 const tag=req.headers['idempotency-key']||crypto.createHash('sha256').update(raw).digest('hex');if(typeof tag!=='string'||tag.length>128)invalid('操作标识无效');let ref=csrf+op+tag;const old=cache.get(ref);if(old&&old.exp>Date.now())return json(res,await old.promise);
 const perform=async()=>{
   if(op==='provider')return providers.change(b);
   if(op==='providerPreview')return importPreview(b,async()=>{
    const r=await fetch(base+'api/providers',{headers:{cookie},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!r.ok)throw Error('Magpie unavailable');
    return r.json();
   });
  if(op==='cancel'){let {instance,id}=b;let target=(await snap()).find(s=>s.ok&&s.instance===instance&&s.active.some(a=>a.id===id&&ids.includes(a.model)));if(!target)invalid('该请求已结束或所在实例已更换',409);return ctl(target.port,'/cancel',{instance,id})}
  if(['route','rollback','restart'].includes(op)){
   if(running)invalid('测速进行中，请稍后再操作',409);if(op==='route'&&(!ids.includes(b.model)||!['auto','chat','ws','sse'].includes(b.mode)))invalid('路由参数无效');return rpc(OPS,op==='restart'?{op}:op==='route'?{op,model:b.model,mode:b.mode,version:b.version}:{op,version:b.version})
  }
  if(op==='quote'){
   if(!ids.includes(b.model))invalid('模型无效');let q=quote(b,await prices(cookie,b.model));let id=crypto.randomUUID();quotes.set(id,{csrf,q,exp:Date.now()+120000});return {...q,quote:id}
  }
  if(op==='run'){
   const o=quotes.get(b.quote);if(!o||o.exp<Date.now()||o.csrf!==csrf)invalid('报价过期，请重新确认',409);quotes.delete(b.quote);let q=quote(o.q,await prices(cookie,o.q.model));if(q.estimate!==o.q.estimate||q.price!==o.q.price)invalid('价格已变，请重新报价',409);const state=await rpc(OPS,{op:'state'});if(!['idle','done'].includes(state.ops.stage)||running)invalid('服务正忙',409);let t={...q,time:Date.now(),status:'running',id:crypto.randomUUID(),results:[]};launch(t);return {id:t.id}
  }
  if(op==='stop'){if(!running||running.id!==b.id)invalid('任务已结束',409);running.controller.abort();return {ok:true}}
 };
 let label=actions[op]+(op==='route'&&ids.includes(b.model)?' '+b.model+' → '+String(b.mode).slice(0,6):'');let promise=perform().then(v=>{audit(label,'成功');return v},e=>{audit(actions[op],'未执行或失败');throw e});cache.set(ref,{promise,exp:Date.now()+(req.headers['idempotency-key']?300000:5000)});return json(res,await promise)
}
http.createServer((req,res)=>serve(req,res).catch(e=>{if(res.headersSent)return res.destroy();json(res,{error:e.safe||'管理组件暂不可用，请检查服务状态'},Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503)})).listen(19084,'127.0.0.1');

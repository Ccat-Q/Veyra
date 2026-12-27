'use strict';
const {invalid}=require('./probe.cjs');
const gateway='http://127.0.0.1:9080/';
const dataSocket='/run/veyra-data/data.sock';
const opsSocket='/run/veyra-ops/ops.sock';
const observe=['state','events'];
const manage=['archive','provider','providerPreview','route','rollback','restart','cancel','quote','run','stop'];
function createMagpie({rpc,fetchImpl=fetch,provider='ovone',access='manage'}){
 if(!['observe','manage'].includes(access))throw Error('Invalid VEYRA_ACCESS: expected observe or manage');
 const capabilities=Object.freeze(access==='manage'?[...observe,...manage]:[...observe]);
 const source=Object.freeze({id:'magpie',access,capabilities});
 function requireAccess(op){if(!capabilities.includes(op))invalid('当前数据源不支持此操作',403)}
 function session(header=''){
  return header.split(';').map(v=>v.trim()).find(v=>/^magpie_web_3430=[^;\s]+$/.test(v));
 }
 async function auth(cookie){
  if(!cookie)return false;
  try{
   const r=await fetchImpl(gateway+'api/state',{method:'HEAD',headers:{cookie},redirect:'manual',signal:AbortSignal.timeout(3000)});
   return r.status===200;
  }catch{return false}
 }
 async function list(cookie){
  requireAccess('providerPreview');
  const r=await fetchImpl(gateway+'api/providers',{headers:{cookie},redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!r.ok)invalid('提供商列表不可用',503);
  return r.json();
 }
 async function prices(cookie,model){
  requireAccess('quote');
  const p=(await list(cookie)).providers.find(p=>p.id===provider);
  const m=p?.models?.find(m=>m.id===model&&m.on);
  if(p?.off||!m||m.api!=='responses'||p.responses!=='http://127.0.0.1:19082/v1')invalid('当前模型非直达主桥的 Responses 路由，不能定向测试',409);
  return m.price;
 }
 function ops(){requireAccess('route');return rpc(opsSocket,{op:'state'})}
 async function state(minutes){
  const [data,admin]=await Promise.all([rpc(dataSocket,{op:'state',minutes}),access==='manage'?ops():{}]);
  return {stats:data.stats,rows:data.rows.map(row=>access==='observe'?{...row,archive:false}:row),...admin,source};
 }
 function archive(id){requireAccess('archive');return rpc(dataSocket,{op:'body',id})}
 function change(op,b){
  if(!['route','rollback','restart'].includes(op))invalid('未知操作',404);
  requireAccess(op);
  return rpc(opsSocket,op==='restart'?{op}:op==='route'?{op,model:b.model,mode:b.mode,version:b.version}:{op,version:b.version});
 }
 // Internal ingestion only. This method is never dispatched from a user-supplied operation name.
 const sync=rows=>rpc(dataSocket,{op:'sync',rows});
 return Object.freeze({source,requireAccess,session,auth,list,prices,state,archive,ops,change,sync});
}
module.exports={createMagpie};

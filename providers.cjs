'use strict';
const {isIP}=require('node:net');
const {DatabaseSync}=require('node:sqlite');
const idRE=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/;
function check(ok,safe='提供商配置无效',status=400){
 if(!ok)throw Object.assign(new Error(safe),{safe,status});
}
function endpoint(value){
 check(typeof value==='string'&&value.length<=512&&/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/[a-z0-9._~-]+)*\/?$/i.test(value));
 const u=URL.parse(value);
 check(u&&u.hostname.includes('.')&&!isIP(u.hostname)&&!/(?:^|\.)(?:localhost|local|internal|test|invalid|home|lan)\.?$/i.test(u.hostname));
 check(!/\/(?:\.{1,2}|responses|chat\/completions)(?:\/|$)/i.test(value));
 return u.href.replace(/\/$/,'');
}
function validate(p,preview=false){
 check(p&&typeof p==='object'&&typeof p.id==='string'&&idRE.test(p.id));
 check(typeof p.name==='string'&&p.name.trim()&&p.name.length<=80&&!/[\p{Cc}\p{Cf}]/u.test(p.name));
 check(typeof p.enabled==='boolean'&&['auto','ws','sse'].includes(p.transport));
 check(typeof p.credentialRef==='string'&&(!p.credentialRef||idRE.test(p.credentialRef))&&!/^(sk-|Bearer|ghp_|github_pat_)/i.test(p.credentialRef));
 check(Array.isArray(p.models)&&p.models.length>=1&&p.models.length<=100&&p.models.every(m=>typeof m==='string'&&/^[\w./:-]{1,140}$/.test(m)));
 const baseUrl=preview&&!p.baseUrl?'':endpoint(p.baseUrl);
 return {id:p.id,name:p.name.trim(),enabled:p.enabled,baseUrl,models:[...new Set(p.models)],credentialRef:p.credentialRef,transport:p.transport};
}
function preview(data){
 const list=Array.isArray(data)?data:Array.isArray(data?.providers)?data.providers:[data];
 check(list.length<=256);
 const items=[];
 for(const p of list){
  try{
   if(items.length>=64||!Array.isArray(p?.models))continue;
   const models=p.models.filter(m=>typeof m==='string'||m?.on!==false).map(m=>typeof m==='string'?m:m?.id);
   let baseUrl='';
   try{baseUrl=endpoint(p.responses||p.baseUrl||p.base||p.chat)}catch{}
   items.push(validate({id:p.id,name:p.name||p.id,baseUrl,models,credentialRef:'',enabled:false,transport:p.transport||'auto'},true));
  }catch{}
 }
 check(items.length,'没有可导入的提供商');
 return {items,skipped:list.length-items.length};
}
async function importPreview(body,readMagpie){
 if(body.source==='json')return preview(body.data);
 check(body.source==='magpie');
 let data;
 try{data=await readMagpie()}catch{check(false,'提供商列表不可用',502)}
 return preview(data);
}
function catalog(db,bound=''){
 db.exec(`CREATE TABLE IF NOT EXISTS provider_catalog (id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,items TEXT NOT NULL);
 INSERT OR IGNORE INTO provider_catalog VALUES(1,0,'[]')`);
 const read=db.prepare('SELECT version,items FROM provider_catalog WHERE id=1');
 const write=db.prepare('UPDATE provider_catalog SET items=?, version=version+1 WHERE id=1 AND version=?');
 function state(){const {version,items}=read.get();return {version,bound,items:JSON.parse(items)}}
 function change(b){
  const {items,version}=state();
  check(b.version===version,'提供商配置已更新，请刷新',409);
  const item=b.op==='save'?validate(b.item):null;
  const id=item?item.id:b.id,index=items.findIndex(x=>x.id===id);
  check(id!==bound||item?.enabled,'请先解除桥绑定',409);
  if(b.op==='delete'){check(index>=0);items.splice(index,1)}
  else if(item&&b.create===true){
   check(index===-1,'提供商配置已更新，请刷新',409);
   check(items.length<64,'提供商数量已达上限',409);items.push(item);
  }else{check(item&&index>=0);items[index]=item}
  check(write.run(JSON.stringify(items),version).changes===1,'提供商配置已更新，请刷新',409);
  return {ok:true,version:version+1};
 }
 return {state,change};
}
function snapshot(items,id){
 const item=validate(items.find(x=>x.id===id));check(item.enabled);
 const {baseUrl,models,transport}=item;
 return {id,baseUrl,models,transport};
}
function loadProfile(env,read){
 if(!env.VEYRA_PROFILE)return null;
 const id=env.VEYRA_PROFILE;
 check(idRE.test(id));
 const spec=JSON.parse(read('/etc/veyra/bridge-profile.json','utf8'));
 const profile=snapshot([{...spec,name:id,enabled:true,credentialRef:''}],id);
 check(profile.baseUrl===env.VEYRA_TRUSTED_BASE,'Bridge endpoint does not match the operator-approved URL');
 return profile;
}
module.exports={catalog,importPreview,validate,snapshot,loadProfile};
if(require.main===module){
 const db=new DatabaseSync('/var/lib/veyra-panel/panel.sqlite',{readOnly:true});
 const row=db.prepare('SELECT items FROM provider_catalog WHERE id=1').get();
 console.log(JSON.stringify(snapshot(JSON.parse(row.items),process.argv[2]),null,2));db.close();
}

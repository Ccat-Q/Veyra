'use strict';
const VeyraLog=(()=>{
const fields=['firstEventMs','textMs','totalMs'];
const validTime=v=>Number.isFinite(v)&&v>=0;
function summary(){
 const counts={requests:0,completed:0,failed:0,cancelled:0,full:0,delta:0,ws:0,sse:0,http:0,fallback:0,invalid:0};
 const times=Object.fromEntries(fields.map(f=>[f,{samples:0,mean:null}]));
 function add(line){
  if(!line.trim())return null;
  let r;try{r=JSON.parse(line)}catch{counts.invalid++;return null}
  if(r?.schema!=='veyra.request.v1'||!['completed','failed','cancelled'].includes(r.stage)||
    ![null,'ws','sse','http'].includes(r.transport)||![null,'full','delta'].includes(r.mode)||
    (r.mode===null)!==(r.transport===null)||(r.mode==='delta'&&r.transport!=='ws')||
    !(r.fallback===null||typeof r.fallback==='string'&&r.fallback.length>0)||
    !validTime(r.totalMs)||!fields.every(f=>r[f]===null||validTime(r[f]))){counts.invalid++;return null}
  counts.requests++;counts[r.stage]++;
  if(r.mode)counts[r.mode]++;
  if(r.transport)counts[r.transport]++;
  if(r.fallback)counts.fallback++;
  for(const f of fields)if(r[f]!==null){const t=times[f];t.samples++;t.mean=(t.mean??0)+(r[f]-(t.mean??0))/t.samples}
  return r;
 }
 function result(){
 for(const t of Object.values(times))if(t.samples)t.mean=Number(t.mean.toFixed(2));
 return {counts,times};
}
 return {add,result};
}
return {summary};
})();
if(typeof module!=="undefined")module.exports=VeyraLog;

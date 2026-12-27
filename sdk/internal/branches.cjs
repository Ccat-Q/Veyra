'use strict';
const {randomUUID,createHash}=require('node:crypto');
const health=require('../../viewer/health.js');
const handoff=require('../../viewer/handoff.js');

function taskAPI(driver,responses){
 function create({budget}={}){
  if(budget!==undefined&&(!Number.isSafeInteger(budget)||budget<=0))throw TypeError('Invalid branch budget');
  const task=randomUUID();
  return {branch:()=>makeBranch({task,branch:randomUUID(),budget},driver,responses)};
 }
 return {create};
}

function makeBranch(identity,driver,responses){
 const rows=[],metrics=health.create();
 let parent=null,group,latest=null,busy=null,retryable=null;
 async function start(request,options,retry){
  if(busy)throw Error('Branch has a request in flight');
  if(retry&&(!retryable||options?.confirm!==true))throw Error('Retry requires a failed turn and explicit confirmation');
  const attempt=Symbol();
  busy=attempt;
  let ticket,attached=false;
  try{
   const {signal,activity}=options??{};
   signal?.throwIfAborted();
   const body=JSON.stringify({...request,stream:true});
   const snapshot=JSON.parse(body);
   if(!snapshot||typeof snapshot.model!=='string'||!(typeof snapshot.input==='string'||Array.isArray(snapshot.input)))throw TypeError('Invalid Responses request');
   const fingerprint=createHash('sha256').update(body).digest('hex');
   if(retry&&retryable.fingerprint!==fingerprint)throw Error('Retry must match the original request');
   const turn=retry?retryable.turn:{...identity,parent,turn:randomUUID(),logical:randomUUID(),activity};
   signal?.throwIfAborted();
   ticket=driver.track(turn,group,row=>{
    if(busy!==attempt)return;
    busy=null;
    if(!row.task)return;
    group=row.task.group;
    row.health=metrics.add(row);
    latest=row.health;
    rows.unshift(row);
    if(rows.length>500)rows.pop();
    if(row.stage==='completed')parent=turn.turn;
    retryable=row.stage==='failed'?{turn,fingerprint}:null;
    return latest;
   });
   const run=await responses.stream(snapshot,{signal,ticket});
   attached=true;
   return run;
  }finally{
   if(!attached&&busy===attempt){
    if(ticket)driver.untrack(ticket);
    busy=null;
   }
  }
 }
 return {
  responses:{stream:(request,options)=>start(request,options,false),retry:(request,options)=>start(request,options,true)},
  health:()=>structuredClone(latest),
  recent:()=>structuredClone(rows),
  checkpoint(notes){
   if(busy)throw Error('Cannot checkpoint a running branch');
   return handoff.create(rows,notes);
  },
 };
}
module.exports={taskAPI};

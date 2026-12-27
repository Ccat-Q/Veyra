'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {take,save,drop}=require('./bridge.cjs');
function fixture(t,history,output){
 const s={ws:{readyState:1,close(){}}};t.after(()=>drop(s));
 save(s,'scope',history.concat(output),'response',output);return s
}
const msg={type:'message',id:'msg',role:'assistant',content:[{type:'output_text',text:'ok',annotations:[]}]};
const user={role:'user',content:'next'};
test('history changes prevent continuation; empty annotations alone do not',t=>{
 const old={type:'function_call_output',call_id:'a',output:'complete result'};
 const s=fixture(t,[old],[msg]),d={};
 assert.equal(take('scope',[{...old,output:'short'},msg,user],d),undefined);
 assert.equal(d.fullReason,'tool_history_changed');
 const replay=annotations=>({...msg,content:[{type:'output_text',text:'ok',...annotations}]});
 assert.equal(take('scope',[old,replay({annotations:[{type:'citation'}]}),user],d),undefined);
 assert.equal(d.fullReason,'output_changed');
 assert.equal(take('scope',[old,replay({}),user],d),s);assert.equal(d.fullReason,undefined);
 assert.equal(take('scope',[old,msg,user],d),undefined);assert.equal(d.fullReason,'no_live_chain');
});
test('parallel identical calls require unique exact item IDs when re-keyed',t=>{
 const calls=[1,2].map(i=>({type:'function_call',name:'read',arguments:'{}',id:'fc'+i,call_id:'old'+i}));
 const s=fixture(t,[],calls),d={};
 const replay=calls.map((v,i)=>({...v,call_id:'new'+i}));
 const results=replay.map(v=>({type:'function_call_output',call_id:v.call_id,output:v.id})).reverse();
 assert.equal(take('scope',[{...replay[0],id:undefined},replay[1],...results],d),undefined);
 assert.equal(d.fullReason,'ambiguous_calls');
 assert.equal(take('scope',[{...replay[0],id:'wrong'},replay[1],...results],d),undefined);
 assert.equal(d.fullReason,'tool_call_changed');
 assert.equal(take('scope',[...replay,...results],d),s);
 assert.deepEqual(s.nextInput.map(v=>v.call_id),['old2','old1']);
});
test('only reuse hashes computed on the current replay, never the old call ids',t=>{
 const call={type:'function_call',name:'read',arguments:'{}',id:'fc',call_id:'old'};
 const s=fixture(t,[user],[call]),memo=[],d={};
 const input=[user,{...call,call_id:'new'},{type:'function_call_output',call_id:'new',output:'ä'}];
 assert.equal(take('scope',input,d,memo),s);assert.ok(memo[0]);assert.equal(memo[1],undefined);
 save(s,'scope',input.concat(msg),'r2',[msg],[],memo);
 assert.equal(take('scope',[...input.slice(0,2),{...input[2],output:'a'},msg,user],d),undefined);
 assert.equal(d.diffIndex,2);assert.equal(d.toolBytesDelta,-1);
 assert.equal(take('scope',[...input,msg,user]),s);
});

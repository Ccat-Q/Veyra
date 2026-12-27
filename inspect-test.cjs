'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {inspect}=require('./inspect.cjs');
const row={schema:'veyra.request.v1',mode:'full',transport:'ws',stage:'completed',firstEventMs:null,textMs:null,totalMs:0,fallback:null};
const run=rows=>inspect(Readable.from(rows.map(r=>JSON.stringify({...row,...r})+'\n')));
test('inspect retains legacy counts and aggregates upload bytes by validated mode',async()=>{
 const r=await run([{}, {fullReason:'history_changed',bytesOut:10},{transport:'sse',fullReason:'history_changed',bytesOut:20},
  {mode:'delta',bytesOut:4,fullReason:'capacity'},{mode:null,transport:null,bytesOut:100},{mode:'delta',transport:'http',bytesOut:100}]);
 assert.equal(r.counts.requests,5);assert.equal(r.counts.invalid,1);
 assert.deepEqual(r.fullReasons,{unknown:1,history_changed:2});assert.deepEqual(r.bytesOutByMode,{full:30,delta:4});
});
test('inspect accepts lifecycle and routing reason codes',async()=>{
 const codes=['chain_closed','chain_expired','chain_evicted','chain_busy','capacity','cooldown','ineligible','forced_http','chain_error','chain_unusable'];
 const r=await run(codes.map(fullReason=>({fullReason})));
 assert.deepEqual(r.fullReasons,Object.fromEntries(codes.map(k=>[k,1])));
});
test('inspect never echoes unknown values or coerces unsafe byte counts',async()=>{
 const inputs=['constructor','__proto__','PRIVATE',['capacity'],{key:'PRIVATE'},null];
 const r=await run(inputs.map((fullReason,i)=>({fullReason,fallback:'PRIVATE',bytesOut:[-1,1.5,'8',{},Number.MAX_SAFE_INTEGER+1,null][i]})));
 assert.deepEqual(r.fullReasons,{unknown:6});assert.deepEqual(r.bytesOutByMode,{full:0,delta:0});
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE|constructor|__proto__/);
});

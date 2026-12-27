'use strict';
const {createInterface}=require('node:readline');
const {summary}=require('./viewer/log.js');
const reasons=new Set([
 'no_new_input','no_live_chain','invalid_item','output_changed','tool_history_changed',
 'history_changed','tool_call_changed','ambiguous_calls','call_id_collision','tool_results_mismatch',
 'ambiguous_chain','previous_response_missing','ws_fallback','chain_closed','chain_expired',
 'chain_evicted','chain_busy','capacity','cooldown','ineligible','forced_http','chain_error','chain_unusable'
]);
async function inspect(stream){
 const stats=summary(),fullReasons={},bytesOutByMode={full:0,delta:0};
 for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
  const row=stats.add(line);
  if(!row?.mode)continue;
  if(row.mode==='full'){
   const reason=reasons.has(row.fullReason)?row.fullReason:'unknown';
   fullReasons[reason]=(fullReasons[reason]??0)+1;
  }
  if(Number.isSafeInteger(row.bytesOut)&&row.bytesOut>=0){
   const sum=bytesOutByMode[row.mode]+row.bytesOut;
   bytesOutByMode[row.mode]=Math.min(sum,Number.MAX_SAFE_INTEGER);
  }
 }
 return {...stats.result(),fullReasons,bytesOutByMode};
}
module.exports={inspect};
if(require.main===module)inspect(process.stdin).then(result=>{
 console.log(JSON.stringify(result,null,2));
 if(result.counts.invalid||!result.counts.requests)process.exitCode=1;
}).catch(()=>{console.error('Could not read telemetry');process.exitCode=1});

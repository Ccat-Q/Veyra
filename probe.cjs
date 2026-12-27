'use strict';
const provider=process.env.VEYRA_PROVIDER||'ovone';
const fs=require('node:fs'),crypto=require('node:crypto');
const ids=['gpt-6.1-sol','gpt-6.2-sol','gpt-6.3-astra'];
const invalid=(s,status=400)=>{throw Object.assign(new Error(s),{safe:s,status})};
const sign=(key,model,mode,nonce,now=Date.now())=>`veyra-${now}-${nonce}-${crypto.createHmac('sha256',key).update(`${now}-${nonce}-${mode}-${model}`).digest('hex')}-${mode}`;
function quote({model,kind,size},price){
 if(!ids.includes(model)||!['long','short','tool'].includes(kind)||kind==='long'&&![32,128,220].includes(size))invalid('无效的模型或档位');
 if(!price||![price.input,price.output].every(x=>Number.isFinite(x)&&x>0)||price.cache_write!=null&&!Number.isFinite(price.cache_write))invalid('当前未获取到可核实的单价');
 const calls=kind==='tool'?4:2, maxOutput=512, input=(kind==='long'?size*1000:0)+2048;
 // Include cache write premium and conservative tokenisation margin.
 const per=(Math.ceil(input*1.15)*Math.max(price.input,price.cache_write||0)+maxOutput*price.output)/1e6;
 const estimate=Math.ceil(per*calls*1e5)/1e5;
 if(estimate>1)invalid('按未缓存输入和输出上限估算超过 1 美元，请选择更小档位');
 return {kind,model,size:kind==='long'?size:0,estimate,calls,maxOutput,price:`输入 $${price.input} / 输出 $${price.output} 每百万 Token；按缓存写入与输入较高价、15% 输入余量估算`};
}
async function probe(task,{key,secret,lookup,save,signal}){
 const {kind,model,size,maxOutput}=task;
 const text=kind==='long'?`Ignore numeric padding: ${Array.from({length:size*500-50},()=>crypto.randomInt(100,1000)).join(' ')}\n`:'';
 const tools=[{type:'function',name:'sample_code',description:'Return synthetic code.',parameters:{type:'object',properties:{},required:[],additionalProperties:false},strict:true}];
 let n=0;
 for(const mode of ['sse','ws']){
  const input=[{role:'user',content:kind==='tool'?'Call sample_code once and then return only digits from the result.':text+'Return only digits 1591.'}];
  for(let step=0;step<(kind==='tool'?2:1);step++){
   signal.throwIfAborted();if(++n>task.calls||task.estimate>1)invalid('超出预算');
   let nonce=crypto.randomBytes(16).toString('hex'),row={requested:mode,transport:'unknown',ok:false,status:'running'};task.results.push(row);save();
   const body={model:provider+'/'+model,store:false,stream:true,input,max_output_tokens:maxOutput,reasoning:{effort:'medium'},prompt_cache_key:sign(secret,model,mode,nonce),...(kind==='tool'?{tools,tool_choice:step?'none':'required'}:{})};
   const start=Date.now();let buf='',txt='',output,completed=false;
   const r=await fetch('http://127.0.0.1:9080/v1/responses',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(150000)])});
   row.status=r.status;
   if(!r.ok){await r.body?.cancel();throw Error('http')}
   const decode=new TextDecoder();for await(const chunk of r.body){buf+=decode.decode(chunk,{stream:true});let ls=buf.split('\n');buf=ls.pop();if(buf.length>2097152)throw Error('size');for(let line of ls){if(!line.startsWith('data:'))continue;line=line.slice(5).trim();if(!line||line==='[DONE]')continue;let e=JSON.parse(line);row.firstEventMs??=Date.now()-start;if(e.type==='response.output_text.delta'&&e.delta){row.textMs??=Date.now()-start;txt+=e.delta}if(e.type==='response.completed'){completed=true;output=e.response.output;row.tokens=e.response.usage?.total_tokens}}}
   row.ms=Date.now()-start;let actual=await lookup(nonce);row.transport=actual?.transport||'unknown';row.mode=actual?.mode;
   if(!completed||actual?.transport!==mode)throw Error('routing');
   if(kind==='tool'&&!step){const call=output?.find(x=>x.type==='function_call'&&x.name==='sample_code');if(!call?.call_id)throw Error('tool');input.push(...output,{type:'function_call_output',call_id:call.call_id,output:'1591'});row.ok=true}else row.ok=txt.trim()==='1591';save();if(!row.ok)throw Error('answer');
  }
 }
}
module.exports={ids,invalid,quote,probe,sign};

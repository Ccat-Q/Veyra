'use strict';
const provider=process.env.VEYRA_PROVIDER||'ovone';
const http=require('node:http'),{createHash}=require('node:crypto'),{Readable}=require('node:stream');
const defaultModels=new Set(['gpt-6.1-sol','gpt-6.2-sol','gpt-6.3-astra']);
function chains(){return {idle:new Map(),busy:new Set(),lost:new Map()}}
const fixtures=chains();
function canon(x){if(Array.isArray(x))return '['+x.map(canon).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';return JSON.stringify(x)}
const hash=x=>createHash('sha256').update(canon(x)).digest('hex');
// Magpie can re-encode encrypted reasoning in the replayed output. Match its server-generated id and all other fields; use the original upstream state.
function itemHash(v){
 if(v?.type==='reasoning'&&v.id&&v.encrypted_content){const {encrypted_content,...rest}=v;if(Array.isArray(rest.content)&&rest.content.length===0)delete rest.content;return hash(rest)}
 // pi-ai omits empty probability metadata in assistant message replay.
 if(v?.type==='message'&&v.role==='assistant'&&v.id&&Array.isArray(v.content)){
  return hash({...v,content:v.content.map(part=>{
   if(part?.type==='output_text'){
     const normalized={...part};
     for(const k of ['logprobs','annotations'])if(Array.isArray(part[k])&&!part[k].length)delete normalized[k];
     return normalized
    }
   return part
  })})
 }
 return hash(v)
}
function drop(s,reason){
 clearTimeout(s.timer);
 const pool=s.pool;
 if(pool?.idle.get(s.index)===s){
  pool.idle.delete(s.index);
  if(reason){
   pool.lost.set(s.index,{reason,until:Date.now()+180000});
   if(pool.lost.size>128)pool.lost.delete(pool.lost.keys().next().value)
  }
 }
 s.ws.onclose=s.ws.onerror=()=>{};s.ws.onmessage=null;
 try{s.ws.close()}catch{}
}
function unavailable(pool,scope,items,from=0){
 const now=Date.now();
 for(const [key,entry] of pool.lost)if(entry.until<=now)pool.lost.delete(key);
 if(!pool.busy.size&&!pool.lost.size)return;
 for(let k=items.length-2;k>=from;k--){
  const id=items[k]?.id;if(typeof id!=='string'||!id)continue;
  const index=hash([scope,id]);
  if(pool.busy.has(index))return 'chain_busy';
  const lost=pool.lost.get(index);
  if(lost)return lost.reason;
 }
}
function toolSize(v){return v?.type==='function_call_output'&&typeof v.output==='string'?Buffer.byteLength(v.output):null}
// Only canonicalise lossless JSON. Duplicate keys and rounded numbers require byte equality.
function argHash(raw){
 if(typeof raw!=='string'||raw.length>262144)return hash(['raw',raw]);
 try{
  const v=lossless(raw);if(!v||typeof v!=='object'||Array.isArray(v))throw 0;
  return hash(['obj',v]);
 }catch{return hash(['raw',raw])}
}
function toolSig(v){
 if(!v||v.type!=='function_call'||typeof v.name!=='string'||!v.name||typeof v.arguments!=='string'||(v.status!==undefined&&v.status!=='completed'))return;
 const {id,call_id,status,arguments:args,...rest}=v;
 return hash([rest,argHash(args)])
}
// Operit flattens declared object/integer arguments to strings on replay.
// Only coerce towards the original typed call, never raw string parameters.
function lossless(text){
 if(typeof text!=='string'||text.length>262144)throw Error('invalid size');
 // Accept Unicode escapes and escaped slashes, but never collapse repeated
 // keys or round an unrepresentable numeric literal (Node 24 reviver context).
 let keys=0;
 const value=JSON.parse(text,(_,v,ctx)=>{
  if(typeof v==='number'&&(!Number.isFinite(v)||JSON.stringify(v)!==ctx?.source))throw Error('numeric loss');
  if(v&&typeof v==='object'&&!Array.isArray(v))keys+=Object.keys(v).length;
  return v;
 });
 let count=0;
 for(const m of text.matchAll(/"(?:\\.|[^"\\])*"|:/g))if(m[0]===':')count++;
 if(count!==keys)throw Error('duplicate keys');
 return value
}
function typedFields(v,tools){
 try{
  const defs=tools.filter(t=>t.type==='function'&&t.name===v.name);
  if(defs.length!==1)return [];
  const props=defs[0].parameters?.properties, args=lossless(v.arguments);
  return Object.keys(args).filter(k=>Object.hasOwn(props,k)&&(
   (props[k]?.type==='object'&&args[k]!==null&&typeof args[k]==='object'&&!Array.isArray(args[k]))||
   (props[k]?.type==='integer'&&Number.isSafeInteger(args[k]))));
 }catch{return []}
}
function replaySig(v,c){
 const sig=toolSig(v);
 if(sig===c.sig||!sig||!c.fields.length||v.id!==undefined||v.status!==undefined||v.call_id===c.call)return sig;
 try{
  const args=lossless(v.arguments);
  for(const key of c.fields){
   if(!Object.hasOwn(args,key))return;
   if(typeof args[key]==='string')args[key]=lossless(args[key]);
  }
  return toolSig({...v,arguments:JSON.stringify(args)})
 }catch{return}
}
function save(s,scope,items,id,outputs,tools=[],memo=[],pool=fixtures){
 if(!items?.length||!id||s.ws.readyState!==1)return drop(s);
 s.index=hash([scope,items.at(-1).id]);s.scope=scope;s.pool=pool;s.tokens=items.map((v,k)=>memo[k]??itemHash(v));s.sizes=items.map(toolSize);s.id=id;
 s.start=items.length-outputs.length;s.calls=[];s.callPositions=new Set();
 // Operit groups reasoning before hosted web searches. Permit only a stable
 // interleaving of these metadata items within the last output, never messages.
 s.meta=outputs.map(v=>v.id&&['reasoning','web_search_call'].includes(v.type)?v.type:null);
 for(let k=s.start;k<items.length;k++){
  let v=items[k];if(v.type==='function_call'){
    s.callPositions.add(k);
    s.calls.push({k,id:v.id,call:v.call_id,sig:toolSig(v),fields:typedFields(v,tools)})
   }
 }
 pool.lost.delete(s.index);
 if(pool.idle.has(s.index))drop(pool.idle.get(s.index));
 while(pool.idle.size>=32)drop(pool.idle.values().next().value,'chain_evicted');
 pool.idle.set(s.index,s);s.timer=setTimeout(()=>drop(s,'chain_expired'),180000);
 s.ws.onopen=s.ws.onmessage=null;s.ws.onclose=()=>drop(s,'chain_closed');s.ws.onerror=()=>drop(s,'chain_error')
}
function take(scope,items,diagnostic={},memo=[],pool=fixtures){
 if(!Array.isArray(items))return;
 delete diagnostic.diffKind;delete diagnostic.diffIndex;delete diagnostic.toolBytesDelta;
 const pending=[...pool.idle.values()].filter(s=>s.scope===scope&&s.ws.readyState===1&&items.length>s.tokens.length);
 if(!pending.length){
  diagnostic.fullReason=unavailable(pool,scope,items)??([...pool.idle.values()].some(s=>s.scope===scope&&s.ws.readyState===1)?'no_new_input':'no_live_chain');return
 }
 let best=-1,priorSize,kind;
 function miss(position,reason,detail){if(position>best){best=position;kind=detail;diagnostic.fullReason=reason}}
 const matches=[];
 for(const s of pending){
  const n=s.tokens.length;
  const ids=new Map(),original=new Set(),names=new Map();let anchor=false,valid=true;
  // Require an exact, server-issued item id from the last output or an earlier
  // assistant/tool in the identical prefix. Never match an unanchored re-key.
  for(let k=0;k<n;k++){
   const v=items[k];if(!v){miss(k,'invalid_item');valid=false;break}
   if(k>=s.start&&s.callPositions.has(k))continue;
   if((memo[k]??=itemHash(v))!==s.tokens[k]){
     if(k<s.start||!s.meta[k-s.start]){
      if(k>best)priorSize=s.sizes[k];
      miss(k,k>=s.start?'output_changed':v.type==='function_call_output'?'tool_history_changed':'history_changed',k>=s.start?'output':v.type==='function_call_output'?'tool_result':'history');valid=false;break
     }
     let end=k;while(end<n&&s.meta[end-s.start])end++;
     const seq={reasoning:[],web_search_call:[]},cursor={reasoning:0,web_search_call:0};
     for(let h=k;h<end;h++)seq[s.meta[h-s.start]].push(s.tokens[h]);
     for(let h=k;h<end;h++){
       const item=items[h];
       if(!item?.id||!Object.hasOwn(seq,item.type)||seq[item.type][cursor[item.type]++]!==(memo[h]??=itemHash(item))){
         miss(h,'output_changed',item?.id&&Object.hasOwn(seq,item.type)?item.type:'output_structure');valid=false;break
       }
       if(item.type==='reasoning')anchor=true;
     }
     if(!valid)break;
      k=end-1;continue
    }
   if(v.id&&['reasoning','message','function_call'].includes(v.type)&&v.role!=='user')anchor=true;
  }
  if(!valid)continue;
  let remapped=false;
  for(const c of s.calls){
   const v=items[c.k];
   if(!c.sig||!c.call||!c.id||!v?.call_id||typeof v.call_id!=='string'||v.id!==undefined&&v.id!==c.id||replaySig(v,c)!==c.sig||ids.has(v.call_id)||original.has(c.call)){miss(c.k,'tool_call_changed',v?.type==='function_call'?'function_call':'output_structure');valid=false;break}
   if(v.id===c.id||v.call_id===c.call)anchor=true;
   if(v.call_id!==c.call)remapped=true;
   ids.set(v.call_id,c.call);original.add(c.call);
    const group=names.get(c.sig)??{count:0,identified:true};
    group.count++;group.identified&&=v.id===c.id;names.set(c.sig,group);
  }
  if(!valid)continue
  if(remapped){
   // Equal signatures are unambiguous only with distinct, exact server item IDs.
    const itemIds=new Set(s.calls.map(c=>c.id));
    if(!anchor||itemIds.size!==s.calls.length||[...names.values()].some(g=>g.count>1&&!g.identified)){
     miss(n,'ambiguous_calls');continue
    }
   if([...ids].some(([a,b])=>a!==b&&original.has(a))){miss(n,'call_id_collision');continue}
   if(items.some((v,i)=>i<s.start&&v?.call_id&&(ids.has(v.call_id)||original.has(v.call_id)))){miss(n,'call_id_collision');continue}
  }
  const seen=new Set(),mapped=[];
  for(let j=n;j<items.length;j++){
    const v=items[j];
   if(v?.type==='function_call_output'){
    if(!ids.has(v.call_id)||seen.has(v.call_id)){valid=false;break}
    seen.add(v.call_id);mapped.push({...v,call_id:ids.get(v.call_id)})
   }else if(v?.type==='function_call'){valid=false;break}
   else mapped.push(v)
  }
  if(!valid||seen.size!==ids.size){miss(n,'tool_results_mismatch');continue}
  matches.push({s,mapped,remapped});
 }
 if(matches.length>1){diagnostic.fullReason='ambiguous_chain';return}
 if(!matches.length){
  const reason=unavailable(pool,scope,items,Math.max(0,best));
  if(reason)diagnostic.fullReason=reason;
  else if(kind){
   diagnostic.diffKind=kind;
   diagnostic.diffIndex=best;
   const size=toolSize(items[best]);
   if(kind==='tool_result'&&size!=null&&priorSize!=null)diagnostic.toolBytesDelta=size-priorSize
  }
  return
 }
 delete diagnostic.fullReason;
 const {s,mapped,remapped}=matches[0];pool.idle.delete(s.index);clearTimeout(s.timer);s.nextInput=mapped;s.mapped=remapped;return s
}
// Some upstreams put the whole arguments string in added/done and omit delta.
// Send the standard empty start and emit the arguments once, before done.
function toolEvents(){
 const pending=new Map();let shift=0;
 return x=>{
  const k=x.type,id=x.item_id||x.item?.id,events=[];
  if(k==='response.output_item.added'&&x.item?.type==='function_call'&&id){
   pending.set(id,{args:x.item.arguments||'',index:x.output_index,streamed:false});
   x={...x,item:{...x.item,arguments:''}}
  }
  const v=pending.get(id);
  if(v&&k==='response.function_call_arguments.delta'&&x.delta)v.streamed=true;
  if(v&&(k==='response.function_call_arguments.done'||k==='response.output_item.done')){
   const args=x.arguments??x.item?.arguments??v.args;
   if(!v.streamed&&typeof args==='string'&&args.length){
    const delta={type:'response.function_call_arguments.delta',item_id:id,output_index:v.index,delta:args};
    if(Number.isInteger(x.sequence_number))delta.sequence_number=x.sequence_number+shift;
    shift++;events.push(delta);v.streamed=true
   }
   if(k==='response.output_item.done')pending.delete(id)
  }
  if(shift&&Number.isInteger(x.sequence_number))x={...x,sequence_number:x.sequence_number+shift};
  events.push(x);return events
 }
}
function fail(res,code){if(res.headersSent)res.destroy();else res.writeHead(code,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'Upstream unavailable',type:'gateway_error'}}))}

const fs = require('node:fs');
const {randomUUID, timingSafeEqual, createHmac} = require('node:crypto');
const {Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {StringDecoder} = require('node:string_decoder');
const MAX_BODY = 32 * 1024 * 1024;
const MODES = '/var/lib/veyra-ops/modes.json';
const terminal = new Set(['response.completed','response.failed','response.incomplete','error']);

function json(res, status, data) {
 res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
 res.end(JSON.stringify(data));
}
function controlState(now = Date.now,onFinish) {
 const instance=randomUUID(),live=new Map(),recent=[];
 let draining=false;
 function register(id,abort) {
  const row={id,instance,model:'',start:now(),stage:'received',transport:'sse',mode:'full',remap:false,
   bytesIn:0,bytesOut:0,firstEventMs:null,reasoningMs:null,textMs:null,toolMs:null,end:null,status:0,reason:'',responseId:'',test:false};
  function finish(stage,status,reason='') {
   if(!live.delete(id))return;
   Object.assign(row,{stage,status,reason,end:now()});
   onFinish?.(row);
   recent.unshift(row);if(recent.length>500)recent.pop();
  }
  function event(x){
   if(row.end!==null)return;
   const ms=now()-row.start;
   row.firstEventMs??=ms;
   const id=x.response?.id||x.response_id;
   if(typeof id==='string'&&/^[\w.-]{1,180}$/.test(id))row.responseId=id;
   const k=String(x.type||''),item=x.item?.type;
    if(terminal.has(k)&&x.response?.usage){
     const u=x.response.usage;
     const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
     const input=count(u.input_tokens),cached=count(u.input_tokens_details?.cached_tokens);
     row.usage={input,output:count(u.output_tokens),cached:input!==null&&cached!==null&&cached<=input?cached:null};
    }
   if(k==='response.output_text.delta'&&x.delta){row.stage='text';row.textMs??=ms}
   else if(item==='reasoning'||k.startsWith('response.reasoning')){row.stage='reasoning';row.reasoningMs??=ms}
   else if(item?.endsWith?.('_call')||/^response\.(?:function_call|custom_tool|web_search|file_search|computer_call|code_interpreter|mcp_call)/.test(k)){
    row.stage='tool';row.toolMs??=ms;
   }
  }
  const record={row,finish,event,abort};live.set(id,record);return record;
 }
 async function handle(req,res){
  if(req.method==='GET'&&req.url==='/state')return json(res,200,{instance,active:[...live.values()].map(x=>x.row),recent,draining});
  if(req.method!=='POST'||!['/drain','/cancel'].includes(req.url))return json(res,404,{error:'not_found'});
  let args;
  try{
   let chunks=[],size=0;
   for await(const chunk of req){size+=chunk.length;if(size>4096)return json(res,413,{error:'size'});chunks.push(chunk)}
   args=JSON.parse(Buffer.concat(chunks).toString());
   if(!args||typeof args!=='object'||Array.isArray(args))throw Error();
  }catch{return json(res,400,{error:'invalid_json'})}
  if(req.url==='/drain'){
   if(typeof args.draining!=='boolean')return json(res,400,{error:'draining_required'});
   draining=args.draining;return json(res,200,{ok:true,instance,draining,active:live.size});
  }
  if(args.instance!==instance)return json(res,409,{error:'stale_instance'});
  const ref=live.get(args.id);
  if(!ref)return json(res,404,{error:'not_active'});
  if(now()-ref.row.start<60000)return json(res,409,{error:'too_young'});
  ref.finish('cancelled',499,'operator');ref.abort();
  return json(res,200,{ok:true,instance,id:args.id});
 }
 function snapshot(project){
  return {active:Array.from(live.values(),ref=>project(ref.row)),recent:recent.map(project)};
 }
 return {register,handle,snapshot,get draining(){return draining},drain(){draining=true}};
}

// Parse only timing and numeric usage metadata. Forward the wire bytes untouched; skip oversized lines.
function observeSSE(record,markTerminal){
 const decoder=new StringDecoder('utf8');let buf='',skip=false;
 function line(v){
  if(!v.startsWith('data:'))return;
  try{const x=JSON.parse(v.slice(5));if(!x?.type)return;
   record.event(x);if(terminal.has(x.type))markTerminal(x.type);
  }catch{} // Not JSON, or [DONE]. Never copy raw content into state.
 }
 return new Transform({transform(chunk,enc,cb){
  const lines=(buf+decoder.write(chunk)).split('\n');buf=lines.pop();
  for(const v of lines){if(!skip)line(v);skip=false}
  if(buf.length>1048576){buf='';skip=true}
  cb(null,chunk);
 },flush(cb){if(!skip)line(buf+decoder.end());cb()}});
}
function preference(body, model, config){
 if(config.standalone)return {route:config.modeFor?.(model)??config.profile.transport,test:false};
 if(!config.ctl)return {route:'auto',test:false};
 const marker=body?.prompt_cache_key;
 if(typeof marker==='string'&&marker.startsWith('veyra-')&&/-(ws|sse)$/.test(marker)){
  delete body.prompt_cache_key;
  const match=/^veyra-(\d{13})-([a-f0-9]{32})-([a-f0-9]{64})-(ws|sse)$/.exec(marker);
  if(!match||!model||body.model!==model)return {reject:true};
  const [,stamp,nonce,mac,route]=match,now=config.now();
  if(Math.abs(Number(stamp)-now)>60000)return {reject:true};
  try{
   const secret=fs.readFileSync(config.keyFile,'utf8').trim();
   if(!secret)return {reject:true};
   const expected=createHmac('sha256',secret).update(`${stamp}-${nonce}-${route}-${model}`).digest();
   if(!timingSafeEqual(expected,Buffer.from(mac,'hex')))return {reject:true};
   for(const [n,until] of config.used)if(until<now)config.used.delete(n);
   if(config.used.has(nonce)||config.used.size>=8192)return {reject:true};
   config.used.set(nonce,Number(stamp)+60000);
   return {route,test:true,strip:true,nonce};
  }catch{return {reject:true}}
 }
 let route='auto';
 try{const v=JSON.parse(fs.readFileSync(config.modes,'utf8'))[model];if(['sse','ws','chat'].includes(v))route=v}catch{}
 return {route,test:false};
}
function createBridge(config={}){
 const profile=config.profile;
 const apiBase=profile?.baseUrl||'https://ovone.ai/v1';
 const models=profile?new Set(profile.models):defaultModels;
 const cooldown=new Map(),pool=chains();let active=0;
 const state=controlState(config.now,config.onFinish),settings={modes:MODES,now:Date.now,used:new Map(),...config};
 const fetchUp=config.fetch||fetch,WS=config.WebSocket||WebSocket;
 async function serve(req,res){
  const path=req.url,id=randomUUID();res.setHeader('X-Veyra-Bridge-Id',id);
  if(req.method==='GET'&&path==='/ready')return res.end('ok');
  if(!/^\/v1\/[a-zA-Z0-9_./-]+(\?[^#]*)?$/.test(path)||path.includes('..'))return fail(res,404);
  const auth=req.headers.authorization;
  if(!/^Bearer \S+$/i.test(auth||''))return fail(res,401);
  if(state.draining)return fail(res,503);
  const ac=new AbortController();
  function abort(){ac.abort();if(!res.destroyed)fail(res,499)}
  const record=state.register(id,abort),{row,finish}=record;
  res.on('close',()=>{if(!res.writableEnded){finish('cancelled',499,'client_closed');ac.abort()}});
  const error=(code,reason)=>{finish('failed',code,reason);if(!res.destroyed)fail(res,code)};
  try{
   const chunks=[];
   for await(const chunk of req){row.bytesIn+=chunk.length;if(row.bytesIn>MAX_BODY)return error(413,'body_too_large');chunks.push(chunk)}
   if(ac.signal.aborted)return;
   let raw=Buffer.concat(chunks),body;try{body=JSON.parse(raw)}catch{}
   const m=body?.model;
   if(typeof m==='string'&&/^[\w./:-]{1,140}$/.test(m))row.model=!settings.standalone&&m.startsWith(provider+'/')?m.slice(provider.length+1):m;
   if(profile&&(path!=='/v1/responses'||req.method!=='POST'||!m||!models.has(m)))return error(403,'model_not_configured');
   if(settings.standalone)row.acceptedModel=m;
   if(settings.standalone&&settings.tasks&&req.headers['x-veyra-ticket']){
    const identity=hash([settings.storeId||row.instance,apiBase,profile?.id,auth,req.headers['openai-project'],req.headers['openai-organization']]);
    row.task=settings.tasks.claim(req.headers['x-veyra-ticket'],identity,body.input);
    if(!row.task)return error(400,'invalid_task_ticket');
    row.repeated=row.task.repeated;delete row.task.repeated;
   }
   const pref=preference(body,row.model,settings);
   if(profile&&!settings.standalone&&!pref.test&&pref.route==='auto')pref.route=profile.transport;
   if(pref.reject)return error(403,'test_rejected');
   if(pref.strip)raw=Buffer.from(JSON.stringify(body));
   row.test=pref.test;
   if(pref.test)row.probeNonce=pref.nonce;
   const eligible=req.method==='POST'&&path==='/v1/responses'&&body?.stream===true&&!body.background&&
      !body.previous_response_id&&!body.conversation&&Array.isArray(body.input);
   async function httpFallback(reason){
    if(res.headersSent||res.destroyed||ac.signal.aborted)return;
    Object.assign(row,{stage:'connecting',transport:'sse',mode:'full',remap:false,reason,usage:null});
    const headers={authorization:auth};
    for(const k of ['content-type','accept','openai-beta','user-agent','openai-organization','openai-project','session_id','x-client-request-id','idempotency-key'])if(req.headers[k])headers[k]=req.headers[k];
    const data=['GET','HEAD'].includes(req.method)?undefined:raw;
    const pending=fetchUp(apiBase+path.slice(3),{method:req.method,headers,body:data,signal:AbortSignal.any([ac.signal,AbortSignal.timeout(900000)]),redirect:'manual'});
    row.sentVia='http';row.stage='sent';row.bytesOut=data?.length||0;
    if(settings.ctl)res.setHeader('X-Veyra-Bridge-Transport','sse');
    const up=await pending;
    if(ac.signal.aborted)return;
    const h={};for(const [k,v] of up.headers)if(!['connection','transfer-encoding','content-encoding','content-length','set-cookie','keep-alive','x-veyra-bridge-id','x-veyra-bridge-transport'].includes(k))h[k]=v;
    if(settings.standalone)h['x-veyra-bridge-transport']=/text\/event-stream/i.test(up.headers.get('content-type')||'')?'sse':'http';
     res.writeHead(up.status,h);row.status=up.status;
    if(!settings.standalone&&(models.has(m)||pref.test))console.log('http',row.model,reason,up.status,...(settings.ctl?['sse',id]:[]));
    let last='';const sse=/text\/event-stream/i.test(up.headers.get('content-type')||'');
    if(up.body){const source=Readable.fromWeb(up.body);source.on('error',()=>finish('failed',502,'upstream_stream'));
     if(sse)row.sentVia='sse';
     if(sse)await pipeline(source,observeSSE(record,k=>{last=k}),res);
     else await pipeline(source,res);
    }else res.end();
    const incomplete=sse&&path==='/v1/responses'&&body?.stream===true&&!last;
    const ok=up.ok&&!incomplete&&(!last||last==='response.completed');
    finish(ok?'completed':'failed',up.status,ok?reason:!up.ok?'upstream_http':last||'incomplete_stream');
   }
   const useWS=pref.route==='ws'||(models.has(m)&&pref.route==='auto');
   if(pref.test&&pref.route==='ws'&&(!eligible||active>=32))return error(503,'test_ws_unavailable');
   if(!eligible||!useWS||active>=32||(!pref.test&&cooldown.get(m)>Date.now())){
    row.fullReason=!eligible?'ineligible':!useWS?'forced_http':active>=32?'capacity':'cooldown';
    if(settings.standalone&&eligible&&useWS)row.fallback=active>=32?'capacity':'cooldown';
    return await httpFallback(pref.route==='sse'?'sse':'pass');
   }
   const {stream,input,stream_options,...opts}=body;
   const scope=hash([row.instance,row.task?.group,apiBase,profile?.id,auth,{...opts,tool_choice:undefined},req.headers['openai-project'],req.headers['openai-organization'],req.headers.session_id,pref.test]);
   const memo=[];let s=take(scope,input,row,memo,pool);const delta=!!s;
    const previous=delta?s.requestId:null;
   const data=delta?{...opts,input:s.nextInput,previous_response_id:s.id}:{...opts,input};
   const payload=JSON.stringify({...data,type:'response.create'});
   Object.assign(row,{stage:'connecting',transport:'ws',mode:delta?'delta':'full',remap:!!s?.mapped});
   if(settings.ctl||settings.standalone)res.setHeader('X-Veyra-Bridge-Transport','ws');
   if(!s)s={ws:new WS(apiBase.replace(/^https:/,'wss:')+'/responses',{headers:{Authorization:auth,'OpenAI-Beta':'responses_websockets=2026-02-06',...Object.fromEntries(['session_id','openai-project','openai-organization'].filter(k=>req.headers[k]).map(k=>[k,req.headers[k]]))}})};
   s.nextInput=null;const normalize=toolEvents();const ws=s.ws;let settled=false,sent=false,visible=false;
   if(delta)pool.busy.add(s.index);
    active++;let timer=setTimeout(()=>fallback('open_timeout'),8000);
   function end(){if(delta)pool.busy.delete(s.index);settled=true;clearTimeout(timer);active--;ac.signal.removeEventListener('abort',cancel)}
   function cancel(){if(!settled){end();drop(s)}}ac.signal.addEventListener('abort',cancel);
   function fallback(why){
    if(settled)return;end();drop(s);
    if(visible||sent&&why!=='missing'||pref.test){if(!settings.standalone&&models.has(m))console.log('interrupted',m,why);return error(502,why)}
    if(!sent)cooldown.set(m,Date.now()+30000);
    delete row.diffKind;delete row.diffIndex;delete row.toolBytesDelta;
    row.fullReason=why==='missing'?'previous_response_missing':'ws_fallback';row.fallback=why;httpFallback(why).catch(()=>error(502,'fallback_failed'));
   }
   function send(){if(settled)return;clearTimeout(timer);timer=setTimeout(()=>fallback('timeout'),900000);
    try{ws.send(payload);sent=true;row.sentVia='ws';row.stage='sent';row.bytesOut=Buffer.byteLength(payload)}catch{fallback('write')}}
   ws.onerror=()=>fallback('error');ws.onclose=()=>fallback('close');
   ws.onmessage=e=>{
    if(settled)return;let x;try{x=JSON.parse(e.data)}catch{return fallback('format')}
    const k=x?.type;if(typeof k!=='string'||!/^[a-zA-Z0-9._-]+$/.test(k))return fallback('format');
    if(k==='error'&&!visible&&delta&&['previous_response_not_found','previous_response_id_not_found'].includes(x.error?.code||x.code))return fallback('missing');
    record.event(x);if(k==='response.upstream_started')return;
    if(!visible){res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache','x-accel-buffering':'no'});visible=true;row.status=200}
    for(const ev of normalize(x))res.write('event: '+ev.type+'\ndata: '+JSON.stringify(ev)+'\n\n');
    if(res.writableLength>8388608)return fallback('slow');
    if(terminal.has(k)){
     end();const r=x.response;
     if(k==='response.completed'&&previous)row.parentId=previous;
     finish(k==='response.completed'?'completed':'failed',200,k);
     if(!settings.standalone&&(models.has(m)||pref.test))console.log('ws',row.model,delta?'delta':'full',row.bytesIn,row.bytesOut,k,settings.now()-row.start,r?.usage?.input_tokens_details?.cached_tokens||0,s.mapped?'remap':'exact',...(settings.ctl?['ws',id]:[]));
     if(k==='response.completed'&&Array.isArray(r?.output)&&r.output.at(-1)?.id){try{s.requestId=id;save(s,scope,input.concat(r.output),r.id,r.output,opts.tools,memo,pool)}catch{drop(s)}}else drop(s);
     res.end();
    }
   };
   if(delta)send();else ws.onopen=send;
  }catch{error(502,'upstream_error')}
 }
 const server=http.createServer((req,res)=>serve(req,res).catch(()=>fail(res,502)));
 const ctl=settings.ctl?http.createServer((req,res)=>state.handle(req,res).catch(()=>res.destroy())):null;
 function listen(port=19082){
  const start=()=>server.listen(port,settings.host||'127.0.0.1');
  if(!ctl)return start();
  if(!require('node:path').isAbsolute(settings.ctl))throw Error('BRIDGE_CTL must be an absolute filesystem path');
  // Parent directory ownership and lifecycle managed by systemd. Never unlink
  // a socket that may be serving another instance. Deny access until chmod.
  const mask=process.umask(0o117);
  try{ctl.listen(settings.ctl,()=>{fs.chmodSync(settings.ctl,0o660);start()})}finally{process.umask(mask)}
 }
 function close(){state.drain();ctl?.close();server.close(()=>{for(const s of pool.idle.values())drop(s)})}
 return {server,ctl,listen,close,snapshot:state.snapshot};
}
if(require.main!==module)module.exports={take,save,drop,toolEvents,argHash,createBridge};else{
 const profile=require('./providers.cjs').loadProfile(process.env,fs.readFileSync);
 const app=createBridge({profile,ctl:process.env.BRIDGE_CTL,keyFile:process.env.BRIDGE_TEST_KEY_FILE});
 app.listen(process.env.VEYRA_WS_PORT==='19083'?19083:19082);
 process.on('SIGTERM',()=>{app.server.once('close',()=>process.exit(0));app.close()});
}

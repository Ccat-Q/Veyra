'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createBridge}=require('../bridge.cjs');
const {telemetry}=require('../telemetry.cjs');
const {randomUUID}=require('node:crypto');
if(process.env.VEYRA_CODEX_FIXTURE!=='1'||Object.keys(os.networkInterfaces()).some(n=>n!=='lo'))throw Error('Run only through qa91/codex.sh');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'veyra-codex-'));
const proof=randomUUID(),rows=[],requests=[];
const sse=process.argv.includes('--sse'),missing=process.argv.includes('--missing');
assert(!(sse&&missing));
fs.writeFileSync(path.join(root,'sample.txt'),proof);
const tool={type:'function_call',id:'fc_fixture',call_id:'call_fixture',name:'exec_command',arguments:JSON.stringify({cmd:'cat sample.txt'}),status:'completed'};
const answer={type:'message',id:'msg_fixture',role:'assistant',status:'completed',content:[{type:'output_text',text:'fixture verified',annotations:[]}]};
function reply(body){
 const count=requests.push(body);
 if(missing&&count===2)return [{type:'error',error:{code:'previous_response_not_found'}}];
 const n=count===3&&missing?2:count;
 if(n>2)throw Error('Unexpected request');
 const item=n===1?tool:answer;
 const response={object:'response',id:`resp_fixture_${n}`,model:'gpt-5',status:'completed',output:[item],usage:{input_tokens:1000,output_tokens:20,total_tokens:1020,input_tokens_details:{cached_tokens:0},output_tokens_details:{reasoning_tokens:0}}};
 return [{type:'response.created',response:{...response,status:'in_progress',output:[]}},
  {type:'response.output_item.added',item:{...item,status:'in_progress',...(n===2?{content:[]}:{arguments:''})},output_index:0},
  ...(n===2?[{type:'response.output_text.delta',item_id:item.id,output_index:0,content_index:0,delta:item.content[0].text}]:[]),
  {type:'response.output_item.done',item,output_index:0},{type:'response.completed',response}];
}
class MockWS {
 constructor(){this.readyState=0;setImmediate(()=>{this.readyState=1;this.onopen()})}
 send(payload){const events=reply(JSON.parse(payload));setImmediate(()=>{for(const event of events)this.onmessage?.({data:JSON.stringify(event)})})}
 close(){this.readyState=3}
}
async function run(){
 const bridge=createBridge({standalone:true,profile:{baseUrl:'https://fixture.invalid/v1',models:['gpt-5'],transport:sse?'sse':'auto',id:'codex-fixture'},WebSocket:MockWS,fetch:async(_,init)=>new Response(reply(JSON.parse(init.body)).map(x=>`data: ${JSON.stringify(x)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}}),onFinish:r=>rows.push(telemetry(r))});
 bridge.listen(0);await once(bridge.server,'listening');
 try{
  const base=`http://127.0.0.1:${bridge.server.address().port}/v1`;
  const args=['exec','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--model','gpt-5','--json'];
  for(const field of ['model_provider="localfixture"','model_providers.localfixture.name="Veyra fixture"',`model_providers.localfixture.base_url="${base}"`,'model_providers.localfixture.wire_api="responses"','model_providers.localfixture.env_key="FIXTURE_KEY"','model_providers.localfixture.request_max_retries=0','model_providers.localfixture.stream_max_retries=0'])args.push('-c',field);
  args.push('Read sample.txt using the shell tool and report the result.');
  const child=spawn('/usr/local/bin/codex',args,{cwd:root,timeout:30000,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:root,CODEX_HOME:root,FIXTURE_KEY:'fixture',LANG:'C.UTF-8'},stdio:['ignore','pipe','pipe']});
  let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
  const [code]=await once(child,'close');
  assert.equal(code,0,`Codex exited with ${code}; stderr length ${err.length}`);
  assert.equal(requests.length,missing?3:2);
  assert(requests[0].tools.some(t=>t.name===tool.name));
  if(!sse){
   assert.equal(requests[1].previous_response_id,'resp_fixture_1');
   assert.equal(requests[1].input.length,1);
  }
  if(sse||missing){
   assert(!requests.at(-1).previous_response_id);
   assert(requests.at(-1).input.some(i=>i.type==='function_call'&&i.call_id===tool.call_id));
  }
  const result=requests.at(-1).input.find(i=>i.type==='function_call_output'&&i.call_id===tool.call_id);
  assert(result&&JSON.stringify(result.output).includes(proof),'Tool output missing the per-run proof');
  assert(out.includes('fixture verified'));assert.equal(rows.length,2);assert(rows.every(r=>r.stage==='completed'));
  assert(!JSON.stringify(rows).includes(proof));
  assert.deepEqual(rows.map(r=>[r.transport,r.mode]),[[sse?'sse':'ws','full'],sse||missing?['sse','full']:['ws','delta']]);
  assert.equal(rows[1].fallback,missing?'missing':null);
  const commands=out.trim().split('\n').map(line=>JSON.parse(line)).filter(x=>x.type==='item.completed'&&x.item?.type==='command_execution');
  assert.equal(commands.length,1,'Expected exactly one completed shell command');
  console.log('Codex tool proof verified once:',rows.map(r=>[r.transport,r.mode,r.fallback]));
 }finally{bridge.close()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});

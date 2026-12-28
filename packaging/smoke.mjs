import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as lightweight from 'veyra/client';

const require = createRequire(import.meta.url);
assert.deepEqual(Object.keys(lightweight), ['createVeyra']);
assert(!Object.keys(require.cache).some(name => name.endsWith('/engine.cjs')));
const root = await import('veyra');
const { createEmbeddedVeyra } = await import('veyra/embedded');
assert.equal(root.createVeyra,lightweight.createVeyra);
assert.equal(root.createEmbeddedVeyra,createEmbeddedVeyra);
await assert.rejects(import('veyra/engine.cjs'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
const payload = {model:'fixture',input:[{role:'user',content:'test input'}]};
const terminal = {type:'response.completed',response:{id:'resp_mock',output:[],usage:{input_tokens:42,output_tokens:5}}};
const calls = [];
globalThis.WebSocket = class { constructor() { throw Error('Unexpected WebSocket'); } };
globalThis.fetch = async (url, init) => {
  calls.push(String(url));
  assert.equal(init.method,'POST');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('authorization'),'Bearer fixture');
  assert(!headers.has('x-veyra-ticket'));
  assert.deepEqual(JSON.parse(init.body),{...payload,stream:true});
  const bridge = calls.length===1;
  return new Response(`data: ${JSON.stringify(terminal)}\n\n`, {headers:{
    'content-type':'text/event-stream',
    ...(bridge ? {'x-veyra-bridge-id':'fixture-id','x-veyra-bridge-transport':'ws'} : {}),
  }});
};
const client = root.createVeyra({apiKey:'fixture'});
const bridged = await client.responses.stream(payload);
assert.equal(bridged.transport,'ws');
assert.deepEqual(await Array.fromAsync(bridged.events),[terminal]);
const agent = createEmbeddedVeyra({apiKey:'fixture',baseURL:'https://fixture.invalid/v1',models:['fixture'],transport:'sse'});
try {
  const branch = agent.tasks.create({budget:50}).branch();
  const embedded = await branch.responses.stream(payload);
  assert.equal(embedded.transport,'sse');
  assert.deepEqual(await Array.fromAsync(embedded.events),[terminal]);
  assert.equal(branch.health().alerts[0].kind,'budget');
  const packet = branch.checkpoint({goal:'Validate installed SDK',next:'Read the report'});
  assert.equal(packet.schema_version,'veyra.handoff.v1');
  assert.equal(packet.requires_review,true);
  assert.equal(packet.window.completed,1);
  assert.equal(agent.recent()[0].id,embedded.id);
} finally { agent.close(); }
assert.deepEqual(calls,['http://127.0.0.1:19082/v1/responses','https://fixture.invalid/v1/responses']);
console.log('Installed SDK: isolated client, embedded SSE, health and checkpoint passed');

const options = {apiKey:'fixture',baseURL:'https://fixture.invalid/v1',models:['fixture']};
const answer = {type:'message',role:'assistant',id:'msg_fixture',content:[{type:'output_text',text:'ok'}]};
const first = payload.input;
const second = [...first,answer,{role:'user',content:'continue'}];
const third = [...second,answer,{role:'user',content:'finish'}];
const frames = [], fallback = [];
let sockets = 0;
globalThis.WebSocket = class {
  constructor() {
    sockets++;
    this.readyState=0;
    setImmediate(()=>{this.readyState=1;this.onopen()});
  }
  send(data) {
    const n=frames.push(JSON.parse(data));
    const event=n===3 ? {type:'error',error:{code:'previous_response_not_found'}} :
      {type:'response.completed',response:{id:'resp_'+n,output:[answer]}};
    setImmediate(()=>this.onmessage({data:JSON.stringify(event)}));
  }
  close(){this.readyState=3}
};
globalThis.fetch = async (_,init)=>{
  fallback.push(JSON.parse(init.body));
  return new Response(`data: ${JSON.stringify(terminal)}\n\n`,{headers:{'content-type':'text/event-stream'}});
};
const auto = createEmbeddedVeyra(options);
try {
  const branch = auto.tasks.create().branch();
  for(const input of [first,second,third]) {
    const run = await branch.responses.stream({...payload,input},{signal:AbortSignal.timeout(5000)});
    assert.equal((await Array.fromAsync(run.events)).at(-1).type,'response.completed');
  }
  assert.equal(sockets,1);
  assert.deepEqual(frames.map(f=>f.previous_response_id),[undefined,'resp_1','resp_2']);
  assert.deepEqual(frames.map(f=>f.input),[first,second.slice(-1),third.slice(-1)]);
  assert.deepEqual(fallback,[{...payload,input:third,stream:true}]);
  const rows=branch.recent().reverse();
  assert.deepEqual(rows.map(r=>[r.transport,r.mode,r.fallback]),[['ws','full',null],['ws','delta',null],['sse','full','missing']]);
  assert.equal(rows[1].parentId,rows[0].id);
  assert.equal(rows[2].parentId,null);
  assert.equal(rows[2].task.parent,rows[1].task.turn);
} finally { auto.close(); }

const signals=[];
globalThis.fetch = async (_,init)=>{
  signals.push(init.signal);
  const body=new ReadableStream({start(c){
    c.enqueue(new TextEncoder().encode('data: {"type":"response.created"}\n\n'));
    init.signal.addEventListener('abort',()=>c.error(Error('cancelled')),{once:true});
  }});
  return new Response(body,{headers:{'content-type':'text/event-stream'}});
};
const cancellable=createEmbeddedVeyra({...options,transport:'sse'});
try {
  const run=await cancellable.responses.stream(payload,{signal:AbortSignal.timeout(5000)});
  assert.equal((await run.events.next()).value.type,'response.created');
  const stopped=assert.rejects(run.events.next());
  run.cancel();
  await stopped;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(signals.length,1);
  assert.equal(signals[0].aborted,true);
  assert.equal(cancellable.recent()[0].stage,'cancelled');
} finally { cancellable.close(); }
console.log('Installed SDK: WS full, delta, missing-state fallback and cancellation passed');

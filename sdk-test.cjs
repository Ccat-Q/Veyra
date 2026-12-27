const test=require('node:test'),assert=require('node:assert/strict');
const {once}=require('node:events');
const {createServer}=require('node:http');
const {createVeyra}=require('./sdk/index.mts');

async function fixture(t,handle){
 const server=createServer(handle);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.close();server.closeAllConnections()});
 return createVeyra({apiKey:'synthetic',baseURL:`http://127.0.0.1:${server.address().port}/v1/`});
}
const request={model:'example',input:'hello'};
test('SDK rejects insecure or ambiguous endpoints',()=>{
 for(const baseURL of ['http://example.com/v1','https://example.com/not-v1','https://example.com/v1?q=1','https://user@example.com/v1']){
  assert.throws(()=>createVeyra({apiKey:'synthetic',baseURL}),TypeError);
 }
});
test('SDK never follows redirects or retries a rejected or malformed response',async t=>{
 let calls=0;
 const client=await fixture(t,(req,res)=>{
  const code=[307,503,200][calls++];
  res.writeHead(code||400,{location:'/next','content-type':'application/json'});res.end('private upstream payload');
 });
 for(const expected of [/fetch failed/,/Veyra HTTP 503/,/Invalid Veyra stream/]){
  await assert.rejects(client.responses.stream(request),e=>expected.test(e.message)&&!e.message.includes('private'));
 }
 assert.equal(calls,3);
});
test('SDK cancels an unconsumed stream and does not send an already aborted request',{timeout:5000},async t=>{
 let calls=0,closed;
 const client=await fixture(t,(req,res)=>{
  calls++;closed=once(res,'close');
  res.writeHead(200,{'content-type':'text/event-stream','x-veyra-bridge-id':'demo','x-veyra-bridge-transport':'ws'});
  res.write(': waiting\n\n');
 });
 await assert.rejects(client.responses.stream(request,{signal:AbortSignal.abort()}),{name:'AbortError'});
 const stream=await client.responses.stream(request);
 stream.cancel();await closed;
 assert.equal(calls,1);
});

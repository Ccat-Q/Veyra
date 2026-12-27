'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMagpie}=require('./magpie-adapter.cjs');
const {once}=require('node:events');
const blocked=['archive','provider','providerPreview','route','rollback','restart','cancel','quote','run','stop'];
test('observation does not read ops, archives, credentials or provider settings',async()=>{
 const calls=[];
 const a=createMagpie({access:'observe',rpc:(socket,body)=>{calls.push(body);return {stats:{},rows:[{archive:true}],extra:'private'}},fetchImpl:()=>assert.fail()});
 assert.throws(()=>createMagpie({access:'observer'}));
 const result=await a.state(15);assert.equal(result.rows[0].archive,false);assert(!result.extra);
 for(const op of [...blocked,'unknown','constructor'])assert.throws(()=>a.requireAccess(op),{status:403});
 assert.throws(()=>a.archive('any'),{status:403});assert.throws(()=>a.change('restart',{}),{status:403});
 await assert.rejects(a.list('x'),{status:403});await assert.rejects(a.prices('x','model'),{status:403});
 assert.deepEqual(calls,[{op:'state',minutes:15}]);
});
test('management adapter limits RPC payloads and forwards only Magpie session',async()=>{
 const calls=[];const a=createMagpie({rpc:(socket,body)=>calls.push(body),fetchImpl:async(url,opts)=>{assert.equal(opts.headers.cookie,'magpie_web_3430=fixture');assert.equal(opts.redirect,'manual');return {status:200}}});
 assert(await a.auth(a.session('unrelated=1; magpie_web_3430=fixture; other=2')));
 assert.equal(await a.auth(a.session('unrelated=1')),false);
 assert.equal(await createMagpie({fetchImpl:async()=>{throw Error()}}).auth('test'),false);
 a.change('route',{model:'m',mode:'ws',version:1,unit:'not-allowed'});a.change('restart',{command:'not-allowed'});
 assert.deepEqual(calls,[{op:'route',model:'m',mode:'ws',version:1},{op:'restart'}]);
});
test('observe HTTP API requires login, rejects direct writes and archive before RPC',async t=>{
 const fetchLocal=global.fetch;const previous={...process.env};
 process.env.VEYRA_ACCESS='observe';process.env.VEYRA_ORIGIN='https://example.org';
 global.fetch=async(url,opts)=>{assert.equal(url,'http://127.0.0.1:9080/api/state');assert.equal(opts.method,'HEAD');return {status:200}};
 const panel=require('./server.cjs');
 t.after(()=>{panel.close();global.fetch=fetchLocal;for(const key of ['VEYRA_ACCESS','VEYRA_ORIGIN']){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key]}});
 panel.listen(0,'127.0.0.1');await once(panel,'listening');
 const base=`http://127.0.0.1:${panel.address().port}/veyra/`;
 assert.equal((await fetchLocal(base+'api/state')).status,401);
 const headers={cookie:'magpie_web_3430=fixture',origin:process.env.VEYRA_ORIGIN,'content-type':'application/json'};
 assert.equal((await fetchLocal(base,{headers})).status,200);
 for(const op of blocked){const r=await fetchLocal(base+'api/'+op,{method:op==='archive'?'GET':'POST',headers});assert.equal(r.status,403);assert.equal((await r.json()).error,'当前数据源不支持此操作')}
});

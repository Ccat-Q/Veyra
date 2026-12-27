'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {catalog,validate,importPreview,snapshot,loadProfile}=require('./providers.cjs');
const item={id:'example',name:'示例',baseUrl:'https://api.example.com/v1',enabled:true,transport:'auto',credentialRef:'key-slot-1',models:['a','b']};
test('independent catalog: writes check version, duplicate creation, binding and disable',()=>{
 const db=new DatabaseSync(':memory:'),c=catalog(db);const create={op:'save',version:0,create:true,item};
 c.change(create);assert.throws(()=>c.change(create),{status:409});assert.throws(()=>c.change({...create,version:1}),{status:409});
 const pinned=catalog(db,'example');assert.throws(()=>pinned.change({version:1,op:'delete',id:'example'}),{status:409});
 const disable={op:'save',version:1,item:{...item,enabled:false}};assert.throws(()=>pinned.change(disable),{status:409});
 c.change(disable);assert.throws(()=>snapshot(c.state().items,item.id));c.change({version:2,op:'delete',id:item.id});assert.deepEqual(c.state().items,[]);db.close();
});
test('preview only: no keys, ignored disabled models, no bridge self-reference',async()=>{
 const source={providers:[{...item,key:'NEVER',responses:'http://127.0.0.1:19082/v1',models:[{id:'a',key:'NEVER'},{id:'b',on:false}]},null]};
 for(const mode of ['magpie','json']){
  const result=await importPreview({source:mode,data:source},async()=>source);
  assert.deepEqual(result,{skipped:1,items:[{...item,baseUrl:'',enabled:false,credentialRef:'',models:['a']}]});
 }
 await assert.rejects(importPreview({source:'magpie'},async()=>{throw Error('NEVER')}),{status:502});
});
test('API root and reference validation',()=>{
 for(const baseUrl of ['http://api.example.com','https://user:pass@example.com','https://api.example.com/?key=abc','https://127.0.0.1','https://example.com/v1/responses','https://host.local','https://example.org/../v1'])assert.throws(()=>validate({...item,baseUrl}));
 for(const credentialRef of ['../file','sk-not-an-alias'])assert.throws(()=>validate({...item,credentialRef}));
 assert.deepEqual(validate({...item,key:'NEVER'}),item);
});
test('profile activation requires explicit endpoint approval and matching ID',()=>{
 const data=snapshot([item],item.id),read=()=>JSON.stringify(data);assert(!('credentialRef' in data));
 const env={VEYRA_PROFILE:item.id,VEYRA_TRUSTED_BASE:item.baseUrl};assert.deepEqual(loadProfile(env,read),data);
 assert.equal(loadProfile({},read),null);assert.throws(()=>loadProfile({...env,VEYRA_PROFILE:'other'},read));assert.throws(()=>loadProfile({...env,VEYRA_TRUSTED_BASE:'https://different.example.com'},read));
});

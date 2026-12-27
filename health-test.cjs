'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {create} = require('./viewer/health.js');
function row(i, {task, ...extra} = {}) {
  return {instance:'i', model:'m', transport:'ws', mode:'full', stage:'completed',
    task:{group:'a', turn:`t${i}`, parent:i > 1 ? `t${i-1}` : null, attempt:1, orphan:false, ...task},
    ...extra};
}
const usage = (input, cached, output=5) => ({input, cached, output});
test('browser global, no task inference, and isolated instances and groups', () => {
  const source=fs.readFileSync(require.resolve('./viewer/health.js'),'utf8');
  const {add}=vm.runInNewContext(source+'\nVeyraHealth.create()');
  assert.equal(add({}),null);
  assert.equal(add(row(1,{stage:'sent'})),null);
  add(row(1)); add(row(2));
  for (const x of [{instance:'other'}, {task:{group:'b'}}]) {
    const r=add(row(3,x)); assert.equal(r.attempts,1);assert.equal(r.alerts.length,0);
  }
});
test('growth requires both thresholds, paired cache samples require at least 1024 tokens', () => {
  const {add}=create();
  add(row(1,{usage:usage(8192,4096)}));
  assert.deepEqual(add(row(2,{usage:usage(12288,0)})).alerts,[
    {kind:'growth',before:8192,after:12288},{kind:'cache',before:50,after:0}]);
  for(const [a,b] of [[1023,2048],[1024,5119],[10000,14096],[0,5000]]){
    const c=create();c.add(row(1,{usage:usage(a,a)}));
    assert.deepEqual(c.add(row(2,{usage:usage(b,b)})).alerts,[]);
  }
  for(const [a,b] of [[usage(1023,1023),usage(2048,0)],[usage(1024,1024),usage(2048,null)],
    [usage(1024,1100),usage(2048,0)],[null,usage(9000,0)]]){
    const c=create();c.add(row(1,{usage:a}));assert.deepEqual(c.add(row(2,{usage:b})).alerts,[]);
  }
});
test('three full sends and two explicit repeat edges alert once per streak',()=>{
  const {add}=create();
  for(let i=1;i<=10;i++){
    assert.deepEqual(add(row(i,{repeated:i!==1})).alerts,i===3?
      [{kind:'full',before:0,after:3},{kind:'repeat',before:0,after:3}]:[]);
  }
});
test('conflicts, retries, orphaned turns, errors, and model changes interrupt the baseline',()=>{
  for(const change of [{task:{turn:'t1'}},{task:{parent:'other'}},{task:{attempt:2}},
    {task:{orphan:true}},{model:'other'},{stage:'failed'},{stage:'cancelled'}]){
    const {add}=create();add(row(1,{usage:usage(10000,9000)}));
    assert.deepEqual(add(row(2,{...change,usage:usage(30000,0),repeated:true})).alerts,[]);
    assert.deepEqual(add(row(3,{repeated:true})).alerts,[]);
  }
  for(const x of [{mode:'delta'},{transport:'sse'},{fullReason:'forced_http'},{fallback:'missing'}]){
    const {add}=create();add(row(1));add(row(2,x));assert.deepEqual(add(row(3)).alerts,[]);
  }
});
test('budget uses only paired counts across models, including zero; alerts once',()=>{
  const {add}=create(),task={budget:100};
  add(row(1,{task,usage:usage(70,0,0)}));add(row(2,{task,usage:usage(500,0,null)}));
  assert.deepEqual(add(row(3,{task,model:'new',usage:usage(0,0,10)})),{
    attempts:3,coverage:2,input:70,output:10,alerts:[{kind:'budget',before:100,after:80}]});
  for(let i=4;i<=10;i++)assert(!add(row(i,{task,usage:usage(30,0)})).alerts.some(a=>a.kind==='budget'));
});
test('cooldown and bounded branch retention',()=>{
  const {add}=create();
  for(let i=1;i<=6;i++)assert.equal(add(row(i,{mode:'delta',usage:usage(i%2?4096:8192,0)})).alerts.length,[2,6].includes(i)?1:0);
  for(let i=0;i<256;i++)add(row(1,{task:{group:'b'+i}}));
  assert.equal(add(row(7)).attempts,1);
});

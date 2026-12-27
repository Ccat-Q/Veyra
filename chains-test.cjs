'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {build} = require('./viewer/chains.js');
function row(id, parentId = null, fields = {}) {
  return Object.freeze({id, parentId, instance: 'i', model: 'm', transport: 'ws',
    mode: parentId ? 'delta' : 'full', stage: 'completed', ...fields});
}

test('out of order input, window gaps, multiple paths and paired cache weights', () => {
  const a = row('a', null, {usage:{input:100, cached:10}});
  const b = row('b','a',{usage:{input:300, cached:270}});
  const c = row('c','b',{usage:{input:400}});
  const x = row('x','absent'), y = row('y','x');
  const rows = Object.freeze([c, b, a, y, x, row('single')]);
  assert.deepEqual(build(rows), {chains:[
    {rows:[a,b,c], partial:false, coverage:2, cacheRate:0.7},
    {rows:[x,y], partial:true, coverage:0, cacheRate:null}
  ], unlinked:1});
});

test('only matching completed WS links qualify; an invalid parent is not missing', () => {
  for (const bad of [{instance:'z'}, {model:'z'}, {stage:'failed'}, {stage:'cancelled'},
    {transport:'sse'}, {mode:'full'}, {model:''}, {instance:null}, {parentId:null}, {parentId:3}]) {
    assert.deepEqual(build([row('a'),row('b','a',bad),row('c','b')]),{chains:[],unlinked:3});
  }
  for (const bad of [{transport:'sse'}, {stage:'failed'}, {parentId:'other'}]) {
    assert.equal(build([row('a',null,bad),row('b','a'),row('c','b')]).unlinked,3);
  }
  assert.deepEqual(build([]),{chains:[],unlinked:0});
});

test('duplicate, fork, cycle, self-link and malformed rows do not contaminate a valid chain', () => {
  const a = row('__proto__'), b = row('constructor',a.id);
  const conflicts = [null, {}, row('a'),row('a'),row('b','a'),row('c','b'),
    row('d'),row('e','d'),row('f','e'),row('g','e'),row('h','f'),
    row('j','k'),row('k','j'),row('l','l'),row('m','l'),row('n','m'),
    row('s','gone'),row('t','gone'),row('u','s')];
  assert.deepEqual(build([b,...conflicts,a]),{chains:[{rows:[a,b],partial:false,coverage:0,cacheRate:null}],unlinked:conflicts.length});
});

test('unknown or impossible usage is excluded, zero is not missing', () => {
  const values = [{input:0,cached:0}, {input:3,cached:4}, {input:1,cached:-1},
    {input:3,cached:null}, {input:5,cached:'1'}, {input:NaN,cached:0}, {input:1.1,cached:1}];
  const rows = values.map((usage,i)=>row(String(i),i?String(i-1):null,{usage}));
  const [chain] = build(rows).chains;
  assert.equal(chain.coverage,1);assert.equal(chain.cacheRate,null);
  rows.push(row('last','6',{usage:{input:3,cached:0}}));
  assert.equal(build(rows).chains[0].cacheRate,0);
});

test('a 25k row reversed chain requires no recursion', () => {
  const rows = Array.from({length:25000},(_,i)=>row(String(i),i?String(i-1):null)).reverse();
  const result = build(rows);
  assert.equal(result.chains.length,1);assert.equal(result.unlinked,0);
  assert.equal(result.chains[0].rows.at(-1).id,'24999');
});

test('classic browser script exposes VeyraChains without a module loader', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('./viewer/chains.js'),'utf8');
  const browser = vm.createContext({rows:[row('a'),row('b','a')]});
  vm.runInContext(source,browser);
  assert.equal(vm.runInContext('VeyraChains.build(rows).chains.length',browser),1);
});

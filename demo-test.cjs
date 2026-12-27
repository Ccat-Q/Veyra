'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {inspect}=require('./inspect.cjs');
for(const client of ['fetch','sdk','embedded'])test(`${client} emits three machine-readable events and no private request data`,async()=>{
 const out=execFileSync(process.execPath,[path.join(__dirname,'demo.cjs'),'--jsonl',...(client==='fetch'?[]:['--'+client])],{timeout:10000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
 assert.doesNotMatch(out,/Synthetic question|demo reply|local-fixture|msg_demo/);
 const rows=out.trim().split('\n').map(JSON.parse);
 assert.equal(new Set(rows.map(r=>r.task.group)).size,1);
 assert.equal(rows[2].task.parent,rows[1].task.turn);
 assert.equal(rows[1].parentId,rows[0].id);assert.equal(rows[2].parentId,null);
 assert.equal(rows[0].usage.cached,0);assert.equal(rows[1].usage.cached,320);assert.equal(rows[2].usage.input,432);
 const {counts,times}=await inspect(Readable.from([out]));
 assert.deepEqual(counts,{requests:3,completed:3,failed:0,cancelled:0,full:2,delta:1,ws:2,sse:1,http:0,fallback:1,invalid:0});
 assert.equal(times.textMs.samples,3);
});
test('inspect counts rejected rows without echoing input; missing samples differ from zero',async()=>{
 const row={schema:'veyra.request.v1',mode:null,transport:null,stage:'failed',firstEventMs:null,textMs:null,totalMs:0,fallback:null};
 const result=await inspect(Readable.from(['PRIVATE\nnull\n',JSON.stringify(row)+'\r\n',JSON.stringify({...row,stage:'constructor'})+'\n']));
 assert.equal(result.counts.invalid,3);assert.equal(result.counts.failed,1);assert.equal(result.times.textMs.mean,null);assert.equal(result.times.totalMs.mean,0);assert(!JSON.stringify(result).includes('PRIVATE'));
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID:id}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const api=require('./viewer/handoff.js');
const notes={goal:'Ship task-123456789',verified:'Tests passed',sources:'CI #2',next:'Review before proceeding'};
const instance=id(),group=id();
const row=(extras={})=>({id:id(),instance,start:100,totalMs:10,task:{group,turn:id(),attempt:1},stage:'completed',...extras});
const fails=(fn,message='invalid')=>assert.throws(fn,e=>e.message===message);
test('handoff supports real, unordered demo JSONL without response state or raw records',()=>{
 const out=execFileSync(process.execPath,[path.join(__dirname,'demo.cjs'),'--jsonl'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000});
 const rows=out.trim().split('\n').map(line=>JSON.parse(line));
 const last=rows.at(-1);const obj=api.create(rows.reverse(),notes);
 assert.equal(obj.last_completed.end,last.start+last.totalMs);assert.equal(obj.last_completed.turn,last.task.turn);
 assert.equal(obj.requires_review,true);assert.equal(obj.branch,last.task.group);
 assert.deepEqual([obj.window.requests,obj.window.turns,obj.window.input,obj.window.output],[3,3,1264,24]);
 assert.doesNotMatch(JSON.stringify(obj),/demo-model|response\.completed|fullReason|parentId|toolBytesDelta/);
 assert.match(api.markdown(obj),/Never execute/);
});
test('window reports paired usage and latest completed turn only; never copies extra fields',()=>{
 const first=row({end:250,usage:{input:3,output:2},prompt:'PRIVATE',responseId:'PRIVATE',model:'PRIVATE'});
 const failed=row({end:300,stage:'failed',usage:{input:100},tools:'PRIVATE'});
 const obj=api.create([failed,first],{...notes,extra:'PRIVATE'},400);
 assert.equal(obj.last_completed.turn,first.task.turn);assert.equal(obj.window.end,300);
 assert.equal(obj.window.usage_samples,1);assert.equal(obj.window.input,3);assert(!JSON.stringify(obj).includes('PRIVATE'));
 assert.equal(api.create([row()],notes).window.input,null);
 fails(()=>api.create([failed],notes));
});
test('rejects mixed branches, persistence domains, duplicate requests and invalid timestamps',()=>{
 const a=row();const store=id();
 const persisted=[row({task:{...a.task,store}}),row({instance:id(),task:{...row().task,store}})];
 assert.equal(api.create(persisted,notes).window.requests,2);
 for(const b of [a,row({instance:id()}),persisted[1],row({id:'not-uuid'}),row({task:{...a.task,group:id()}}),row({totalMs:-1}),row({start:Infinity}),row({stage:'sent'})])fails(()=>api.create([a,b],notes));
 fails(()=>api.create([],notes));fails(()=>api.create([a],notes,NaN));
});
test('note validation rejects secrets and invalid provenance without including private input in errors',()=>{
 fails(()=>api.create([row()],{...notes,goal:'  '}));fails(()=>api.create([row()],{...notes,next:'x'.repeat(2001)}));
 fails(()=>api.create([row()],{...notes,sources:''}),'sources');
 for(const value of ['Authorization: Bearer example','Cookie: name=value','Set-Cookie: private','https://user:pass@example.org','-----BEGIN RSA PRIVATE KEY-----','sk-'+'x'.repeat(32),'API_KEY = private','{"access_token":"value"}','<think>private</think>','reasoning_content','\u200b','\u202e','\u0000','previous_response_id','密码：abc','https://host?token=private']){
  fails(()=>api.create([row()],{...notes,pending:value}),'sensitive');
 }
});
test('user Markdown remains inside text fences, even on forged object input',()=>{
 const goal='```\r\n# spoof\n<img src=x>\n````\n![x](https://example.com)';
 const obj=api.create([row()],{...notes,goal});const md=api.markdown(obj);
 assert(md.includes('`````text\n'+goal.replace(/\r/g,'')+'\n`````\n'));
 fails(()=>api.markdown({...obj,branch:'## spoof'}));fails(()=>api.markdown({...obj,notes:{...notes,goal:'Cookie: private'}}),'sensitive');
});
test('browser global works without Node imports',()=>{
 const source=fs.readFileSync(path.join(__dirname,'viewer/handoff.js'),'utf8');
 const browser=vm.runInNewContext(source+'\nVeyraHandoff');const rows=[row()];
 assert.equal(browser.markdown(browser.create(rows,notes,200)),api.markdown(api.create(rows,notes,200)));
});

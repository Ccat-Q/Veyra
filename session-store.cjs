'use strict';
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID,randomBytes,createHmac}=require('node:crypto');
const {create}=require('./viewer/health.js');
const day=86400000;
function open(dir,{days=7,now=Date.now}={}){
 if(!Number.isInteger(days)||days<1||days>90)throw Error('VEYRA_RETENTION_DAYS must be 1..90');
 const stat=fs.lstatSync(dir);
 if(!path.isAbsolute(dir)||fs.realpathSync(dir)!==dir||!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077))throw Error('Use a private, owned 0700 session directory');
 const file=path.join(dir,'sessions.sqlite');
 if(fs.existsSync(file)){
  const s=fs.lstatSync(file);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077))throw Error('Unsafe session database permissions');
 }
 const mask=process.umask(0o077);let db;
 try{db=new DatabaseSync(file)}finally{process.umask(mask)}
 db.exec(`PRAGMA busy_timeout=1500; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY,namespace TEXT,secret BLOB);
 CREATE TABLE IF NOT EXISTS branches(identity TEXT PRIMARY KEY,alias TEXT UNIQUE,updated INTEGER,budget INTEGER);
 CREATE TABLE IF NOT EXISTS turns(branch TEXT,identity TEXT,updated INTEGER,metadata TEXT,PRIMARY KEY(branch,identity));
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE,branch TEXT,finished INTEGER,data TEXT);
 CREATE INDEX IF NOT EXISTS by_branch ON events(branch,seq);
 CREATE INDEX IF NOT EXISTS by_time ON events(finished);`);
 db.prepare('INSERT OR IGNORE INTO meta VALUES(1,?,?)').run(randomUUID(),randomBytes(32));
 const {namespace,secret}=db.prepare('SELECT namespace,secret FROM meta WHERE id=1').get();
 const sign=parts=>createHmac('sha256',secret).update(JSON.stringify(parts)).digest('hex');
 const cutoff=()=>now()-days*day;
 const engines=new Map();
 function prune(){
  const cut=cutoff();
  const expired=db.prepare('DELETE FROM events WHERE finished<?').run(cut);
  db.prepare('DELETE FROM turns WHERE updated<?').run(cut);
  db.prepare('DELETE FROM branches WHERE updated<?').run(cut);
  if(expired.changes)engines.clear();
 }
 prune();
 const timer=setInterval(()=>{try{prune()}catch{console.error('Session retention cleanup failed')}},3600000);timer.unref();
 function recover(key){
  const b=db.prepare('SELECT alias,budget FROM branches WHERE identity=? AND updated>=?').get(key,cutoff());
  if(!b)return null;
  const turns=new Map();
  for(const t of db.prepare('SELECT identity,metadata FROM turns WHERE branch=? AND updated>=?').iterate(b.alias,cutoff()))turns.set(t.identity,JSON.parse(t.metadata));
  return {group:b.alias,budget:b.budget??undefined,turns};
 }
 function reserve(key,g,turn,entry){
  const {id,logical,parent,parentAlias,attempts}=entry;
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare('INSERT OR REPLACE INTO branches VALUES(?,?,?,?)').run(key,g.group,now(),g.budget??null);
   db.prepare('INSERT OR REPLACE INTO turns VALUES(?,?,?,?)').run(g.group,turn,now(),JSON.stringify({id,logical,parent,parentAlias,attempts}));
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function append(event){
  const group=event.task?.group;if(!group||event.task.store!==namespace)return null;
  const prior=db.prepare('SELECT data FROM events WHERE id=?').get(event.id);
  if(prior)return JSON.parse(prior.data).health;
  let engine=engines.get(group);
  if(!engine){
   engine=create();
   for(const r of db.prepare('SELECT data FROM events WHERE branch=? AND finished>=? ORDER BY seq').iterate(group,cutoff()))engine.add(JSON.parse(r.data));
  }
  const health=engine.add(event);
  try{db.prepare('INSERT INTO events(id,branch,finished,data) VALUES(?,?,?,?)').run(event.id,group,now(),JSON.stringify({...event,health}))}
  catch(e){engines.delete(group);throw e}
  engines.delete(group);engines.set(group,engine);if(engines.size>256)engines.delete(engines.keys().next().value);
  return health;
 }
 function history(params){
  const group=params.get('group'),before=Number(params.get('before')||0),limit=Number(params.get('limit')||(group?100:50));
  if(!Number.isSafeInteger(before)||before<0||!Number.isInteger(limit)||limit<1||limit>(group?100:50)||group!==null&&!/^[a-f0-9-]{36}$/.test(group))return null;
  const upper=before||Number.MAX_SAFE_INTEGER;
  const records=group?db.prepare('SELECT seq,data FROM events WHERE branch=? AND finished>=? AND seq<? ORDER BY seq DESC LIMIT ?').all(group,cutoff(),upper,limit+1):
   db.prepare('SELECT branch,max(seq) seq,max(finished) last,count(*) requests FROM events WHERE finished>=? GROUP BY branch HAVING max(seq)<? ORDER BY seq DESC LIMIT ?').all(cutoff(),upper,limit+1);
  const next=records.length>limit?records[limit-1].seq:null,items=records.slice(0,limit);
  return group?{rows:items.map(v=>JSON.parse(v.data)),next}:{items:items.map(r=>({group:r.branch,last:r.last,requests:r.requests})),next};
 }
 return {namespace,sign,reserve,recover,append,history,prune,close(){clearInterval(timer);db.close()}};
}
module.exports={open};

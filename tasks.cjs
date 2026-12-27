'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fields=['task','branch','turn','logical','parent'];
const valid=v=>typeof v==='string'&&uuid.test(v);
// Only a trusted local client can allocate a ticket. No request-supplied task metadata.
function registry(now=Date.now){
 const tickets=new Map(),groups=new Map();
 function prune(){
  for(const [key,v] of tickets)if(v.expires<=now())tickets.delete(key);
  for(const [key,v] of groups)if(v.expires<=now())groups.delete(key);
 }
 function issue(v){
  prune();
  if(!v||typeof v!=='object'||Object.keys(v).some(k=>!fields.includes(k))||!fields.slice(0,4).every(k=>valid(v[k]))||
     (v.parent!=null&&(!valid(v.parent)||v.parent===v.turn)))return null;
  if(tickets.size>=1024)return null;
  const ticket=randomUUID();tickets.set(ticket,{...v,expires:now()+60000});return ticket;
 }
 function claim(ticket,scope){
  if(!valid(ticket))return null;
  const v=tickets.get(ticket);tickets.delete(ticket);
  if(!v||v.expires<=now())return null;
  prune();
  const key=JSON.stringify([scope,v.task,v.branch]);let g=groups.get(key);
  if(!g){
   if(groups.size>=256)return null;
   g={group:randomUUID(),turns:new Map()};groups.set(key,g);
  }
  const old=g.turns.get(v.turn);
  if(old&&(old.parent!==(v.parent??null)||old.logical!==v.logical))return null;
  if(!old&&g.turns.size>=512)return null;
  // Freeze the first observation: late parents must not silently reparent retries.
  const parent=v.parent?g.turns.get(v.parent):null;
  if(!old&&Array.from(g.turns.values()).some(t=>t.logical===v.logical))return null;
  const entry=old||{id:randomUUID(),logical:v.logical,parent:v.parent??null,parentAlias:parent?.id??null,attempts:0};
  if(!old)g.turns.set(v.turn,entry);
  g.expires=now()+3600000;
  return {group:g.group,turn:entry.id,attempt:++entry.attempts,parent:entry.parentAlias,orphan:!!v.parent&&!entry.parentAlias};
 }
 return {issue,claim};
}
function start(socket,store){
 const dir=path.dirname(socket),st=fs.lstatSync(dir);
 if(!path.isAbsolute(socket)||fs.realpathSync(dir)!==dir||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)||fs.existsSync(socket))throw Error('Task socket requires a private owned directory and unused absolute path');
 const server=http.createServer({requestTimeout:5000},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'||req.url!=='/tickets')return res.writeHead(404).end();
  try{
   let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>1024)return res.writeHead(413).end()}
   const ticket=store.issue(JSON.parse(raw));if(!ticket)return res.writeHead(400).end();
   res.writeHead(201,{'content-type':'application/json'}).end(JSON.stringify({ticket}));
  }catch{res.writeHead(400).end()}
 });
 const mask=process.umask(0o177);try{server.listen(socket)}finally{process.umask(mask)}
 return server;
}
module.exports={registry,start};

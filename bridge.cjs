'use strict';
const http=require('node:http'),fs=require('node:fs');
const {createEngine,fail,take,save,drop,toolEvents,argHash}=require('./engine.cjs');
function createBridge(settings={}){
 const {execute,state,dispose}=createEngine(settings);
 const server=http.createServer((req,res)=>{
  if(req.method==='GET'&&req.url==='/ready')return res.end('ok');
  execute({path:req.url,method:req.method,headers:req.headers,body:req},res).catch(()=>fail(res,502));
 });
 const ctl=settings.ctl?http.createServer((req,res)=>state.handle(req,res).catch(()=>res.destroy())):null;
 function listen(port=19082){
  const start=()=>server.listen(port,settings.host||'127.0.0.1');
  if(!ctl)return start();
  if(!require('node:path').isAbsolute(settings.ctl))throw Error('BRIDGE_CTL must be an absolute filesystem path');
  // Parent directory ownership and lifecycle managed by systemd. Never unlink
  // a socket that may be serving another instance. Deny access until chmod.
  const mask=process.umask(0o117);
  try{ctl.listen(settings.ctl,()=>{fs.chmodSync(settings.ctl,0o660);start()})}finally{process.umask(mask)}
 }
 function close(){state.drain();ctl?.close();server.close(dispose)}
 return {server,ctl,listen,close,snapshot:state.snapshot};
}
if(require.main!==module)module.exports={take,save,drop,toolEvents,argHash,createBridge};else{
 const profile=require('./providers.cjs').loadProfile(process.env,fs.readFileSync);
 const app=createBridge({profile,ctl:process.env.BRIDGE_CTL,keyFile:process.env.BRIDGE_TEST_KEY_FILE});
 app.listen(process.env.VEYRA_WS_PORT==='19083'?19083:19082);
 process.on('SIGTERM',()=>{app.server.once('close',()=>process.exit(0));app.close()});
}

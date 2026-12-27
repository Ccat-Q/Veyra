'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createBridge}=require('./bridge.cjs');
const transports=['auto','sse','ws'];
function requireConfig(ok,field){if(!ok)throw Error('Invalid or missing '+field)}
function readModes(file,models){
 const modes=JSON.parse(fs.readFileSync(file,'utf8'));
 requireConfig(modes&&typeof modes==='object'&&!Array.isArray(modes)&&Object.entries(modes).every(([m,v])=>models.includes(m)&&transports.includes(v)),'modesFile');
 return modes;
}
function load(file,env=process.env){
 const raw=JSON.parse(fs.readFileSync(file,'utf8'));
 requireConfig(raw&&typeof raw==='object'&&Object.keys(raw).every(k=>['baseUrl','models','port','transport','modesFile','consolePort'].includes(k)),'configuration fields');
 const {baseUrl,models,port=19082,transport='auto',modesFile}=raw;
 const u=typeof baseUrl==='string'&&URL.parse(baseUrl);
 requireConfig(u&&u.protocol==='https:'&&!u.username&&!u.password&&!/[?#\\\s]/.test(baseUrl)&&!/(?:\/responses|\/chat\/completions)\/?$/i.test(u.pathname),'HTTPS API baseUrl');
 requireConfig(Array.isArray(models)&&models.length>0&&models.every(m=>typeof m==='string'&&/^[\w./:-]{1,140}$/.test(m)),'models');
 requireConfig(transports.includes(transport),'transport');
 requireConfig(Number.isInteger(port)&&port>=1&&port<=65535,'port');
 const host=env.VEYRA_LISTEN||'127.0.0.1';
 requireConfig(['127.0.0.1','0.0.0.0'].includes(host),'VEYRA_LISTEN');
 const consolePort=raw.consolePort??0;
 requireConfig(Number.isInteger(consolePort)&&consolePort>=0&&consolePort<=65535&&consolePort!==port,'consolePort');
 const config={consolePort,host,port,profile:{id:'standalone',baseUrl:u.href.replace(/\/$/,''),models,transport}};
 if(modesFile!==undefined){
  requireConfig(typeof modesFile==='string'&&modesFile,'modesFile');
  const modes=readModes(path.resolve(path.dirname(file),modesFile),models);
  config.modeFor=model=>Object.hasOwn(modes,model)?modes[model]:transport;
 }
 return config;
}
function telemetry(row){
 const {id,start,end,stage,status,reason,transport,mode,bytesIn,bytesOut,firstEventMs,reasoningMs,textMs,toolMs,remap}=row;
 return {schema:'veyra.request.v1',id,instance:row.instance,parentId:row.parentId??null,usage:row.usage??null,start,model:row.acceptedModel||null,stage,status,reason,
  transport:row.sentVia||null,mode:row.sentVia?mode:null,fallback:row.fallback||null,remap,
  ...(row.task?{task:row.task,repeated:row.repeated===true}:{}),
  ...(row.health?{health:row.health}:{}),
  ...(row.fullReason?{fullReason:row.fullReason}:{}),
  ...(row.diffKind?{diffKind:row.diffKind}:{}),
   ...(row.diffIndex!=null?{diffIndex:row.diffIndex}:{}),
  ...(row.toolBytesDelta!=null?{toolBytesDelta:row.toolBytesDelta}:{}),
  bytesIn,bytesOut,firstEventMs,reasoningMs,textMs,toolMs,totalMs:end-start};
}
function nativeSnapshot(app){
 return app.snapshot(row=>{
  const v=telemetry(row);
  if(row.end===null){v.totalMs=null;v.status=null;v.mode=row.sentVia?row.mode:null}
  return v;
 });
}
module.exports={load,telemetry,nativeSnapshot};
if(require.main===module){
 const file=process.argv[2];
 if(!file){console.error('Usage: node standalone.cjs <config.json> [--check]');process.exit(2)}
 let config;
 try{config=load(file)}catch(err){console.error(err.message.startsWith('Invalid or missing ')?err.message:'Cannot read configuration or modes JSON');process.exit(2)}
 if(process.argv[3]==='--check'){console.error('Veyra configuration OK');process.exit(0)}
 const socket=process.env.VEYRA_TASK_SOCKET;
 const dir=process.env.VEYRA_SESSION_DIR;
 if(dir&&!socket)throw Error('VEYRA_SESSION_DIR requires VEYRA_TASK_SOCKET');
 const store=dir?require('./session-store.cjs').open(dir,{days:Number(process.env.VEYRA_RETENTION_DAYS??7)}):null;
 const tasks=socket?require('./tasks.cjs').registry(Date.now,store):null;
 const listener=socket?require('./tasks.cjs').start(socket,tasks):null;
 const health=require('./viewer/health.js').create();
 const app=createBridge({...config,tasks,storeId:store?.namespace,standalone:true,onFinish:row=>{
  const event=telemetry(row);
  if(event.task){
   try{row.health=store?store.append(event):health.add(event)}
   catch{console.error('Session write failed; request will not be replayed')}
  }
  process.stdout.write(JSON.stringify(telemetry(row))+'\n');
 }});
 app.server.once('listening',()=>console.error(`Veyra ready at http://${config.host}:${config.port}/v1`));
 const viewer=config.consolePort?require('./native.cjs').native(()=>nativeSnapshot(app),store?.history):null;
 if(viewer){
  const host=process.env.VEYRA_VIEWER_LISTEN==='0.0.0.0'?'0.0.0.0':'127.0.0.1';
  viewer.server.listen(config.consolePort,host,()=>console.error(`Veyra viewer: http://127.0.0.1:${config.consolePort}/`));
 }
 app.listen(config.port);
 let closing=false;
 function stop(){if(!closing){closing=true;listener?.close();viewer?.close();if(store)app.server.once('close',()=>store.close());app.close()}}
 process.on('SIGTERM',stop);process.on('SIGINT',stop);
}

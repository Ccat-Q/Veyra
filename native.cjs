'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
function native(snapshot,history){
 const current=()=>history?{...snapshot(),history:true}:snapshot();
 const clients=new Set();
 const assets=new Map();
 for(const [file,type] of Object.entries({'index.html':'text/html','viewer.js':'text/javascript','receive.js':'text/javascript','handoff.js':'text/javascript','health.js':'text/javascript','chains.js':'text/javascript','log.js':'text/javascript','viewer.css':'text/css'})){
  let body=fs.readFileSync(path.join(__dirname,'viewer',file),'utf8');
  if(file==='index.html')body=body
   .replaceAll('../console/','./')
   .replace("connect-src 'none'","connect-src 'self'; manifest-src 'self'; img-src 'self'")
   .replace('<html lang=', '<html data-native lang=')
   .replace('</head>',`<link rel="manifest" href="./manifest.webmanifest">
    <link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png">
    <link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png"></head>`);
  assets.set(file==='index.html'?'/':'/'+file,{type,body});
 }
 const shared={'shell.js':'text/javascript','style.css':'text/css','manifest.webmanifest':'application/manifest+json','icon-180.png':'image/png','icon-192.png':'image/png','icon-512.png':'image/png'};
 for(const [file,type] of Object.entries(shared)){
  let body=fs.readFileSync(path.join(__dirname,'console',file));
  if(file==='manifest.webmanifest')body=JSON.stringify({...JSON.parse(body),id:'/',start_url:'/',scope:'/'});
  assets.set('/'+file,{type,body});
 }
 const server=http.createServer((req,res)=>{
  const host=req.headers.host;
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; connect-src 'self'; manifest-src 'self'; img-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'");
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host||'')||(req.headers.origin&&req.headers.origin!==`http://${host}`)||['cross-site','same-site'].includes(req.headers['sec-fetch-site']))return res.writeHead(403).end();
  if(req.method!=='GET')return res.writeHead(405).end();
  if(require('./offline.cjs').serveOffline(req.url.slice(1),res,'native'))return;
  const asset=assets.get(req.url);
  if(asset)return res.writeHead(200,{'content-type':asset.type==='image/png'?asset.type:asset.type+';charset=utf-8'}).end(asset.body);
  if(history&&req.url.split('?')[0]==='/history'){
   try{
    const page=history(new URL(req.url,'http://localhost').searchParams);
    if(!page)return res.writeHead(400).end();
    return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(page));
   }catch{return res.writeHead(503).end()}
  }
  if(req.url!=='/events')return res.writeHead(404).end();
  if(clients.size>=12)return res.writeHead(503).end();
  res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
  clients.add(res);res.once('close',()=>clients.delete(res));
  res.write('retry: 3000\ndata: '+JSON.stringify(current())+'\n\n');
 });
 let last='',idle=0;
 const timer=setInterval(()=>{
  if(!clients.size)return;
  const data=JSON.stringify(current());
  const same=data===last;if(same&&++idle<15)return;
  last=data;idle=0;
  for(const res of clients){if(res.writableLength>1048576)res.destroy();else res.write(same?': ping\n\n':`data: ${data}\n\n`)}
 },1000);timer.unref();
 return {server,close(){clearInterval(timer);for(const client of clients)client.end();server.close()}};
}
module.exports={native};

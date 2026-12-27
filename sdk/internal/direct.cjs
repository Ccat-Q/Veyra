'use strict';
const {PassThrough,Readable}=require('node:stream');
const {createEngine}=require('../../engine.cjs');
const {registry}=require('../../tasks.cjs');
const {telemetry}=require('../../telemetry.cjs');

function direct(profile,fixtures={}){
 const tasks=registry();
 const engine=createEngine({...fixtures,tasks,standalone:true,profile});
 const pending=new Set();
 let closed=false;
 function send(init){
  if(closed)throw Error('Veyra client closed');
  const {signal}=init;
  signal.throwIfAborted();
  const output=new PassThrough({highWaterMark:65536});
  pending.add(output);
  const cancel=()=>output.destroy(new DOMException('Request aborted','AbortError'));
  signal.addEventListener('abort',cancel,{once:true});
  return new Promise((resolve,reject)=>{
   output.on('error',reject);
   output.once('close',()=>{
    signal.removeEventListener('abort',cancel);
    pending.delete(output);
    reject(Error('Stream closed before headers'));
   });
   let confirm;
   output.onTerminal=fn=>{confirm=fn};
   const headers=new Headers();
   output.setHeader=(key,value)=>headers.set(key,value);
   output.writeHead=(status,fields)=>{
    output.headersSent=true;
    for(const [k,v] of Object.entries(fields))headers.set(k,v);
    if(status!==200){
     reject(Error('Veyra HTTP '+status));
     output.destroy();
    }else{
     const body=Readable.toWeb(output,{strategy:{highWaterMark:65536,size:chunk=>chunk.byteLength}});
     const response=new Response(body,{status,headers});
     response.confirmTerminal=event=>confirm?.(event);
     resolve(response);
    }
    return output;
   };
   engine.execute({method:'POST',path:'/v1/responses',headers:Object.fromEntries(init.headers),body:[Buffer.from(init.body)]},output)
    .catch(()=>output.destroy(Error('Veyra transport failed')));
  });
 }
 function close(){
  if(closed)return;
  closed=true;
  for(const stream of pending)stream.destroy(new DOMException('Client closed','AbortError'));
  engine.dispose();
 }
 function registerTurn(turn){
  if(closed)throw Error('Veyra client closed');
  const ticket=tasks.issue(turn);
  if(!ticket)throw Error('Invalid turn or ticket capacity exceeded');
  return ticket;
 }
 return {send,close,registerTurn,recent:()=>engine.state.snapshot(row=>structuredClone(telemetry(row))).recent};
}
module.exports={direct};

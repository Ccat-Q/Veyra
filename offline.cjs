'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const folder=path.join(__dirname,'viewer');
const allowed=new Set(['../console/style.css','viewer.css','../console/shell.js','log.js','health.js','chains.js','handoff.js','viewer.js','receive.js']);
const cache=new Map();
function offline(mode='file'){
 if(!['file','native','magpie'].includes(mode))throw Error('Unknown viewer mode');
 if(cache.has(mode))return cache.get(mode);
 const seen=new Set(),scripts=[],styles=[],hashes=[];
 function source(file,tag,hashes){
  if(!allowed.has(file)||seen.has(file))throw Error('Unexpected viewer dependency: '+file);
  seen.add(file);
  const contents=fs.readFileSync(path.join(folder,file),'utf8').replace(/\r\n?/g,'\n');
  if(contents.toLowerCase().includes('</'+tag))throw Error('Unsafe closing tag in '+file);
  hashes.push("'sha256-"+createHash('sha256').update(contents).digest('base64')+"'");
  return `<${tag}>${contents}</${tag}>`;
 }
 let html=fs.readFileSync(path.join(folder,'index.html'),'utf8')
  .replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,file)=>source(file,'style',styles))
  .replace(/<script defer src="([^"]+)"><\/script>/g,(_,file)=>{scripts.push(source(file,'script',hashes));return ''});
 if(seen.size!==allowed.size||!html.includes('</body>'))throw Error('Incomplete viewer template');
 const policy=`default-src 'none'; script-src ${hashes.join(' ')}; style-src ${styles.join(' ')}; connect-src 'none'; base-uri 'none'; form-action 'none'`;
 html=html.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+/,(_,tag)=>tag+policy)
  .replace('<html lang=',`<html data-offline="${mode}" lang=`)
  .replace('</body>',()=>scripts.join('\n')+'</body>');
 if(!html.includes(policy))throw Error('Missing offline policy');
 const result={html,policy:policy+"; frame-ancestors 'none'"};
 cache.set(mode,result);return result;
}
function serveOffline(route,res,mode){
 const download=route==='veyra-offline.html';
 if(!download&&route!=='offline')return false;
 const page=offline(download?'file':mode);
 res.setHeader('Content-Security-Policy',page.policy);
 res.setHeader('Referrer-Policy','no-referrer');
 if(download)res.setHeader('Content-Disposition','attachment; filename="veyra-offline.html"');
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(page.html);
 return true;
}
module.exports={offline,serveOffline};
if(require.main===module)process.stdout.write(offline().html);

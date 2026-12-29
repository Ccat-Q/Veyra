'use strict';
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),crypto=require('node:crypto');
if(Object.keys(os.networkInterfaces()).some(k=>k!=='lo')||!os.networkInterfaces().lo)throw Error('Requires PrivateNetwork=yes (run via run.sh)');
const dir=path.join(__dirname,'results');fs.mkdirSync(dir,{recursive:true});const write=(f,b)=>fs.writeFileSync(path.join(dir,f),b);
const files={};
for(const [dir,names] of Object.entries({public:['index.html','app.js'],console:['shell.js','style.css','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png']})){
 for(const name of names)files[name]=fs.readFileSync(path.join(__dirname,'..',dir,name),name.endsWith('.png')?null:'utf8');
}
const hashes=Object.fromEntries(Object.entries(files).map(([k,v])=>[k,crypto.createHash('sha256').update(v).digest('hex')]));
files['index.html']=files['index.html'].replace('<head>','<head><script src="./qa.js"></script>');files['qa.js']=fs.readFileSync(path.join(__dirname,'qa.js'),'utf8');
const server=http.createServer((req,res)=>{
 if(req.url==='/veyra/offline'&&require('../offline.cjs').serveOffline('offline',res,'magpie'))return;
 let n=req.url.split('?')[0].replace(/^\/veyra\//,'')||'index.html';if(req.method!=='GET'||!Object.hasOwn(files,n)){res.writeHead(404).end();return}res.writeHead(200,{'Content-Type':({'js':'text/javascript','html':'text/html','css':'text/css',png:'image/png',webmanifest:'application/manifest+json'}[n.split('.').pop()])+';charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'"});res.end(files[n])});
let chrome,seq=0,buf=Buffer.alloc(0),sid,errors=[],pending=new Map();
function call(method,params={},sessionId=sid){let id=++seq;return new Promise((ok,no)=>{let timer=setTimeout(()=>no(Error('timeout '+method)),12000);pending.set(id,m=>{clearTimeout(timer);m.error?no(Error(JSON.stringify(m.error))):ok(m.result)});chrome.stdio[3].write(JSON.stringify({method,params,id,sessionId})+'\0')})}
function listen(chunk){buf=Buffer.concat([buf,chunk]);let n;while((n=buf.indexOf(0))>=0){let msg=JSON.parse(buf.subarray(0,n).toString());buf=buf.subarray(n+1);if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id)}else if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description||'JS exception');else if(msg.method==='Runtime.consoleAPICalled'&&msg.params.type==='error')errors.push('console.error '+msg.params.args.map(a=>a.value).join(' '))}}
async function js(expression){const z=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(z.exceptionDetails)throw Error(z.exceptionDetails.exception?.description||z.exceptionDetails.text);return z.result.value}
async function main(){
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const url='http://127.0.0.1:'+server.address().port+'/veyra/';
 chrome=spawn('/opt/magpie-browser-chrome/chrome',['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-extensions','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--user-data-dir='+fs.mkdtempSync('/tmp/qa91-'),'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe'],env:{HOME:'/tmp',LANG:'C.UTF-8',PATH:'/usr/bin:/bin'}});chrome.stdio[4].on('data',listen);
 const version=await call('Browser.getVersion');console.log(version.product);const result={browser:version.product,hashes,cases:[]};
 for(const language of ['zh-CN','en-US'])for(const width of [1440,390])for(const scheme of ['light','dark']){
  errors=[];let id=(language==='en-US'?'en-':'')+width+'-'+scheme;const {targetId}=await call('Target.createTarget',{url:'about:blank'});sid=(await call('Target.attachToTarget',{targetId,flatten:true})).sessionId;
  await call('Emulation.setUserAgentOverride',{userAgent:version.userAgent,acceptLanguage:language+','+language.slice(0,2)});
  await call('Page.enable');await call('Page.bringToFront');await call('Runtime.enable');await call('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:980,deviceScaleFactor:1,mobile:width===390});await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:scheme},{name:'prefers-reduced-motion',value:scheme==='dark'?'reduce':'no-preference'}]});await call('Page.navigate',{url});
  for(let i=0;;i++){
   if(await js('!!window.qa && !!document.querySelector("#nav a") && !!document.getElementById("scheme")'))break;
   if(i>=160)throw Error(id+': Veyra did not initialize');
   await new Promise(ok=>setTimeout(ok,25));
  }
  if(!await js(`document.title.includes('Veyra') && document.querySelector('.brand').textContent.trim()==='Veyra'`))throw Error('Unexpected product name');
  async function key(k,code){for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:k,code:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code})}
  async function shot(n){if(process.argv.includes('--no-shots'))return;await new Promise(ok=>setTimeout(ok,scheme==='dark'?45:400));const {data}=await call('Page.captureScreenshot',{format:'png'});write(id+'-'+n+'.png',Buffer.from(data,'base64'))}
  const common=['home','theme','keyboard','live','history','detail','providers'];
  const steps=language==='en-US'?[...common,'route','testPage','audit','observe','usage','empty']:[...common,'archive','route','test','audit','observe','usage','empty','failure'];
  for(let op of steps){
   try{await js(`qa.step('${op}','${language}')`);if(op==='keyboard'){await key('ArrowLeft',37);await js('qa.arrow()');await key('Escape',27);await js('qa.escape()')}
    if(op==='home'){
     const manifest=await call('Page.getAppManifest'), install=await call('Page.getInstallabilityErrors');
     if(manifest.errors.length||!manifest.data||install.installabilityErrors.length)throw Error(JSON.stringify([manifest.errors,install]));
     if(width===390){
      await js(`Promise.all(document.getElementById('sidebar').getAnimations().map(a=>a.finished)).then(()=>true)`);
      for(const [x,to,open] of [[22,160,true],[180,58,false]]){
       for(const [type,pos] of [['touchStart',x],['touchMove',x+(to-x)/3],['touchMove',to],['touchEnd',to]])await call('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:pos,y:108}]});
       await js('new Promise(resolve=>setTimeout(resolve,320))');
       if(!await js(`document.getElementById('stage').inert===${open} && (document.getElementById('sidebar').getBoundingClientRect().x===0)===${open}`))throw Error('swipe '+open);
       if(open){await js("qa.measure('drawer')");await shot('drawer')}
      }
     }
    }
    if(['home','live','history','detail','providers','archive','route','test','testPage','audit','observe','usage','empty','failure'].includes(op))await shot(op==='testPage'?'test':op);
   }catch(e){errors.push(op+': '+e.message);await shot(op+'-error')}
  }
  const report=await js('qa.report()');report.errors.push(...errors);report.id=id;result.cases.push(report);write(id+'.json',JSON.stringify(report,null,2));console.log(id,'actions',report.actions.length,'errors',report.errors.length,'overflows',report.overflow.length,'posts',report.posts.join(','));if(report.errors.length||report.overflow.length){console.log(report.errors.slice(0,12),report.overflow.slice(0,8));process.exitCode=1}
  if(scheme==='light')for(const mode of [language==='en-US'?'zh':'en','auto']){
    const expected=mode==='auto'?language.slice(0,2):mode;
    await js(`(()=>{const p=document.getElementById('language');p.value='${mode}';p.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    let ok=false;
    for(let retry=0;retry<100;retry++){
     await new Promise(resolve=>setTimeout(resolve,40));
     try{if(await js(`document.documentElement.lang.split('-')[0]==='${expected}' && document.getElementById('language')?.value==='${mode}' && localStorage.getItem('veyra.language')==='${mode}' && !!document.querySelector('#nav a')`)){ok=true;break}}catch{}
    }
    if(!ok)throw Error('Language switch failed: '+mode);
   }
   if(scheme==='light'){
    await js(`location.hash='history'`);
    async function waitUntil(expr){
     for(let i=0;i<120;i++){
      try{if(await js(expr))return}catch{}
      await new Promise(resolve=>setTimeout(resolve,35));
     }
     throw Error('Source switch failed: '+expr);
    }
    await waitUntil(`document.getElementById('logMode').hash==='#history'`);
    await js(`document.getElementById('logMode').click()`);
    await waitUntil(`document.documentElement.dataset.offline==='magpie'&&document.getElementById('open').textContent`);
    if(!await js(`!feed&&!native&&!window.qa&&$('logMode').textContent.includes('Magpie')&&document.documentElement.scrollWidth<=innerWidth`))throw Error('Unexpected offline context');
    await js(`$('logMode').click()`);
    await waitUntil(`window.qa&&document.querySelector('#nav a')&&location.hash==='#history'&&document.body.dataset.page==='history'`);
   }
   sid=undefined;await call('Target.closeTarget',{targetId});write('report.json',JSON.stringify(result,null,2));
 }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{chrome?.kill('SIGTERM');server.closeAllConnections();server.close()});

(()=>{
 const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],action=s=>actions.push(s),actions=[],errors=[],overflow=[],posts=[],ids=new Set(),models=['gpt-6.1-sol','gpt-6.2-sol','gpt-6.3-astra'];let scenario='normal',remaining=true,testing=false,mode='ws',version=1,oldGuide='';
 const paused=ms=>new Promise(ok=>setTimeout(ok,ms));const check=(x,msg)=>{if(!x)throw Error(msg)};
 const visible=n=>Boolean(n&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
 const event=(name)=>new Event(name,{bubbles:true});const wait=async(fn,msg)=>{for(let i=0;i<100;i++){if(fn())return;await paused(10)}throw Error(msg)};
 const act=a=>`[data-act="${a}"]`;
 const english=navigator.languages[0].startsWith('en');
 function verifyLanguage(name){
  if(!english)return;
  const picker=$('#language');
  const text=picker?.innerText?document.body.innerText.replace(picker.innerText,''):document.body.innerText;
  const han=text.match(/.{0,20}\p{Script=Han}.{0,32}/u);
  check(!han,`Chinese text on ${name}: ${han?.[0]}`);
 }
 function measure(name){
  verifyLanguage(name);
  if(name==='drawer'){
   const drawer=$('#sidebar');
   check(drawer.scrollWidth<=drawer.clientWidth+1,'drawer horizontal overflow');
  }
  const root=document.documentElement;const w=root.clientWidth;const d=$('#dialog[open]');const content=d||$('#main');if(root.scrollWidth>w+1||d&&d.scrollWidth>d.clientWidth+1||content&&content.scrollWidth>content.clientWidth+1){overflow.push({name,w,scroll:root.scrollWidth,content:content?.scrollWidth,dialog:d?.scrollWidth,offenders:all('#main *,dialog *').filter(n=>visible(n)&&n.getBoundingClientRect().right>w+1).slice(0,6).map(n=>n.tagName+'.'+n.className)})}}
 function click(sel){action('click '+sel);const n=all(sel).find(visible);check(n&&!n.disabled,'missing or disabled '+sel);n.focus();n.click()}
 async function select(sel,val){let n=$(sel);check(visible(n),'missing '+sel);n.value=val;check(n.value===String(val),'invalid option '+val);action(sel+'='+val);n.dispatchEvent(event('change'));await paused(12)}
 async function nav(id){if($('#dialog[open]'))click('#dialog '+act('close'));if(visible($('#openNav'))&&!document.body.classList.contains('menu'))click('#openNav');click('#nav [href="#'+id+'"]');await wait(()=>location.hash==='#'+id&&document.body.dataset.page===id,'navigation '+id);await paused(25);measure(id)}
 async function commit(a){let count=posts.length;click(act(a));check(visible($('#dialog[open]'))&&posts.length===count,'premature submit '+a);measure('confirm '+a);click(act('commit'));await wait(()=>!$('#dialog[open]')&&posts.at(-1)===a,'commit '+a);await paused(40)}
 const sample={id:'acme',name:'Acme',enabled:false,models:['example-1'],baseUrl:'https://api.example.com/v1',transport:'auto',credentialRef:''};
 const providers={version:0,bound:'',items:[]};
 const fixture=()=>{const t=Date.now(),empty=scenario==='empty';let rows=Array.from({length:38},(_,i)=>({id:'row-test-'+i,model:models[i%3],caller:i%2?'Operit':'DSH',transport:i%2?'ws':'sse',mode:i%2?'delta':'full',remap:i%2===1&&i%3===0,stage:i%7?'completed':'failed',status:i%7?200:502,reason:i%7?'response.completed':'response.failed',instance:'bridge-one',start:t-i*37000-14000,end:t-i*37000-4000,archive:true,firstEventMs:2480,reasoningMs:2800,textMs:3150,toolMs:7220,ttftMs:5470+i*42,maskMs:1970,bytesIn:710235,bytesOut:i%2?3421:712024,cache:165312,input:730,output:124,ep:'/v1/responses',tries:1}));return {source:{id:'magpie',access:'manage',capabilities:['state','events','archive','provider','providerPreview','route','rollback','restart','cancel','quote','run','stop']},providers,csrf:'qa-only',stats:{total:empty?0:1158,success:empty?0:1136,p50:empty?null:4873,p90:empty?null:12960,delta:empty?0:712,full:empty?0:153,bytesIn:empty?0:463113917,bytesOut:empty?0:39771019,series:empty?[]:Array.from({length:35},(_,i)=>({time:t-(35-i)*100000,p50:Math.round(5800+Math.sin(i*.4)*1250+(i%6)*240+(i===21?3700:0)),total:30+i%13,failed:i%4}))},rows:empty?[]:rows,active:empty?[]:rows.slice(0,3).filter((r,i)=>i||remaining).map((r,i)=>({...r,id:'live-'+r.id,status:0,stage:i===0?'reasoning':'sent',start:t-[79000,3000,2300][Number(r.id.at(-1))],end:null,archive:false})),routes:{version:String(version),modes:{[models[0]]:mode,[models[1]]:'sse',[models[2]]:'ws'},previous:true},ops:{stage:'idle',message:'就绪'},audit:empty?[]:[{time:t,action:'切换模型路由',result:'成功'},{time:t-12000,action:'排空重启',result:'成功'}],bridges:[{port:19082,ok:true},{port:19083,ok:false}],testReady:!testing,tests:empty?[]:[{id:'probe-demo',model:models[0],kind:'short',time:t-10000,status:testing?'running':'completed',estimate:0.0033,results:['ws','sse'].map(transport=>({requested:transport,transport,status:200,ms:4570,textMs:3038,firstEventMs:1944,ok:true,tokens:72}))}]}};
 const answer=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});let source;
 window.EventSource=class{constructor(url){source=this;this.readyState=1;action('SSE '+url);setTimeout(()=>{if(this.readyState===1)this.onmessage?.({data:JSON.stringify({active:fixture().active,bridges:fixture().bridges})})},20)}close(){this.readyState=2}};
 window.fetch=async(url,opts={})=>{const p=new URL(url,location.href);const api=p.pathname.split('/').pop();action((opts.method||'GET')+' '+p.pathname+p.search);if(p.origin!==location.origin||!p.pathname.startsWith('/veyra/api/')){errors.push('unexpected endpoint');throw Error('blocked')}
 if(api==='state'&&scenario==='observe'){
  const {stats,rows,active,bridges}=fixture();
   const usage={requests:4,measured:4,cache:300,input:100,zeroHits:1,hitRate:.75};
   Object.assign(stats,{ingestion:{staleMount:true,archiveError:true},cacheUsage:usage,cacheGroupCount:101,
    cacheGroups:[{...usage,caller:'<b>sample</b>',model:models[0],transport:'ws',mode:'full',fullReason:'tool_history_changed'}],
    usageHealth:{scanned:50000,truncated:true,delta:usage,lowCache:{...usage,requests:1,measured:1},historyTrim:{...usage,bytesRemoved:2048},
     chain:{linked:3,compared:2,cliffs:1,cliffInput:100},errorBurstCount:1,errorBursts:[{start:Date.now()-5000,end:Date.now(),model:models[0],status:502,requests:3}]}});
   Object.assign(rows[0],{fullReason:'tool_history_changed',diffKind:'tool_result',diffIndex:0,toolBytesDelta:-128});
   return answer({stats,rows,active,bridges,source:{id:'magpie',access:'observe',capabilities:['state','events']}});
 }
 if(api==='state')return scenario==='expired'?answer({},401):scenario==='fail'?answer({error:'模拟离线'},503):answer(fixture());
 if(api==='archive'&&scenario==='deny')return answer({error:'模拟受限'},403);if(api==='archive')return answer({request:'QA_REQUEST <img src=x onerror=alert(1)>',response:'QA_RESPONSE',truncated:true});
 const csrf=opts.headers['X-CSRF-Token'],id=opts.headers['Idempotency-Key'];if(csrf!=='qa-only'||!id||ids.has(id)||opts.method!=='POST')errors.push('unsafe '+api);ids.add(id);posts.push(api);const b=JSON.parse(opts.body);
 if(api==='providerPreview'){
   if(opts.body.includes('DROP_ME'))errors.push('import leaked a key');
   return answer({items:[sample],skipped:0});
 }
 if(api==='provider'){
   check(b.version===providers.version,'stale provider version');providers.version++;
   if(b.op==='save'){if(!providers.items.length)check(b.create===true,'missing create flag');providers.items=[b.item]}
   else{check(b.op==='delete'&&b.id===sample.id,'delete mismatch');providers.items=[]}
 }
 if(api==='cancel'){if(b.id!=='live-row-test-0'||b.instance!=='bridge-one')errors.push('cancel mismatch');remaining=false}
 if(api==='route'){if(b.version!==String(version)||b.model!==models[0])errors.push('route mismatch');mode=b.mode;version++}
 if(api==='rollback'){version++;mode='ws'}
 if(api==='quote'&&scenario==='cost')return answer({error:'模拟超出预算'},400);if(api==='quote')return answer({quote:'quote-qa',estimate:.024,calls:2,price:'模拟报价',maxOutput:512});if(api==='run'){if(b.quote!=='quote-qa')errors.push('quote mismatch');testing=true}if(api==='stop')testing=false;
 return answer({ok:true})};
 window.addEventListener('error',e=>errors.push('error '+e.message+' at '+e.lineno));window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
 async function about(){
  const mobile=visible($('#openNav'));
  if(mobile){click('#openNav');check($('#openNav').ariaExpanded==='true','open drawer for About')}
  click('#aboutButton');
  const dialog=$('#aboutDialog');
  await wait(()=>dialog?.open&&visible(dialog),'About opens');
  if(mobile)check($('#openNav').ariaExpanded==='false'&&!document.body.classList.contains('menu'),'About closes drawer');
  for(const value of ['v0.5.0-dev','Apache-2.0','Magpie'])check(dialog.innerText.includes(value),'About missing '+value);
  check(dialog.getBoundingClientRect().width<=innerWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1,'About horizontal overflow');
  measure('about');
  click('#aboutClose');
  await wait(()=>!dialog.open&&document.activeElement===$(mobile?'#openNav':'#aboutButton'),'About restores focus');
 }
 const steps={
 async home(){await wait(()=>visible($('#shell')),'shell');await paused(80);check(document.documentElement.classList.contains('dark')===matchMedia('(prefers-color-scheme:dark)').matches,'system theme');check(all('#nav a').length>=6,'six nav items');measure('home');await about()},
 async theme(){for(const v of ['light','dark','auto']){await select('#scheme',v);check(document.documentElement.classList.contains('dark')===(v==='dark'||v==='auto'&&matchMedia('(prefers-color-scheme:dark)').matches),'theme '+v)}for(const opt of ['15','1440','10080','43200','60'])await select('#range',opt);for(const m of ['volume','latency'])click(`[data-metric="${m}"]`);click(act('refresh'));await paused(60);measure('theme')},
 async keyboard(){let s=$('#chart svg');check(visible(s),'chart');s.focus();oldGuide=$('#guide')?.textContent;action('focus chart + ArrowLeft')},
 async live(){await nav('live');await select('#filter-status','slow');check(all('[data-row]').length===1,'slow filter');click(act('reset'));check(all(act('cancel')).length===1,'young request must not cancel');click(act('cancel'));click('#dialog '+act('close'));check(!posts.includes('cancel'),'cancel dismissed');await commit('cancel');await commit('restart');measure('live done')},
 async history(){await nav('history');click(act('next'));check(!$(act('prev')).disabled,'pagination');click(act('prev'));for(let [k,v] of Object.entries({model:models[0],caller:'Operit',transport:'ws',status:'failed'})){await select('#filter-'+k,v);check(all('[data-row]').length>0,'filter '+k);click(act('reset'))}measure('history reset')},
 async detail(){
   await nav('history');click('[data-ref*="row-test-1"]'+act('detail'));
   const expected=english?'Request completed':'请求已完成';
   const content=$('#dialog[open]').innerText;
   check(content.includes(expected)&&!content.includes('response.completed'),'missing event label: '+expected);
   measure('request detail');
  },
 async archive(){await nav('history');click(act('detail'));scenario='deny';click(act('archive'));await wait(()=>$('#dialog').textContent.includes('模拟受限'),'archive denial');scenario='normal';click('#dialog '+act('close'));click(act('detail'));click(act('archive'));await wait(()=>visible($(act('hideArchive'))),'archive');check(!$('#archive img')&&$('#archive').textContent.includes('QA_REQUEST'),'archive escaping');click(act('hideArchive'));click(act('archive'));await wait(()=>visible($(act('hideArchive'))),'second archive');measure('archive')},
 async route(){await nav('route');for(let v of ['chat','auto','sse'])await select('[data-route="0"]',v);click(act('route'));click('#dialog '+act('close'));check(!posts.includes('route'),'dismiss preview');await commit('route');await commit('rollback');measure('routes')},
 async test(){await nav('test');await select('#test-model',models[2]);await select('#test-kind','tool');await select('#test-kind','long');for(let k of ['128','220','32'])await select('#test-size',k);scenario='cost';click(act('quote'));await wait(()=>document.body.textContent.includes('模拟超出预算'),'cost guard');check(!posts.includes('run'),'no run with refused quote');scenario='normal';click(act('quote'));await wait(()=>visible($(act('run'))),'quote');click(act('run'));click('#dialog '+act('close'));check(!posts.includes('run'),'no implicit charge');await commit('run');await commit('stop');measure('test')},
 async testPage(){await nav('test');check(visible($('#test-model')),'test model');measure('test')},
 async providers(){
  await nav('providers');click(act('providerNew'));measure('new provider');click('#dialog '+act('close'));
  click(act('providerJson'));$('#providerJson').value=JSON.stringify({providers:[{...sample,key:'DROP_ME'}]});
  $('#providerJson').dispatchEvent(event('input'));click(act('providerPreview'));await wait(()=>visible($(act('providerPick'))),'JSON preview');
  measure('provider preview');click(act('providerPick'));check($('#providerId').value===sample.id,'provider form');measure('provider form');
  click(act('providerSave'));check(!posts.includes('provider'),'provider confirmation');click(act('commit'));
  await wait(()=>visible($(act('providerToggle'))),'provider row');measure('saved provider');
  click(act('providerToggle'));click(act('commit'));await wait(()=>providers.items[0].enabled&&!$('#dialog[open]'),'enable provider');await paused(80);
  click(act('providerEdit'));check($('#providerEnabled').checked,'saved toggle');click('#dialog '+act('close'));
  click(act('providerDelete'));click(act('commit'));await wait(()=>!providers.items.length&&!$('#dialog[open]'),'delete provider');await paused(80);
  click(act('providerMagpie'));await wait(()=>visible($(act('providerPick'))),'Magpie preview');click(act('providerPick'));click(act('providerSave'));click(act('commit'));
  await wait(()=>visible($(act('providerEdit'))),'saved Magpie provider');measure('providers');
 },
 async audit(){await nav('audit');check(english?visible($('#content tbody tr')):$('#content').textContent.includes('切换模型路由'),'audit');measure('audit')},
 async observe(){
  scenario='observe';remaining=true;click(act('refresh'));await wait(()=>all('#nav a').length===3,'read-only navigation');
  await nav('live');check(!$(act('restart'))&&!$(act('cancel')),'no management controls');
  await nav('history');click(act('detail'));check(!$(act('archive')),'no archive');check($('#dialog').textContent.includes('-128 B'),'history change');click('#dialog '+act('close'));
  location.hash='route';await wait(()=>document.body.dataset.page==='home','blocked route');measure('observe');
   check(all('#alerts .warn').length>=2&&$('.usage-strip small')&&$('.usage-strip').textContent.includes('75.0%'),'usage and ingestion');
  },
  async usage(){
   click(act('usage'));
   check(['<b>sample</b>','502','1 / 101','2 KiB'].every(v=>$('#dialog').textContent.includes(v)),'usage breakdown');
 },
 async empty(){click('#dialog '+act('close'));scenario='empty';await nav('history');click(act('refresh'));await wait(()=>!all('[data-row]').length,'empty state');measure('empty')},
 async failure(){scenario='fail';click(act('refresh'));await wait(()=>document.body.textContent.includes('模拟离线'),'offline message');scenario='expired';click(act('refresh'));await wait(()=>visible($('#gate')),'login');measure('expired')}
 };
 window.qa={measure,step:async (n,language)=>{
   if(n==='home'){
    check(navigator.languages[0]===language,'browser language '+navigator.languages[0]);
    check(document.documentElement.lang.split('-')[0]===language.slice(0,2),'document language '+document.documentElement.lang);
   }
   action('step '+n);await steps[n]();measure(n);if(n==='keyboard')return;if(!$('#dialog[open]'))scrollTo(0,0)},arrow(){check($('#guide')?.textContent!==oldGuide,'keyboard chart tip');action('Escape');if(visible($('#openNav')))click('#openNav');else click(act('detail'))},escape(){check(!$('#dialog[open]')&&!document.body.classList.contains('menu'),'Escape closes')},report(){return {language:navigator.languages[0],actions,errors,posts,overflow,width:innerWidth}}};
})();

'use strict';
const exportLog=[];
const native=document.documentElement.hasAttribute('data-native');
let feed=null,connected=false,active=[];
let historyEnabled=false,archive=null;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const $=id=>document.getElementById(id);
let en=VeyraConsole.english,rows=[],stats,filename='',page=0,busy=false,failed=false;
const t=(zh,english)=>en?english:zh;
const text=(id,s)=>$(id).textContent=s;
const ms=n=>Number.isFinite(n)?n+' ms':'—';
function el(type,s){const node=document.createElement(type);node.textContent=s;return node}
function stage(r){return ({received:t('接收中','Receiving'),sent:t('等待响应','Waiting'),connecting:t('连接中','Connecting'),reasoning:t('推理中','Reasoning'),text:t('输出中','Streaming'),tool:t('工具调用','Tool call'),completed:t('已完成','Completed'),failed:t('失败','Failed'),cancelled:t('已取消','Canceled')})[r.stage]}
function date(v){return Number.isFinite(v)&&Number.isFinite(new Date(v).getTime())?new Date(v).toLocaleString(en?'en-US':'zh-CN',{hour12:false}):'—'}
let selected=null;
function details(r){
 selected=r.id;
 text('subtitle',t('请求详情','Request details'));$('close').ariaLabel=t('关闭','Close');$('fields').replaceChildren();
 for(const [k,v] of [['ID',r.id],[t('开始时间','Started'),date(r.start)],[t('模型','Model'),r.model],[t('状态','Status'),stage(r)],[t('输入 Token','Input tokens'),r.usage?.input],[t('输出 Token','Output tokens'),r.usage?.output],[t('缓存读取','Cached tokens'),r.usage?.cached],['HTTP',r.status],[t('传输','Transport'),r.transport],[t('模式','Mode'),r.mode],[t('全量原因','Full reason'),reasonLabel(r.fullReason)],[t('差异类型','Difference type'),r.diffKind],[t('首个差异位置（从 0 开始）','First difference (zero-based)'),r.diffIndex],[t('工具结果字节变化','Tool byte change'),r.toolBytesDelta],[t('回退原因','Fallback'),r.fallback],[t('结束原因','Reason'),r.reason==='response.completed'?t('请求已完成','Request completed'):r.reason],[t('工具 ID 重映射','Tool ID remap'),r.remap?t('是','Yes'):t('否','No')],[t('首事件','First event'),ms(r.firstEventMs)],[t('推理','Reasoning'),ms(r.reasoningMs)],[t('首正文','First text'),ms(r.textMs)],[t('首工具','First tool'),ms(r.toolMs)],[t('总耗时','Total'),ms(r.totalMs)],[t('接收字节','Bytes in'),r.bytesIn],[t('末次发送字节','Last send bytes'),r.bytesOut]])$('fields').append(el('dt',k),el('dd',v??'—'));
 if(!$('details').open)$('details').showModal();
}
let current='drop',lastLinks='';
function navigation(hasRows){
 const pages=[['drop',t('概览','Overview'),'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z']];
 if(!$('stream').hidden)pages.push(['stream',t('实时请求','In flight'),'M2 12h5l3-9 4 18 3-9h5']);
 if(hasRows){
  pages.push(['history',t('请求记录','Requests'),'M3 5h18M3 12h18M3 19h18']);
  if(!$('tasks').hidden)pages.push(['tasks',t('任务分支','Branches'),'M6 3v18M6 14Q18 14 18 5M15 5h6']);
  if(!$('health').hidden)pages.push(['health',t('分支提示','Alerts'),'M12 3L2 21h20zM12 9v5m0 2v2']);
  pages.push(['chains',t('增量片段','Delta chains'),'M9 15l6-6M7 10l-3 3a5 5 0 0 0 7 7l3-3M17 14l3-3a5 5 0 0 0-7-7l-3 3']);
 }
 if(!pages.some(([id])=>id===current))current='drop';
 const links=pages.map(([id,label,path])=>`<a href="#${id}"${id===current?' aria-current="location"':''}>${VeyraConsole.glyph(path)}<span>${label}</span></a>`).join('');
 if(lastLinks!==links){$('nav').innerHTML=links;lastLinks=links}
 text('pageLabel',pages.find(([id])=>id===current)[1]);
}
$('nav').addEventListener('click',event=>{
 const link=event.target.closest('a');if(!link)return;
 event.preventDefault();current=link.hash.slice(1);
 const target=$(current);if(target.matches('details'))target.open=true;
 target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView();navigation(!$('panel').hidden);
});
$('tools').innerHTML='<span id="local" class="muted" role="status"></span>'+VeyraConsole.themeControl();
function render(){
 const kind=feed||archive?'native':'jsonl';
 const source=VeyraConsole.adapter(kind,{history:!!feed&&historyEnabled});
 $('importCheck').hidden=!source.allows('handoff');$('open').hidden=!source.allows('file');
 const name=kind==='native'?'Native':'JSONL';
 document.querySelector('.crumb span').textContent=name;
 VeyraConsole.setSource(name,'observe');
 document.title='Veyra · '+name;
 text('sideFoot',name+' · '+t('只读','Read only'));

 renderExports();document.documentElement.lang=en?'en':'zh-CN';text('local',t('本地只读','Local · Read only'));text('title',t('传输记录','Transport log'));text('help',t('选择或拖入 Veyra 的 JSONL 日志。文件仅在浏览器内读取，不会上传。','Choose or drop a Veyra JSONL file. It stays in this browser.'));text('open',t('选择日志','Choose log'));text('importCheck',t('接收交接包','Open handoff'));text('clear',t('清除','Clear'));text('prev',t('上一页','Previous'));text('next',t('下一页','Next'));
 if(native)$('logMode').hidden=!!filename;
 $('open').disabled=busy;$('clear').hidden=busy||!filename;$('panel').hidden=busy||!stats?.counts.requests;
 text('status',busy?t('正在读取…','Reading…'):failed?t('未读取到有效的 Veyra 日志，请检查文件。','No valid Veyra records found. Check the file.'):filename?`${filename} · ${stats.counts.requests} ${t('条有效记录','valid records')} · ${stats.counts.invalid} ${t('条无效记录','invalid records')}`:'');
 $('live').hidden=!native||!!feed||busy;text('live',t('返回实时','Back to live'));
 $('showHistory').hidden=!source.allows('branches');text('showHistory',t('历史分支','Branch history'));
 $('archive').hidden=!archive;if(archive)drawArchive();
 $('stream').hidden=!source.allows('events')||!feed;
 if(feed){
  text('local',connected?t('实时 · 只读','Live · Read only'):t('连接中','Connecting'));
  text('title',t('独立桥监控','Bridge activity'));text('help',t('仅保留本次进程最近 500 条结束记录。选择日志可切换至离线查看。','Shows up to 500 finished requests in this process. Choose a log to switch to offline mode.'));
  if(!failed&&!busy)text('status',connected?'':t('正在连接，历史数据可能已过期。','Connecting. Previous data may be stale.'));
  text('activeTitle',t('实时请求','In flight')+' · '+active.length);drawActive();
 }
 if($('panel').hidden){navigation(false);return}
 drawHealth();drawTasks();drawChains();navigation(true);
 const c=stats.counts;$('stats').replaceChildren();
 for(const [k,v] of [[t('完成 / 总数','Completed / total'),`${c.completed} / ${c.requests}`],['Full / Delta',`${c.full} / ${c.delta}`],[t('回退','Fallback'),c.fallback],[t('平均首正文','Mean first text'),ms(stats.times.textMs.mean)]]){const n=el('div',k);n.append(el('b',v));$('stats').append(n)}
 const key=$('filter').value||'all';$('filter').ariaLabel=t('筛选请求','Filter requests');$('filter').replaceChildren();
 for(const [value,label] of Object.entries({all:t('全部','All'),ws:'WebSocket',sse:'SSE',http:'HTTP',full:'Full',delta:'Delta',fallback:t('发生回退','Fallback'),failed:t('失败','Failed'),cancelled:t('已取消','Canceled')}))$('filter').add(new Option(label,value));
 $('filter').value=key;
 const list=rows.filter(r=>key==='all'||[r.transport,r.mode,r.stage].includes(key)||key==='fallback'&&r.fallback);
 page=Math.min(page,Math.max(0,Math.ceil(list.length/20)-1));
 text('history',(c.requests>rows.length?t('末 1000 条','Last 1,000'):t('请求','Requests'))+' · '+list.length);
 $('list').replaceChildren();
 for(const r of list.slice(page*20,page*20+20)){
  const btn=el('button','');btn.className='record';btn.onclick=()=>details(r);
  for(const v of [date(r.start),r.model||'—',[r.transport,r.mode].filter(Boolean).join(' · ')||'—',r.fallback?stage(r)+' · '+t('回退','Fallback'):stage(r),ms(r.totalMs)])btn.append(el('span',v));
  if(r.fallback)btn.children[3].append(el('small',r.fallback==='missing'?t('上游状态丢失','Upstream state missing'):r.fallback));
  $('list').append(btn);
 }
 if(!list.length)text('list',t('没有符合条件的记录','No matching records'));
 text('page',`${page+1} / ${Math.max(1,Math.ceil(list.length/20))}`);$('prev').disabled=!page;$('next').disabled=(page+1)*20>=list.length;
}
function reset(){current='drop';if($('checkpoint').open)$('checkpoint').close();if($('details').open)$('details').close();selected=null;rows=[];stats=null;filename='';page=0;failed=false;$('file').value='';$('filter').replaceChildren();$('list').replaceChildren();$('stats').replaceChildren();$('fields').replaceChildren();$('timelines').replaceChildren();$('branches').replaceChildren();$('alerts').replaceChildren()}
async function read(file){
 if(!file||busy)return;failed=false;busy=true;render();
 try{
  const log=VeyraLog.summary(),health=VeyraHealth.create(),ring=[];let n=0,tail='',skip=false;
  function add(line){const r=log.add(line);if(!r)return;const safe={};for(const k of ['id','fullReason','diffKind','diffIndex','toolBytesDelta','instance','parentId','start','model','stage','status','transport','mode','fallback','reason','remap','firstEventMs','reasoningMs','textMs','toolMs','totalMs','bytesIn','bytesOut']){const v=r[k];if(typeof v==='boolean'||Number.isFinite(v)||typeof v==='string'&&v.length<=256)safe[k]=v}if(r.usage){const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;const input=count(r.usage.input),cached=count(r.usage.cached);safe.usage={input,output:count(r.usage.output),cached:input!==null&&cached!==null&&cached<=input?cached:null}}
   const task=r.task;
   if(task&&[safe.instance,task.group,task.turn,...(task.parent==null?[]:[task.parent])].every(x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x))&&Number.isSafeInteger(task.attempt)&&task.attempt>0)safe.task={group:task.group,turn:task.turn,attempt:task.attempt,parent:task.parent,orphan:task.orphan===true};
   if(safe.task){
    if(uuid(task.store))safe.task.store=task.store;
    safe.repeated=r.repeated===true;
    if(Number.isSafeInteger(task.budget)&&task.budget>0)safe.task.budget=task.budget;
    safe.health=health.add(safe);
   }
   ring[n++%1000]=safe}
  for await(const chunk of file.stream().pipeThrough(new TextDecoderStream())){
   const parts=chunk.split('\n');
   for(let i=0;i<parts.length;i++){
    if(!skip)tail+=parts[i];if(tail.length>65536){skip=true;tail=''}
    if(i<parts.length-1){add(skip?'!':tail);skip=false;tail=''}
   }
  }
  add(skip?'!':tail);
  if(!n)throw Error('empty');
  const nextRows=Array.from({length:ring.length},(_,i)=>ring[(n-1-i)%1000]);
  disconnect();reset();stats=log.result();filename=file.name;rows=nextRows;
 }catch{failed=true;$('file').value=''}finally{busy=false;render()}
}
VeyraConsole.onLanguage(value=>{en=value;$('scheme').closest('label').outerHTML=VeyraConsole.themeControl();render()});
$('open').onclick=()=>$('file').click();$('file').onchange=e=>read(e.target.files[0]);$('clear').onclick=()=>{reset();render()};$('close').onclick=e=>{e.preventDefault();$('details').close()};$('filter').onchange=()=>{page=0;render()};$('next').onclick=()=>{page++;render()};$('prev').onclick=()=>{page--;render()};
window.ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')};window.ondragleave=()=>$('drop').classList.remove('drag');window.ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');handleDrop(e.dataTransfer.files[0])};render();

function drawActive(){
 $('active').replaceChildren();
 for(const row of active){
  const btn=el('button','');btn.className='record';btn.onclick=()=>details(row);
  for(const v of [date(row.start),row.model||'—',row.transport||'—',stage(row)||'—',ms(Math.max(0,Date.now()-row.start))])btn.append(el('span',v));
  $('active').append(btn);
 }
 if(!active.length)text('active',t('当前没有进行中的请求','No requests in flight'));
}
function disconnect(){archive?.controller.abort();archive=null;historyEnabled=false;$('historyItems').replaceChildren();$('historyGroup').value='';feed?.close();feed=null;active=[];connected=false;$('active').replaceChildren()}
function connect(){
 if(!native||busy)return;disconnect();reset();
 const stream=feed=new EventSource('/events');render();
 stream.onmessage=e=>{
  if(feed!==stream)return;
  const data=JSON.parse(e.data);active=data.active;rows=data.recent;connected=true;historyEnabled=data.history===true;
  if($('details').open&&selected){
   const current=active.find(r=>r.id===selected)||rows.find(r=>r.id===selected);
   if(current)details(current);else $('details').close();
  }
  const log=VeyraLog.summary();for(const r of rows)log.add(JSON.stringify(r));stats=log.result();render();
 };
 stream.onerror=()=>{if(feed===stream){connected=false;render()}};
}
$('live').onclick=connect;
if(native){connect();setInterval(()=>{if(connected&&active.length)for(const [i,btn] of Array.from($('active').children).entries())btn.lastChild.textContent=ms(Math.max(0,Date.now()-active[i].start))},1000)}

function drawChains(){
 const {chains,unlinked}=VeyraChains.build(rows);
 text('chainTitle',t('增量片段','Delta chains')+' · '+chains.length);
 text('chainHelp',t(`仅按当前列表中的父请求标识连接，不代表完整任务。未关联 ${unlinked} 条。输入变化相对上一请求，缓存率只统计用量完整的轮次。`,`Linked by parent IDs in recent records, not whole tasks. ${unlinked} unlinked. Change is relative to the previous input. Cache share uses paired samples only.`));
 const host=$('timelines');host.replaceChildren();
 for(const chain of chains){
  const box=el('section',''),head=chain.rows[0];
  const rate=chain.cacheRate==null?'—':(chain.cacheRate*100).toFixed(1)+'%';
  box.append(el('h3',`${head.model} · ${date(head.start)}${chain.partial?t(' · 起点缺失',' · Partial'):''}`),el('p',`${chain.rows.length} ${t('轮','requests')} · ${t('缓存读取率','Cache share')} ${rate} (${chain.coverage}/${chain.rows.length})`));
  chain.rows.forEach((r,i)=>{
   const prev=chain.rows[i-1]?.usage?.input,now=r.usage?.input;
   const diff=prev==null||now==null?'':` (${now>=prev?'+':''}${now-prev})`;
   const btn=el('button','');btn.className='record';btn.onclick=()=>details(r);
   for(const v of [`${i+1} · ${r.mode}`,t('输入 ','In ')+(now??'—')+diff,t('输出 ','Out ')+(r.usage?.output??'—'),t('缓存 ','Cached ')+(r.usage?.cached??'—'),ms(r.totalMs)])btn.append(el('span',v));
   box.append(btn);
  });host.append(box);
 }
}

function reasonLabel(code){
 if(typeof code!=='string'||!code)return '—';
 const names={no_live_chain:'无可复用连接',chain_busy:'连接正忙',chain_expired:'连接已过期',chain_evicted:'连接已淘汰',chain_closed:'连接已关闭',history_changed:'历史内容变化',output_changed:'输出项变化',tool_history_changed:'工具结果变化',tool_call_changed:'工具调用变化',ambiguous_calls:'工具调用不唯一',previous_response_missing:'上游续传状态缺失',forced_http:'指定 HTTP',ineligible:'请求不符合续传条件',ws_fallback:'WebSocket 回退',capacity:'连接已达上限',cooldown:'连接冷却中'};
 return t(Object.hasOwn(names,code)?names[code]:code,code.replaceAll('_',' '));
}
function drawBudget(host,budget,health){
 if(!Number.isSafeInteger(budget)||budget<=0)return;
 const label=t('Token 预算','Token budget');
 const line=el('div','');line.className='budget';host.append(line);
 if(!health?.coverage){
  line.textContent=`${label} · — / ${budget} · `+t('暂无完整用量','No complete usage samples');
  return;
 }
 const used=health.input+health.output,partial=health.coverage<health.attempts;
 const percent=(Math.floor(used*1000/budget)/10)+'%';
 const status=partial?t('仅含已知用量','Known usage only'):
  used>budget?t(`超出 ${used-budget}`,`${used-budget} over budget`):t(`剩余 ${budget-used}`,`${budget-used} remaining`);
 const bar=el('progress','');bar.max=budget;bar.value=Math.min(used,budget);
 bar.ariaLabel=label;bar.setAttribute('aria-valuetext',`${used} / ${budget} (${percent}) · ${status}`);
 if(used>=budget*.8)line.classList.add('warning');
 line.append(el('strong',`${label} · ${used} / ${budget} (${percent})`),el('span',status),bar);
}
function drawTasks(){
 const groups=new Map(),host=$('branches');host.replaceChildren();
 for(const r of rows){if(!r.task)continue;const key=(r.task.store||r.instance)+':'+r.task.group;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}
 $('tasks').hidden=!groups.size;if(!groups.size)return;
 text('taskTitle',t('任务分支','Task branches')+' · '+groups.size);
 text('taskHelp',feed||archive?t('按本地登记的分支和开始时间显示，仅含当前窗口。','Locally registered branches by start time in this window.'):t('分支来自导入文件，未验证来源。','Branch labels come from the file and are not authenticated.'));
 for(const group of groups.values()){
  group.sort((a,b)=>a.start-b.start);
  const turns=new Map();for(const {task} of group)if(!turns.has(task.turn))turns.set(task.turn,turns.size+1);
  const heading=el('div','');heading.className='line';
  const checkpoint=el('button',t('创建检查点','Create checkpoint'));checkpoint.className='checkpoint';
  checkpoint.onclick=()=>openCheckpoint(group);
  heading.append(el('h3',group[0].task.group.slice(0,8)+' · '+date(group[0].start)),checkpoint);host.append(heading);
  const latest=group.reduce((best,r)=>r.health&&(!best||r.health.attempts>best.attempts)?r.health:best,null);
  if(latest)host.append(el('p',t('已知输入 / 输出','Known input / output')+` · ${latest.coverage?latest.input+' / '+latest.output:'—'} · `+t('用量覆盖','Coverage')+` ${latest.coverage}/${latest.attempts}`));
  drawBudget(host,group.find(r=>r.task.budget)?.task.budget,latest);
  for(const r of group){
   const task=r.task,btn=el('button','');btn.className='record';btn.onclick=()=>details(r);
   const from=task.orphan?'? → ':task.parent?(turns.get(task.parent)||'?')+' → ':'';
   for(const v of [from+turns.get(task.turn)+' · '+t('尝试 ','Attempt ')+task.attempt,r.model||'—',r.mode||'—',r.fullReason?reasonLabel(r.fullReason):stage(r),ms(r.totalMs)])btn.append(el('span',v));
   host.append(btn);
  }
 }
}

function drawHealth(){
 const host=$('alerts');host.replaceChildren();
 const labels={
  growth:[t('输入突增','Input spike'),t('检查新增附件或工具输出。','Check new attachments or tool output.')],
  cache:[t('缓存读取率下降','Cache share dropped'),t('核对历史前缀与缓存策略。','Review the prefix and cache policy.')],
  full:[t('连续全量发送','Consecutive full sends'),t('查看全量原因，确认是否需要续传。','Check the full-send reason and whether reuse was expected.')],
  repeat:[t('疑似工具重复','Possible tool repetition'),t('核对工具结果是否推动了任务。','Check whether the repeated result advanced the task.')],
  budget:[t('用量达到预算提醒线','Token budget threshold'),t('核对已知用量和剩余预算。','Review recorded usage and remaining budget.')]
 };
 for(const r of rows){
  for(const a of r.health?.alerts||[]){
   const [title,help]=labels[a.kind];
   const evidence=a.kind==='budget'?`${a.after} / ${a.before} tokens`:a.kind==='cache'?`${a.before.toFixed(1)}% → ${a.after.toFixed(1)}%`:a.kind==='growth'?`${a.before} → ${a.after} tokens`:a.after+t(' 轮',' rounds');
   const btn=el('button','');btn.onclick=()=>details(r);
   btn.append(el('strong',title),el('span',evidence),el('small',`${r.task.group.slice(0,8)} · ${date(r.start)} · ${help}`));host.append(btn);
  }
 }
 $('health').hidden=!rows.some(r=>r.health);
 text('healthTitle',t('分支提示','Branch alerts')+' · '+host.childElementCount);
 text('healthHelp',t('只读提示，点击查看对应请求。未触发规则不等于任务正常。','Read only. Select an alert for details. No alerts does not imply progress.'));
}

function drawArchive(){
 const {group,cursors,items,next,loading,error}=archive;
 text('local',t('历史 · 只读','History · Read only'));
 text('title',t('历史分支','Branch history'));
 text('help',group?t('统计和筛选仅针对本批请求。','Stats and filters cover this batch only.'):t('选择分支，或输入完整的分支 UUID。','Select a branch or enter its full UUID.'));
 text('historyLabel',t('分支 UUID','Branch UUID'));text('historySearch',t('查询','Search'));
 text('historyBack',t('返回分支列表','Back to branches'));$('historyBack').hidden=!group;
 text('historyPrev',t('较新一批','Newer'));text('historyNext',t('较早一批','Older'));
 $('historyPages').hidden=loading||(next==null&&cursors.length===1);
 $('historyPrev').disabled=cursors.length===1;$('historyNext').disabled=next==null;
 const host=$('historyItems');host.replaceChildren();
 for(const item of items){
  const btn=el('button','');btn.dataset.group=item.group;
  btn.append(el('span',item.group),el('span',date(item.last)),el('span',item.requests+t(' 次请求',' requests')));
  btn.onclick=()=>openGroup(item.group);host.append(btn);
 }
 text('status',loading?t('正在读取历史…','Loading history…'):error?t('读取失败，请重试或返回实时。','Could not load history. Retry or return to live.'):group?group+' · '+rows.length+t(' 条请求',' requests'):items.length?'':t('暂无已保存的分支','No saved branches'));
}
async function loadArchive(group='',cursors=[0],list=[0]){
 if(!native||!historyEnabled||busy||group&&!uuid(group))return;
 archive?.controller.abort();feed?.close();feed=null;connected=false;active=[];$('active').replaceChildren();reset();
 const view=archive={group,cursors,list,items:[],loading:true,controller:new AbortController()};
 $('historyGroup').value=group;render();
 try{
  const query=group?'group='+group:'limit=50';
  const response=await fetch(`/history?${query}&before=${cursors.at(-1)}`,{signal:view.controller.signal,cache:'no-store'});
  if(!response.ok)throw Error();
  const data=await response.json();if(view!==archive)return;
  if(group){
   const log=VeyraLog.summary();for(const r of data.rows)log.add(JSON.stringify(r));
   stats=log.result();rows=data.rows;
  }else view.items=data.items.filter(item=>uuid(item.group));
  view.next=Number.isSafeInteger(data.next)&&data.next>0?data.next:null;
 }catch{view.error=true}finally{if(archive===view){view.loading=false;render()}}
}
function openGroup(group){loadArchive(group,[0],archive.group?archive.list:archive.cursors)}
$('showHistory').onclick=()=>loadArchive();
$('historyForm').onsubmit=e=>{
 e.preventDefault();const group=$('historyGroup').value.trim().toLowerCase();
 if(!uuid(group)){text('status',t('请输入完整的分支 UUID。','Enter a complete branch UUID.'));$('historyGroup').focus();return}
 openGroup(group);
};
$('historyBack').onclick=()=>loadArchive('',archive.list);
$('historyPrev').onclick=()=>loadArchive(archive.group,archive.cursors.slice(0,-1),archive.list);
$('historyNext').onclick=()=>loadArchive(archive.group,[...archive.cursors,archive.next],archive.list);

// Freeze the selected window. Never read archive contents or execute imported text.
let checkpointDraft=null;
function renderExports(){
 $('exports').hidden=!exportLog.length;
 if(!exportLog.length)return;
 text('exportsTitle',t('本页导出记录','Export log')+' · '+exportLog.length);
 text('exportsHelp',t('仅记录本页最近 50 次下载请求，关闭或刷新页面即清除。不保存交接正文。','Last 50 download requests in this tab. Cleared on reload or close. No handoff content retained.'));
 text('forgetExports',t('清除记录','Clear log'));
 $('exportList').replaceChildren(...exportLog.map(x=>el('li',`${date(x.at)} · ${x.group} · ${x.format} · ${x.count} ${t('条请求','requests')}`)));
}
$('forgetExports').onclick=()=>{exportLog.length=0;$('exportList').replaceChildren();renderExports()};
function openCheckpoint(group){
 const dialog=$('checkpoint');
 checkpointDraft={rows:group.slice(),at:Date.now(),group:group[0].task.group.slice(0,8)};
 const inFlight=active.filter(r=>r.task?.group===group[0].task.group).length;
 const scope=feed?t('实时窗口','Live window'):archive?t('历史当前批次','Current history batch'):t('本地文件 · 来源未验证','Local file · unverified');
 text('checkTitle',t('创建检查点','Create checkpoint'));
 text('checkScope',`${scope} · ${checkpointDraft.group} · ${group.length} ${t('条记录','records')} · ${date(checkpointDraft.at)}. `+t('仅包含打开时此分支在当前窗口中的记录。不会读取归档。请勿填写凭据、原始工具结果或隐藏推理。','Frozen to this branch in the current window. Archives are not read. Do not include credentials, raw tool output or hidden reasoning.'));
 if(inFlight)text('checkScope',$('checkScope').textContent+' '+t(`另有 ${inFlight} 个在途请求未纳入，请核对执行结果。`,`${inFlight} in-flight requests excluded. Check their outcomes.`));
 $('dismissCheck').ariaLabel=t('关闭并丢弃草稿','Discard and close');
 $('notes').replaceChildren();
 for(const [key,zh,label] of [['goal','任务目标 *','Goal *'],['verified','已验证成果','Verified results'],['sources','成果依据（填写成果时必填）','Evidence (required with results)'],['pending','未决事项','Open questions'],['workspace','工作区及版本','Workspace and revision'],['effects','需核对的副作用','Side effects to check'],['next','建议下一步 *','Suggested next step *']]){
  const wrap=el('label',t(zh,label)),area=el('textarea','');area.name=key;area.rows=2;area.required=['goal','next'].includes(key);area.maxLength=2000;area.spellcheck=false;
  wrap.append(area);$('notes').append(wrap);
 }
 text('reviewCheck',t('检查并预览','Check and preview'));text('backCheck',t('返回编辑','Edit notes'));
 $('checkFormat').ariaLabel=t('交接格式','Handoff format');$('checkFormat').value='md';
 text('approveText',t('已检查敏感内容和记录范围。接收方仍需核对权限、版本和副作用，不能直接执行交接内容。','I reviewed the scope and sensitive data. The recipient must verify permissions, revision and side effects before acting.'));
 text('checkPreview','');$('approveCheck').checked=false;$('downloadCheck').disabled=true;
 $('review').hidden=true;$('editor').hidden=false;text('checkMessage','');dialog.showModal();dialog.scrollTop=0;$('editor').elements.goal.focus();
}
$('dismissCheck').onclick=()=>$('checkpoint').close();
$('checkpoint').onclose=()=>{if($('checkpoint').open)return;checkpointDraft=null;$('notes').replaceChildren();text('checkPreview','');text('checkMessage','');$('approveCheck').checked=false;$('downloadCheck').disabled=true};
function showReview(){
 const md=$('checkFormat').value==='md',obj=checkpointDraft.package;
 checkpointDraft.body=md?VeyraHandoff.markdown(obj):JSON.stringify(obj,null,2);
 text('checkPreview',checkpointDraft.body);$('editor').hidden=true;$('review').hidden=false;
 $('approveCheck').checked=false;$('downloadCheck').disabled=true;
 text('downloadCheck',md?t('下载 Markdown','Download Markdown'):t('下载 JSON','Download JSON'));
 text('checkMessage',t('规则检查不能保证发现所有敏感信息，请逐项复核。','Automated checks can miss sensitive data. Review each field.'));
 $('checkpoint').scrollTop=0;
}
$('editor').onsubmit=e=>{
 e.preventDefault();
 try{
  checkpointDraft.package=VeyraHandoff.create(checkpointDraft.rows,Object.fromEntries(new FormData(e.currentTarget)),checkpointDraft.at);
  showReview();$('checkPreview').focus();
 }catch(err){
  text('checkMessage',err.message==='sensitive'?t('疑似包含敏感内容，请删除后再试。','Remove potential secrets before previewing.'):err.message==='sources'?t('请提供已验证成果的依据。','Provide evidence for the verified results.'):t('请检查必填内容及分支记录是否完整有效。','Check required fields and branch records.'));
 }
};
$('checkFormat').onchange=showReview;
$('backCheck').onclick=()=>{$('editor').hidden=false;$('review').hidden=true;text('checkMessage','');text('checkPreview','');$('editor').elements.goal.focus()};
$('approveCheck').onchange=()=>{$('downloadCheck').disabled=!$('approveCheck').checked};
$('downloadCheck').onclick=()=>{
 if(!$('approveCheck').checked||$('review').hidden||!checkpointDraft?.body)return;
 const format=$('checkFormat').value==='md'?'md':'json';
 const file=new Blob([checkpointDraft.body],{type:format==='md'?'text/markdown;charset=utf-8':'application/json'});
 const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=`veyra-${checkpointDraft.group}-${checkpointDraft.at}.${format}`;
 exportLog.unshift({at:Date.now(),format,group:checkpointDraft.group,count:checkpointDraft.rows.length});exportLog.length=Math.min(exportLog.length,50);renderExports();
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 $('approveCheck').checked=false;$('downloadCheck').disabled=true;text('checkMessage',t('已请求下载。请妥善保管交接文件。','Download requested. Keep the handoff file private.'));
};

'use strict';
// A handoff is a document, not a command or a replacement for the current data source.
const receive=(()=>{
 const dialog=$('receiver');
 let current=null,comparison=null,revision=0,second=false;
 const labels=()=>({goal:t('目标','Goal'),verified:t('已验证成果','Verified results'),sources:t('依据','Evidence'),workspace:t('工作区及版本','Workspace and revision'),pending:t('未决事项','Open issues'),effects:t('待核对副作用','Side effects to check'),next:t('建议下一步','Suggested next step')});
 function invalidate(){
  $('reviewed').checked=false;$('makeBrief').disabled=true;$('brief').value='';$('brief').hidden=true;
  $('copyBrief').hidden=true;text('copyStatus','');
 }
 function clear(){
  revision++;current=null;comparison=null;second=false;invalidate();
  $('incoming').value='';$('received').hidden=true;
  for(const id of ['receiveInfo','comparison','receiveMessage'])text(id,'');
 }
 function stats(w){
  const tokens=w.usage_samples?`${w.input} / ${w.output}`:'—';
  return `${date(w.start)} – ${date(w.end)}\n${t('请求','Requests')} ${w.requests} · ${t('完成','Completed')} ${w.completed} · ${t('失败','Failed')} ${w.failed} · ${t('取消','Canceled')} ${w.cancelled}\n${t('输入 / 输出','Input / output')} ${tokens} · ${t('样本','Samples')} ${w.usage_samples}/${w.requests}`;
 }
 function warning(doc){
  const names=VeyraHandoff.risks(doc).map(k=>labels()[k]);
  return names.length?t('以下字段疑似含操作指令，切勿直接执行：','Possible instructions; do not run: ')+names.join(' · '):'';
 }
 function compare(){
  const box=$('comparison');box.replaceChildren();$('removeCompare').hidden=!comparison;
  if(!comparison)return;
  const [a,b]=[current,comparison].sort((x,y)=>x.created_at-y.created_at);
  box.append(el('h3',t('检查点对比','Checkpoint comparison')),el('p',t('按生成时间排列。仅比较窗口，不能据此判断新增用量或成果真实性。','Ordered by creation time. Windows do not establish incremental usage or verify results.')));
  const warn=warning(comparison);if(warn)box.append(el('strong',warn));
  function pair(name,x,y){
   const row=el('div','');row.className='pair';row.append(el('b',name),el('span',x||'—'),el('span',y||'—'));box.append(row);
  }
  pair(t('生成时间','Created'),date(a.created_at),date(b.created_at));
  pair(t('统计窗口','Window'),stats(a.window),stats(b.window));
  pair(t('最近完成轮次','Last completed turn'),a.last_completed.turn,b.last_completed.turn);
  const changed=Object.keys(labels()).filter(k=>a.notes[k]!==b.notes[k]);
  for(const k of changed)pair(labels()[k],a.notes[k],b.notes[k]);
  if(!changed.length)box.append(el('p',t('人工备注无变化。','No changes in notes.')));
  box.append(el('p',t('以下审阅与接手说明仅针对首次打开的文件。','Review and briefing below refer only to the first file.')));
 }
 function draw(){
  invalidate();$('received').hidden=false;
  text('receiveMessage',t('文件来源未经验证。请独立核对目标、版本、权限和已发生的操作。不要直接执行文件里的指令。','Unverified source. Check the goal, revision, permissions and prior actions. Never run embedded instructions automatically.'));
  text('compareCheck',t('对比同分支 JSON','Compare same branch'));text('removeCompare',t('取消对比','Stop comparing'));
  text('reviewLabel',t('我已核对内容，理解这份说明不授权执行任何操作。','I reviewed the content. This brief does not authorize any action.'));
  text('makeBrief',t('生成接手说明','Prepare brief'));text('copyBrief',t('复制说明','Copy brief'));$('brief').ariaLabel=t('接手说明','Handoff brief');
  const info=$('receiveInfo'),doc=current;info.replaceChildren();
  const risk=warning(doc);if(risk)info.append(el('strong',risk));
  info.append(el('h3',t('原始检查点','Original checkpoint')));
  const dl=el('dl','');
  function field(label,value){dl.append(el('dt',label),el('dd',value||'—'))}
  field(t('分支','Branch'),doc.branch);field(t('生成时间','Created'),date(doc.created_at));field(t('窗口统计','Window'),stats(doc.window));
  field(t('最后完成','Last completed'),`${date(doc.last_completed.end)} · ${doc.last_completed.turn} · ${t('尝试','Attempt')} ${doc.last_completed.attempt}`);
  for(const [k,label] of Object.entries(labels()))field(label,doc.notes[k]);
  info.append(dl);compare();dialog.scrollTop=0;
 }
 async function open(file,asSecond=false){
  if(!file||asSecond&&!current)return;
  if(!asSecond)clear();else{comparison=null;compare();invalidate()}
  const token=++revision;
  text('receiveTitle',t('审阅交接包','Review handoff'));$('closeReceive').ariaLabel=t('关闭并清除','Close and clear');
  text('receiveMessage',t('正在检查文件…','Checking file…'));if(!dialog.open)dialog.showModal();
  try{
   if(file.size>131072)throw Error('size');
   const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   if(token!==revision)return;
   const doc=VeyraHandoff.parse(raw);
   if(asSecond){if(doc.branch!==current.branch)throw Error('branch');comparison=doc}else current=doc;
   draw();
  }catch(e){
   if(token!==revision)return;
   const msg={branch:t('分支不同，不能对比。','Different branches cannot be compared.'),size:t('文件超过 128 KiB。','File exceeds 128 KiB.'),version:t('不支持此交接格式。','Unsupported handoff version.'),sensitive:t('疑似包含敏感内容，已拒绝载入。','Possible sensitive data. Import blocked.')};
   text('receiveMessage',Object.hasOwn(msg,e.message)?msg[e.message]:t('校验失败。请选择完整的 Veyra JSON 交接包。','Invalid file. Choose a complete Veyra JSON handoff.'));
   dialog.scrollTop=0;
  }
 }
 function choose(extra){second=extra;$('incoming').value='';$('incoming').click()}
 $('importCheck').onclick=()=>choose(false);$('compareCheck').onclick=()=>choose(true);
 $('incoming').onchange=e=>open(e.target.files[0],second);
 $('closeReceive').onclick=()=>{clear();dialog.close()};dialog.onclose=()=>{if(!dialog.open)clear()};
 $('removeCompare').onclick=()=>{comparison=null;draw()};
 $('reviewed').onchange=()=>{if(!$('reviewed').checked)invalidate();else $('makeBrief').disabled=false};
 $('makeBrief').onclick=()=>{
  if(!current||!$('reviewed').checked)return;
  $('brief').value=VeyraHandoff.brief(current,en);$('brief').hidden=false;$('copyBrief').hidden=false;$('brief').focus();
 };
 $('copyBrief').onclick=async()=>{
  if(!$('reviewed').checked||!$('brief').value)return;
  const token=revision;
  try{await navigator.clipboard.writeText($('brief').value);if(token===revision)text('copyStatus',t('已复制说明。','Brief copied.'))}
  catch{if(token===revision){$('brief').select();text('copyStatus',t('请手动复制已选文字。','Copy the selected text manually.'))}}
 };
 return open;
})();
function handleDrop(file){
 if(!file||document.querySelector('dialog[open]'))return;
 if(/\.json$/i.test(file.name))return receive(file);
 return read(file);
}

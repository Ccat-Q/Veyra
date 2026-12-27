'use strict';
const $=id=>document.getElementById(id);
let en=!navigator.language.startsWith('zh'),rows=[],stats,filename='',page=0,busy=false,failed=false;
const t=(zh,english)=>en?english:zh;
const text=(id,s)=>$(id).textContent=s;
const ms=n=>Number.isFinite(n)?n+' ms':'—';
function el(type,s){const node=document.createElement(type);node.textContent=s;return node}
function stage(r){return ({completed:t('已完成','Completed'),failed:t('失败','Failed'),cancelled:t('已取消','Canceled')})[r.stage]}
function date(v){return Number.isFinite(v)&&Number.isFinite(new Date(v).getTime())?new Date(v).toLocaleString(en?'en-US':'zh-CN',{hour12:false}):'—'}
function details(r){
 text('subtitle',t('请求详情','Request details'));$('close').ariaLabel=t('关闭','Close');$('fields').replaceChildren();
 for(const [k,v] of [['ID',r.id],[t('开始时间','Started'),date(r.start)],[t('模型','Model'),r.model],[t('状态','Status'),stage(r)],['HTTP',r.status],[t('传输','Transport'),r.transport],[t('模式','Mode'),r.mode],[t('回退原因','Fallback'),r.fallback],[t('结束原因','Reason'),r.reason==='response.completed'?t('请求已完成','Request completed'):r.reason],[t('工具 ID 重映射','Tool ID remap'),r.remap?t('是','Yes'):t('否','No')],[t('首事件','First event'),ms(r.firstEventMs)],[t('推理','Reasoning'),ms(r.reasoningMs)],[t('首正文','First text'),ms(r.textMs)],[t('首工具','First tool'),ms(r.toolMs)],[t('总耗时','Total'),ms(r.totalMs)],[t('接收字节','Bytes in'),r.bytesIn],[t('末次发送字节','Last send bytes'),r.bytesOut]])$('fields').append(el('dt',k),el('dd',v??'—'));
 $('details').showModal();
}
function render(){
 document.documentElement.lang=en?'en':'zh-CN';text('lang',t('English','简体中文'));text('local',t('本地只读','Local · Read only'));text('title',t('传输记录','Transport log'));text('help',t('选择或拖入 Veyra 的 JSONL 日志。文件仅在浏览器内读取，不会上传。','Choose or drop a Veyra JSONL file. It stays in this browser.'));text('open',t('选择日志','Choose log'));text('clear',t('清除','Clear'));text('prev',t('上一页','Previous'));text('next',t('下一页','Next'));
 $('open').disabled=busy;$('clear').hidden=busy||!filename;$('panel').hidden=busy||!stats?.counts.requests;
 text('status',busy?t('正在读取…','Reading…'):failed?t('无法读取文件','Could not read file'):filename?`${filename} · ${stats.counts.requests} ${t('条有效记录','valid records')} · ${stats.counts.invalid} ${t('条无效记录','invalid records')}`:'');
 if($('panel').hidden)return;
 const c=stats.counts;$('stats').replaceChildren();
 for(const [k,v] of [[t('完成 / 总数','Completed / total'),`${c.completed} / ${c.requests}`],['Full / Delta',`${c.full} / ${c.delta}`],[t('回退','Fallback'),c.fallback],[t('平均首正文','Mean first text'),ms(stats.times.textMs.mean)]]){const n=el('div',k);n.append(el('b',v));$('stats').append(n)}
 const key=$('filter').value||'all';$('filter').ariaLabel=t('筛选请求','Filter requests');$('filter').replaceChildren();
 for(const [value,label] of Object.entries({all:t('全部','All'),ws:'WebSocket',sse:'SSE',http:'HTTP',full:'Full',delta:'Delta',fallback:t('发生回退','Fallback'),failed:t('失败','Failed'),cancelled:t('已取消','Canceled')}))$('filter').add(new Option(label,value));
 $('filter').value=key;
 const list=rows.filter(r=>key==='all'||[r.transport,r.mode,r.stage].includes(key)||key==='fallback'&&r.fallback);
 text('history',(c.requests>rows.length?t('末 1000 条','Last 1,000'):t('请求','Requests'))+' · '+list.length);
 $('list').replaceChildren();
 for(const r of list.slice(page*20,page*20+20)){
  const btn=el('button','');btn.className='record';btn.onclick=()=>details(r);
  for(const v of [date(r.start),r.model||'—',[r.transport,r.mode].filter(Boolean).join(' · ')||'—',r.fallback?t('回退','Fallback'):stage(r),ms(r.totalMs)])btn.append(el('span',v));$('list').append(btn);
 }
 if(!list.length)text('list',t('没有符合条件的记录','No matching records'));
 text('page',`${page+1} / ${Math.max(1,Math.ceil(list.length/20))}`);$('prev').disabled=!page;$('next').disabled=(page+1)*20>=list.length;
}
function reset(){rows=[];stats=null;filename='';page=0;failed=false;$('file').value='';$('filter').replaceChildren();$('list').replaceChildren();$('stats').replaceChildren();$('fields').replaceChildren()}
async function read(file){
 if(!file||busy)return;reset();busy=true;render();
 try{
  const log=VeyraLog.summary(),ring=[];let n=0,tail='',skip=false;
  function add(line){const r=log.add(line);if(!r)return;const safe={};for(const k of ['id','start','model','stage','status','transport','mode','fallback','reason','remap','firstEventMs','reasoningMs','textMs','toolMs','totalMs','bytesIn','bytesOut']){const v=r[k];if(typeof v==='boolean'||Number.isFinite(v)||typeof v==='string'&&v.length<=256)safe[k]=v}ring[n++%1000]=safe}
  for await(const chunk of file.stream().pipeThrough(new TextDecoderStream())){
   const parts=chunk.split('\n');
   for(let i=0;i<parts.length;i++){
    if(!skip)tail+=parts[i];if(tail.length>65536){skip=true;tail=''}
    if(i<parts.length-1){add(skip?'!':tail);skip=false;tail=''}
   }
  }
  add(skip?'!':tail);stats=log.result();filename=file.name;rows=Array.from({length:ring.length},(_,i)=>ring[(n-1-i)%1000]);
 }catch{reset();failed=true}finally{busy=false;render()}
}
$('lang').onclick=()=>{en=!en;render()};$('open').onclick=()=>$('file').click();$('file').onchange=e=>read(e.target.files[0]);$('clear').onclick=()=>{reset();render()};$('close').onclick=e=>{e.preventDefault();$('details').close()};$('filter').onchange=()=>{page=0;render()};$('next').onclick=()=>{page++;render()};$('prev').onclick=()=>{page--;render()};
window.ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')};window.ondragleave=()=>$('drop').classList.remove('drag');window.ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');read(e.dataTransfer.files[0])};render();

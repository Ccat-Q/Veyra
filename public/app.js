'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = x => String(x ?? '').replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const {english,menu,onLanguage,themeControl,adapter}=VeyraConsole;
const locale=english?'en':'zh-CN',tr=(zh,en)=>english?en:zh;
onLanguage(()=>location.reload(),()=>toast(tr('浏览器无法保存语言设置','Unable to save language preference')));
if(english){
 document.title='Veyra console';$('gate').ariaLabel='Connect to console';
 document.querySelector('.splash').lastChild.textContent='Connecting…';
}
const events={
 model_not_configured:tr('当前提供商未配置此模型或接口','Model or endpoint not configured for this provider'),
 'response.completed':tr('请求已完成','Request completed'),
 'response.failed':tr('上游处理请求失败','Upstream request failed'),
 'response.incomplete':tr('上游未完成响应','Incomplete upstream response'),
 error:tr('上游返回错误','Upstream error'),operator:tr('管理员已中断请求','Canceled by operator'),
 client_closed:tr('客户端已断开连接','Client disconnected'),
 incomplete_stream:tr('响应流提前结束','Response stream ended early'),upstream_http:tr('上游返回 HTTP 错误','Upstream HTTP error'),
 upstream_error:tr('上游请求出错','Upstream request error'),fallback_failed:tr('切换到备用连接失败','Fallback connection failed'),
 body_too_large:tr('请求内容过大','Request too large'),test_rejected:tr('测试请求被拒绝','Test rejected'),test_ws_unavailable:tr('WebSocket 测试不可用','WebSocket test unavailable'),
 open_timeout:tr('连接上游超时','Upstream connection timed out'),missing:tr('找不到上一轮响应','Previous response not found'),
 slow:tr('客户端读取响应过慢','Client is reading too slowly'),format:tr('上游响应格式异常','Invalid upstream response')
};
const eventLabel=key=>Object.hasOwn(events,key)?events[key]:key;
// Translate only known service messages, never request or archive contents.
const messages={
  '当前数据源不支持此操作':'Operation not supported by this source',
  '保存提供商配置':'Save provider profile','预览提供商导入':'Preview provider import',
  '提供商配置无效':'Invalid provider configuration',
  '提供商配置已更新，请刷新':'Provider settings changed. Refresh and try again.',
  '请先解除桥绑定':'Unbind the bridge first.',
  '没有可导入的提供商':'No providers to import',
  '提供商列表不可用':'Provider list unavailable',
  '提供商数量已达上限':'Provider limit reached',
  '保存提供商':'Save provider','删除提供商':'Delete provider','导入提供商':'Import provider','提供商配置':'Provider settings',
  "操作失败": "Operation failed",
  "请求已结束、未满 60 秒或实例已变化": "Request ended, has waited less than 60 seconds, or moved to another instance",
  "价格不可用": "Pricing unavailable",
  "当前模型非直达主桥的 Responses 路由，不能定向测试": "This model does not use Responses directly on the primary bridge. Targeted tests are unavailable.",
  "测速 ": "Benchmark ",
  "切换模型路由": "Change routing",
  "回滚路由": "Roll back routing",
  "排空重启": "Drain and restart",
  "中断请求": "Cancel request",
  "启动测速": "Start test",
  "停止测速": "Stop test",
  "测算费用": "Estimate cost",
  "无此接口": "Endpoint not found",
  "请先登录 Magpie 管理站": "Sign in to Magpie",
  "登录后返回 Veyra 运维台": "Return to Veyra after signing in",
  "请登录 Magpie": "Sign in to Magpie",
  "未找到页面": "Page not found",
  "实时连接过多": "Too many live connections",
  "无效时间范围": "Invalid time range",
  "记录无效": "Invalid record",
  "查看脱敏归档": "View redacted archive",
  "未知操作": "Unknown operation",
  "来源或会话校验失败": "Origin or session check failed",
  "参数过长": "Parameter too long",
  "参数无效": "Invalid parameters",
  "操作标识无效": "Invalid operation ID",
  "该请求已结束或所在实例已更换": "Request ended or the instance changed",
  "测速进行中，请稍后再操作": "Test in progress. Try again later.",
  "路由参数无效": "Invalid routing parameters",
  "模型无效": "Invalid model",
  "报价过期，请重新确认": "Quote expired. Review again.",
  "价格已变，请重新报价": "Price changed. Get a new estimate.",
  "服务正忙": "Service busy",
  "任务已结束": "Task ended",
  "成功": "Successful",
  "未执行或失败": "Skipped or failed",
  "管理组件暂不可用，请检查服务状态": "Management service unavailable. Check service status.",
  "已隐藏": "Redacted",
  "长行已隐藏": "Long line redacted",
  "无可显示的脱敏文本": "No redacted text to display",
  "正文超过上限": "Body too large",
  "无网关脱敏确认，不提供正文": "Content unavailable because gateway redaction could not be verified",
  "批次无效": "Invalid batch",
  "归档不可用": "Archive unavailable",
  "时间范围无效": "Invalid time range",
  "请求过大": "Request too large",
  "无效的模型或档位": "Invalid model or size",
  "当前未获取到可核实的单价": "Verified pricing unavailable",
  "按未缓存输入和输出上限估算超过 1 美元，请选择更小档位": "Estimated cost exceeds $1 for uncached input and maximum output. Select a smaller size.",
  "输入 ": "Input ",
  " / 输出 ": " / output ",
  " 每百万 Token；按缓存写入与输入较高价、15% 输入余量估算": " per million tokens. Includes a 15% input margin at the higher of the cache write and input rates.",
  '配置异常，操作已停止':'Invalid configuration. Operation stopped.',
  '重复字段':'Duplicate field','需要 JSON 对象':'Expected a JSON object',
  '文件已更改，请刷新':'File changed. Refresh the page.', '发现不支持的模型接口':'Unsupported model API',
  '路由发生外部变更，等待人工复核':'External routing change detected. Manual review required.',
  '模式发生外部变更，等待人工复核':'External mode change detected. Manual review required.',
  '版本冲突，请刷新':'Version conflict. Refresh the page.', '没有可回滚的版本':'No previous version',
  '未知模型或模式':'Unknown model or mode','路由写入冲突':'Conflicting routing update',
  '实例未就绪':'Instance not ready','排空超时':'Drain timed out','就绪':'Ready',
  '当前路由不是受管桥，停止切换':'Current route is not a managed bridge. Switch canceled.',
  '主实例就绪，等待备用请求完成':'Primary ready. Waiting for standby requests to finish.',
  '正在恢复主实例':'Restoring primary','已切备用，等待主实例请求完成':'Using standby. Waiting for primary requests to finish.',
  '正在重启主实例':'Restarting primary','正在切回主实例':'Switching back to primary',
  '主实例已恢复，备用已停止':'Primary restored. Standby stopped.', '恢复失败':'Recovery failed',
  '重启未完成，已恢复主实例':'Restart incomplete. Primary restored.',
  '异常中止，保留可用实例；请检查路由并重试恢复':'Operation stopped. Available instances remain active. Check routing and retry recovery.',
  '恢复上次操作':'Resuming last operation','准备备用实例':'Preparing standby',
  '无效操作':'Invalid operation','缺少操作字段':'Missing operation fields','已有操作正在执行':'Operation in progress',
  '备用实例已在使用':'Standby already in use','请先恢复上次重启':'Resume the previous restart first',
  '无效 JSON':'Invalid JSON','操作失败，请检查服务状态':'Operation failed. Check service status.',
  '拒绝访问':'Access denied','无效请求帧':'Invalid request frame',
  "超出预算": "Budget exceeded"
};
function serviceText(value){
 if(!english||typeof value!=='string')return value;
 if(Object.hasOwn(messages,value))return messages[value];
 if(value.startsWith('测速 '))return 'Benchmark '+serviceText(value.slice(3));
 if(value.startsWith('输入 $'))return value.replace('输入 $','Input $').replace(' / 输出 $',' / output $').replace(' 每百万 Token；按缓存写入与输入较高价、15% 输入余量估算',messages[' 每百万 Token；按缓存写入与输入较高价、15% 输入余量估算']);
 return value;
}

const paths = {
  providers:'M3 4h18v6H3z M3 14h18v6H3z M6 7h1 M6 17h1',
  home:'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
  live:'M2 12h5l3-9 4 18 3-9h5',
  history:'M3 12a9 9 0 1 0 2-5.7L3 9 M3 4v5h5 M12 7v5l3 2',
  route:'M6 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4 M18 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4 M8 6h8a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h8',
  test:'M8 3h8 M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3 M8 15h8',
  audit:'M6 5H4v16h16V5h-2 M8 3h8v4H8z M8 12h8 M8 16h5',
  menu:'M3 5h18M3 12h18M3 19h18', close:'M5 5l14 14M5 19L19 5',
  refresh:'M20 9a8.4 8.4 0 1 0 .3 6 M20 3v6h-6', sun:'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1',
  moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z', check:'M4 12l5 5L20 6',
  warn:'M12 4 2 21h20L12 4Z M12 10v4 M12 17v.1', info:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 11v5 M12 8v.1',
  clock:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 7v5l4 2', next:'m9 5 7 7-7 7', prev:'m15 5-7 7 7 7',
  bytes:'M7 4v16 M3 8l4-4 4 4 M17 4v16 M13 16l4 4 4-4',
  success:'M21 11v1a9 9 0 1 1-5-8 M9 11l3 3 9-10',
  inbox:'M3 13 6 5h12l3 8v6H3z M3 13h5l1 2h6l1-2h5',
  search:'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15 M16 16l5 5'
};
const icon = (key,n=18) => `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="${paths[key] || paths.info}"/></svg>`;
const pageNames = {home:tr('运行总览','Overview'),live:tr('实时请求','Live requests'),history:tr('请求历史','History'),route:tr('路由管理','Routing'),providers:tr('提供商','Providers'),test:tr('性能测试','Benchmarks'),audit:tr('操作审计','Audit log')};
const pageText = {home:'',live:tr('跟踪桥接中的请求，定位长时间等待的连接','Track requests and spot long waits.'),history:tr('查看已结束请求与各阶段耗时','Inspect finished requests and timing by stage.'),route:tr('为各模型选择出站策略，变更会影响所有调用方','Choose how each model connects upstream. Changes affect all callers.'),providers:tr('管理本地配置，不改变当前网关路由。','Manage local profiles without changing live gateway routes.'),test:tr('使用合成输入比较各传输方式，测试会产生实际用量','Compare transports with synthetic inputs. Tests incur charges.'),audit:tr('查看控制台的操作结果与执行时间','Review actions and their outcomes.')};
const methods = {auto:tr('自动选择','Automatic'),ws:tr('优先 WebSocket','Prefer WebSocket'),sse:tr('强制 SSE','Force SSE'),chat:'Chat'};
const methodHelp = {auto:tr('交由 Magpie 选择上游接口。','Let Magpie choose the upstream API.'),ws:tr('优先使用 Responses WebSocket；未建立连接时可回退到 HTTPS。','Try Responses over WebSocket first. Fall back to HTTPS if the connection cannot be established.'),sse:tr('固定使用 Responses 的 HTTP 流式接口。','Stream Responses over HTTP only.'),chat:tr('经 Chat Completions 发送。','Send requests via Chat Completions.')};
const stages = {received:tr('已接收','Received'),connecting:tr('正在连接','Connecting'),sent:tr('等待响应','Waiting'),reasoning:tr('推理中','Reasoning'),text:tr('输出中','Streaming'),tool:tr('工具调用','Tool call'),completed:tr('已完成','Completed'),complete:tr('已完成','Completed'),done:tr('已结束','Ended'),failed:tr('失败','Failed'),cancelled:tr('已取消','Canceled'),canceled:tr('已取消','Canceled'),closed:tr('已关闭','Closed'),error:tr('异常','Error'),timeout:tr('超时','Timed out'),idle:tr('空闲','Idle'),starting:tr('启动中','Starting'),draining:tr('排空中','Draining'),restarting:tr('重启中','Restarting'),running:tr('进行中','Running'),queued:tr('排队中','Queued'),stopping:tr('停止中','Stopping'),stopped:tr('已停止','Stopped'),switching:tr('切换中','Switching'),ready:tr('已就绪','Ready')};
const kinds={short:tr('短提示','Short prompt'),tool:tr('工具回传','Tool round trip'),long:tr('长上下文','Long context')};
const times={'15':tr('15 分钟','15 min'),'60':tr('1 小时','1 hour'),'1440':tr('24 小时','24 hours'),'10080':tr('7 天','7 days'),'43200':tr('30 天','30 days')};
const protocols={ws:'WebSocket',chat:'Chat',sse:'SSE'};
const fmt = new Intl.NumberFormat(locale,{maximumFractionDigits:1});
const has=x=>x!=null && x!=='' && Number.isFinite(Number(x));
const num=x=>has(x)?fmt.format(x):'—';
const duration=x=>!has(x)?'—':x<1000?`${num(x)} ms`:`${(x/1000).toFixed(2)} s`;
const pct=(a,b)=>has(a)&&b>0?(100*a/b).toFixed(1)+'%':'—';
const bytes=n=>{if(!has(n)||n<0)return '—';let i=0;while(n>=1024&&i<4){n/=1024;i++;}return `${num(n)} ${['B','KiB','MiB','GiB','TiB'][i]}`;};
const time=x=>typeof x==='number'?x:typeof x==='string'&&/^\d+$/.test(x)?Number(x):Date.parse(x);
const dt=(x,mode='full')=>{let t=time(x);if(!Number.isFinite(t))return '—';const d=new Date(t),s=n=>String(n).padStart(2,'0');let date=`${s(d.getMonth()+1)}-${s(d.getDate())}`,hm=`${s(d.getHours())}:${s(d.getMinutes())}`;return mode==='hm'?hm:mode==='date'?date:`${mode==='full'?date+' ':''}${hm}:${s(d.getSeconds())}`;};
const tz=Intl.DateTimeFormat().resolvedOptions().timeZone || tr('设备本地时间','Local time');
const label=(dict,k)=>Object.hasOwn(dict,k)?dict[k]:String(k||'—');
const tag=(s,c='')=>`<span class="tag ${c}">${esc(s)}</span>`;
const pill=(s,c='')=>`<span class="pill ${c}"><i class="dot"></i>${esc(s)}</span>`;
const notice=(s,c='info',action='')=>`<div class="notice ${c}">${icon(c==='ok'?'check':c==='info'?'info':'warn')}<span>${esc(s)}</span>${action}</div>`;
const button=(action,text,cls='btn',symbol='',attrs='')=>`<button type="button" class="${cls}" data-act="${action}" ${attrs}>${symbol?icon(symbol,16):''}${esc(text)}</button>`;
const ib=(action,title,symbol,disabled=false)=>button(action,'','icon-btn',symbol,`title="${esc(title)}" aria-label="${esc(title)}" ${disabled?'disabled':''}`);
const empty=(s,note='')=>`<div class="empty">${icon('inbox',26)}<strong>${esc(s)}</strong>${note?`<p>${esc(note)}</p>`:''}</div>`;
const options=(items,sel)=>Object.entries(items).map(([k,v])=>`<option value="${esc(k)}"${String(k)===String(sel)?' selected':''}>${esc(v)}</option>`).join('');
const select=(id,title,items,sel,attrs='')=>`<select id="${id}" aria-label="${esc(title)}" ${attrs}>${options(items,sel)}</select>`;
const field=(name,html)=>`<label class="field">${esc(name)}${html}</label>`;
const dl=items=>`<dl class="dl">${items.map(([n,v])=>`<div><dt>${esc(n)}</dt><dd>${esc(v??'—')}</dd></div>`).join('')}</dl>`;
const tile=(name,value,sub)=>`<section class="tile"><div class="line">${esc(name)}</div><div class="num">${esc(value)}</div><small>${esc(sub)}</small></section>`;
const title=(name,sub='',extra='')=>`<div class="section-title"><div><h2>${esc(name)}</h2>${sub?`<p class="caption">${esc(sub)}</p>`:''}</div>${extra}</div>`;
const table=(heads,trs)=>`<div class="table-wrap"><table><thead><tr>${heads.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${trs.map(({cells,attrs=''})=>`<tr ${attrs}>${cells.map((cell,i)=>`<td data-label="${esc(heads[i])}" class="${Array.isArray(cell)?cell[1]:''}">${Array.isArray(cell)?cell[0]:cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const allows=op=>adapter('magpie',state?.source).allows(op);
const showPage=name=>adapter('magpie',state?.source).page(name);
const pageFromHash=()=>Object.hasOwn(pageNames,location.hash.slice(1))?location.hash.slice(1):'home';
const modelList=['gpt-6.1-sol','gpt-6.2-sol','gpt-6.3-astra'];
let page=pageFromHash(),minutes='60',index=1,metric='latency',state=null,refreshId=0,updated=0,stale='',busy=false,posting=false,live=false,stream=null,liveTick=0,activeSource=0,toastTimer,modalConfirm=null,archiveCtrl=null,currentDialog=null,quoteData=null,quoteError='',quoting=false,quoteNo=0;
let criteria={model:'',caller:'',transport:'',status:''},draftRoutes={},testForm={model:modelList[0],kind:'short',size:'32'};
const active=()=>Array.isArray(state?.active)?state.active:[];
const rows=()=>Array.isArray(state?.rows)?state.rows:[];
const models=()=>Object.keys(state?.routes?.modes||{}).length?Object.keys(state.routes.modes):modelList;
const elapsed=r=>Number.isFinite(time(r.start))?Math.max(0,Date.now()-time(r.start)):null;
const slow=r=>elapsed(r)>=60000;
const inProgress=()=>state?.ops?.stage&&!['idle','done','complete','completed','ready','failed','error','cancelled'].includes(state.ops.stage);
const isError=r=>r.status>=400 || ['failed','error','cancelled','canceled','timeout'].includes(r.stage);
function toast(msg){clearTimeout(toastTimer);$('toasts').textContent=msg;toastTimer=setTimeout(()=>{$('toasts').textContent='';},3800);}
function gate(message,auth=false){
  stopEvents();$('shell').hidden=true;$('gate').hidden=false;closeDialog();menu(false);
  $('gate').innerHTML=`<div class="login stack"><h1>${tr('Veyra 控制台','Veyra console')}</h1>${notice(message,'warn')}<div class="actions">${auth?tr('<a href="/" class="btn primary">回主站登录</a>','<a href="/" class="btn primary">Sign in to Magpie</a>'):''}${button('refresh',tr('重新连接','Reconnect'),'btn','refresh')}</div></div>`;
}
async function request(path,payload,signal){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  signal?.addEventListener('abort',()=>controller.abort(),{once:true});
  try{
    const init={credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'Accept':'application/json'}};
    if(payload!==undefined){if(!state?.csrf)throw Error(tr('操作凭据已失效，请刷新页面。','Session expired. Refresh this page.'));Object.assign(init,{method:'POST',body:JSON.stringify(payload)});Object.assign(init.headers,{'Content-Type':'application/json','X-CSRF-Token':state.csrf,'Idempotency-Key':crypto.randomUUID()});}
    let response;
    try{response=await fetch('./api/'+path,init);}catch(e){throw Error(e.name==='AbortError'?tr('连接超时，请刷新确认最新状态。','Connection timed out. Refresh to check the latest status.'):tr('网络连接失败，请检查连接。','Connection failed. Check your network.'));}
    if(response.status===401||response.redirected){gate(tr('登录已失效，请回主站重新登录。','Session expired. Sign in to Magpie again.'),true);throw Error(tr('需要重新登录','Sign in again'));}
    const body=response.status===204?{}:await response.json().catch(()=>null);
    if(!response.ok||body?.error)throw Error(String(serviceText(body?.error)||`${tr('请求失败（HTTP ','Request failed (HTTP ')}${response.status}${tr('）',')')}`).slice(0,320));
    if(!body)throw Error(tr('服务返回格式异常，请稍后再试。','Unexpected server response. Try again later.'));return body;
  }finally{clearTimeout(timer);}
}
function stopEvents(){stream?.close();stream=null;live=false;}
function connect(){
  if(stream||document.hidden||$('shell').hidden||!window.EventSource)return;
  const source=stream=new EventSource('./api/events');
  source.onmessage=e=>{
    if(stream!==source||!state)return;let data;
    try{data=JSON.parse(e.data);}catch{return;}
    if(!Array.isArray(data.active))return;
    live=true;liveTick=Date.now();activeSource++;state.active=data.active;if(Array.isArray(data.bridges))state.bridges=data.bridges;
    renderHealth();renderActive();
  };
  source.onerror=()=>{if(stream!==source)return;live=false;renderHealth();if(source.readyState===2)stopEvents();};
}
async function refresh(manual=false){
  if(busy&&!manual)return;
  const seq=++refreshId,epoch=activeSource;busy=true;renderHealth();
  try{
    const s=await request('state?minutes='+minutes);if(seq!==refreshId)return;
    if(!s.stats||!Array.isArray(s.rows))throw Error(tr('数据格式不完整。','Incomplete response.'));
    if(epoch!==activeSource&&state){s.active=state.active;s.bridges=state.bridges;}
    if(state?.routes?.version!==s.routes?.version)draftRoutes={};
    if(state&&state.source?.access!==s.source?.access){closeDialog();quoteData=null;draftRoutes={}}
    VeyraConsole.setSource('Magpie',s.source?.access);
    state=s;if(!showPage(page))page='home';updated=Date.now();stale='';$('gate').hidden=true;$('shell').hidden=false;
    if(manual)toast(tr('已更新运行数据','Data refreshed'));
    connect();
  }catch(e){if(seq!==refreshId)return;stale=e.message;if(!state&&$('gate').querySelector('.splash'))gate(stale);else if($('shell').hidden&&manual)toast(stale);}
  finally{if(seq===refreshId){busy=false;if(state&&!$('shell').hidden)render();}}
}
function navigate(){page=pageFromHash();if(state&&!showPage(page))page='home';menu(false);closeDialog();index=1;render();window.scrollTo(0,0);$('main').focus({preventScroll:true});}
function renderHealth(){
  if(!state||$('shell').hidden)return;
  const eventOk=live&&Date.now()-liveTick<35000,slowN=active().filter(slow).length;
  const status=stale?tr('数据过期','Stale'):eventOk?tr('实时','Live'):tr('定时更新','Polling');
  const tools=`${state.source?.access==='observe'?pill(tr('只读','Read only'),'info'):''}${pill(status,stale?'warn':eventOk?'ok':'info')}<span class="muted desktop">${dt(updated,'time')}${tr(' 更新',' updated')}</span>${ib('refresh',tr('刷新数据','Refresh'),'refresh',busy)}${themeControl()}`;
  if($('tools').innerHTML!==tools)$('tools').innerHTML=tools;
  if($('navCount'))$('navCount').textContent=String(active().length);
  const bridges=Array.isArray(state.bridges)?state.bridges:[];
  $('sideFoot').innerHTML=`<strong>${tr('桥接实例','Bridges')}</strong>${bridges.map(b=>`<div class="line"><span>${b.port===19082?tr('主实例','Primary'):tr('备用实例','Standby')} <small class="mono">${esc(b.port)}</small></span>${pill(!b.ok?(b.port===19083?tr('未启用','Inactive'):tr('离线','Offline')):b.draining?tr('排空中','Draining'):tr('在线','Online'),!b.ok?(b.port===19083?'':'bad'):b.draining?'warn':'ok')}</div>`).join('')||tr('<span>暂无实例数据</span>','<span>No bridge data</span>')}<span>${esc(tz)}</span>`;
  const ops=state.ops||{};
  $('alerts').innerHTML=(stale?notice(`${tr('更新失败：','Refresh failed: ')}${stale}${tr(' 当前显示 ',' Showing data from ')}${dt(updated)}${tr(' 的快照。','.')}`,'bad',button('refresh',tr('重试','Retry'),'text-btn')):'')+
    (state.stats.ingestion?.staleMount?notice(tr('日志挂载仍指向旧文件，最新请求可能缺失。请检查挂载。','The log mount points to an old file. Check the mount for missing requests.'),'warn'):'')+
    (state.stats.ingestion?.archiveError?notice(tr('部分归档读取失败，统计可能不完整。请检查归档目录。','Some archives could not be read. Check the archive directory for gaps.'),'warn'):'')+
    (bridges.some(b=>b.port===19082&&!b.ok)&&!inProgress()?notice(tr('有桥接实例离线，请检查实例状态与可用路由。','A bridge is offline. Check its status and available routes.'),'warn'):'')+
    (ops.stage&&ops.stage!=='idle'?notice(`${label(stages,ops.stage)}${ops.message?' · '+serviceText(ops.message):''}`,inProgress()?'info':['failed','error'].includes(ops.stage)?'bad':'ok'):'')+
    (slowN&&page!=='live'?notice(`${slowN}${tr(' 笔在途请求已等待至少 60 秒。',' pending for at least 60 seconds.')}`,'warn',tr('<a class="text-btn" href="#live">查看请求 →</a>','<a class="text-btn" href="#live">View requests →</a>')):'');
}
// Animate changes, never a polling tick. Keep the actual values available immediately.
const motionPref=matchMedia('(prefers-reduced-motion: reduce)');
const moving=new Set();
function play(node,frames,duration,delay=0){
 if(!node?.animate||document.hidden||motionPref.matches)return;
 const a=node.animate(frames,{duration,delay,easing:'cubic-bezier(.2,.76,.2,1)',fill:'backwards'});
 moving.add(a);a.onfinish=a.oncancel=()=>moving.delete(a);
}
motionPref.addEventListener('change',()=>{if(motionPref.matches)for(const a of moving)a.cancel()});
let lastView='',lastGraph='',lastValues=[],previousLive=null;
function animateView(){
 const switched=page!==lastView, graph=`${page}:${metric}:${minutes}`;
 if(switched){
  const sections=document.querySelectorAll('#content>.stack>:nth-child(-n+5)');
  sections.forEach((el,i)=>play(el,[{opacity:.35,transform:'translateY(7px)'},{opacity:1,transform:'none'}],235,i*32));
 }
 if(graph!==lastGraph&&page==='home'){
  play($('chart'),[{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0 0 0)'}],460,switched?70:0);
 }
 lastValues=Array.from(document.querySelectorAll('.tile .num'),(el,i)=>{
  if(!switched&&lastValues[i]!==el.textContent)play(el,[{color:'var(--chart)',transform:'translateY(2px)'},{color:'var(--ink)',transform:'none'}],310);
  return el.textContent;
 });
 lastView=page;lastGraph=graph;
}
function animateLive(el){
 const now=new Map();for(const row of el.querySelectorAll('[data-row]')){
  const key=row.dataset.row,slow=row.classList.contains('slow');now.set(key,slow);
  if(previousLive&&page===lastView&&(!previousLive.has(key)||slow&&!previousLive.get(key))){
   play(row,[{backgroundColor:slow?'var(--y-bg)':'var(--a-bg)'},{backgroundColor:'transparent'}],700);
  }
 }
 previousLive=now;
}
function render(){
  if(!state)return;
  document.body.dataset.page=page;
  const prev=document.activeElement?.id;
  $('pageLabel').textContent=pageNames[page];document.title=`${pageNames[page]} · Veyra`;
  $('nav').innerHTML=Object.entries(pageNames).filter(([p])=>showPage(p)).map(([p,n])=>`${p==='home'?tr('<div class="nav-title">监控</div>','<div class="nav-title">Monitor</div>'):p==='route'?tr('<div class="nav-title">管理</div>','<div class="nav-title">Manage</div>'):''}<a href="#${p}"${page===p?' aria-current="page"':''}>${icon(p,19)}${n}${p==='live'?'<span class="counter" id="navCount"></span>':''}</a>`).join('');
  const range=select('range',tr('时间范围','Time range'),Object.fromEntries(Object.entries(times).map(([k,v])=>[k,tr('近 ','Last ')+v])),minutes);
  const controls=page==='providers'&&providerReady()?providerControls():['home','history'].includes(page)?range:page==='live'&&allows('restart')?button('restart',tr('排空并重启','Drain & restart'),'btn danger','refresh',inProgress()||stale?'disabled':''):page==='route'?button('rollback',tr('回滚上一版','Roll back'),'btn','history',!state.routes?.previous||stale||inProgress()?'disabled':''):'';
  $('intro').innerHTML=`<div class="line"><div><h1>${pageNames[page]}</h1><p>${pageText[page]}</p></div><div class="actions">${controls}</div></div>`;
  $('content').innerHTML=`<div class="stack">${({home:overview,live:livePage,history:historyPage,route:routesPage,providers:providersPage,test:testsPage,audit:auditPage})[page]()}</div>`;
  $('content').setAttribute('aria-busy','false');renderHealth();renderActive();drawChart();animateView();if(prev&&$(prev)&&!$('dialog').open)$(prev).focus({preventScroll:true});
}
function overview(){
  const s=state.stats,n=s.total,traffic=Number(s.delta||0)+Number(s.full||0),share=pct(s.delta,traffic);
  const saving=s.bytesIn>0&&has(s.bytesOut)?(s.bytesOut>s.bytesIn?tr('增加 ','up ')+pct(s.bytesOut-s.bytesIn,s.bytesIn):tr('减少 ','down ')+pct(s.bytesIn-s.bytesOut,s.bytesIn)):'—';
  const width=traffic?Math.min(100,100*s.delta/traffic):0;
  const switcher=`<div class="seg" role="group" aria-label="${tr('趋势指标','Chart metric')}">${['latency','volume'].map(k=>button('metric',k==='volume'?tr('请求量','Volume'):tr('首字延迟','Latency'),'','',`data-metric="${k}" aria-pressed="${metric===k}"`)).join('')}</div>`;
  const maxBytes=Math.max(s.bytesIn||0,s.bytesOut||0,1);
  const bar=w=>`<svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" class="track"/><rect width="${w}" height="6" class="fill"/></svg>`;
  const wire=(label,v)=>`<div class="wire-row"><div class="line"><span>${label}</span><b>${bytes(v)}</b></div>${bar(has(v)?v*100/maxBytes:0)}</div>`;
  return `<div class="insights"><section class="performance" aria-label="${tr('服务表现','Performance')}">
    <div class="cards">${tile(tr('首字延迟 P50','P50 TTFT'),duration(s.p50),`P90　${duration(s.p90)}`)}${tile(tr('请求总数','Requests'),num(n),`${tr('成功　','Successful ')}${num(s.success)}`)}${tile(tr('完成率','Success rate'),pct(s.success,n),`${tr('未成功　','Unsuccessful ')}${num(has(n)&&has(s.success)?n-s.success:null)}`)}</div>
    <div class="plot-head"><div id="legend" class="legend"></div>${switcher}</div><div id="chart" class="chart"></div>
    </section><section class="transfer"><div class="line"><h2>${tr('增量传输','Delta transfer')}</h2><span>WebSocket</span></div>
    <div class="ratio">${share}</div>${bar(width)}
    <div class="split-label"><span>${tr('增量 ','Delta ')}<b>${num(s.delta)}</b></span><span>${tr('全量 ','Full ')}<b>${num(s.full)}</b></span></div>
    <div class="wire-pair">${wire(tr('桥接入站','Inbound'),s.bytesIn)}${wire(tr('实际上传','Uploaded'),s.bytesOut)}</div>
    <div class="footnote">${s.bytesIn?tr('上传量','Upload ')+saving:tr('暂无传输记录','No transfer data')}</div></section></div>
    <div id="activePanel"></div>${usageSummary(s)}<section class="card recent">${title(tr('最近请求','Recent requests'),'',tr('<a class="text-btn" href="#history">全部历史 →</a>','<a class="text-btn" href="#history">History →</a>'))}${requestTable(rows().slice(0,6),false)}</section>`;
}
function usageSummary({cacheUsage:c,usageHealth:h,total}){
  if(!total||(!c&&!h))return '';
  const metric=(name,value,warn=false)=>`<div><span>${name}</span><strong class="${warn?'attention':''}">${value}</strong></div>`;
  return `<section class="usage-strip">
    ${c?metric(tr('缓存命中率','Cache hit rate'),pct(c.hitRate,1))+metric(tr('未缓存输入','Uncached input'),num(c.input)):''}
    ${h?metric(tr('增量低缓存','Low-cache deltas'),num(h.lowCache?.requests),h.lowCache?.requests)+metric(tr('缓存骤降','Cache drops'),h.chain?.compared?num(h.chain.cliffs):'—',h.chain?.cliffs)+metric(tr('错误聚集','Error clusters'),num(h.errorBurstCount),h.errorBurstCount):''}
    ${button('usage',tr('用量诊断','Usage details'),'btn')}
    ${h?.truncated?`<small>${tr('健康指标仅扫描最近 ','Health metrics cover only the latest ')}${num(h.scanned)}${tr(' 条记录。',' records.')}</small>`:''}</section>`;
}
function usageDialog({cacheUsage:c,cacheGroups=[],cacheGroupCount,usageHealth:h}){
  const count=tr('请求数','Requests'),input=tr('未缓存输入','Uncached input'),cached=tr('缓存读取','Cached'),rate=tr('命中率','Hit rate'),zero=tr('零命中','Zero hits');
  const row=(labels,values)=>`<div class="usage-line"><div>${labels.map((x,i)=>i?`<small>${esc(x)}</small>`:`<b>${esc(x)}</b>`).join('')}</div>${values.map(([label,value])=>`<div><small>${label}</small>${esc(value)}</div>`).join('')}</div>`;
  const values=g=>[[count,num(g.requests)],[input,num(g.input)],[cached,num(g.cache)],[zero,num(g.zeroHits)],[rate,pct(g.hitRate,1)]];
  let body=`<p class="caption">${tr('快照时间','Snapshot')} ${dt(updated)} · ${tr('输入与缓存以 Token 计','Input and cache in tokens')}</p>`;
  if(c)body+=`<section><h3>${tr('所选时段','Selected period')}</h3>${row([tr('有用量的成功请求','Successful requests with usage')],values(c))}</section>`;
  if(h){
    const {chain,delta,lowCache,historyTrim,errorBursts=[]}=h;
    const sample=(name,g)=>g?row([name,`${tr('有用量','Measured')} ${num(g.measured)} / ${num(g.requests)}`],values(g)):'';
    body+=`<section><h3>${tr('健康样本','Health sample')}</h3><p class="caption">${h.truncated?tr('仅扫描最近 ','Limited to the latest '):tr('扫描记录：','Records scanned: ')}${num(h.scanned)}</p>
      ${sample(tr('增量请求','Delta requests'),delta)}${sample(tr('低缓存增量','Low-cache deltas'),lowCache)}${sample(tr('工具历史缩减','Tool history trimmed'),historyTrim)}
      <p class="caption">${tr('低缓存：总输入至少 32,768，缓存读取不足 5,000。工具历史缩减共移除 ','Low cache: at least 32,768 input tokens with fewer than 5,000 cached. Tool history removed: ')}${bytes(historyTrim?.bytesRemoved)}</p></section>`;
    if(chain)body+=`<section><h3>${tr('缓存命中率下降至少 50 个百分点','Cache hit rate down ≥50 percentage points')}</h3>${dl([[tr('已关联父请求','Linked parents'),num(chain.linked)],[tr('可比较','Comparable'),num(chain.compared)],[tr('骤降次数','Drops'),chain.compared?num(chain.cliffs):'—'],[input,chain.compared?num(chain.cliffInput):'—']])}</section>`;
    body+=`<section><h3>${tr('错误聚集','Error clusters')} · ${num(errorBursts.length)} / ${num(h.errorBurstCount)}</h3><p class="caption">${tr('同一模型和状态码在 5 分钟内至少出错 3 次，重叠时段合并。','At least 3 errors per model and status in 5 minutes. Overlapping windows are merged.')}</p>${errorBursts.map(b=>row([b.model,`${dt(b.start)} – ${dt(b.end)}`],[[tr('状态码','Status'),num(b.status)],[count,num(b.requests)]])).join('')}</section>`;
  }
  if(cacheGroups.length)body+=`<section><h3>${tr('按未缓存输入降序','Highest uncached input first')} · ${num(cacheGroups.length)} / ${num(cacheGroupCount)}</h3>${cacheGroups.map(g=>row([g.caller||'—',g.model||'—',[g.transport,g.mode,g.fullReason].filter(Boolean).join(' · ')],values(g))).join('')}</section>`;
  showDialog(tr('用量诊断','Usage details'),body,'',true);
}
function drawChart(){
  const container=$('chart');if(!container)return;
  const points=(state?.stats?.series||[]).filter(v=>v&&has(time(v.time))).sort((a,b)=>time(a.time)-time(b.time));
  const vol=metric==='volume';
  $('legend').innerHTML=vol?tr('<span><i></i>请求总数</span><span><i class="failure"></i>失败</span>','<span><i></i>Requests</span><span><i class="failure"></i>Failed</span>'):tr('<span><i></i>首字中位数（秒）</span>','<span><i></i>Median TTFT (s)</span>');
  if(!points.length||!state.stats.total){container.innerHTML=empty(tr('此时段还没有数据','No data for this period'),tr('选择更长时间范围查看趋势','Select a longer time range to see trends'));return;}
  const w=Math.max(240,container.clientWidth),h=matchMedia('(max-width:740px)').matches?164:198,left=42,right=w-21,bottom=h-24,top=12;
  const a=points.map(d=>vol?Number(d.total||0):has(d.p50)?d.p50/1000:null),b=points.map(d=>Number(d.failed||0));
  const ceiling=Math.max(.1,...a.filter(has),...(vol?b:[])),unit=10**Math.floor(Math.log10(ceiling/4));
  const step=Math.max(vol?1:.1,Math.ceil(ceiling/(unit*4))*unit),x=i=>left+(right-left)*(points.length===1?.5:i/(points.length-1)),y=v=>bottom-(bottom-top)*v/(4*step);
  let svg='';for(let i=0;i<5;i++)svg+=`<line x1="${left}" x2="${right}" y1="${y(i*step)}" y2="${y(i*step)}" class="gridline"/><text x="${left-8}" y="${y(i*step)+4}" text-anchor="end">${num(i*step)}</text>`;
  const count=Math.min(points.length,w>500?6:3);for(let i=0;i<count;i++){
    const j=count===1?0:Math.round(i*(points.length-1)/(count-1));svg+=`<text x="${x(j)}" y="${h-4}" text-anchor="middle">${dt(points[j].time,Number(minutes)>1440?'date':'hm')}</text>`;
  }
  const line=(data,kind='')=>{
    let path='';data.forEach((v,i)=>{if(has(v))path+=(has(data[i-1])?'L':'M')+x(i)+','+y(v);});
    svg+=`<path class="series ${kind}" d="${path}"/>`+data.map((v,i)=>has(v)&&(data.length<36||!has(data[i-1])||!has(data[i+1]))?`<circle cx="${x(i)}" cy="${y(v)}" r="2.1" fill="var(${kind?'--red':'--chart'})"/>`:'').join('');
  };
  if(vol){const bw=Math.max(1,Math.min(22,(right-left)/points.length*.66));a.forEach((v,i)=>{if(!has(v))return;const h=bottom-y(v),bad=bottom-y(Math.min(v,b[i]));svg+=`<rect x="${x(i)-bw/2}" y="${y(v)}" width="${bw}" height="${h}" rx="1" fill="var(--chart)"/><rect x="${x(i)-bw/2}" y="${bottom-bad}" width="${bw}" height="${bad}" fill="var(--red)"/>`})}else line(a);
  container.innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${vol?tr('请求与失败趋势','Request and failure trends'):tr('首字耗时趋势','Time to first token')}${tr('，用左右键查看各时刻','. Use the arrow keys to inspect points')}" tabindex="0">${svg}<g id="guide"></g></svg>`;
  const chart=container.firstElementChild;let pos=points.length-1;
  const tip=j=>{pos=Math.max(0,Math.min(j,points.length-1));const d=points[pos],cx=x(pos),tw=Math.min(w,224),tx=Math.min(w-tw,Math.max(0,cx-tw/2));$('guide').innerHTML=`<line x1="${cx}" x2="${cx}" y1="10" y2="${bottom}" class="pointer"/>${has(a[pos])?`<circle cx="${cx}" cy="${y(a[pos])}" r="5" class="marker"/>`:''}<rect x="${tx}" y="6" rx="7" width="${tw}" height="49" class="tip"/><text x="${tx+11}" y="25" class="tiptext">${dt(d.time)}</text><text x="${tx+11}" y="43" class="tiptext">${vol?`${tr('请求 ','Total ')}${num(d.total)}${tr(' · 失败 ',' · Failed ')}${num(d.failed)}`:`${tr('首字 P50 ','P50 TTFT ')}${duration(d.p50)}`}</text>`;};
  chart.onpointermove=chart.onpointerdown=e=>tip(Math.round((e.clientX-chart.getBoundingClientRect().left-left)*(points.length-1)/(right-left)));
  chart.onpointerleave=chart.onblur=()=>{$('guide')?.replaceChildren();};chart.onfocus=()=>tip(pos);
  chart.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();tip(pos+(e.key==='ArrowLeft'?-1:1));}};
}
function filterRows(list){return list.filter(r=>Object.entries(criteria).every(([k,v])=>!v||(k==='status'?(v==='failed'?isError(r):v==='success'?!isError(r)&&r.status>=200&&r.status<300:v==='slow'?slow(r):String(r.status)===v):String(r[k])===v)));}
function filters(list,liveOnly){
  const values=(k,name)=>Object.fromEntries([['',name],...[...new Set([...list.map(v=>v[k]),criteria[k]].filter(Boolean))].sort().map(v=>[v,k==='transport'?label(protocols,v):v])]);
  const status=liveOnly?{'':tr('全部时长','All durations'),slow:tr('超过 60 秒','Over 60 s')}:{'':tr('全部状态','All statuses'),success:tr('成功','Successful'),failed:tr('失败 / 取消','Failed / canceled'),...Object.fromEntries([...new Set(list.map(r=>r.status).filter(Boolean))].map(v=>[v,`HTTP ${v}`]))};
  return `<div class="filters">${[['model',tr('全部模型','All models')],['caller',tr('全部调用方','All callers')],['transport',tr('全部协议','All protocols')],['status',tr('全部状态','All statuses')]].map(([k,n])=>select('filter-'+k,n,k==='status'?status:values(k,n),criteria[k],`data-filter="${k}"`)).join('')}${button('reset',tr('重置筛选','Reset filters'),'text-btn')}</div>`;
}
const protocol=r=>`<b>${esc(label(protocols,r.transport))}</b><small>${r.mode==='delta'?tr('增量','Delta'):r.mode==='full'?tr('全量','Full'):'—'}${r.remap?tr(' · 重映射',' · Remapped'):''}</small>`;
function statusTag(r){return tag([r.status||'',label(stages,r.stage||'')==='—'?'':label(stages,r.stage)].filter(Boolean).join(' ')||'—',isError(r)?'bad':r.status>=200&&r.status<300?'ok':'');}
function waterfall(r,on){
 const total=on?elapsed(r):time(r.end)-time(r.start);if(!has(total)||total<=0)return '';
 const x=v=>Math.max(0,Math.min(100,100*v/total));const a=has(r.maskMs)?x(r.maskMs):0;
 const b=has(r.ttftMs)?x(r.ttftMs):null;
 return `<svg class="wf" viewBox="0 0 100 5" preserveAspectRatio="none" aria-label="${tr('脱敏 ','Masking ')}${duration(r.maskMs)}${tr('，网关首字 ',', gateway TTFT ')}${duration(r.ttftMs)}${tr('，总计 ',', total ')}${duration(total)}"><rect width="100" height="5" fill="var(--line)"/>${b!==null?`<rect width="${b}" height="5" fill="var(--chart)"/><rect x="${b}" width="${100-b}" height="5" fill="var(--flow)"/>`:''}<rect width="${a}" height="5" fill="var(--amber)"/></svg>`;
}
function requestTable(list,isLive){
  if(!list.length)return empty(Object.values(criteria).some(Boolean)&&page!=='home'?tr('没有符合筛选的请求','No matching requests'):isLive?tr('当前没有进行中的请求','No active requests'):tr('此时段暂无已结束请求','No finished requests in this period'),isLive?'':tr('请调整筛选条件或扩大时间范围','Try different filters or a longer time range'));
  const heads=[tr('模型 / 调用方','Model / Caller'),tr('开始时间','Start time'),tr('协议 / 模式','Protocol / Mode'),isLive?tr('阶段','Stage'):tr('结果','Result'),isLive?tr('已等待','Elapsed'):tr('首字','TTFT'),tr('操作','Action')];
  return table(heads,list.map(r=>{
    const rowid=(isLive?'a':'h')+esc(JSON.stringify([r.instance,r.id]));
    const link=button('detail',tr('详情','Details'),'text-btn','',`data-ref="${rowid}"`);
    const cancel=isLive&&allows('cancel')&&slow(r)?button('cancel',tr('中断','Cancel'),'btn danger small','',`data-ref="${rowid}" ${stale||!r.instance||!r.id?'disabled':''}`):'';
    return {attrs:`data-row="${rowid}" class="${isLive&&slow(r)?'slow':''}"`,cells:[`<b>${esc(r.model||'—')}</b> ${r.test?tag(tr('测试','Test'),'info'):''}<small class="clip">${esc(r.caller||'—')}</small>`,dt(r.start),protocol(r),isLive?tag(label(stages,r.stage),slow(r)?'warn':'info'):statusTag(r),isLive?`<b class="${slow(r)?'warning-text':''}">${duration(elapsed(r))}</b>`:`<div class="tiny-flow">${duration(r.ttftMs??r.textMs??r.toolMs)}${waterfall(r,false)}</div>`,[`<div class="table-actions">${link}${cancel}</div>`,'cell-action']]};
  }));
}
function renderActive(){
  const el=$('activePanel');if(!el)return;
  const all=active().slice().sort((a,b)=>time(a.start)-time(b.start)),n=all.filter(slow).length,short=page==='home';
  const list=short?all.slice(0,matchMedia('(max-width:740px)').matches?1:5):filterRows(all);
  const header=short?title(`${tr('正在处理 · ','In progress · ')}${all.length}`,'',tr('<a href="#live" class="text-btn">查看全部 →</a>','<a href="#live" class="text-btn">View all →</a>')):title(`${tr('在途请求 · ','Active requests · ')}${list.length} / ${all.length}`,`${tr('等待超过 60 秒：','Waiting over 60 s: ')}${n}${tr(' 笔 · 仅长等待请求可手动中断',' · Only these requests can be canceled')}`);
  if(!el.contains(document.activeElement)&&!el.matches(':active')){el.innerHTML=`<section class="card">${header}${short?'':filters(all,true)}${requestTable(list,true)}</section>`;animateLive(el)}
}
function livePage(){return `<div id="activePanel"></div>${notice(tr('计时从桥接收到请求开始；中断只影响指定请求，已经产生的上游费用仍可能计入账单。','Timing starts when the bridge receives the request. Canceling affects only the selected request. Upstream charges may still apply.'))}`;}
function historyPage(){
  const list=filterRows(rows()),pages=Math.max(1,Math.ceil(list.length/20));index=Math.min(pages,Math.max(index,1));
  return `<section class="card">${title(`${tr('请求记录 · ','Requests · ')}${num(list.length)}${tr(' 笔','')}`,tr('筛选范围为所选时段最近 500 笔。','Filters apply to the latest 500 requests in this period.'))}${filters(rows(),false)}${requestTable(list.slice((index-1)*20,index*20),false)}<div class="pager"><span class="muted">${tr('每页 20 笔','20 per page')}</span><div class="actions">${ib('prev',tr('上一页','Previous page'),'prev',index===1)}<span>${index} / ${pages}</span>${ib('next',tr('下一页','Next page'),'next',index===pages)}</div></div></section>`;
}
const providerTransport={auto:tr('自动','Automatic'),ws:'WebSocket',sse:'SSE'};
const providerNotice=tr('仅保存本地配置。需管理员导出快照并重启桥后生效。','Only the local profile is saved. An administrator must export a snapshot and restart the bridges to apply it.');
const boundWarning=tr('请先解除桥绑定','Unbind the bridge first.');
const duplicateWarning=tr('该 ID 已存在。请更改 ID，或从列表编辑原配置。','This ID already exists. Choose another ID or edit the existing profile from the list.');
const providerIdPattern=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/;
const providerReady=()=>Number.isInteger(state?.providers?.version)&&Array.isArray(state.providers.items);
const providerStatus=enabled=>enabled?tr('已启用','Enabled'):tr('已停用','Disabled');
let providerDraft=null,previewRequest=null,previewItems=[];
function providerControls(){
 const lock=stale||posting?'disabled':'';
 return button('providerMagpie',tr('从 Magpie 导入','Import from Magpie'),'btn','',lock)+button('providerJson',tr('导入 JSON','Import JSON'),'btn','',lock)+button('providerNew',tr('新增提供商','Add provider'),'btn primary','',lock);
}
function providersPage(){
 if(!providerReady())return notice(tr('提供商列表不可用','Provider list unavailable'),'warn',button('refresh',tr('重试','Retry'),'text-btn'));
 const {items,bound}=state.providers;
 const rows=items.map(item=>{
  const linked=bound===item.id;
  const controls=(act,text,locked=false)=>button('provider'+act,text,'btn small'+(act==='Delete'?' danger':''),'',`data-id="${esc(item.id)}" ${stale||posting||locked?'disabled':''} ${locked?`title="${boundWarning}"`:''}`);
  return `<section class="provider-row"><div><div class="row"><h2>${esc(item.name)}</h2>${tag(providerStatus(item.enabled),item.enabled?'ok':'')}${linked?tag(tr('已绑定桥','Bound'),'info'):''}</div><div class="caption mono">${esc(item.id)}</div></div>
  <div><div class="mono">${esc(item.baseUrl)}</div><div class="caption">${esc(label(providerTransport,item.transport))} · ${tr('模型','Models')}: ${item.models.length}</div></div>
  <div class="actions">${controls('Edit',tr('编辑','Edit'))}${controls('Toggle',item.enabled?tr('停用','Disable'):tr('启用','Enable'),linked&&item.enabled)}${controls('Delete',tr('删除','Delete'),linked)}</div></section>`;
 }).join('');
 return `<div class="provider-list">${rows||empty(tr('还没有提供商','No providers yet'),tr('新增配置，或从 Magpie、JSON 导入一条。','Add a profile or import one from Magpie or JSON.'))}</div>
 <section class="provider-note"><h2>${tr('桥绑定','Bridge binding')} · <span class="mono">${esc(bound||tr('未绑定','Not bound'))}</span></h2>
 <p>${providerNotice}</p><p>${tr('管理员通过 VEYRA_PROFILE 指定配置。修改后请重新导出快照并重启主备两座桥。已绑定的配置不能停用或删除。','Administrators select a profile with VEYRA_PROFILE. After edits, export a new snapshot and restart both bridges. Bound profiles cannot be disabled or deleted.')}</p>
 <p>${tr('凭据引用仅供独立工具使用，桥沿用 Magpie 凭据。','Credential references are for standalone tools only. Bridges use Magpie credentials.')}</p></section>`;
}
function providerError(message,fieldId){
 const box=$('dialogError');if(!box)return;
 box.innerHTML=notice(message,'bad');box.hidden=false;box.setAttribute('role','alert');
 if(fieldId)$(fieldId)?.focus({preventScroll:true});
 box.scrollIntoView({block:'center'});
}
function checkProviderVersion(version){
 if(providerReady()&&state.providers.version===version&&!stale)return true;
 providerError(tr('配置已更新或连接中断。请关闭窗口，刷新后重试。','Settings changed or the connection was lost. Close this dialog, refresh and try again.'));return false;
}
function providerEditor(item={},edit=false,version=state.providers.version){
 const linked=edit&&state.providers.bound===item.id;
 const collision=!edit&&item.id&&state.providers.items.some(p=>p.id===item.id);
 const input=(key,value,attrs='')=>`<input id="provider${key}" value="${esc(value)}" ${attrs}>`;
 const body=`<form id="providerForm" class="stack" autocomplete="off">
 ${collision?notice(duplicateWarning,'warn'):''}
 <div class="provider-fields">${field('ID',input('Id',item.id,`required maxlength="48" ${edit?'readonly':''}`))}${field(tr('名称','Name'),input('Name',item.name,'required maxlength="80"'))}</div>
 ${field(tr('API 根地址','API base URL'),input('BaseUrl',item.baseUrl,'required type="url" placeholder="https://example.com/v1" spellcheck="false"'))}
 <small>${tr('请填写 HTTPS 地址，不含 /responses、账号、查询参数或片段。导入本地桥时需补填上游地址。','Use HTTPS without /responses, credentials, a query or a fragment. Supply the upstream URL for imported local bridges.')}</small>
 ${field(tr('模型 ID（每行一个或用逗号分隔）','Model IDs (one per line or comma-separated)'),`<textarea id="providerModels" rows="4" required spellcheck="false">${esc(item.models?.join('\n'))}</textarea>`)}
 <div class="provider-fields">${field(tr('传输方式','Transport'),select('providerTransport',tr('传输方式','Transport'),providerTransport,item.transport||'auto'))}${field(tr('凭据引用（可选）','Credential reference (optional)'),input('CredentialRef',item.credentialRef,'maxlength="48" spellcheck="false"'))}</div>
 <small>${tr('仅填部署端引用名，不要输入密钥。此引用预留给独立工具，桥沿用 Magpie 凭据。','Use a deployment reference, never an API key. Reserved for standalone tools. Bridges use Magpie credentials.')}</small>
 <label class="row"><input type="checkbox" id="providerEnabled" ${item.enabled===false?'':'checked'} ${linked?'disabled':''}>${tr('启用配置','Enable profile')}${linked?' · '+boundWarning:''}</label></form>`;
 showDialog(edit?tr('编辑提供商','Edit provider'):tr('新增提供商','Add provider'),body,button('close',tr('取消','Cancel'))+button('providerSave',tr('预览保存','Review changes'),'btn primary'),true);
 providerDraft={edit,version};$('providerForm').onsubmit=e=>{e.preventDefault();saveProvider()};
}
function providerUrl(value){
 try{
  const url=new URL(value);
  return /^https:\/\/[^/]/i.test(value)&&!/[\\\s?#]/.test(value)&&!url.username&&!url.password&&!value.split('/')[2].includes('@')&&!/\/responses(?:\/|$)/i.test(decodeURIComponent(url.pathname));
 }catch{return false}
}
function saveProvider(){
 if(!providerDraft||!checkProviderVersion(providerDraft.version))return;
 const {edit,version}=providerDraft;
 const value=key=>$('provider'+key).value.trim();
 const item={id:value('Id'),name:value('Name'),enabled:$('providerEnabled').checked,baseUrl:value('BaseUrl'),models:value('Models').split(/[\n,]/).map(v=>v.trim()).filter(Boolean),credentialRef:value('CredentialRef'),transport:value('Transport')};
 if(!providerIdPattern.test(item.id))return providerError(tr('ID 需为 1–48 个字符，以英文字母或数字开头，另可使用 . _ -。','Use 1–48 ASCII letters, digits, dots, underscores or hyphens. Start with a letter or digit.'),'providerId');
 if(!edit&&state.providers.items.some(p=>p.id===item.id))return providerError(duplicateWarning,'providerId');
 if(!item.name||item.name.length>80)return providerError(tr('名称需为 1–80 个字符。','Use 1–80 characters for the name.'),'providerName');
 if(!providerUrl(item.baseUrl))return providerError(tr('请填写有效的 HTTPS API 根地址。','Enter a valid HTTPS API base URL.'),'providerBaseUrl');
 if(!item.models.length||item.models.length>100||item.models.some(id=>!/^[-\w./:]{1,140}$/.test(id))||new Set(item.models).size!==item.models.length)return providerError(tr('请填写 1–100 个不同的模型 ID，每项最多 140 个字符，仅限英文字母、数字与 _ . / : -。','Enter 1–100 unique model IDs, up to 140 characters each. Use letters, digits or _ . / : -.'),'providerModels');
 if(item.credentialRef&&(!providerIdPattern.test(item.credentialRef)||/^(sk-|Bearer|ghp_|github_pat_)/i.test(item.credentialRef)))return providerError(tr('凭据引用须符合 ID 格式，或留空。','Use the ID format for a credential reference or leave it blank.'),'providerCredentialRef');
 confirmProvider(item,'save',version,!edit,true);
}
function confirmProvider(item,op,version,create=false,fromForm=false){
 const remove=op==='delete';
 if(state.providers.bound===item.id&&(remove||!item.enabled))return providerError(boundWarning);
 const payload=remove?{op,version,id:item.id}:{op,version,item,...(create?{create:true}:{})};
 const info=dl([['ID',item.id],[tr('名称','Name'),item.name],[tr('状态','Status'),providerStatus(item.enabled)],[tr('传输方式','Transport'),label(providerTransport,item.transport)],[tr('凭据引用','Credential reference'),item.credentialRef||'—']])+`<div class="provider-note"><h3>API</h3><p>${esc(item.baseUrl)}</p><h3>${tr('模型','Models')}</h3><p>${esc(item.models.join(', '))}</p></div>`;
 confirmAction('provider',payload,remove?tr('删除提供商？','Delete provider?'):tr('确认保存提供商？','Save provider?'),info,remove?tr('将永久删除这条本地配置，不会修改 Magpie。','This permanently deletes the local profile, not the Magpie provider.'):providerNotice,remove?tr('确认删除','Delete provider'):tr('确认保存','Save provider'),remove);
 if(fromForm&&modalConfirm?.payload===payload)$('dialog').querySelector('.dialog-foot [data-act=close]').dataset.act='providerBack';
}
function projectProvider(entry){
 const out={};if(!entry||typeof entry!=='object'||Array.isArray(entry))return out;
 for(const key of ['id','name','baseUrl','base','chat','responses','transport']){
  const v=entry[key];if(typeof v!=='string')continue;
  if(['baseUrl','base','chat','responses'].includes(key)&&v){
   try{const u=new URL(v);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||/[?#]/.test(v))continue}catch{continue}
  }
  out[key]=v;
 }
 for(const key of ['enabled','off'])if(typeof entry[key]==='boolean')out[key]=entry[key];
 if(Array.isArray(entry.models))out.models=entry.models.flatMap(m=>typeof m==='string'?[m]:typeof m?.id==='string'?[{id:m.id,...(typeof m.on==='boolean'?{on:m.on}:{})}]:[]);
 return out;
}
function jsonPreview(){
 const raw=$('providerJson').value;
 if(new TextEncoder().encode(raw).length>262144)return providerError(tr('JSON 不能超过 256 KiB。','JSON must not exceed 256 KiB.'));
 let data;try{data=JSON.parse(raw)}catch{return providerError(tr('无效 JSON','Invalid JSON'))}
 if(!data||typeof data!=='object')return providerError(tr('请输入对象或数组。','Enter an object or array.'));
 if(Array.isArray(data.providers))data=data.providers;
 const safe=Array.isArray(data)?data.map(projectProvider):projectProvider(data);
 $('providerJson').value='';return previewProviders({source:'json',data:safe});
}
async function previewProviders(payload){
 showDialog(tr('导入预览','Import preview'),`<p role="status">${tr('正在读取配置…','Loading profiles…')}</p>`);
 const ctrl=previewRequest=new AbortController();
 try{
  const {items,skipped}=await request('providerPreview',payload,ctrl.signal);
  if(ctrl.signal.aborted||ctrl!==previewRequest)return;
  if(!items?.length)return providerError(tr('没有可导入的提供商','No providers to import'));
  const options=items.map((item,i)=>`<div class="provider-choice"><div><strong>${esc(item.name)}</strong><p class="caption">${esc(item.id)} · ${esc(item.baseUrl||tr('需补填上游地址','Upstream URL required'))}</p></div>${button('providerPick',tr('选择','Select'),'btn','',`data-index="${i}"`)}</div>`).join('');
  showDialog(tr('选择提供商','Select a provider'),`<p class="caption">${tr('每次选择一条，编辑并确认后保存。已跳过：','Choose one profile to edit before saving. Skipped: ')}${num(skipped)}</p><div>${options}</div>`);
  previewItems=items;
 }catch(e){if(!ctrl.signal.aborted)providerError(e.message)}finally{if(previewRequest===ctrl)previewRequest=null}
}
function providerAction(el){
 if(posting)return;
 const act=el.dataset.act;
 if(act==='providerSave')return saveProvider();
 if(act==='providerBack'&&modalConfirm){const {item,version,create}=modalConfirm.payload;return providerEditor(item,!create,version)}
 if(!providerReady()||stale){const msg=tr('请先刷新配置','Refresh provider settings first');return $('dialog').open?providerError(msg):toast(msg)}
 if(act==='providerNew')return providerEditor();
 if(act==='providerMagpie')return previewProviders({source:'magpie'});
 if(act==='providerJson')return showDialog(tr('导入 JSON','Import JSON'),`<p>${tr('粘贴一条提供商配置、数组或包含 providers 数组的对象。请先移除所有原始密钥。浏览器仅发送预览所需的配置字段，不发送密钥字段或凭据引用。','Paste a profile, an array or an object with a providers array. Remove all secrets first. Only preview fields are sent, never key fields or credential references.')}</p>${field('JSON · 256 KiB',`<textarea id="providerJson" rows="9" spellcheck="false" autocomplete="off"></textarea>`)}`,button('close',tr('取消','Cancel'))+button('providerPreview',tr('预览','Preview'),'btn primary'));
 if(act==='providerPreview')return jsonPreview();
 if(act==='providerPick'){const item=previewItems[Number(el.dataset.index)];if(item)return providerEditor(item);return}
 const {items,version}=state.providers,item=items.find(p=>p.id===el.dataset.id);
 if(!item)return;
 if(act==='providerEdit')return providerEditor(item,true);
 if(act==='providerDelete')return confirmProvider(item,'delete',version);
 if(act==='providerToggle')return confirmProvider({...item,enabled:!item.enabled},'save',version);
}
function routesPage(){
  const routes=state.routes||{};
  if(!routes.modes)return empty(tr('未获取到路由配置','Routing settings unavailable'));
  return `<div class="grid3 policy-list">${models().map((m,i)=>{const current=routes.modes[m],next=draftRoutes[m]||current;return `<section class="card pad route"><div><h2>${esc(m)}</h2><p class="caption">${tr('当前使用 ','Current: ')}${esc(label(methods,current))}</p></div>${field(tr('目标策略','New policy'),select('route'+i,tr('目标策略','New policy'),methods,next,`data-route="${i}"`))}${button('route',tr('预览变更','Preview'),'btn primary','',`data-model="${i}" ${current===next||inProgress()||stale?'disabled':''}`)}</section>`;}).join('')}</div>
    <section class="card">${title(tr('路由说明','Routing policies'),tr('仅影响新请求。能否使用增量取决于回放历史。','Changes apply to new requests. Delta support depends on the replayed history.'))}<div class="panel-body choices">${Object.entries(methods).map(([k,v])=>`<div class="choice"><strong>${v}</strong><p>${methodHelp[k]}</p></div>`).join('')}<div class="caption">${tr('配置版本：','Version: ')}<span class="mono">${esc(routes.version??'—')}</span> · ${routes.previous?tr('可回滚至上一版','Rollback available'):tr('暂无可回滚版本','No prior version')}</div></div></section>`;
}
const money=x=>has(x)?'$'+Number(x).toFixed(5):'—';
function testsPage(){
  const history=state.tests||[],testBusy=history.some(t=>['running','queued'].includes(t.status));
  const can=state.testReady&&!inProgress()&&!stale;
  return `<section class="card">${title(tr('新建测试','New benchmark'),tr('在主桥上比较 WebSocket 和 SSE，使用合成内容，不回放真实对话。','Compare WebSocket and SSE on the primary bridge using synthetic data. Real conversations are never replayed.'))}<div class="panel-body stack"><div class="form-grid">${field(tr('模型','Model'),select('test-model',tr('模型','Model'),Object.fromEntries(models().map(m=>[m,m])),testForm.model))}${field(tr('测试类型','Test type'),select('test-kind',tr('测试类型','Test type'),kinds,testForm.kind))}${testForm.kind==='long'?field(tr('输入规模','Input size'),select('test-size',tr('输入规模','Input size'),{'32':'32K','128':'128K','220':'220K'},testForm.size)):''}</div>
    ${!can?notice(testBusy?tr('已有测试正在执行，请等待完成或手动停止。','A test is running. Wait for it to finish or stop it manually.'):tr('测试暂不可用，请检查主桥状态、测速凭据或运维任务。','Tests unavailable. Check the primary bridge, test credentials and ongoing operations.'),'warn'):''}
    ${quoteError?notice(quoteError,'bad'):''}
    ${quoteData?`<div class="summary stack">${dl([[tr('预估费用（美元）','Estimated cost (USD)'),money(quoteData.estimate)],[tr('请求次数','Requests'),quoteData.calls],[tr('单次最大输出','Max output per call'),num(quoteData.maxOutput)+' Token'],[tr('报价有效期','Quote valid for'),tr('2 分钟','2 minutes')]])}<p class="caption">${esc(serviceText(quoteData.price))}</p></div>`:''}
    <div class="line"><small>${tr('估算不产生推理请求，实际金额以供应商计费为准。','Estimates use no inference. Actual charges depend on the provider.')}</small><div class="actions">${button('quote',quoting?tr('正在估算…','Estimating…'):tr('估算费用','Estimate cost'),quoteData?'btn':'btn primary','',!can||quoting?'disabled':'')}${quoteData?button('run',tr('确认并测试','Review and run'),'btn primary','',!can||quoting?'disabled':''):''}</div></div></div></section>
    <div class="line"><h2>${tr('测试记录','Test history')}</h2><span class="caption">${history.length}${tr(' 项 · 自动更新',' · Auto-refresh')}</span></div>
    ${history.length?history.map((t,i)=>{
      const running=['running','queued'].includes(t.status);
      const rows=(t.results||[]).map(r=>({cells:[esc(label(protocols,r.requested)),`${esc(label(protocols,r.transport))}${r.mode?`<small>${r.mode==='delta'?tr('增量','Delta'):tr('全量','Full')}</small>`:''}`,tag(r.ok?tr('通过','Passed'):r.status==='running'?tr('运行中','Running'):running&&r.status===200?tr('校验中','Verifying'):`${tr('未通过 · ','Failed · ')}${label(stages,r.status)}`,r.ok?'ok':running?'info':'bad'),duration(r.firstEventMs),duration(r.textMs),duration(r.ms),num(r.tokens)]}));
      return `<section class="card">${title(t.model,`${dt(t.time)} · ${label(kinds,t.kind)}${t.kind==='long'?' '+t.size+'K':''}${tr(' · 预估 ',' · Est. ')}${money(t.estimate)}`,`<div class="row">${tag(label(stages,t.status),running?'info':t.status==='completed'?'ok':'bad')}${running?button('stop',tr('停止测试','Stop test'),'btn danger small','',`data-test="${i}"`):''}</div>`)}${rows.length?table([tr('预期协议','Expected'),tr('实际协议','Actual'),tr('校验','Check'),tr('首事件','First event'),tr('首正文','First text'),tr('总耗时','Total'),'Token'],rows):empty(running?tr('正在等待第一条结果','Waiting for the first result'):tr('无测试结果','No results'))}</section>`;
    }).join(''):empty(tr('还没有测试记录','No tests yet'),tr('完成首次报价后可以启动测试','Get an estimate to start a test'))}`;
}
function auditPage(){const all=state.audit||[];return `<section class="card">${title(tr('操作日志','Activity'),tr('最近 50 条记录，时间按当前设备时区显示。','Latest 50 entries in your local time zone.'))}${all.length?table([tr('时间','Time'),tr('操作','Action'),tr('结果','Result')],all.map(item=>({cells:[dt(item.time),[esc(serviceText(item.action)),'wrap-cell'],[esc(serviceText(label(stages,item.result))),'wrap-cell']]}))):empty(tr('暂无已记录的操作','No activity yet'))}</section>`;}
function closeDialog(){
  previewRequest?.abort();previewRequest=null;providerDraft=null;previewItems=[];
  archiveCtrl?.abort();archiveCtrl=null;modalConfirm=null;currentDialog=null;
  if($('dialog').open)$('dialog').close();$('dialog').replaceChildren();
}
function showDialog(name,body,footer='',wide=false){
  closeDialog();const d=$('dialog');d.className=wide?'wide':'';
  d.innerHTML=`<div class="dialog-head"><h2 id="dialogTitle">${esc(name)}</h2>${ib('close',tr('关闭','Close'),'close')}</div><div class="dialog-body stack">${body}<div id="dialogError" hidden></div></div>${footer?`<div class="dialog-foot">${footer}</div>`:''}`;d.showModal();d.scrollTop=0;
  if(wide)play(d.querySelector('.wf'),[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],330,85);
}
function detail(r,on){
  const end=time(r.end)-time(r.start);
  const nodes=[[tr('首事件','First event'),r.firstEventMs],[tr('开始推理','Reasoning started'),r.reasoningMs],[tr('首正文','First text'),r.textMs],[tr('首个工具调用','First tool call'),r.toolMs]].filter(x=>has(x[1])).sort((a,b)=>a[1]-b[1]);
  if(!on&&has(end)&&end>=0)nodes.push([tr('请求结束','Request ended'),end]);
  const body=`<div class="line"><h2>${esc(r.model||'—')}</h2>${on?tag(label(stages,r.stage),'info'):statusTag(r)}</div>
  ${!on?`<div class="trace">${waterfall(r,false)}<div class="line"><span>${tr('脱敏 ','Masking ')}${duration(r.maskMs)}</span><span>${tr('网关首字 ','Gateway TTFT ')}${duration(r.ttftMs)}</span><span>${tr('全程 ','Total ')}${duration(end)}</span></div></div>`:''}
  ${dl([[tr('请求 ID','Request ID'),r.id],[tr('调用方','Caller'),r.caller],[tr('开始时间','Start time'),dt(r.start)],[tr('时区','Time zone'),tz],[tr('协议','Protocol'),label(protocols,r.transport)],[tr('发送方式','Transfer mode'),r.mode==='delta'?tr('增量','Delta'):r.mode==='full'?tr('全量','Full'):'—'],[tr('实例','Instance'),r.instance],[tr('工具 ID 重映射','Tool IDs remapped'),r.remap==null?'—':r.remap?tr('是','Yes'):tr('否','No')],[tr('请求路径','Request path'),r.ep],[tr('尝试次数','Attempts'),r.tries]])}
  ${r.reason?notice(eventLabel(r.reason),isError(r)?'bad':'info'):''}
  <section class="detail-section"><h3>${tr('阶段时间线','Timeline')}</h3><small>${tr('桥事件相对桥接收计时，网关耗时含入桥前处理。','Bridge timings start at receipt. Gateway timings include earlier processing.')}</small><ol class="timeline"><li>${tr('开始','Start')}<time>0 ms</time></li>${nodes.map(([k,v])=>`<li>${k}<time>+ ${duration(v)}</time></li>`).join('')}${on?`<li>${tr('在途 · 打开详情时','Elapsed at opening')}<time>${duration(elapsed(r))}</time></li>`:''}</ol>
  ${r.fullReason||r.parentId?dl([[tr('父请求','Parent request'),r.parentId],[tr('全量原因','Full request reason'),r.fullReason],[tr('差异类型','Change type'),r.diffKind],[tr('差异索引','Change index'),has(r.diffIndex)?num(r.diffIndex):null],[tr('工具历史变化','Tool history change'),has(r.toolBytesDelta)?`${r.toolBytesDelta>0?'+':''}${num(r.toolBytesDelta)} B`:null]].filter(([,v])=>v!=null)):''}
  ${dl([[tr('网关首字','Gateway TTFT'),duration(r.ttftMs)],[tr('脱敏耗时','Masking time'),duration(r.maskMs)],[tr('桥接入站','Inbound'),bytes(r.bytesIn)],[tr('实际上传','Uploaded'),bytes(r.bytesOut)],[tr('输入 Token','Input tokens'),num(r.input)],[tr('输出 Token','Output tokens'),num(r.output)],[tr('缓存读取 Token','Cached tokens'),num(r.cache)]])}</section>
  <section class="detail-section"><h3>${tr('脱敏归档','Redacted archive')}</h3><div id="archive">${allows('archive')&&r.archive&&!on?`<p class="caption">${tr('按需加载，查看操作会记入审计。脱敏后仍可能含有业务内容。','Loaded on demand. Access is logged. Redacted content may still contain business data.')}</p>${button('archive',tr('加载脱敏归档','Load archive'),'text-btn')}`:tr('<p class="note">暂无可查看的归档。</p>','<p class="note">No archive available.</p>')}</div></section>`;
  showDialog(tr('请求详情','Request details'),body,'',true);currentDialog=r;
}
async function loadArchive(){
  if(!allows('archive')||!currentDialog?.archive||archiveCtrl)return;
  const ctrl=archiveCtrl=new AbortController();$('archive').innerHTML=tr('<span class="spinner"></span> 加载中…','<span class="spinner"></span> Loading…');
  try{const a=await request('archive?id='+encodeURIComponent(currentDialog.id),undefined,ctrl.signal);if(ctrl.signal.aborted||!$('archive'))return;
    $('archive').innerHTML=`<div class="stack">${a.truncated?notice(tr('归档内容已截断，只显示可用部分。','Archive truncated. Only available content is shown.'),'warn'):''}<div class="line"><span class="caption">${tr('仅在此窗口中显示','Visible only in this window')}</span>${button('hideArchive',tr('收起并清除','Hide and clear'),'text-btn')}</div><h3>${tr('请求','Request')}</h3><pre>${esc(a.request||tr('（空）','(empty)'))}</pre><h3>${tr('响应','Response')}</h3><pre>${esc(a.response||tr('（空）','(empty)'))}</pre></div>`;
  }catch(e){if(!ctrl.signal.aborted&&$('archive'))$('archive').innerHTML=notice(e.message,'bad',button('archive',tr('重试','Retry'),'text-btn'));}
  finally{if(archiveCtrl===ctrl)archiveCtrl=null;}
}
function confirmAction(action,payload,name,info,warning,ok,destructive=true){
  if(posting||stale){toast(tr('请先刷新数据再进行操作','Refresh the data first'));return;}
  showDialog(name,info+notice(warning,'warn'),button('close',tr('返回','Back'))+button('commit',ok,destructive?'btn destructive':'btn primary'));
  modalConfirm={action,payload};
}
async function commit(){
  if(!modalConfirm||posting)return;
  if(modalConfirm.action==='provider'&&!checkProviderVersion(modalConfirm.payload.version))return;
  const pending=modalConfirm,{action,payload}=pending;
  if(action==='cancel'&&!active().some(r=>r.id===payload.id&&r.instance===payload.instance&&slow(r))){closeDialog();toast(tr('目标已不在等待列表，未发送中断请求','Request no longer pending. No cancellation sent.'));return;}
  posting=true;const d=$('dialog');for(const btn of d.querySelectorAll('button'))btn.disabled=true;
  d.querySelector('[data-act=commit]').textContent=tr('正在提交…','Submitting…');
  try{
    await request(action,payload);if(modalConfirm===pending)closeDialog();toast(({provider:payload.op==='delete'?tr('已删除提供商','Provider deleted'):tr('已保存本地配置','Local profile saved'),cancel:tr('已发送中断指令','Cancellation sent'),restart:tr('已提交排空重启，请关注实时状态','Restart submitted. Monitor live status.'),route:tr('已提交路由变更','Routing change submitted'),rollback:tr('已提交路由回滚','Rollback submitted'),run:tr('已开始性能测试','Test started'),stop:tr('已发送停止指令','Stop requested')})[action]);
    if(action==='route'||action==='rollback')draftRoutes={};
  }catch(e){if(modalConfirm===pending&&$('dialogError')){$('dialogError').hidden=false;$('dialogError').innerHTML=notice(e.message+tr(' 请关闭窗口核对最新状态。',' Close this window and check the latest status.'),'bad');d.querySelectorAll('[data-act=close]').forEach(b=>b.disabled=false);d.querySelector('[data-act=commit]').textContent=tr('未确认成功','Not confirmed');}}
  finally{posting=false;modalConfirm=null;if(action==='run')quoteData=null;if(!$('shell').hidden){busy=false;await refresh();}}
}
async function quote(){
  if(quoting)return;
  const seq=++quoteNo;quoting=true;quoteError='';quoteData=null;render();
  try{const r=await request('quote',{...testForm,size:Number(testForm.size)});if(seq===quoteNo)quoteData=r;}
  catch(e){if(seq===quoteNo)quoteError=e.message;}
  finally{if(seq===quoteNo){quoting=false;if(!$('shell').hidden)render();}}
}
function readRow(el){const key=el.dataset.ref||el.dataset.row;return (key.startsWith('a')?active():rows()).find(r=>JSON.stringify([r.instance,r.id])===key.slice(1));}
function clearCriteria(){criteria={model:'',caller:'',transport:'',status:''};index=1;}
function redraw(){if(state&&!$('shell').hidden)render();}
function handle(el){
 const act=el.dataset.act||'detail';
 if(act.startsWith('provider'))return providerAction(el);
 switch(act){
 case 'refresh':return refresh(true);
 case 'usage':return usageDialog(state.stats);
 case 'metric':metric=el.dataset.metric;redraw();break;
 case 'next':index++;redraw();break;
 case 'prev':index--;redraw();break;
 case 'reset':clearCriteria();redraw();break;
 case 'detail':{const r=readRow(el);if(r)detail(r,(el.dataset.ref||el.dataset.row).startsWith('a'));else toast(tr('请求已更新，请重新选择','Request updated. Select it again.'));break;}
 case 'archive':return loadArchive();
 case 'hideArchive':$('archive').innerHTML=button('archive',tr('重新加载脱敏归档','Reload archive'),'text-btn');break;
 case 'close':if(!posting)closeDialog();break;
 case 'commit':return commit();
 case 'cancel':{const r=readRow(el);if(!r||!slow(r)||!r.id||!r.instance)return toast(tr('请求状态已改变，请刷新后重试','Request changed. Refresh and try again.'));confirmAction('cancel',{id:r.id,instance:r.instance},tr('中断这笔请求？','Cancel this request?'),dl([[tr('请求 ID','Request ID'),r.id],[tr('模型','Model'),r.model],[tr('调用方','Caller'),r.caller],[tr('已等待','Elapsed'),duration(elapsed(r))]]),tr('中断无法撤销，客户端可能报错或重试，已发生的费用仍会保留。','This cannot be undone. The client may report an error or retry. Existing charges still apply.'),tr('确认中断','Cancel request'));break;}
 case 'restart':confirmAction('restart',{},tr('排空并重启桥接服务？','Drain and restart the bridge?'),`<p>${tr('当前有 ','Active requests: ')}${active().length}${tr(' 笔在途请求。新请求将切换到备用实例，主实例排空后恢复。','. New requests will use the standby until the primary drains and returns.')}</p>`,tr('每次排空最多等待 15 分钟，超时后取消重启，未完成的请求会继续。现有增量连接可能需要重建。','Each drain has a 15-minute timeout. If it expires, the restart is canceled. Pending requests continue. Delta connections may need to reconnect.'),tr('确认排空并重启','Drain and restart'));break;
 case 'route':{const model=models()[Number(el.dataset.model)],mode=draftRoutes[model];if(!mode||state.routes.modes[model]===mode)return;confirmAction('route',{version:state.routes.version,model,mode},tr('预览路由变更','Review routing change'),`<h3>${esc(model)}</h3><div class="summary">${dl([[tr('变更前','Before'),label(methods,state.routes.modes[model])],[tr('变更后','After'),label(methods,mode)]])}</div><p>${esc(methodHelp[mode])}</p>`,tr('将影响此模型的所有调用方。协议变化可能改变上下文复用、工具兼容性和费用。','All callers of this model are affected. Changing protocols can affect context reuse, tool support and cost.'),tr('确认应用','Apply change'));break;}
 case 'rollback':confirmAction('rollback',{version:state.routes.version},tr('回滚上一版路由？','Restore the previous routes?'),`<p>${tr('当前版本：','Current version: ')}<span class="mono">${esc(state.routes.version)}</span></p>`,tr('将恢复上一份路由配置，影响相关模型的全部调用方。','This restores the previous settings for all callers of the affected models.'),tr('确认回滚','Roll back'));break;
 case 'quote':return quote();
 case 'run':{const q=quoteData;if(!q)return;confirmAction('run',{quote:q.quote},tr('确认计费测试','Confirm paid test'),dl([[tr('模型','Model'),testForm.model],[tr('场景','Scenario'),kinds[testForm.kind]+(testForm.kind==='long'?' '+testForm.size+'K':'')],[tr('请求次数','Requests'),q.calls],[tr('预估费用','Estimated cost'),money(q.estimate)]]),tr('将发送真实推理请求并产生费用，停止测试也不会退还已执行的费用。','This sends real inference requests. Stopping the test does not refund completed work.'),tr('确认开始测试','Start paid test'),false);break;}
 case 'stop':{const t=state.tests[Number(el.dataset.test)];if(t)confirmAction('stop',{id:t.id},tr('停止当前测试？','Stop this test?'),dl([[tr('模型','Model'),t.model],[tr('开始时间','Start time'),dt(t.time)]]),tr('后续步骤将取消，已发送的请求可能仍然计费。','Remaining steps will be canceled. Requests already sent may still incur charges.'),tr('确认停止','Stop test'));break;}
 }
}
$('dialog').oncancel=e=>{e.preventDefault();if(!posting)closeDialog();};
$('dialog').onclick=e=>{if(e.target!==$('dialog')||posting)return;let r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog();};
document.addEventListener('click',e=>{const el=e.target.closest('[data-act],[data-row]');if(el&&!el.disabled)handle(el);});
document.addEventListener('change',e=>{const el=e.target;
 if(el.id==='range'){minutes=el.value;index=1;refresh(true);return;}
 if(el.dataset.filter){criteria[el.dataset.filter]=el.value;index=1;redraw();}
 if(el.dataset.route!=null){draftRoutes[models()[Number(el.dataset.route)]]=el.value;redraw();}
 if(el.id.startsWith('test-')){testForm[el.id.slice(5)]=el.value;quoteNo++;quoteData=null;quoting=false;quoteError='';redraw();}
});
window.addEventListener('hashchange',()=>{clearCriteria();navigate();});
window.addEventListener('resize',()=>{if(innerWidth>970)menu(false);drawChart();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopEvents();else if(!$('shell').hidden){connect();refresh();}});
window.addEventListener('pagehide',stopEvents);
setInterval(()=>{
 if(document.hidden||$('shell').hidden||!state)return;
 if(!live||Date.now()-liveTick>35000){renderHealth();renderActive();connect();}
 if(!posting&&!busy&&Date.now()-updated>=(inProgress()||state.tests?.some(t=>t.status==='running')?4000:live?15000:6000))refresh();
},1500);
refresh();
})();

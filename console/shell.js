'use strict';
window.VeyraConsole=(()=>{
const version='v0.5.0-dev';
const $=id=>document.getElementById(id);
$('shell').insertAdjacentHTML('afterbegin',`    <button id="scrim" aria-label="关闭导航" tabindex="-1" type="button"></button>
    <aside id="sidebar" aria-label="控制台侧栏">
      <div class="brand">
        <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true"><g transform="rotate(-32 16 16)" stroke="currentColor" stroke-width="3.4"><ellipse cx="16" cy="16" rx="13" ry="8"/><ellipse cx="16" cy="16" rx="7.4" ry="13"/></g></svg>
        <div>Veyra</div>
        <button id="closeNav" class="icon-btn mobile" title="关闭导航" type="button" aria-label="关闭导航"></button>
      </div>
      <nav id="nav" aria-label="主要导航"></nav>
      <div id="logTools" hidden><a id="logMode"></a><a id="logDownload" href="./veyra-offline.html" download="veyra-offline.html"></a></div>
      <label class="language"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg><select id="language" aria-label="语言"><option value="auto">跟随浏览器</option><option value="zh">简体中文</option><option value="en">English</option></select></label>
      <footer id="sideFoot"></footer>
      <button id="aboutButton" aria-haspopup="dialog" type="button"><span id="aboutLabel"></span><span>${version}</span></button>
    </aside>
    <div id="stage">
      <header id="topbar">
        <button class="icon-btn mobile" id="openNav" type="button" aria-label="打开导航" aria-controls="sidebar" aria-expanded="false"></button>
        <div class="crumb"><span>Magpie</span><span class="crumb-sep">/</span><strong id="pageLabel"></strong></div>
        <div class="toolbar" id="tools"></div>
      </header>
    </div>`);
$('stage').append($('main'));
const glyph=d=>`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="${d}"/></svg>`;
$('openNav').innerHTML=glyph('M3 6h18M3 12h18M3 18h18');
$('closeNav').innerHTML=glyph('M5 5l14 14M19 5L5 19');
const preferredLanguage=()=>{
 const supported=(navigator.languages?.length?navigator.languages:[navigator.language]).map(x=>x.split('-')[0].toLowerCase());
 return supported.find(x=>x==='zh'||x==='en')||'en';
};
let language='auto';
try{const value=localStorage.getItem('veyra.language');if(['zh','en'].includes(value))language=value}catch{}
const isEnglish=()=>(language==='auto'?preferredLanguage():language)==='en';
let english=isEnglish();
const tr=(zh,en)=>english?en:zh;
const picker=$('language');
const offlineMode=document.documentElement.dataset.offline;
const hosted=/^https?:$/.test(location.protocol)&&offlineMode!=='file';
if(hosted){
 $('logTools').hidden=false;
 const magpie=!offlineMode&&!document.documentElement.hasAttribute('data-native');
 function syncLink(){
  const page=/^#(home|live|history|route|providers|test|audit)$/.test(location.hash)?location.hash:'';
  $('logMode').href=(offlineMode?'./':'./offline')+(magpie||offlineMode==='magpie'?page:'');
 }
 syncLink();
 if(magpie)window.addEventListener('hashchange',syncLink);
}
function localize(){
 if(hosted){
  const back=offlineMode==='native'?'Native':'Magpie';
  const label=offlineMode?tr('返回 '+back,'Back to '+back):tr('离线日志','Offline logs');
  $('logMode').innerHTML=glyph(offlineMode?'M20 12H4m7-7-7 7 7 7':'M5 3h10l4 4v14H5zM9 11h6M9 15h6')+label;
  $('logDownload').innerHTML=glyph('M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5')+`<span>${tr('下载离线版','Download HTML')}<small>${tr('仅查看器，不含日志','Viewer only, no logs')}</small></span>`;
  $('logDownload').title=tr('单个 HTML 文件，不含日志','Single HTML file without log data');
 }
 $('aboutLabel').textContent=tr('关于','About');
 document.documentElement.lang=english?'en':'zh-CN';
 document.querySelector('.skip').textContent=tr('跳到主要内容','Skip to content');
 for(const [id,label] of Object.entries({language:tr('语言','Language'),scrim:tr('关闭导航','Close navigation'),sidebar:tr('控制台侧栏','Sidebar'),closeNav:tr('关闭导航','Close navigation'),nav:tr('主要导航','Main navigation'),openNav:tr('打开导航','Open navigation')}))$(id).setAttribute('aria-label',label);
 $('closeNav').title=$('closeNav').ariaLabel;
picker.value=language;
picker.options[0].textContent=tr('跟随浏览器','Browser default');
}
localize();
function onLanguage(update,failed){
 const change=()=>{english=isEnglish();localize();update(english)};
 picker.onchange=()=>{
  try{localStorage.setItem('veyra.language',picker.value)}catch{if(failed){picker.value=language;failed();return}}
  language=picker.value;change();
 };
 window.addEventListener('languagechange',()=>{if(language==='auto'&&isEnglish()!==english&&!document.querySelector('dialog[open]'))change()});
}
const scheme=matchMedia('(prefers-color-scheme: dark)');
const choices={auto:tr('跟随系统','System'),light:tr('浅色','Light'),dark:tr('深色','Dark')};
let pref='auto';try{let v=localStorage.getItem('veyra.scheme.v2');if(Object.hasOwn(choices,v))pref=v}catch{}
function applyScheme(){document.documentElement.classList.toggle('dark',pref==='dark'||(pref==='auto'&&scheme.matches))}
applyScheme();scheme.addEventListener('change',applyScheme);
function themeControl(){
 const labels={auto:tr('跟随系统','System'),light:tr('浅色','Light'),dark:tr('深色','Dark')};
 const symbol=glyph({auto:'M2 4h20v13H2zM12 17v4M7 21h10',light:'M12 1v3M12 20v3M1 12h3M20 12h3M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0',dark:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z'}[pref]);
 return `<label class="scheme" title="${tr('主题','Theme')} · ${labels[pref]}">${symbol}<span>${labels[pref]}</span><select id="scheme" aria-label="${tr('页面主题','Theme')}">${Object.entries(labels).map(([k,v])=>`<option value="${k}"${k===pref?' selected':''}>${v}</option>`).join('')}</select></label>`;
}
$('tools').addEventListener('change',e=>{
 if(e.target.id!=='scheme'||!Object.hasOwn(choices,e.target.value))return;
 pref=e.target.value;try{localStorage.setItem('veyra.scheme.v2',pref)}catch{}
 applyScheme();e.target.closest('label').outerHTML=themeControl();$('scheme').focus();
});
const compactNav=matchMedia('(max-width:970px)');
function menu(open){
 const wasOpen=document.body.classList.contains('menu');
 document.body.classList.toggle('menu',open);
 $('openNav').setAttribute('aria-expanded',String(open));
 $('stage').inert=open;
 document.querySelector('.skip').inert=open;
 $('sidebar').inert=compactNav.matches&&!open;
 if(open)$('closeNav').focus({preventScroll:true});
 else if(wasOpen&&compactNav.matches)$('openNav').focus({preventScroll:true});
}
compactNav.addEventListener('change',()=>menu(false));
menu(false);
let swipeStart;
$('shell').addEventListener('touchstart',e=>{
 swipeStart=null;
 if(!compactNav.matches||e.touches.length!==1||document.querySelector('dialog[open]'))return;
 const {clientX:x,clientY:y}=e.touches[0],open=document.body.classList.contains('menu');
 if(!open&&(x>32||e.target.closest('input,select,textarea,button,a,[role="slider"]')))return;
 swipeStart={x,y,open};
},{passive:true});
$('shell').addEventListener('touchcancel',()=>{swipeStart=null});
$('shell').addEventListener('touchend',e=>{
 const start=swipeStart;swipeStart=null;
 if(!start||!compactNav.matches||document.querySelector('dialog[open]')||e.touches.length)return;
 const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;
 if((start.open?-dx:dx)>54&&Math.abs(dx)>2*Math.abs(dy))menu(!start.open);
},{passive:true});
$('openNav').onclick=()=>menu(true);$('closeNav').onclick=$('scrim').onclick=()=>menu(false);
$('nav').onclick=e=>{if(e.target.closest('a'))menu(false);};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('menu')){menu(false);$('openNav').focus();}});

function adapter(kind,source={}){
 const ops=new Set(kind==='magpie'?(Array.isArray(source?.capabilities)?source.capabilities:[]):
  kind==='native'?['events','file','handoff',...(source.history===true?['branches']:[])]:
  kind==='jsonl'?['file','handoff']:[]);
 return {allows:op=>ops.has(op),page:name=>{
  if(kind!=='magpie')return ops.has(name);
  if(name==='audit')return source?.access==='manage'&&ops.has('state');
  return ['home','history'].includes(name)||ops.has(({route:'route',providers:'provider',test:'quote',live:'events'})[name]);
 }};
}
const about=document.createElement('dialog');
about.id='aboutDialog';about.setAttribute('aria-labelledby','aboutTitle');
document.body.append(about);
function setSource(name,access){
 const label=name==='JSONL'?tr('本地文件，只读','Local file, read only'):
  access==='manage'?tr('管理','Manage'):tr('只读','Read only');
 const info=`${name} · ${label}`;
 if(about.open&&info!==about.dataset.info)about.close();
 about.dataset.info=info;
}
$('aboutButton').onclick=()=>{
 menu(false);
 (compactNav.matches?$('openNav'):$('aboutButton')).focus({preventScroll:true});
 about.innerHTML=`<div class="aboutHead"><h2 id="aboutTitle">${tr('关于 Veyra','About Veyra')}</h2><button id="aboutClose" type="button" autofocus>${tr('关闭','Close')}</button></div>
 <p>${tr('Veyra 为 AI Agent 选择 Responses 传输路径，校验增量续传条件，并记录回退原因。','Veyra routes Responses requests for AI agents, checks when a turn can send a delta, and records why a request fell back.')}</p>
 <dl><dt>${tr('控制台版本','Console version')}</dt><dd>${version}</dd>
 <dt>${tr('来源与权限','Source and access')}</dt><dd id="aboutSource"></dd>
 <dt>${tr('许可证','License')}</dt><dd>Apache-2.0</dd></dl>
 <footer>© 2026 Ccat_Q</footer>`;
 $('aboutSource').textContent=about.dataset.info;
 $('aboutClose').onclick=()=>about.close();
 about.showModal();
};
return {adapter,english,onLanguage,menu,themeControl,glyph,setSource};
})();

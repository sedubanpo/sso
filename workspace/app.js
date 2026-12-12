import {presentFrames} from './auth/frame-presentation.mjs?v=20261212-menu';
import {installLeaveGuard} from './auth/leave-guard.mjs';
import {createInquiryDestination} from './auth/inquiry-destination.mjs';
import {openAppTab} from './auth/new-tab.mjs?v=20261212-menu';
import {createNoticeFeed} from './auth/notices.mjs?v=20260930';
import {createActivityFeed,activityKinds,decidePermission,createInboxClient} from './auth/activity.mjs?v=20261212-staff';
import {visibleWorkers,menuVisible,availableApps,introGroups} from './auth/presentation.mjs?v=20261003-inbox-history';
import {createHubAuth,checkStartup} from './auth/hub-auth.mjs?v=20261212-staff';
import {createConnection} from './auth/connection.mjs?v=20261212-menu';
'use strict';
installLeaveGuard();
const apps = [
 {id:'timetable',name:'라이브 시간표',description:'당일 수업 현황과 반 배정 확인',url:'https://sedubanpo.github.io/timetable',icon:'calendar'},
 {id:'teacher-portal',name:'강사 포털',description:'출결, 수업 기록, 자료 업로드',url:'https://sedubanpo.github.io/t-portal/',icon:'book'},
 {id:'lms',name:'에스LMS',description:'티칭로그와 수업 자료 확인',url:'https://fir-lms-prod.web.app/',icon:'layers'},
 {id:'desk',name:'데스크 포털',description:'상담, 등록, 학생 관리',url:'https://sedubanpo.github.io/desk-portal/',icon:'desk',staff:true},
 {id:'fees',name:'수강료 계산기',description:'수강 유형별 수강료 계산',url:'https://sedubanpo.github.io/feecalc/',icon:'calculator',staff:true},
 {id:'synchro',name:'싱크로에스',description:'강사·학생 시간표 충돌 확인',url:'https://synchro-s--fir-lms-prod.us-east4.hosted.app/synchro-s',icon:'sync',staff:true},
 {id:'accounts',name:'계정 관리',description:'학생 상태와 강사 계정 관리',url:'https://sedubanpo.github.io/s-lms/account-management/',icon:'users',staff:true},
 {id:'intranet',name:'인트라넷',description:'일일 업무와 학원 내부 소통',url:'https://sedu-intranet-prod.web.app/?v=daily-workspace-20260906',icon:'building',staff:true,external:true}
];
const paths={calendar:'M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1m3 9h2m4 0h2m-8 3h2',book:'M12 5v15M12 6C9 3 5 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-2-1-6-2-9 1',layers:'m12 3 10 5-10 5L2 8l10-5m-10 9 10 5 10-5M2 17l10 5 10-5',desk:'M3 4h18v12H3zM8 21h8m-4-5v5',calculator:'M5 2h14v20H5zM8 6h8M8 11h1m6 0h1m-8 4h1m6 0h1m-8 4h1m6 0h1',sync:'M3 8h15l-4-4m4 4-4 4M21 16H6l4-4m-4 4 4 4',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M13 3a4 4 0 0 1 0 8M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8',building:'M4 21V3h12v18M16 9h4v12M2 21h20M8 7h1m3 0h1M8 11h1m3 0h1M8 15h1m3 0h1M8 21v-3h4v3',panel:'M3 4h18v16H3zM9 4v16m4-11 3 3-3 3',menu:'M4 6h16M4 12h16M4 18h16',close:'m6 6 12 12M18 6 6 18',reload:'M20 7v5h-5M4 17v-5h5M5 8a7 7 0 0 1 12-3l3 4M4 15l3 4a7 7 0 0 0 12-3'};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const $=id=>document.getElementById(id);
let selected='',actor=null,hubAuth=null,authBusy=false;
const popupConnections=new Set();
let tabStatusTimer;
const connections=new Map(),frames=new Map(),connectionStates=new Map();
const inquiryDestination=createInquiryDestination({href:location.href});
function updateWorkspaceRoute(){
 const query=selected?inquiryDestination.query(selected):'';
 if(location.search!==query||location.hash)history.replaceState(null,'',location.pathname+query);
 document.querySelector('.skip').href=location.pathname+query+'#workspace';
}
function clearInquiryDestination(){
 inquiryDestination.clear();
 updateWorkspaceRoute();
 if(selected==='intranet'&&actor?.appEntries?.intranet){$('external').href=actor.appEntries.intranet.url;$('external-cta').href=actor.appEntries.intranet.url;}
}
function resumeInquiryDestination(){
 try{if(inquiryDestination.resume(actor)){selectApp('intranet');return;}}
 catch(error){clearInquiryDestination();setGate('문의 등록 화면을 열 수 없습니다',error.message);return;}
 showIntro();
}
function appEntryUrl(id,entry){
 try{return inquiryDestination.entry(id,entry,actor?.uid);}
 catch(error){clearInquiryDestination();setGate('문의 등록 화면을 열 수 없습니다',error.message);return null;}
}
function inquiryConnected(id,uid){
 if(id!=='intranet')return;
 inquiryDestination.connected(id,uid);
 if(selected===id)updateWorkspaceRoute();
}
const brokerUrl=window.SEDU_HUB_CONFIG?.brokerUrl||'';
const mobile=matchMedia('(max-width:760px)');
$('expand').innerHTML=icon('panel');$('open-menu').innerHTML=icon('menu');$('close-menu').innerHTML=icon('close');$('reload').innerHTML=icon('reload');$('close-help').innerHTML=icon('close');
$('hub-login').addEventListener('submit',loginFromHeader);
const tip=$('tooltip');
let tipOwner=null,tipTimer;
function hideTip(){
 clearTimeout(tipTimer);
 if(!tipOwner)return;
 tipOwner.removeAttribute('aria-describedby');
 tipOwner=null;
 tip.hidden=true;
}
function leaveTip(){
 clearTimeout(tipTimer);
 tipTimer=setTimeout(hideTip,150);
}
tip.addEventListener('mouseenter',()=>clearTimeout(tipTimer));
tip.addEventListener('mouseleave',hideTip);
document.addEventListener('pointerdown',event=>{
 if(tipOwner&&!tipOwner.contains(event.target)&&!tip.contains(event.target))hideTip();
});
function showTip(button,app,info){
 if(!info&&(document.body.classList.contains('expanded')||mobile.matches))return;
 clearTimeout(tipTimer);
 if(tipOwner===button)return;
 hideTip();
 tipOwner=button;
 if(info)tip.textContent=app.description;
 else{
  const name=document.createElement('strong'),detail=document.createElement('small');
  name.textContent=app.name;detail.textContent=app.description;tip.replaceChildren(name,detail);
 }
 tip.hidden=false;
 const rect=button.getBoundingClientRect(),height=tip.offsetHeight;
 const center=rect.top+rect.height/2;
 const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
 const below=mobile.matches&&rect.bottom+height+20<=innerHeight;
 tip.dataset.side=mobile.matches?(below?'below':'above'):'right';
 if(mobile.matches){
  const x=rect.left+rect.width/2,width=tip.offsetWidth;
  const left=clamp(x-width+22,12,innerWidth-width-12);
  tip.style.left=left+'px';
  tip.style.top=clamp(below?rect.bottom+8:rect.top-height-8,8,innerHeight-height-8)+'px';
  tip.style.setProperty('--tip-point',clamp(x-left,12,width-12)+'px');
 }else{
  const top=clamp(center-height/2,8,innerHeight-height-8);
  tip.style.removeProperty('left');
  tip.style.top=top+'px';
  tip.style.setProperty('--tip-point',clamp(center-top,9,height-9)+'px');
 }
 button.setAttribute('aria-describedby','tooltip');
}
function bindTip(button,app,info=false){
 const show=()=>showTip(button,app,info);
 button.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')show();});
 button.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch'&&tipOwner===button)leaveTip();});
 button.addEventListener('focus',()=>{if(button.matches(':focus-visible'))show();});
 button.addEventListener('blur',()=>{if(tipOwner===button)hideTip();});
 if(info)button.addEventListener('click',e=>{
  if(tipOwner===button&&e.pointerType==='touch')hideTip();
  else show();
 });
}
function navigationRow(app){
 const row=document.createElement('div');
 row.className='nav-row';
 const button=document.createElement('button');
 button.type='button';button.className='nav-item';button.dataset.app=app.id;
 button.setAttribute('aria-label',app.name);
 button.innerHTML=icon(app.icon)+'<span class="nav-copy"><strong>'+app.name+'</strong></span>';
 button.onclick=()=>{selectApp(app.id);if(mobile.matches)closeMenu();};
 bindTip(button,app);
 const open=document.createElement('button');
 open.className='nav-new-tab';open.type='button';
 open.title=app.name+' 새 탭에서 열기';
 open.setAttribute('aria-label',open.title);
 open.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7m0-7L10 14M10 4H4v16h16v-6"/></svg>';
 open.onclick=()=>openInNewTab(app.id);
 const info=document.createElement('button');
 info.type='button';info.className='nav-info';
 info.setAttribute('aria-label',app.name+' 설명');
 info.append($('help').querySelector('svg').cloneNode(true));
 bindTip(info,app,true);
 for(const launch of [button,open]){
  launch.addEventListener('pointerenter',()=>warmApp(app.id));
  launch.addEventListener('focus',()=>warmApp(app.id));
 }
 row.append(button,open,info);
 return row;
}
function drawNavigation(){
 hideTip();
 const content=document.createDocumentFragment();
 const available=availableApps(apps,actor);
 for(const staff of [false,true]){
  const entries=available.filter(app=>!!app.staff===staff);
  if(!entries.length)continue;
  const group=document.createElement('section'),heading=document.createElement('h2');
  heading.textContent=staff?'실무자 운영':'수업 운영';heading.className='group-label';
  group.className='nav-group';group.setAttribute('aria-label',heading.textContent);
  group.append(heading,...entries.map(navigationRow));
  content.append(group);
 }
 $('navigation').replaceChildren(content);
}
function setGate(title,message,retry=false,loading=false){$('hub-intro').hidden=true;$('loading-art').hidden=!loading;$('auth-gate').classList.toggle('is-loading',loading);$('auth-gate').setAttribute('aria-busy',String(loading));$('auth-gate').hidden=false;$('gate-title').textContent=title;$('gate-message').textContent=message;$('retry-connection').hidden=!retry;}
// Embedding is a shell presentation policy; server app permissions remain authoritative.
function opensExternally(id){return id==='intranet'||(id!=='synchro'&&!!actor?.appEntries[id]?.external);}
function renderSelected(){
 const app=apps.find(a=>a.id===selected);if(!app)return;
 const state=connectionStates.get(selected);
 const external=opensExternally(selected);
 $('connection-state').textContent=state?.state==='ready'?'인증 연결 완료':state?.message||(external?'새 탭에서 연결':'인증 연결 중');
 presentFrames(frames,selected,state?.state,$('frame-host'));
 $('external-panel').hidden=true;
 if(state?.state==='ready'){
   if(external){setGate('새 탭에서 연결되었습니다','열린 앱 탭에서 업무를 이어가세요.');}
   else $('auth-gate').hidden=true;
 }else if(state?.state==='error')setGate('앱에 연결하지 못했습니다',state.message,true);
 else setGate(external?'새 탭에서 이용하는 앱입니다':'로그인을 연결하고 있습니다…',external?'상단의 새 탭 열기를 누르면 추가 로그인 없이 같은 계정과 문의를 연결합니다.':(state?.message||'계정과 앱 사용 권한을 확인하고 있습니다.'),!!state?.message,!external);
}
function pruneClosedTabs(){
 for(const item of popupConnections){
  if(!item.target.closed)continue;
  item.connection.stop();
  popupConnections.delete(item);
 }
}
function openInNewTab(id){
 const entry=actor?.appEntries[id];if(!entry)return;const expectedActor=actor;
 const url=appEntryUrl(id,entry.url);if(!url)return;
 pruneClosedTabs();
 const item=openAppTab({appId:id,entry:url,brokerUrl,getIdToken:()=>{if(actor!==expectedActor)throw Error('로그인 계정이 변경되었습니다.');return hubAuth.getIdToken();},onState:state=>{if(actor!==expectedActor)return;clearTimeout(tabStatusTimer);if(state==='ready'){inquiryConnected(id,expectedActor.uid);tabStatusTimer=setTimeout(()=>{$('tab-status').textContent='';},5000);}$('tab-status').textContent=state==='blocked'?'팝업이 차단되었습니다. 브라우저에서 팝업을 허용해 주세요.':state==='ready'?'새 탭 로그인 연결 완료':state==='error'?'새 탭 연결에 실패했습니다. 해당 앱 메뉴에서 다시 시도해 주세요.':'새 탭에 연결하고 있습니다…';}});
 if(item){popupConnections.add(item);$('tab-status').textContent='새 탭에 연결하고 있습니다…';}
}
const deskResume = {started:0,retried:false};
function resumeDeskConnection(){
 if(selected!=='desk'||!actor||deskResume.retried||performance.now()-deskResume.started<8000)return;
 if(!connections.get('desk')?.waitingForReady)return;
 deskResume.retried=true;
 connectApp('desk');
}
window.addEventListener('focus',resumeDeskConnection);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeDeskConnection();});
function connectApp(id,external=false,startupRetry=0){
 if(external){openInNewTab(id);return;}
 if(id==='desk')deskResume.started=performance.now();
 const app=apps.find(a=>a.id===id),entry=actor?.appEntries[id];if(!entry||!app)return;
 const url=appEntryUrl(id,entry.url);if(!url)return;
 if(connections.has(id)){connections.get(id).stop();connections.delete(id);}
 if(frames.has(id)){frames.get(id).remove();frames.delete(id);}
 const frame=document.createElement('iframe');frame.title=app.name;frame.referrerPolicy='strict-origin-when-cross-origin';frame.hidden=true;
 // Only the Synchro-S origin needs to copy timetable images from its embedded screen.
 if(id==='synchro') frame.allow='clipboard-write '+new URL(app.url).origin;
 connectionStates.set(id,{state:'pending'});
 const expectedActor=actor;
 const connection=createConnection({appId:id,entry:url,target:null,brokerUrl,
 startupTimeoutMs:['fees','synchro'].includes(id)&&startupRetry===0?20000:60000,
 onStartupTimeout:()=>{
   if(actor!==expectedActor)return;
   if(['fees','synchro'].includes(id)&&startupRetry===0&&selected===id){connectApp(id,false,1);return;}
   connectionStates.set(id,{state:'error',message:'앱 화면을 불러오지 못했습니다. 다시 연결해 주세요.'});if(selected===id)renderSelected();
 },getIdToken:()=>{if(actor!==expectedActor)throw Error('로그인 계정이 변경되었습니다.');return hubAuth.getIdToken();},onState:(state,message,delayed)=>{
   if(actor!==expectedActor)return;
   // The initial gate already covers the ticket exchange. Keep any slow warning visible.
   if(state==='pending'&&!delayed)return;
   if(id==='desk'&&state==='ready')deskResume.retried=false;
   if(state==='ready')inquiryConnected(id,expectedActor.uid);
   connectionStates.set(id,{state,message});
   if(selected===id)renderSelected();
 }});
 connections.set(id,connection);
 // Configure navigation before insertion so the initial document is the app,
 // not a separately initialized about:blank frame.
 frame.src=connection.url;
 $('frame-host').append(frame);frames.set(id,frame);
 connection.setTarget(frame.contentWindow);
 renderSelected();
}
function selectApp(id){
 if(!actor)return;
 if(id!=='intranet')inquiryDestination.clear();
 $('hub-intro').hidden=true;
 const app=apps.find(a=>a.id===id&&actor.apps.includes(a.id))||apps.find(a=>menuVisible(a)&&actor.apps.includes(a.id));
 if(!app){setGate('사용할 수 있는 앱이 없습니다','관리자에게 앱 사용 권한을 확인해 주세요.');return;}
 $('external').hidden=false;selected=app.id;$('loading-icon').innerHTML=icon(app.icon);hideTip();closeHelp(false);
 const active=$('navigation').querySelector('[aria-current]');
 const next=$('navigation').querySelector('[data-app="'+app.id+'"]');
 if(active!==next){
  active?.removeAttribute('aria-current');
  next?.setAttribute('aria-current','page');
  // Clicked rows are already in view. Only scroll for indirect navigation.
  if(next&&document.activeElement!==next&&!mobile.matches)next.scrollIntoView({block:'nearest'});
 }
 $('current-app').textContent=app.name;$('current-app').title=app.name+' · '+app.description;$('app-description').textContent=app.description;document.title=`${app.name} · 에스에듀 허브`;
 const launchUrl=selected==='intranet'?appEntryUrl(selected,actor.appEntries[selected]?.url||app.url):app.url;if(!launchUrl)return;
 $('external').href=launchUrl;$('external-cta').href=launchUrl;$('reload').hidden=!!opensExternally(selected);
 if(!connections.has(selected)&&!opensExternally(selected))connectApp(selected);else renderSelected();
 updateWorkspaceRoute();
}
async function enterSession(result){
   actor=result;$('hub-login').hidden=true;$('user-strip').hidden=false;$('user-name').textContent=actor.name;$('login-password').value='';
   $('choose-worker').hidden=!result.canSwitchWorker;$('choose-teacher').hidden=!result.canSwitchTeacher;$('change-password').hidden=!!result.selectedAccount;
   if(result.canSwitchWorker&&!result.selectedAccount){actor=null;drawNavigation();setGate('근무자 계정을 선택해 주세요','선택한 계정의 권한으로 업무를 시작합니다.');await showWorkers(true);}
   else{noticeFeed.start();activityFeed.start();drawNavigation();resumeInquiryDestination();$('current-app').focus();}
}
async function loginFromHeader(event){
 event.preventDefault();if(authBusy||event.isComposing)return;authBusy=true;
 const fields=$('hub-login').querySelector('fieldset'),password=$('login-password').value;fields.disabled=true;$('remember-login').disabled=true;$('auth-state').textContent='로그인 중';
 try{
   const result=await hubAuth.login($('login-id').value,password,$('remember-login').checked);if(!result)return;
   await enterSession(result);
 }catch(error){$('auth-state').textContent='로그인 실패';setGate('로그인하지 못했습니다',error.message||'로그인 정보를 확인해 주세요.');}
 finally{authBusy=false;fields.disabled=false;$('remember-login').disabled=false;$('login-password').value='';}
}
async function logoutHub(){
 if(authBusy)return;
 authBusy=true;$('logout').disabled=true;actor=null;
 resetAppTools();drawNavigation();
 presentFrames(frames,'',null,$('frame-host'));
 setGate('로그아웃 중입니다','연결된 앱에서 로그아웃하고 있습니다.');
 noticeFeed.stop();activityFeed.stop();closeActivity(false);closeNotice(false);
 const logoutResults=await Promise.all([...connections.values(),...Array.from(popupConnections,x=>x.connection)].map(connection=>connection.logout().catch(()=>false)));connections.clear();popupConnections.clear();
 for(const frame of frames.values())frame.remove();frames.clear();connectionStates.clear();
 try{await hubAuth.logout();}finally{
  $('hub-login').hidden=false;$('user-strip').hidden=true;$('logout').disabled=false;$('auth-state').textContent='로그인';setGate('로그아웃되었습니다',logoutResults.every(Boolean)?'상단에서 다시 로그인할 수 있습니다.':'허브 로그아웃은 완료했습니다. 연결이 끊긴 앱이나 별도로 연 탭의 로그아웃은 해당 앱에서 확인해 주세요.');authBusy=false;$('login-id').focus();
 }
}
$('logout').onclick=logoutHub;
$('external').onclick=event=>{if(actor){event.preventDefault();connectApp(selected,true);}};
$('retry-connection').onclick=()=>actor?connectApp(selected,opensExternally(selected)):bootAuthentication();
function closeMenu(){hideTip();document.body.classList.remove('menu-open');$('backdrop').hidden=true;$('open-menu').setAttribute('aria-expanded','false');$('topbar').inert=false;$('workspace').inert=false;$('sidebar').inert=mobile.matches;if(mobile.matches)$('open-menu').focus();}
$('open-menu').onclick=()=>{closeActivity(false);closeNotice(false);closeHelp(false);document.body.classList.add('menu-open');$('backdrop').hidden=false;$('open-menu').setAttribute('aria-expanded','true');$('sidebar').inert=false;$('topbar').inert=true;$('workspace').inert=true;$('close-menu').focus();};
$('close-menu').onclick=closeMenu;$('backdrop').onclick=closeMenu;
$('expand').onclick=()=>{hideTip();const expanded=document.body.classList.toggle('expanded');$('expand').setAttribute('aria-checked',String(expanded));$('expand').title=expanded?'앱 메뉴 접기':'앱 메뉴 펼치기';$('expand').setAttribute('aria-label',$('expand').title);};
function closeHelp(restoreFocus=true){const wasOpen=!$('help-panel').hidden;$('help-panel').hidden=true;$('help').setAttribute('aria-expanded','false');if(wasOpen&&restoreFocus)$('help').focus();}
$('help').onclick=()=>{closeActivity(false);closeNotice(false);const open=$('help-panel').hidden;$('help-panel').hidden=!open;$('help').setAttribute('aria-expanded',String(open));if(open)tick();};
$('close-help').onclick=()=>closeHelp();
document.addEventListener('pointerdown',event=>{if(!$('help-panel').contains(event.target)&&!$('help').contains(event.target))closeHelp(false);});
$('reload').onclick=()=>connectApp(selected);
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(tipOwner){hideTip();return;}closeHelp();closeNotice();closeActivity();if(document.body.classList.contains('menu-open'))closeMenu();}if(e.key==='Tab'&&document.body.classList.contains('menu-open')){const focusable=[$('close-menu'),...Array.from(document.querySelectorAll('#navigation button')).filter(el=>el.getClientRects().length)];const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
mobile.addEventListener('change',()=>{closeMenu();hideTip();});$('navigation').addEventListener('scroll',hideTip);window.addEventListener('resize',hideTip);
const dateFormat=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'long'}),timeFormat=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function tick(){
 if(document.hidden)return;
 const now=new Date(),date=dateFormat.format(now),time=timeFormat.format(now),iso=now.toISOString();
 if($('date').textContent!==date){$('date').textContent=date;$('date').dateTime=iso;}
 $('time').textContent=time;$('time').dateTime=iso;
 if(!$('help-panel').hidden){$('help-time').textContent=date+' · '+time+' (서울)';$('help-time').dateTime=iso;}
}
tick();setInterval(tick,1000);
document.addEventListener('visibilitychange',tick);
$('sidebar').inert=mobile.matches;$('external').hidden=true;$('reload').hidden=true;$('current-app').textContent='작업공간';
function resetAppTools(){
 pruneClosedTabs();
 selected='';clearInquiryDestination();hideTip();closeHelp(false);
 $('reload').hidden=true;$('external').hidden=true;$('external-panel').hidden=true;
 $('current-app').textContent='작업공간';$('current-app').removeAttribute('title');
 $('app-description').textContent='';$('connection-state').textContent='';document.title='에스에듀 허브';
 clearTimeout(tabStatusTimer);$('tab-status').textContent='';
}
function invalidateSession(){
 resetAppTools();
 actor=null;noticeFeed.stop();activityFeed.stop();closeActivity(false);closeNotice(false);
 for(const c of connections.values())c.logout().catch(()=>{});
 for(const item of popupConnections)item.connection.logout().catch(()=>{});
 connections.clear();popupConnections.clear();for(const f of frames.values())f.remove();frames.clear();connectionStates.clear();
 $('worker-dialog').close();$('hub-login').hidden=false;$('user-strip').hidden=true;drawNavigation();
 setGate('로그인 계정이 변경되었습니다','다른 허브 창에서 로그아웃하거나 계정이 변경되었습니다. 다시 로그인해 주세요.');
}
export async function bootAuthentication(sdkFactory){
 if(authBusy||actor)return;
 authBusy=true;
 const fields=$('hub-login').querySelector('fieldset');
 fields.disabled=true;
 $('retry-connection').hidden=true;
 $('auth-state').textContent='저장된 로그인 확인 중';
 try{
  hubAuth ||= await createHubAuth({onInvalidated:invalidateSession,brokerUrl,recoveryUrl:window.SEDU_HUB_CONFIG?.recoveryUrl,...(sdkFactory?{sdkFactory}:{})});
  const {ready,restored}=brokerUrl?await checkStartup(hubAuth):{ready:false};
  fields.disabled=!ready;
  $('auth-state').textContent=ready?'로그인':'서버 연결 필요';
  if(!ready)setGate('통합 인증 서버에 연결할 수 없습니다','잠시 후 다시 시도해 주세요.',true);
  else if(restored){$('remember-login').checked=true;await enterSession(restored);}
  else setGate('상단에서 로그인해 주세요','로그인하면 사용할 수 있는 앱이 표시됩니다.');
 }catch{
  fields.disabled=false;
  $('auth-state').textContent='로그인';
  setGate('로그인 상태를 확인하지 못했습니다','연결 상태를 확인한 후 다시 시도해 주세요.',true);
 }finally{authBusy=false;}
}
if(document.querySelector('script[data-hub-start]'))bootAuthentication();

function closeNotice(restore=true){const wasOpen=!$('notice-panel').hidden;$('notice-panel').hidden=true;$('notice-trigger').setAttribute('aria-expanded','false');if(wasOpen&&restore)$('notice-trigger').focus();}
$('notice-trigger').onclick=()=>{const open=$('notice-panel').hidden;closeHelp(false);closeActivity(false);$('notice-panel').hidden=!open;$('notice-trigger').setAttribute('aria-expanded',String(open));if(open&&actor)noticeFeed.refresh();};
$('notice-close').onclick=()=>closeNotice();
$('notice-refresh').onclick=()=>noticeFeed.refresh();
$('notice-lms').onclick=()=>{closeNotice(false);selectApp('lms');};
document.addEventListener('pointerdown',e=>{if(!$('notice-panel').contains(e.target)&&!$('notice-trigger').contains(e.target))closeNotice(false);});
$('notice-prev').onclick=()=>noticeFeed.previous();$('notice-next').onclick=()=>noticeFeed.next();$('notice-pause').onclick=()=>noticeFeed.togglePaused();
const noticeFeed=createNoticeFeed({shouldPause:()=>document.hidden||!$('notice-panel').hidden||$('notice-trigger').matches(':hover,:focus-within'),getToken:()=>hubAuth.getIdToken(),url:window.SEDU_HUB_CONFIG?.noticeUrl,onChange(state){
 $('notice-summary').textContent=state.summary;$('notice-count').textContent=state.count>1?`${state.index+1}/${state.count}`:'';$('notice-controls').hidden=!(state.count>1);$('notice-position').textContent=state.count>1?`${state.index+1} / ${state.count}`:'';$('notice-pause').textContent=state.paused?'자동 전환 재개':'자동 전환 멈춤';$('notice-pause').setAttribute('aria-pressed',String(!!state.paused));$('notice-content').textContent=state.content;$('notice-meta').textContent=state.meta||'';$('notice-status').textContent=state.status||'';$('notice-refresh').hidden=!actor;$('notice-refresh').disabled=state.loading||false;$('notice-lms').hidden=!actor?.apps.includes('lms');
}});

let passwordMode='reset',passwordBusy=false;
function openPassword(mode){passwordMode=mode;const change=mode==='change';$('password-form').reset();$('password-result').textContent='';$('password-submit').hidden=false;$('password-title').textContent=change?'비밀번호 변경':'비밀번호 찾기';$('password-description').textContent=change?'현재 비밀번호를 확인한 뒤 새 비밀번호로 변경합니다.':'계정 관리에 등록된 복구 이메일과 생년월일을 입력해 주세요. 일치하는 계정의 복구 이메일로만 재설정 링크를 보냅니다.';$('reset-field').hidden=change;$('reset-birth-field').hidden=change;$('reset-birth').required=!change;$('change-fields').hidden=!change;$('reset-email').required=!change;['current-password','new-password','confirm-password'].forEach(id=>$(id).required=change);$('password-submit').textContent=change?'비밀번호 변경':'재설정 메일 요청';$('password-dialog').showModal();}
$('forgot-password').onclick=()=>openPassword('reset');$('change-password').onclick=()=>openPassword('change');
$('password-close').onclick=()=>{if(!passwordBusy)$('password-dialog').close();};
$('password-dialog').addEventListener('cancel',e=>{if(passwordBusy)e.preventDefault();});
$('password-dialog').addEventListener('close',()=>{$('password-form').reset();});
$('password-form').onsubmit=async e=>{e.preventDefault();if(passwordBusy)return;passwordBusy=true;$('password-submit').disabled=true;$('password-result').textContent='처리 중입니다…';try{if(!hubAuth)throw Error('인증 연결을 확인하고 다시 시도해 주세요.');if(passwordMode==='reset'){await hubAuth.resetPassword($('reset-email').value,$('reset-birth').value);$('password-result').textContent='입력한 정보가 일치하면 복구 이메일로 재설정 안내가 발송됩니다. 받은편지함과 스팸함을 확인해 주세요.';}else{if($('new-password').value!==$('confirm-password').value)throw Error('새 비밀번호가 서로 다릅니다.');await hubAuth.changePassword($('current-password').value,$('new-password').value);$('password-result').textContent='비밀번호가 변경되었습니다. 다음 로그인부터 새 비밀번호를 사용해 주세요.';}$('password-form').reset();$('password-submit').hidden=true;}catch(error){$('password-result').textContent=error.message;}finally{passwordBusy=false;$('password-submit').disabled=false;}};

const warmedOrigins=new Set();
function warmApp(id){const entry=actor?.appEntries[id];if(!entry)return;const origin=new URL(entry.url).origin;if(origin===location.origin||warmedOrigins.has(origin))return;warmedOrigins.add(origin);const link=document.createElement('link');link.rel='preconnect';link.href=origin;document.head.append(link);}

const workerPositions=['대표','원장','부원장','센터장','실장','과장','대리','주임','사원'];
let workerBusy=false,workerRequired=false,teacherMode=false;
function renderWorkers(workers){
 const roster=$('worker-roster');roster.replaceChildren();
 const groups=new Map();for(const person of (teacherMode?workers:visibleWorkers(workers))){const key=person.position||'직급 미지정';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(person);}
 const rank=p=>workerPositions.includes(p)?workerPositions.indexOf(p):99;
 for(const [position,people] of [...groups].sort(([a],[b])=>rank(a)-rank(b)||a.localeCompare(b,'ko'))){
  const section=document.createElement('section');section.className='worker-group';if(position==='공용 계정')section.classList.add('worker-shared');
  const title=document.createElement('h3');title.textContent=position;const count=document.createElement('span');count.textContent=people.length+'명';title.append(count);section.append(title);
  const grid=document.createElement('div');grid.className='worker-grid';
  for(const person of people.sort((a,b)=>a.name.localeCompare(b.name,'ko'))){
   const button=document.createElement('button');button.type='button';button.className='worker-card';if(person.uid===actor?.uid){button.classList.add('is-current');button.setAttribute('aria-current','true');}button.setAttribute('aria-label',person.name+' · '+position+(position==='공용 계정'?'으로 시작':' 계정으로 시작'));
   const badge=document.createElement('span');badge.className='worker-badge';badge.dataset.rank=String(Math.min(rank(position),8)%3);badge.setAttribute('aria-hidden','true');
   badge.innerHTML='<svg viewBox="0 0 40 40" fill="none"><path d="M9 13l6 5 5-9 5 9 6-5-3 16H12L9 13Z" fill="currentColor" opacity=".2"/><path d="M9 13l6 5 5-9 5 9 6-5-3 16H12L9 13ZM14 33h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
   if(position==='공용 계정')badge.innerHTML=icon('users');
   if(person.iconUrl&&position!=='공용 계정'){const img=document.createElement('img');img.src=person.iconUrl;img.alt='';img.referrerPolicy='no-referrer';img.onload=()=>badge.replaceChildren(img);}
   const name=document.createElement('strong');name.textContent=person.name;
   const hint=document.createElement('span');hint.className='worker-card-hint';hint.textContent=person.uid===actor?.uid?'현재 이용 중':position==='공용 계정'?'공용으로 시작':'선택하여 시작';
   button.append(badge,name,hint);button.onclick=()=>selectWorker(person,button);grid.append(button);
  }section.append(grid);roster.append(section);
 }
}
async function showWorkers(required=false,refresh=false,teachers=false){
 if(!required)clearInquiryDestination();
 if(workerBusy)return;workerBusy=true;workerRequired=required;teacherMode=teachers;
 $('worker-title').textContent=teachers?'강사 계정을 선택하세요':'근무자 계정을 선택하세요';
 $('worker-description').textContent=teachers?'선택한 강사의 실제 이름과 권한으로 연결됩니다. 테스트 중 업무 기록을 변경할 때 주의해 주세요.':'근무자 카드를 누르면 해당 이름과 권한으로 바로 시작합니다.';
 $('worker-cancel').disabled=true;$('worker-refresh').disabled=true;$('worker-cancel').textContent=required?'로그아웃':'취소';
 $('worker-result').textContent='근무자 목록을 불러오고 있습니다…';$('worker-roster').setAttribute('aria-busy','true');
 $('worker-roster').innerHTML='<div class="worker-skeleton" aria-hidden="true">'+Array(6).fill('<span></span>').join('')+'</div>';
 if(!$('worker-dialog').open)$('worker-dialog').showModal();
 try{const {workers}=await (teacherMode?hubAuth.teachers(refresh):hubAuth.workers(refresh));renderWorkers(workers);$('worker-result').textContent=(teacherMode?workers:visibleWorkers(workers)).length?'':'선택할 수 있는 활성 계정이 없습니다.';}
 catch(error){$('worker-roster').replaceChildren();$('worker-result').textContent=error.message;}
 finally{workerBusy=false;$('worker-cancel').disabled=false;$('worker-refresh').disabled=false;$('worker-roster').setAttribute('aria-busy','false');($('worker-roster').querySelector('button')||$('worker-refresh')).focus();}
}
$('choose-worker').onclick=()=>showWorkers(!actor);
$('choose-teacher').onclick=()=>showWorkers(false,false,true);
$('worker-refresh').onclick=()=>showWorkers(workerRequired,true,teacherMode);
$('worker-cancel').onclick=async()=>{if(workerBusy)return;$('worker-dialog').close();if(workerRequired)await logoutHub();};
$('worker-dialog').addEventListener('cancel',e=>{e.preventDefault();if(!workerBusy)$('worker-cancel').click();});
async function selectWorker(person,button){
 if(workerBusy)return;workerBusy=true;button.classList.add('is-connecting');button.querySelector('.worker-card-hint').textContent='연결하고 있습니다…';
 $('worker-dialog').querySelectorAll('button').forEach(b=>b.disabled=true);$('worker-result').textContent=person.name+' 계정으로 연결하고 있습니다…';
 try{
  noticeFeed.stop();activityFeed.stop();closeActivity(false);closeNotice(false);
  pruneClosedTabs();
  const results=await Promise.all([...connections.values(),...Array.from(popupConnections,x=>x.connection)].map(c=>c.logout().catch(()=>false)));
  connections.clear();if(results.every(Boolean))popupConnections.clear();else pruneClosedTabs();for(const frame of frames.values())frame.remove();frames.clear();connectionStates.clear();actor=null;drawNavigation();
  if(results.some(x=>!x))throw Error('일부 앱의 로그아웃을 확인하지 못했습니다. 별도로 열린 앱 탭을 닫은 뒤 다시 선택해 주세요.');
  actor=await hubAuth.switchWorker(person.uid,teacherMode);$('choose-teacher').hidden=!actor.canSwitchTeacher;$('user-name').textContent=actor.name;$('change-password').hidden=true;
   workerRequired=false;$('worker-dialog').close();noticeFeed.start();activityFeed.start();drawNavigation();resumeInquiryDestination();
 }catch(error){workerRequired=true;$('worker-cancel').textContent='로그아웃';$('worker-result').textContent=error.message;setGate('근무자 계정 선택이 필요합니다','계정 연결을 완료한 뒤 앱을 이용할 수 있습니다.');}
 finally{workerBusy=false;$('worker-dialog').querySelectorAll('button').forEach(b=>b.disabled=false);button.classList.remove('is-connecting');button.querySelector('.worker-card-hint').textContent=person.position==='공용 계정'?'공용으로 시작':'선택하여 시작';if($('worker-dialog').open)button.focus();}
}

function showIntro(){
 if(!actor)return;
 selected='';clearInquiryDestination();
 hideTip();closeHelp(false);closeNotice(false);closeActivity(false);
 presentFrames(frames,'',null,$('frame-host'));
 $('auth-gate').hidden=true;$('external-panel').hidden=true;$('hub-intro').hidden=false;
 $('reload').hidden=true;$('external').hidden=true;$('current-app').textContent='시작 화면';$('current-app').removeAttribute('title');document.title='에스에듀 허브';
 $('app-description').textContent='필요한 업무 앱을 선택해 시작하세요.';$('connection-state').textContent='';
 $('navigation').querySelector('[aria-current]')?.removeAttribute('aria-current');
 $('intro-greeting').textContent=actor.name+(actor.name.endsWith('님')?'':'님')+', 반갑습니다.';
 const available=availableApps(apps,actor);$('intro-app-count').textContent=available.length+'개의 연결';$('intro-apps').replaceChildren();
 $('intro-menu-title').textContent=actor.role==='teacher'?'선생님의 수업 작업공간':'실무자의 업무 작업공간';
 for(const group of introGroups(apps,actor)){const section=document.createElement('section');section.className='intro-app-group';const heading=document.createElement('h4');heading.textContent=group.label;section.append(heading);
 for(const app of group.apps){const button=document.createElement('button');button.type='button';button.className='intro-app';button.innerHTML=icon(app.icon)+`<span>${app.name}</span><span class="intro-arrow" aria-hidden="true">↗</span>`;
 const explain=()=>{$('intro-detail-title').textContent=app.name;$('intro-detail-text').textContent=app.description;warmApp(app.id);};button.onpointerenter=explain;button.onfocus=explain;button.onclick=()=>selectApp(app.id);section.append(button);}$('intro-apps').append(section);}
 $('intro-detail-title').textContent=available.length?'원하는 앱을 선택하세요':'사용할 수 있는 앱이 없습니다';$('intro-detail-text').textContent=available.length?'왼쪽 메뉴 또는 이곳에서 앱을 선택하세요. 연결된 앱으로 돌아가면 열어 둔 화면을 이어서 이용합니다.':'관리자에게 앱 사용 권한을 확인해 주세요.';
 replayIntro();$('current-app').focus();
}
function replayIntro(){const el=$('hub-intro');el.classList.remove('intro-arriving');void el.offsetWidth;el.classList.add('intro-arriving');}
$('intro-replay').onclick=replayIntro;
$('home-button').onclick=()=>{if(actor)showIntro();else $('login-id').focus();};

// Each source is a read-only, identity-scoped endpoint; no app data is scraped from iframes.
const permissionApi=window.SEDU_HUB_CONFIG?.permissionApi||'https://asia-northeast3-fir-lms-prod.cloudfunctions.net/hubPermissionApi';
const activitySources=window.SEDU_HUB_CONFIG?.activitySources||[
 {appId:'desk',label:'데스크 포털',url:'https://desk-portal-api-furtzykzmq-du.a.run.app/v1/desk/getHubNotifications'},
 {appId:'lms',label:'S-LMS 권한 요청',staffOnly:true,url:permissionApi,callable:true},
 {appId:'lms',label:'S-LMS',url:'https://asia-northeast3-fir-lms-prod.cloudfunctions.net/hubActivityApi',callable:true},
 {appId:'teacher-portal',label:'강사 포털',url:'https://asia-northeast3-fir-lms-prod.cloudfunctions.net/teacherPortalNotifications',staffSessionUrl:'https://asia-northeast3-fir-lms-prod.cloudfunctions.net/teacherPortalBootstrap'}
];
let permissionBusy=false;
let activityView={items:[],sources:[],loading:false},activityFilter='all';
const activityFeed=createActivityFeed({getActor:()=>actor,getToken:force=>hubAuth.getIdToken(force),sources:activitySources,inbox:createInboxClient((window.SEDU_HUB_CONFIG?.brokerUrl||'')+'/inbox'),onChange:state=>{activityView=state;renderActivity();}});
const activityDateFormat = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
function closeActivity(focus=true){
 const panel = $('activity-panel');
 if(panel.hidden)return;
 panel.hidden=true;
 $('activity-trigger').setAttribute('aria-expanded','false');
 $('activity-list').replaceChildren();
 $('activity-sources').replaceChildren();
 $('activity-message').textContent='';
 if(focus)$('activity-trigger').focus();
}
function renderActivity(){
 const {items,sources,loading}=activityView,unread=items.filter(i=>!i.read).length;
 $('activity-badge').textContent=unread>99?'99+':String(unread);$('activity-badge').hidden=!unread;
 $('activity-trigger').setAttribute('aria-label','내 업무 알림'+(unread?', 읽지 않은 알림 '+unread+'건':''));
 if($('activity-panel').hidden)return;
 $('activity-owner').textContent=actor?actor.name+' 계정의 요청과 활동':'';
 const incomplete=sources.some(s=>s.state==='error'||s.state==='partial');
 $('activity-list').replaceChildren();
 const historical=['archive','timeline'].includes(activityFilter);
 const visible=activityFilter==='timeline'?(activityView.history||[]):activityFilter==='archive'?(activityView.archived||[]):items.filter(i=>activityFilter==='hours'?i.kind==='hours-issue':i.kind!=='hours-issue'&&(activityFilter==='all'||(activityFilter==='request'?i.request:!i.request)));
 $('activity-status').textContent=loading?'앱별 알림을 확인하고 있습니다…':incomplete?'일부 알림을 확인하지 못했습니다. 앱별 연결 상태를 확인해 주세요.':visible.length?'알림 '+visible.length+'건':'표시할 알림이 없습니다.';
 $('activity-more').hidden=activityFilter!=='timeline'||!activityView.nextCursor;
 for(const item of visible){
  const button=document.createElement('button');button.type='button';button.className='activity-item'+(item.read?' is-read':'');
  const meta=document.createElement('span');meta.className='activity-item-meta';meta.textContent=activityKinds[item.kind].label+' · '+activityDateFormat.format(new Date(item.createdAt));
  const title=document.createElement('strong');title.textContent=item.title;
  const summary=document.createElement('span');summary.className='activity-item-summary';summary.textContent=item.summary;
  const action=document.createElement('span');action.className='activity-item-action';action.textContent=(apps.find(a=>a.id===item.appId)?.name||'앱')+'에서 확인 →';
  button.append(meta,title,summary,action);button.onclick=()=>{activityFeed.markRead(item.id);closeActivity(false);selectApp(item.appId);$('current-app').focus();};
  const row=document.createElement('div');row.className='activity-row';
  if(historical){
   button.replaceChildren(summary,action);
   const details=document.createElement('details');details.className='activity-history-entry';
   const heading=document.createElement('summary'),label=document.createElement('strong'),caption=document.createElement('span');label.textContent=item.title;caption.textContent=meta.textContent+' · '+({archived:'보관됨',deleted:'삭제됨',active:'수신됨'}[item.state]||'수신됨');
   const arrow=document.createElement('span');arrow.className='history-chevron';arrow.setAttribute('aria-hidden','true');arrow.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m6 9 6 6 6-6"/></svg>';
   heading.append(label,caption,arrow);details.append(heading,button);row.append(details);
  }else row.append(button);
  const tools=document.createElement('div');tools.className='activity-item-tools';
  for(const [state,label,path] of item.state==='deleted'?[['active','목록으로 복원','M4 10h11a5 5 0 0 1 0 10M4 10l5-5M4 10l5 5']]:item.state==='archived'?[['active','목록으로 복원','M4 10h11a5 5 0 0 1 0 10M4 10l5-5M4 10l5 5'],['deleted','목록에서 삭제','M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7']]:[['archived','보관','M4 4h16v4H4zM6 8v12h12V8M10 12h4'],['deleted','목록에서 삭제','M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7']]){
   const tool=document.createElement('button');tool.type='button';tool.className='icon-button';tool.title=label;tool.setAttribute('aria-label',item.title+' '+label);tool.disabled=!item.key;tool.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="'+path+'"/></svg>';
   tool.onclick=async()=>{const selected=actor;tools.querySelectorAll('button').forEach(b=>b.disabled=true);$('activity-message').textContent='';try{await activityFeed.setState(item,state);if(actor===selected){$('activity-message').textContent=label+'했습니다.';document.querySelector('[data-activity-filter="'+activityFilter+'"]').focus();}}catch(error){if(actor===selected){$('activity-message').textContent=error.message;tools.querySelectorAll('button').forEach(b=>b.disabled=false);}}};tools.append(tool);
  }row.append(tools);
  if(!historical&&item.kind==='permission-request'&&item.actionId&&actor?.role==='staff'){
   const controls=document.createElement('div');controls.className='activity-decisions';
   const result=document.createElement('p');result.className='activity-decision-result';result.setAttribute('role','status');
   for(const [status,label] of [['APPROVED','승인'],['REJECTED','거절']]){const choice=document.createElement('button');choice.type='button';choice.className='button';choice.textContent=label;choice.disabled=permissionBusy;choice.setAttribute('aria-label',item.title+' '+label);choice.onclick=async()=>{
    if(permissionBusy)return;const selected=actor;permissionBusy=true;controls.querySelectorAll('button').forEach(b=>b.disabled=true);result.textContent=label+' 처리 중입니다…';
    try{await decidePermission({getToken:()=>hubAuth.getIdToken(),id:item.actionId,status,url:permissionApi});if(actor!==selected)return;result.textContent=label+'했습니다.';await activityFeed.refresh();}
    catch(error){if(actor===selected)result.textContent=error.message;}
    finally{permissionBusy=false;if(actor===selected)$('activity-list').querySelectorAll('.activity-decisions button').forEach(b=>b.disabled=false);}
   };controls.append(choice);}row.append(controls,result);
  }
  $('activity-list').append(row);
 }
 if(!visible.length&&!loading){const empty=document.createElement('p');empty.className='activity-empty';empty.textContent=incomplete?'표시할 알림이 아직 없습니다. 연결이 완료되면 이곳에 모입니다.':activityFilter==='all'?'다음 업무 소식이 도착하면 알려드릴게요.':'이 분류에 표시할 알림이 없습니다.';$('activity-list').append(empty);}
 $('activity-sources').replaceChildren();for(const source of sources){const li=document.createElement('li');li.textContent=source.label+' · '+({ready:'연결됨',loading:'확인 중',error:'연결 확인 필요',partial:'일부 이력 연동 대기'}[source.state])+(source.pending?.length?' ('+source.pending.join(', ')+')':'');$('activity-sources').append(li);}
 $('activity-refresh').disabled=loading;$('activity-read').disabled=!unread;
}
$('activity-trigger').onclick=()=>{if(!$('activity-panel').hidden){closeActivity();return;}
 closeHelp(false);closeNotice(false);
 $('activity-panel').hidden=false;
 $('activity-trigger').setAttribute('aria-expanded','true');
 renderActivity();
 $('activity-close').focus();};
$('activity-more').onclick=async()=>{$('activity-more').disabled=true;try{await activityFeed.loadMore();}catch(error){$('activity-message').textContent=error.message;}finally{$('activity-more').disabled=false;}};
$('activity-close').onclick=()=>closeActivity();$('activity-refresh').onclick=()=>activityFeed.refresh();$('activity-read').onclick=()=>activityFeed.markAllRead();
for(const button of document.querySelectorAll('[data-activity-filter]'))button.onclick=()=>{activityFilter=button.dataset.activityFilter;$('activity-message').textContent='';document.querySelectorAll('[data-activity-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));renderActivity();};
document.addEventListener('pointerdown',e=>{if(!$('activity-panel').contains(e.target)&&!$('activity-trigger').contains(e.target))closeActivity(false);});

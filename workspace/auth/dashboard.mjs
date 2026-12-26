import {createSchoolFeed,seoulDay,shiftMonth} from './school-events.mjs?v=20261226-board1';

const $=id=>document.getElementById(id);
const el=(name,text,cls)=>{
 const node=document.createElement(name);
 if(text!=null)node.textContent=text;
 if(cls)node.className=cls;
 return node;
};
const dayNames='일월화수목금토';
const dayNumber=s=>Number(s.slice(-2));
const shortDate=s=>Number(s.slice(5,7))+'/'+dayNumber(s);
const weekday=s=>dayNames[new Date(s).getUTCDay()];
const dayKey=(month,n)=>month+'-'+String(n).padStart(2,'0');

// Keep same-day entries in school/grade order. The past follows upcoming events.
export function agendaOrder(events,today){
 const past=events.filter(r=>r.until<today);
 return events.filter(r=>r.until>=today).concat(past.sort((a,b)=>b.until.localeCompare(a.until)));
}

export function noticeParts(content){
 const text=String(content||'').replace(/\r\n?/g,'\n').trim();
 // Respect an explicit heading. Otherwise use a complete opening line or sentence.
 const head=text.match(/^(?:#{1,4}\s+)?([^\n]{1,68})(?:\n+|$)/u)
  ||text.match(/^(.{4,68}?[.!?。])(?:\s+|$)/u);
 if(head)return {title:head[1].trim(),body:text.slice(head[0].length).trim()};
 const label=text.match(/^(\[[^\]\n]{1,32}\])\s*/);
 if(label)return {title:label[1],body:text.slice(label[0].length)};
 return {title:Array.from(text.split('\n')[0]).slice(0,40).join('')+'…',body:text};
}

export function noticeText(parent,content,includeTitle=true){
 const {title,body}=noticeParts(content);
 const nodes=[];
 if(includeTitle)nodes.push(el('strong',title,'bulletin-heading'));
 let list;
 for(const line of body.split('\n')){
  const bullet=line.match(/^\s*[-*•·]\s+(.+)/);
  if(bullet){
   if(!list){list=el('ul');nodes.push(list);}
   list.append(el('li',bullet[1]));
  }else{
   list=null;
   if(line.trim())nodes.push(el('p',line.trim()));
  }
 }
 parent.replaceChildren(...nodes);
}

const published=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'});
export function createDashboard({getActor,getToken,openInbox,refreshNotices}){
 let today,month,focusDay='',school='',events=[],noticeKey='',periodKey='',calendarReady=false;
 const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric'});
 function updateDate(){
  const now=new Date(),day=seoulDay(now);
  if(today===day)return;
  today=day;
  $('board-date').textContent=date.format(now);
  $('board-date').dateTime=day;
  $('board-day').textContent=weekday(day)+'요일';
  month=day.slice(0,7);focusDay='';school='';
 }
 function renderCalendar(rows){
  const grid=$('month-grid');
  const cells=[];
  for(const day of dayNames)cells.push(el('span',day));
  const first=new Date(month+'-01').getUTCDay();
  const days=new Date(new Date(shiftMonth(month,1)+'-01').getTime()-86400000).getUTCDate();
  for(let i=0;i<first;i++)cells.push(el('span'));
  for(let n=1;n<=days;n++){
   const day=dayKey(month,n),count=rows.filter(r=>r.date<=day&&r.until>=day).length;
   const b=el('button',n);
   b.type='button';b.dataset.date=day;
   b.disabled=!calendarReady;
   if(count)b.classList.add('has-event');
   if(today===day)b.setAttribute('aria-current','date');
   b.setAttribute('aria-label',Number(month.slice(-2))+'월 '+n+'일 '+weekday(day)+'요일, 일정 '+count+'건');
   b.setAttribute('aria-pressed',String(focusDay===day));
   b.onclick=()=>{focusDay=focusDay===day?'':day;renderAgenda();grid.querySelector('[data-date="'+day+'"]').focus({preventScroll:true});};
   cells.push(b);
  }
  grid.replaceChildren(...cells);
 }
 function renderAgenda(){
  const scoped=events.filter(row=>!school||row.school===school);
  renderCalendar(scoped);
  const single=!!focusDay;
  const rows=single?scoped.filter(r=>r.date<=focusDay&&r.until>=focusDay):agendaOrder(scoped,today);
  $('show-month').hidden=!single;
  $('agenda-caption').textContent=(single?shortDate(focusDay)+' 일정':'이달의 일정')+' '+rows.length+'건';
  const list=$('agenda-list');
  function toEntry(r){
   const entry=el('li');
   const when=el('time',shortDate(r.date)+(r.until===r.date?' ('+weekday(r.date)+')':' – '+shortDate(r.until)));
   when.dateTime=r.date;
   const who=r.school+(!r.grade||r.grade==='공통'?'':/^\d$/.test(r.grade)?' '+r.grade+'학년':' '+r.grade);
   const info=el('div');
   info.append(el('strong',who),el('span',r.title));
   entry.append(when,info);
   if(r.date<=today&&r.until>=today)entry.className='ongoing';
   return entry;
  }
  if(!calendarReady){$('agenda-caption').textContent='';list.replaceChildren();return;}
  list.replaceChildren();list.scrollTop=0;
  if(!rows.length){
   list.append(el('li',single?'이날은 등록된 일정이 없습니다.':'이번 달에 등록된 일정이 없습니다.','board-empty'));
   return;
  }
  // A busy exam month can contain hundreds of items. Only build visible batches.
  let shown=0;
  const tail=el('li',null,'agenda-tail'),more=el('button');
  tail.append(more);
  function appendBatch(){
   const next=rows.slice(shown,shown+20).map(toEntry);
   tail.remove();
   list.append(...next);
   shown+=next.length;
   if(shown<rows.length){
    more.textContent='일정 더 보기 ('+shown+' / '+rows.length+')';
    list.append(tail);
   }
   if(shown>next.length){
    next[0].tabIndex=-1;
    next[0].focus({preventScroll:true});
    list.scrollTop=next[0].offsetTop;
   }
  }
  more.onclick=appendBatch;
  appendBatch();
 }
 function paint({reset,month:period,rows,loading,error}){
  if(reset){
   events=[];school='';focusDay='';periodKey='';today=null;calendarReady=false;
   $('agenda-list').replaceChildren();$('month-grid').replaceChildren();$('school-filter').replaceChildren();
   $('agenda-caption').textContent='';$('schedule-note').textContent='';
   return;
  }
  if(periodKey!==period){periodKey=period;focusDay='';school='';calendarReady=false;}
  $('calendar-month').textContent=period.slice(0,4)+'년 '+Number(period.slice(-2))+'월';
  $('schedule-note').textContent=error?(rows?'최근 일정을 갱신하지 못했습니다.':'일정을 불러오지 못했습니다. 다시 시도해 주세요.'):loading?'일정을 불러오는 중입니다.':'';
  $('schedule-refresh').disabled=!!loading;
  if(rows&&calendarReady&&periodKey===period&&(rows===events||JSON.stringify(rows)===JSON.stringify(events)))return;
  calendarReady=!!rows;
  events=rows||[];
  const select=$('school-filter');
  const names=[...new Set(events.map(r=>r.school))].sort((a,b)=>a.localeCompare(b,'ko'));
  if(!names.includes(school))school='';
  select.replaceChildren(new Option('전체 학교',''),...names.map(n=>new Option(n,n)));
  select.value=school;select.disabled=!names.length;
  renderAgenda();
 }
 const feed=createSchoolFeed({getToken,render:paint});
 function load(force=false){
  const actor=getActor();
  if(!actor||$('hub-intro').hidden||$('worker-dialog').open)return;
  if(today&&today!==seoulDay())feed.stop();
  updateDate();
  $('board-calendar').hidden=!actor.apps.includes('lms');
  if(actor.apps.includes('lms'))feed.show(actor,month,force);
 }
 $('month-prev').onclick=()=>{month=shiftMonth(month,-1);load();};
 $('month-next').onclick=()=>{month=shiftMonth(month,1);load();};
 $('month-today').onclick=()=>{
  month=today.slice(0,7);focusDay='';school='';$('school-filter').value='';
  if(periodKey===month)renderAgenda();
  load();
 };
 $('show-month').onclick=()=>{focusDay='';renderAgenda();$('school-filter').focus();};
 $('school-filter').onchange=e=>{school=e.target.value;focusDay='';renderAgenda();};
 $('schedule-refresh').onclick=()=>load(true);
 $('board-inbox').onclick=openInbox;
 $('bulletin-refresh').onclick=refreshNotices;
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
 setInterval(()=>{if(!document.hidden)load();},60000);

 function notices(state){
  const rows=state.items||[];
  const key=JSON.stringify(rows);
  $('bulletin-refresh').disabled=!!state.loading;
  $('bulletin-status').textContent=rows.length?(state.error?'최근 공지를 갱신하지 못했습니다.':''):state.content;
  if(key===noticeKey)return;
  noticeKey=key;
  const list=$('bulletins');
  const expanded=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.notice));
  const initial=!list.childElementCount;
  const focused=list.contains(document.activeElement)?document.activeElement.closest('details')?.dataset.notice:null;
  list.replaceChildren(...rows.map((item,i)=>{
   const {title,body}=noticeParts(item.content);
   const article=el(body?'details':'article');
   article.className='bulletin';article.dataset.notice=item.id;
   const header=el(body?'summary':'div');
   const stamp=item.updatedAt?new Date(item.updatedAt):null;
   const meta=[item.updatedByName,stamp&&Number.isFinite(+stamp)?published.format(stamp):''].filter(Boolean);
   header.append(el('strong',title),el('small',meta.join(' · ')));
   article.append(header);
   if(body){
    const detail=el('div',null,'bulletin-body');
    noticeText(detail,item.content,false);article.append(detail);
    article.open=initial?i===0:expanded.has(item.id);
   }
   return article;
  }));
  if(focused)[...list.children].find(n=>n.dataset.notice===focused)?.querySelector('summary')?.focus({preventScroll:true});
 }
 return {show:load,notices,stop(){feed.stop();noticeKey='';$('bulletins').replaceChildren();}};
}

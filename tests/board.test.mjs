import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEvents, createSchoolFeed, shiftMonth, seoulDay, loadMonth} from '../workspace/auth/school-events.mjs';
import {noticeParts,agendaOrder} from '../workspace/auth/dashboard.mjs';
import {readNotices} from '../workspace/auth/notices.mjs';

const doc=data=>({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,{stringValue:v}]))});
const vacation=doc({school:'가교',date:'2026-12-30',endDate:'2027-02-01',title:'겨울방학'});
const exam=doc({target:'나교 2학년',date:'2027-01-02',eventType:'내신',examType:'기말고사',selectedSubject:'국어'});
test('calendar uses Seoul days, valid dates, school grades, ongoing vacations and deduplicated exam rows',()=>{
 assert.equal(seoulDay(new Date('2026-12-31T15:00Z')),'2027-01-01');
 assert.equal(shiftMonth('2027-01',-1),'2026-12');
 const ignored=[doc({school:'가교',date:'2027-01-01',recordType:'examNotHeld',title:'미진행'}),
  doc({school:'가교',date:'2027-01-33',title:'bad date'}),doc({date:'2027-01-01',title:'no school'})];
 assert.deepEqual(normalizeEvents([exam,vacation,...ignored,vacation],'2027-01'),[
  {school:'가교',grade:'',date:'2026-12-30',until:'2027-02-01',title:'겨울방학'},
  {school:'나교',grade:'2',date:'2027-01-02',until:'2027-01-02',title:'기말고사 국어'}
 ]);
 assert.deepEqual(normalizeEvents([vacation,exam],'2027-03'),[]);
});
test('only projected school fields are requested and errors never look like empty calendars',async()=>{
 const batches=[];
 const fetcher=async(url,{body,headers})=>{
  const {structuredQuery:q}=JSON.parse(body);
  assert.match(url,/documents:runQuery$/);
  assert.deepEqual(q.from,[{collectionId:'events'}]);
  assert.ok(!q.select.fields.some(({fieldPath:k})=>/note|student|createdBy|submitter/i.test(k)));
  assert.equal(headers.Authorization,'Bearer fake');
  batches.push(q.where.compositeFilter.filters[0].fieldFilter.field.fieldPath);
  return {ok:true,json:async()=>[{document:vacation}]};
 };
 assert.equal((await loadMonth('2027-01','fake',null,fetcher)).length,1);
 assert.deepEqual(batches,['date','endDate']);
 await assert.rejects(loadMonth('2027-01','fake',null,async()=>({ok:false})));
});
test('late previous account and month responses cannot overwrite the dashboard',async()=>{
 const calls=[],updates=[];
 const feed=createSchoolFeed({getToken:async()=>'fixture',render:s=>updates.push(s),
  load:(_,token,signal)=>new Promise(resolve=>calls.push({resolve,signal}))});
 const staff={apps:['lms']},teacher={apps:['lms']};
 const a=feed.show(staff,'2026-12');await Promise.resolve();
 const b=feed.show(teacher,'2026-12');await Promise.resolve();
 const c=feed.show(teacher,'2027-01');await Promise.resolve();
 assert.ok(calls[0].signal.aborted&&calls[1].signal.aborted);
 calls[2].resolve(['current']);calls[1].resolve(['previous month']);calls[0].resolve(['previous account']);
 await Promise.all([a,b,c]);
 assert.deepEqual(updates.filter(s=>s.rows).map(s=>s.rows),[['current']]);
 await feed.show(teacher,'2027-01');
 assert.equal(calls.length,3);
 const pending=feed.show(teacher,'2027-01',true);await Promise.resolve();
 feed.stop();calls[3].resolve(['late']);await pending;
 await feed.show({apps:[]},'2027-01');
 assert.equal(calls.length,4);assert.deepEqual(updates.at(-1),{reset:true});
});
test('only active S-LMS notices, explicit titles, plain paragraphs and full long text survive formatting',()=>{
 const fields={items:{arrayValue:{values:[{mapValue:doc({title:'새 수업 일정',content:'첫 줄\n- 준비물'})},
  {mapValue:{fields:{...doc({content:'비공개'}).fields,active:{booleanValue:false}}}}]}}};
 const rows=readNotices(fields);
 assert.equal(rows.length,1);
 assert.deepEqual(noticeParts(rows[0].content),{title:'새 수업 일정',body:'첫 줄\n- 준비물'});
 assert.deepEqual(noticeParts('한 줄 공지입니다.'),{title:'한 줄 공지입니다.',body:''});
 const long='긴 공지 내용 '.repeat(30).trim();
 assert.equal(noticeParts(long).body,long);
});

test('agenda prioritizes ongoing and upcoming entries, then the latest past school day',()=>{
 const days=['01','05','05','12','16','21'];
 const rows=days.map((day,id)=>({id,date:'2026-12-'+day,until:'2026-12-'+(id===3?'22':day)}));
 assert.deepEqual(agendaOrder(rows,'2026-12-14').map(r=>r.id),[3,4,5,1,2,0]);
 assert.deepEqual(agendaOrder(rows,'2026-12-26').map(r=>r.id),[3,5,4,1,2,0]);
 assert.deepEqual(rows.map(r=>r.id),[0,1,2,3,4,5]);
});

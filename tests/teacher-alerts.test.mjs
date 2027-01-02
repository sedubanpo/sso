import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createActivityFeed} from '../workspace/auth/activity.mjs';

const handlerSource=readFileSync(new URL('../_hub-activity/teacher/index.js',import.meta.url),'utf8');
async function server(role,until,allowed=true){
 const data={users:{role,name:'test'},userProfiles:{},userAppAccess:{apps:{teacherPortal:allowed}}};
 const admin={
  initializeApp(){},auth:()=>({verifyIdToken:async()=>({uid:'test',portalStaffReadUntil:until})}),
  firestore:()=>({collection:name=>({doc:()=>({get:async()=>({exists:true,data:()=>data[name]})})})})
 };
 const modules={'firebase-admin':admin,'firebase-functions/v2/https':{onRequest:(_,fn)=>fn},
  './hub-notifications':{load:async()=>({kind:'consent'}),loadIssues:async()=>({kind:'issue'})}};
 const exports={};
 runInNewContext(handlerSource,{exports,require:key=>modules[key]});
 const result={status:200};
 const res={set(){},status(n){result.status=n;return this;},json(v){Object.assign(result,v);}};
 await exports.teacherPortalNotifications({method:'POST',headers:{authorization:'Bearer unit-test'},body:{}},res);
 return result;
}
test('only authorized STAFF are prompted for a missing or expiring read session',async()=>{
 for(const expiry of [undefined,0,Math.floor(Date.now()/1000)+15]){
  assert.deepEqual(await server('STAFF',expiry),{status:409,code:'STAFF_READ_SESSION_REQUIRED'});
 }
 assert.equal((await server('STAFF',0,false)).status,403);
 assert.equal((await server('STAFF',Date.now()/1000+900)).kind,'issue');
 assert.equal((await server('ADMIN')).kind,'issue');
 assert.equal((await server('INSTRUCTOR')).kind,'consent');
});

const source={appId:'teacher-portal',url:'/alerts',staffSessionUrl:'/portal',label:'강사 포털'};
function fixture(options={}){
 const owner={uid:'a',apps:['teacher-portal'],role:options.role||'staff'};
 let actor=owner,state,reads=0;
 const calls=[];
 const feed=createActivityFeed({
  getActor:()=>actor,getToken:async force=>{
   if(force&&options.switchDuringRefresh)actor={...owner,uid:'b'};
   return force?'new':'old';
  },
  onChange:s=>state=s,sources:[source],
  fetcher:async(url,req)=>{
   calls.push([url,req.headers.Authorization,JSON.parse(req.body)]);
   if(url==='/portal')return Response.json({success:true,readOnly:!options.denied});
   reads++;
   if(reads===1||options.alwaysFail)return Response.json({code:'STAFF_READ_SESSION_REQUIRED'},{status:options.status||409});
   return Response.json({recipientUid:'a',items:[{id:'one',recipientUid:'a',kind:'hours-issue',title:'fixture',createdAt:'2026-01-01'}]});
  },
  timers:{setInterval(){},clearInterval(){}}
 });
 return {feed,calls,get state(){return state;}};
}
const complete=()=>new Promise(resolve=>setImmediate(resolve));
test('one staff-only session renewal, then a single request using the refreshed selected account',async()=>{
 const f=fixture();f.feed.start();await complete();
 assert.deepEqual(f.calls,[['/alerts','Bearer old',{}],['/portal','Bearer old',{mode:'staffReadSession'}],['/alerts','Bearer new',{}]]);
 assert.equal(f.state.items[0].kind,'hours-issue');
 assert.equal(f.state.sources[0].state,'ready');f.feed.stop();
});
test('no escalation or retry loop on denied, failed, teacher, or changed sessions',async()=>{
 for(const [options,expected] of [[{status:403},1],[{status:503},1],[{role:'teacher'},1],[{denied:true},2],[{switchDuringRefresh:true},2],[{alwaysFail:true},3]]){
  const f=fixture(options);f.feed.start();await complete();
  assert.equal(f.calls.length,expected);
  assert.equal(f.state.items.length,0);
  f.feed.stop();
 }
});

import {createHoursDestination,normalizeActivity} from '../workspace/auth/activity.mjs';
import {createInboxStore,sanitizeItem} from '../_hub-sso-server/inbox.mjs';
const target={role:'teacher',uid:'teacher-a',apps:['timetable']};
const notice={kind:'hours-request',date:'2027-01-02',id:'timetable:hours-request:2027-01-02',appId:'timetable',
 title:'시수 제출 요청',summary:'시수 입력',request:true,read:false,state:'active',createdAt:'2026-01-02T00:00:00.000Z'};
test('native hours requests are scoped to the teacher and cannot be minted by sync',async()=>{
 const key='a'.repeat(64);
 const docs=new Map([[target.uid,{...notice}]]);
 const store=createInboxStore({collection:name=>{
  assert.equal(name,'_hubInbox');
  return {doc:uid=>({collection:()=>{
   const query={where(){return query;},orderBy(){return query;},limit(){return query;},
    doc:k=>{assert.equal(k,key);return uid;},
    get:async()=>({docs:docs.has(uid)?[{id:key,data:()=>docs.get(uid)}]:[],size:docs.has(uid)?1:0})};
   return query;
  }})};
 },runTransaction:fn=>fn({get:async uid=>({exists:docs.has(uid),data:()=>docs.get(uid)}),update:(uid,values)=>Object.assign(docs.get(uid),values)})});
 const sync={action:'sync',items:[notice]};
 assert.equal((await store(target,sync)).active[0].date,notice.date);
 assert.deepEqual((await store({...target,uid:'other'},sync)).active,[]);
 assert.deepEqual((await store({...target,role:'staff'},sync)).active,[]);
 assert.deepEqual(normalizeActivity([{...notice,recipientUid:target.uid}],target,'timetable'),[]);
 assert.equal(sanitizeItem({...notice,date:'2027-02-31'},target),null);
 assert.equal(sanitizeItem(notice,{...target,apps:[]}),null);
 const req={action:'readHours',key,createdAt:notice.createdAt};
 await assert.rejects(store({...target,uid:'other'},req));
 await store(target,{...req,createdAt:''});assert.equal(docs.get(target.uid).read,false);
 const state={action:'state',key,state:'archived',createdAt:notice.createdAt};
 await assert.rejects(store(target,{...state,createdAt:'stale'}));
 await store(target,state);
 assert.equal(docs.get(target.uid).read,true);
 assert.equal(docs.get(target.uid).requestRead,false);
 await store(target,req);assert.equal(docs.get(target.uid).requestRead,true);
 await store(target,{...state,state:'deleted'});
 assert.equal(docs.get(target.uid).requestRead,true);
 docs.set(target.uid,{...notice,createdAt:'2026-01-03T00:00:00.000Z',requestRead:false});
 await store(target,req);assert.equal(docs.get(target.uid).requestRead,false);
});
test('an active request shows on refresh and persists its read receipt only for this account',async()=>{
 const key='1'.repeat(64),calls=[];
 let state,actor=target;
 const feed=createActivityFeed({getActor:()=>actor,getToken:async()=>'fixture',sources:[],onChange:v=>state=v,
  inbox:{call:async body=>{calls.push(body);return {states:[],active:[{...notice,key}],history:[]};}},
  timers:{setInterval(){},clearInterval(){}}});
 feed.start();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.items[0].id,notice.id);assert.equal(state.items[0].read,false);
 feed.markRead(notice.id);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.items[0].read,true);
 assert.deepEqual(calls[1],{action:'readHours',key,createdAt:notice.createdAt});
 feed.stop();actor={...target,role:'staff'};feed.start();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(state.items,[]);feed.stop();
});
test('hours link survives cold startup, works warm and cancels on identity changes',()=>{
 const nonce='n'.repeat(43),origin='https://sedubanpo.github.io',messages=[],selected=[];
 let ready=false,actor=target,receive,failures=0;
 const frame={contentWindow:{postMessage:(m,to)=>{assert.equal(to,origin);messages.push(m);}}};
 const dest=createHoursDestination({getActor:()=>actor,getFrame:()=>frame,isCurrent:()=>true,
  getConnection:()=>({ready,url:origin+'/timetable/?hub_nonce='+nonce}),onFailure:()=>failures++,
  windowObject:{addEventListener:(_,handler)=>receive=handler}});
 const open=(row=notice)=>dest.open(row,id=>selected.push(id));
 const ack=()=>receive({source:frame.contentWindow,origin,data:{...messages.at(-1),type:'opened'}});
 open();assert.equal(messages.length,0);ready=true;dest.deliver();dest.deliver();
 assert.equal(messages.length,1);assert.equal(messages[0].date,notice.date);
 assert.equal(messages[0].uid,actor.uid);assert.equal(messages[0].nonce,nonce);
 ack();open();assert.equal(messages.length,2);ack();
 ready=false;open();actor={...target,uid:'teacher-b'};ready=true;dest.deliver();
 open({...notice,date:'2027-01-04'});actor={...target,role:'staff'};open();
 assert.equal(failures,2);assert.equal(messages.length,2);
 assert.deepEqual(selected,['timetable','timetable','timetable']);dest.clear();
});

test('archive click acknowledges the displayed version, never the replacement with the same ID',async()=>{
 const key='a'.repeat(64),calls=[];
 const past={...notice,read:true,requestRead:false,state:'archived',key};
 const next={...notice,key,createdAt:'2026-01-03T00:00:00.000Z'};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const feed=createActivityFeed({getActor:()=>target,getToken:async()=>'fixture',sources:[],onChange(){},
  inbox:{call:async body=>{calls.push(body);return {states:[],active:[next],archived:[past],history:[]};}},
  timers:{setInterval(){},clearInterval(){}}});
 feed.start();await tick();
 feed.markRead(past.id,past.createdAt);await tick();
 feed.markAllRead();await tick();feed.stop();
 assert.deepEqual(calls.slice(1).map(c=>c.createdAt),[past.createdAt,next.createdAt]);
});

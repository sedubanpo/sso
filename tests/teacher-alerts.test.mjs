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

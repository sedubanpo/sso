import {createHash} from 'node:crypto';
import {HttpError} from './core.mjs';
const kinds={'hours-request':'timetable','desk-task':'desk',attendance:'desk','log-reaction':'lms','exam-request':'lms','consultation-request':'lms','lesson-request':'lms','consultation-reminder':'lms','permission-request':'lms','permission-granted':'lms','hours-consent':'teacher-portal','hours-issue':'teacher-portal'};
const staffKinds=new Set(['desk-task','attendance','permission-request','hours-issue']);
export const inboxKey=item=>createHash('sha256').update(item.id+'@'+item.createdAt).digest('hex');
export function sanitizeItem(item,actor){
 if(!item||typeof item.id!=='string'||item.id.length>200||!item.id||!kinds[item.kind]||kinds[item.kind]!==item.appId||!actor.apps.includes(item.appId)||(staffKinds.has(item.kind)&&actor.role!=='staff'))return null;
 // Only the timetable service creates a request under the recipient's inbox.
 if(item.kind==='hours-request'&&(actor.role!=='teacher'||!/^20\d\d-\d\d-\d\d$/.test(item.date)||
    !Number.isFinite(Date.parse(item.date))||new Date(item.date).toISOString().slice(0,10)!==item.date||
    item.id!=='timetable:hours-request:'+item.date))return null;
 if(typeof item.createdAt!=='string'||!Number.isFinite(Date.parse(item.createdAt))||Date.parse(item.createdAt)>Date.now()+300000)return null;
 const row={id:item.id,kind:item.kind,appId:item.appId,title:String(item.title||'').slice(0,120),summary:String(item.summary||'').slice(0,240),createdAt:new Date(item.createdAt).toISOString(),request:item.request===true,resolved:item.resolved===true};
 if(!row.title)return null;return row;
}
// A prior version also set read=true when filing, deleting or submitting.
// Preserve an unknown result if the legacy flag cannot prove a user read.
function requestRead(row){
  if(typeof row.requestRead==='boolean')return row.requestRead;
  if(row.read===false)return false;
  return row.read===true&&row.state==='active'&&!row.resolved&&!row.changedAt?true:null;
}
export function createInboxStore(db){
 return async function handle(actor,input={}){
  const collection=db.collection('_hubInbox').doc(actor.uid).collection('items');
  const visible=docs=>docs.map(doc=>({...doc.data(),key:doc.id})).filter(row=>sanitizeItem(row,actor));
  if(input.action==='readHours'){
   if(!/^[a-f0-9]{64}$/.test(input.key||''))throw new HttpError(400,'알림을 확인해 주세요.');
   await db.runTransaction(async tx=>{
     const ref=collection.doc(input.key),snap=await tx.get(ref),row=snap.data();
     if(!row||row.kind!=='hours-request'||!sanitizeItem(row,actor))throw new HttpError(404,'알림을 찾지 못했습니다.');
     if(row.requestRead!==true&&row.createdAt===input.createdAt)tx.update(ref,{read:true,requestRead:true});
   });
   return {saved:true};
 }
 if(input.action==='state'){
   if(!/^[a-f0-9]{64}$/.test(input.key||'')||!['active','archived','deleted'].includes(input.state))throw new HttpError(400,'알림과 처리 방식을 확인해 주세요.');
   await db.runTransaction(async tx=>{
     const ref=collection.doc(input.key),snap=await tx.get(ref),row=snap.data();
     if(!snap.exists||!sanitizeItem(row,actor))throw new HttpError(404,'알림을 찾지 못했습니다.');
     const changes={state:input.state,read:true,restored:input.state==='active',changedAt:new Date().toISOString()};
     if(row.kind==='hours-request'){
       if(input.createdAt&&row.createdAt!==input.createdAt)throw new HttpError(409,'새 요청이 왔습니다. 알림을 새로고침해 주세요.');
       changes.requestRead=requestRead(row);
     }
     tx.update(ref,changes);
   });
   return {saved:true};
  }
  if(input.action==='history'){
   let query=collection.orderBy('createdAt','desc').orderBy('__name__','desc');
   if(input.cursor){if(!/^[a-f0-9]{64}$/.test(input.cursor.key||'')||typeof input.cursor.createdAt!=='string'||!Number.isFinite(Date.parse(input.cursor.createdAt)))throw new HttpError(400,'이력 페이지를 확인해 주세요.');query=query.startAfter(input.cursor.createdAt,input.cursor.key);}
   const result=await query.limit(51).get(),page=result.docs.slice(0,50),last=page.at(-1);
   return {items:visible(page),nextCursor:result.size>50?{key:last.id,createdAt:last.data().createdAt}:null};
  }
  if(input.action!=='sync'||!Array.isArray(input.items)||input.items.length>100)throw new HttpError(400,'알림 목록을 확인해 주세요.');
  const rows=input.items.filter(item=>item?.appId!=='timetable').map(item=>sanitizeItem(item,actor)).filter(Boolean),unique=[...new Map(rows.map(row=>[inboxKey(row),row])).entries()];
  const states=unique.length?await db.runTransaction(async tx=>{
   const refs=unique.map(([key])=>collection.doc(key)),snaps=await tx.getAll(...refs);
   return unique.map(([key,row],i)=>{if(snaps[i].exists)return {...snaps[i].data(),key};const saved={...row,state:'active',read:false,receivedAt:new Date().toISOString()};tx.create(refs[i],saved);return {...saved,key};});
  }):[];
  const [active,history,archived]=await Promise.all([collection.where('state','==','active').orderBy('createdAt','desc').limit(301).get(),collection.orderBy('createdAt','desc').orderBy('__name__','desc').limit(51).get(),collection.where('state','==','archived').orderBy('createdAt','desc').limit(301).get()]);
  const page=history.docs.slice(0,50),last=page.at(-1);
  return {states,archived:visible(archived.docs.slice(0,300)),active:visible(active.docs.slice(0,300)),history:visible(page),nextCursor:history.size>50?{key:last.id,createdAt:last.data().createdAt}:null,partial:active.size>300||archived.size>300};
 };
}

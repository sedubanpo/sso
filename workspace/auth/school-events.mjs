// Project only the public-facing calendar fields. No student or staff records.
const endpoint='https://firestore.googleapis.com/v1/projects/fir-lms-prod/databases/(default)/documents:runQuery';
const fields=['school','targetSchool','target','grade','targetGrade','isoDate','date','endIsoDate','endDate','eventType','examType','majorSubject','selectedSubject','title','recordType'];
const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
export const seoulDay=(now=new Date())=>dayFormat.format(now);
export function shiftMonth(month,delta){
 const [y,m]=month.split('-').map(Number);
 return new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7);
}
function validDay(day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const d=new Date(day+'T00:00:00Z');
 return Number.isFinite(+d)&&d.toISOString().slice(0,10)===day;
}
export function normalizeEvents(documents,month){
 const rows=new Map();
 for(const {fields:f} of documents){
  if(!f)continue;
  const read=k=>String(f[k]?.stringValue??f[k]?.integerValue??'').trim();
  if(read('recordType')==='examNotHeld')continue;
  const date=read('isoDate')||read('date'),end=read('endIsoDate')||read('endDate');
  const until=validDay(end)&&end>date?end:date;
  if(!validDay(date)||date.slice(0,7)>month||until.slice(0,7)<month)continue;
  const target=read('target').match(/^(.+?)(?:\s*(\d)\s*(?:학년)?)?$/);
  const school=read('school')||read('targetSchool')||target?.[1]?.trim();
  if(!school)continue;
  const grade=(read('grade')||read('targetGrade')||target?.[2]||'').replace(/^(\d)\s*학년$/,'$1');
  const type=read('eventType');
  const subject=read('selectedSubject')||read('majorSubject');
  const title=(type==='내신'?[read('examType'),subject].filter(Boolean).join(' '):'')||read('title')||type;
  if(!title)continue;
  const row={school,grade,date,until,title};
  rows.set(JSON.stringify(row),row);
 }
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.school.localeCompare(b.school,'ko')||a.grade.localeCompare(b.grade,'ko')||a.title.localeCompare(b.title,'ko'));
}

// One range for starts, one for vacations already in progress. The legacy
// date field is also indexed for older records without an ISO alias.
export async function loadMonth(month,token,signal,fetcher=fetch){
 const start=month+'-01',next=shiftMonth(month,1)+'-01';
 async function range(fieldPath,limit){
  const filters=[['GREATER_THAN_OR_EQUAL',start],['LESS_THAN',limit]].map(([op,stringValue])=>({
   fieldFilter:{field:{fieldPath},op,value:{stringValue}}
  }));
  const query={from:[{collectionId:'events'}],select:{fields:fields.map(fieldPath=>({fieldPath}))},
   where:{compositeFilter:{op:'AND',filters}}};
  const response=await fetcher(endpoint,{method:'POST',signal,cache:'no-store',
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({structuredQuery:query})});
  if(!response.ok)throw Error('일정을 불러오지 못했습니다.');
  const data=await response.json();
  if(!Array.isArray(data)||data.some(r=>r.error))throw Error('일정 응답을 확인하지 못했습니다.');
  return data.flatMap(r=>r.document?[r.document]:[]);
 }
 const batches=await Promise.all([range('date',next),range('endDate',shiftMonth(month,4)+'-01')]);
 return normalizeEvents(batches.flat(),month);
}

export function createSchoolFeed({getToken,render,load=loadMonth,now=Date.now}){
 let request,owner,month,records,loadedAt=0;
 function stop(){
  request?.abort();request=null;owner=null;month=null;records=null;loadedAt=0;
  render({reset:true});
 }
 async function show(actor,period,force=false){
  if(!actor?.apps.includes('lms')){stop();return;}
  if(actor!==owner||period!==month){
   request?.abort();records=null;owner=actor;month=period;
  }else if(request||(!force&&records&&now()-loadedAt<300000))return;
  const current=new AbortController();
  request=current;
  const timer=setTimeout(()=>current.abort(),12000);
  render({month,rows:records,loading:true});
  try{
   const token=await getToken();
   if(request!==current)return;
   const rows=await load(period,token,current.signal);
   if(request!==current)return;
   records=rows;loadedAt=now();render({month,rows});
  }catch{
   if(request===current)render({month,rows:records,error:true});
  }finally{
   clearTimeout(timer);if(request===current)request=null;
  }
 }
 return {stop,show};
}

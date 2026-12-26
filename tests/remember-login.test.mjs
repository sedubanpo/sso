import test from 'node:test';import assert from 'node:assert/strict';import {createHubAuth,checkStartup} from '../workspace/auth/hub-auth.mjs';
function fixture(){let stored=null,choice=null,denied=false,watch,invalidated=0;const stores=new Map();
 const make=async(name='sedu-hub')=>{let user=name==='sedu-hub'?stored:null,keep=false;return {get user(){return user;},ready:async()=>{},persist:async value=>{keep=value;},watch:fn=>{if(name==='sedu-hub')watch=fn;},login:async id=>{user={uid:id,getIdToken:async()=>id};stored=keep?user:null;},loginWithToken:async uid=>{user={uid,getIdToken:async()=>uid};},logout:async()=>{user=null;if(name==='sedu-hub')stored=null;}};};
 const fetcher=async(url,opts)=>{const id=opts.headers.Authorization.slice(7);let data;if(url.endsWith('/session'))data={uid:id,role:id==='admin@example.com'?'staff':'teacher',canSwitchWorker:id==='admin@example.com'};else {choice=JSON.parse(opts.body).uid;if(denied)return {ok:false,status:403,json:async()=>({error:'denied'})};data={customToken:choice,actor:{uid:choice,role:url.endsWith('teacher')?'teacher':'staff'}};}return {ok:true,json:async()=>data};};
 const create=()=>createHubAuth({brokerUrl:'https://fixture',sdkFactory:make,storage:{getItem:k=>stores.get(k),setItem:(k,v)=>stores.set(k,v),removeItem:k=>stores.delete(k)},onInvalidated:()=>invalidated++});return {create,fetcher,stores,deny:()=>denied=true,get choice(){return choice;},invalidate:()=>watch(null),get invalidated(){return invalidated;}};
}
test('opt in restores teacher; default memory and explicit logout do not restore',async()=>{const f=fixture(),old=globalThis.fetch;globalThis.fetch=f.fetcher;try{let a=await f.create();await a.login('teacher@example.com','fixture');assert.equal(await (await f.create()).restore(),null);await a.login('teacher@example.com','fixture',true);a=await f.create();assert.equal((await a.restore()).uid,'teacher@example.com');assert.equal(await a.getIdToken(),'teacher@example.com');await a.logout();assert.equal(await (await f.create()).restore(),null);}finally{globalThis.fetch=old;}});
test('selected staff and teacher restore via server and issue selected identity token',async()=>{const f=fixture(),old=globalThis.fetch;globalThis.fetch=f.fetcher;try{let a=await f.create();await a.login('admin@example.com','fixture',true);for(const [uid,teacher] of [['staff',false],['teacher',true]]){await a.switchWorker(uid,teacher);a=await f.create();assert.equal((await a.restore()).uid,uid);assert.equal(f.choice,uid);assert.equal(await a.getIdToken(),uid);}f.deny();a=await f.create();assert.equal((await a.restore()).uid,'admin@example.com');assert.equal(f.stores.size,0);f.invalidate();assert.equal(f.invalidated,1);await assert.rejects(a.getIdToken());}finally{globalThis.fetch=old;}});
test('revoked stored session is cleared; network failure keeps credentials but supplies no app token',async()=>{const f=fixture(),old=globalThis.fetch;globalThis.fetch=f.fetcher;try{let a=await f.create();await a.login('teacher@example.com','fixture',true);globalThis.fetch=async()=>{throw Error('offline');};a=await f.create();await assert.rejects(a.restore(),/offline/);await assert.rejects(a.getIdToken());globalThis.fetch=async()=>({ok:false,status:401,json:async()=>({error:'revoked'})});a=await f.create();assert.equal(await a.restore(),null);assert.equal(await (await f.create()).restore(),null);}finally{globalThis.fetch=old;}});

test('restored login does not wait for a slow health probe',async()=>{
 const account={uid:'chosen',selectedAccount:true};
 let release;
 const health=new Promise(resolve=>{release=resolve;});
 try{
  const result=await checkStartup({available:()=>health,restore:async()=>account});
  assert.deepEqual(result,{ready:true,restored:account});
 }finally{release(false);}
});
test('signed out startup checks health and never grants access on a restore error',async()=>{
 for(const ready of [true,false]){
  const result=await checkStartup({available:async()=>ready,restore:async()=>null});
  assert.deepEqual(result,{ready,restored:null});
 }
 await assert.rejects(checkStartup({available:async()=>true,restore:async()=>{throw Error('denied');}}),/denied/);
});

test('reject a worker identity mismatch before rendering or persisting the new selection',async()=>{
 const old=globalThis.fetch;
 try{
  for(const wrong of ['actor','customToken']){
   const f=fixture();
   globalThis.fetch=async(url,options)=>{
    const response=await f.fetcher(url,options);
    if(!url.endsWith('/switch-worker'))return response;
    const data=await response.json();
    if(wrong==='actor')data.actor.uid='unexpected';
    else data.customToken='unexpected';
    return {...response,json:async()=>data};
   };
   const auth=await f.create();await auth.login('admin@example.com','fixture',true);
   await assert.rejects(auth.switchWorker('worker'),/일치하지/);
   await assert.rejects(auth.getIdToken());assert.equal(f.stores.size,0);
  }
 }finally{globalThis.fetch=old;}
});

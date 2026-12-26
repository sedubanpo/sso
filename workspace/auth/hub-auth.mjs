const FIREBASE_CONFIG={apiKey:'AIzaSyCFM21ZxgwIYwmjRPaAOp5bL9Kprqiyppg',authDomain:'fir-lms-prod.firebaseapp.com',projectId:'fir-lms-prod'};
export function normalizeIdentifier(value){
  const text=value.trim();if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text))return text;
  let digits=text.replace(/[\s()-]/g,'');if(/^\d{8}$/.test(digits))digits='010'+digits;
  if(!/^0\d{8,10}$/.test(digits))throw Error('이메일 또는 휴대전화 번호를 확인해 주세요.');
  return digits+'@sedu-auth.local';
}
async function loadFirebase(name='sedu-hub'){
  const [{initializeApp},sdk]=await Promise.all([import('https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js')]);
  // Only this named hub Auth instance persists, and only after explicit opt-in.
  const auth=sdk.initializeAuth(initializeApp(FIREBASE_CONFIG,name),{persistence:name==='sedu-hub'?sdk.browserLocalPersistence:sdk.inMemoryPersistence});
  return {ready:()=>auth.authStateReady(),persist:keep=>sdk.setPersistence(auth,keep?sdk.browserLocalPersistence:sdk.inMemoryPersistence),watch:fn=>sdk.onAuthStateChanged(auth,fn),loginWithToken:token=>sdk.signInWithCustomToken(auth,token),login:async(id,password)=>{
    let email=id;
    if(id.endsWith('@sedu-auth.local')){
      const phone=id.split('@')[0],candidates=[phone,...(phone.startsWith('010')?[phone.slice(3)]:[])];
      for(const candidate of candidates){
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(candidate));
        const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
        const r=await fetch('https://firestore.googleapis.com/v1/projects/fir-lms-prod/databases/(default)/documents/loginAliases/'+hash,{signal:AbortSignal.timeout(10000)});
        if(r.status===404)continue;
        if(!r.ok)throw Error('계정 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        const data=(await r.json()).fields||{};
        if(data.active?.booleanValue===false)throw Error('사용할 수 없는 계정입니다. 관리자에게 문의해 주세요.');
        if(data.email?.stringValue){email=data.email.stringValue;break;}
      }
    }
    return sdk.signInWithEmailAndPassword(auth,email,password);
  },resetPassword:email=>sdk.sendPasswordResetEmail(auth,email),changePassword:async(current,next)=>{const user=auth.currentUser;if(!user?.email)throw Error('다시 로그인해 주세요.');await sdk.reauthenticateWithCredential(user,sdk.EmailAuthProvider.credential(user.email,current));await sdk.updatePassword(user,next);},logout:()=>sdk.signOut(auth),get user(){return auth.currentUser;}};
}
// restore() validates the session and any saved worker selection with the broker.
// A successful restore doesn't need to wait for the public readiness probe.
export async function checkStartup(auth){
  const health=auth.available();
  const restored=await auth.restore();
  return {ready:!!restored||await health,restored};
}
export async function createHubAuth({brokerUrl,recoveryUrl='https://asia-northeast3-fir-lms-prod.cloudfunctions.net/hubRecoveryApi',sdkFactory=loadFirebase,storage=globalThis.localStorage,onInvalidated=()=>{}}){
  let ownerUid=null,remember=false,watching=false;
  const selectionKey="sedu-hub:selected-account:v1";
  const forget=()=>{try{storage?.removeItem(selectionKey);}catch{}};
  let sdk=null,sdkPending=null,workerSdk=null,usingWorker=false,actor=null,generation=0,roster=null,teacherRoster=null;
  function prepare(){if(sdk)return Promise.resolve(sdk);if(!sdkPending)sdkPending=Promise.resolve().then(()=>sdkFactory()).then(value=>sdk=value).finally(()=>{sdkPending=null;});return sdkPending;}
  function watchOwner(){if(watching||!sdk?.watch)return;watching=true;sdk.watch(user=>{if(ownerUid&&user?.uid!==ownerUid){generation++;actor=null;usingWorker=false;ownerUid=null;onInvalidated();workerSdk?.logout().catch(()=>{});}});}
  async function request(path,body){
    const user=sdk?.user;if(!user)throw Error('상단에서 로그인해 주세요.');
    const token=await user.getIdToken();if(sdk.user?.uid!==user.uid)throw Error("로그인 계정이 변경되었습니다.");
    const response=await fetch(brokerUrl+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
    const result=await response.json();if(sdk.user?.uid!==user.uid)throw Error("로그인 계정이 변경되었습니다.");if(!response.ok)throw Object.assign(Error(result.error||'사용 권한을 확인하지 못했습니다.'),{status:response.status});return result;
  }
  return {
    prepare,
    async available(){try{const r=await fetch(brokerUrl+'/health',{signal:AbortSignal.timeout(5000)});return r.ok&&(await r.json()).ready===true;}catch{return false;}},
    async restore(){
      await prepare();await sdk.ready?.();if(!sdk.user)return null;
      ownerUid=sdk.user.uid;remember=true;watchOwner();
      try{
        actor=await request('/session');
        let saved;try{saved=JSON.parse(storage?.getItem(selectionKey)||'null');}catch{}
        if(actor.canSwitchWorker&&saved?.owner===ownerUid&&typeof saved.uid==='string'){
          try{return await this.switchWorker(saved.uid,saved.teacher===true);}catch(error){
            if(![400,403,404].includes(error.status))throw error;forget();actor=await request('/session');
          }
        }
        return actor;
      }catch(error){actor=null;if([401,403].includes(error.status)){await this.logout();return null;}throw error;}
    },
    async login(identifier,password,keep=false){
      const id=normalizeIdentifier(identifier);if(!password)throw Error('비밀번호를 입력해 주세요.');
      const version=++generation;roster=null;teacherRoster=null;
      try{
        await prepare();
        if(version!==generation)return null;
        ownerUid=null;usingWorker=false;actor=null;forget();await workerSdk?.logout();
        await sdk.ready?.();await sdk.persist?.(keep);remember=keep;
        await sdk.login(id,password);ownerUid=sdk.user.uid;watchOwner();
        if(version!==generation){await sdk.logout();return null;}
        const result=await request('/session');
        if(version!==generation){await sdk.logout();return null;}
        actor=result;return result;
      }catch(error){actor=null;await sdk?.logout();
        if(error.code==='auth/invalid-credential'||error.code==='auth/wrong-password'||error.code==='auth/user-not-found')throw Error('아이디 또는 비밀번호를 확인해 주세요.');
        if(error.code==='auth/too-many-requests')throw Error('로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.');
        throw error;
      }
    },
    async workers(refresh=false){if(!sdk?.user)throw Error('상단에서 로그인해 주세요.');if(roster&&!refresh)return roster;const version=generation;const result=await request('/workers',{});if(version!==generation)throw Error('다시 로그인해 주세요.');roster=result;return result;},
    async teachers(refresh=false){if(!sdk?.user)throw Error('상단에서 로그인해 주세요.');if(teacherRoster&&!refresh)return teacherRoster;const version=generation;const result=await request('/teachers',{});if(version!==generation)throw Error('다시 로그인해 주세요.');teacherRoster=result;return result;},
    async switchWorker(uid,teacherMode=false){
      const version=generation;
      const result=await request(teacherMode?'/switch-teacher':'/switch-worker',{uid});
      if(!workerSdk)workerSdk=await sdkFactory('sedu-hub-worker');
      actor=null;await workerSdk.logout();
      usingWorker=false;
      await workerSdk.loginWithToken(result.customToken);
      if(version!==generation||result.actor?.uid!==uid||workerSdk.user?.uid!==uid){
        await workerSdk.logout();
        throw Error("선택한 계정과 로그인 정보가 일치하지 않습니다. 계정을 다시 선택해 주세요.");
      }
      usingWorker=true;actor=result.actor;
      if(remember){try{storage?.setItem(selectionKey,JSON.stringify({owner:ownerUid,uid,teacher:teacherMode}));}catch{}}
      return {...actor,canSwitchWorker:true,selectedAccount:true};
    },
    async resetPassword(identifier,birthDate){
      const email=normalizeIdentifier(identifier);
      if(email.endsWith('@sedu-auth.local'))throw Error('계정 관리에 등록한 복구 이메일을 입력해 주세요.');
      const response=await fetch(recoveryUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,birthDate}),signal:AbortSignal.timeout(45000)});
      const result=await response.json();if(!response.ok)throw Error(result.error||'복구 메일을 요청하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    },
    async changePassword(current,next){
      if(usingWorker)throw Error('근무자 계정의 비밀번호는 해당 계정으로 직접 로그인해 변경해 주세요.');
      if(!actor||!sdk?.user)throw Error('다시 로그인해 주세요.');
      if(!current)throw Error('현재 비밀번호를 입력해 주세요.');
      if(next.length<8)throw Error('새 비밀번호는 8자 이상 입력해 주세요.');
      if(current===next)throw Error('현재 비밀번호와 다른 비밀번호를 입력해 주세요.');
      try{await sdk.changePassword(current,next);}catch(error){
        if(['auth/invalid-credential','auth/wrong-password'].includes(error.code))throw Error('현재 비밀번호를 확인해 주세요.');
        if(error.code==='auth/weak-password'||error.code==='auth/password-does-not-meet-requirements')throw Error('새 비밀번호가 계정의 보안 기준에 맞지 않습니다. 더 긴 비밀번호를 입력해 주세요.');
        throw Error('비밀번호를 변경하지 못했습니다. 다시 로그인한 후 시도해 주세요.');
      }
    },
    async getIdToken(forceRefresh=false){if(!sdk?.user||!actor||(ownerUid&&sdk.user.uid!==ownerUid))throw Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');const selected=(usingWorker?workerSdk:sdk).user;if(selected?.uid!==actor.uid)throw Error("로그인 계정이 변경되었습니다.");return selected.getIdToken(forceRefresh);},
    async logout(){ownerUid=null;remember=false;forget();generation++;roster=null;teacherRoster=null;actor=null;usingWorker=false;await workerSdk?.logout();await sdk?.logout();}
  };
}

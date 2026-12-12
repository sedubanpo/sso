import {visibleDeadline} from './visible-deadline.mjs?v=20261023-focus2';
export const randomNonce=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
export function createConnection({appId,entry,target,getIdToken,brokerUrl,onState,timeoutMs=60000,startupTimeoutMs=60000,onStartupTimeout,deadline=visibleDeadline,windowObject=window}){
  const nonce=randomNonce(),url=new URL(entry);url.searchParams.set('hub_nonce',nonce);
  let closed=false,busy=false,completed=false;
  let logoutPromise=null,finishLogout=null;
  const sendLogout=()=>target.postMessage({channel:'sedu-hub-v1',type:'logout',appId,nonce},url.origin);
  let timer=()=>{};
  let startupTimer=()=>{};
  const startDeadline=()=>{timer=deadline(()=>{onState('error','이 앱의 통합 로그인 연결을 확인하지 못했습니다. 앱별 연동 코드 적용 상태를 확인해 주세요.');stop();},timeoutMs,windowObject.document,windowObject);};
  function cancelDeadlines() {
    timer();
    startupTimer();
    slowTimer();
  }
  function stop() {
    closed = true;
    cancelDeadlines();
    windowObject.removeEventListener('message', receive);
    finishLogout?.(false);
  }
  async function receive(event){
    const d=event.data;
    if(closed||event.source!==target||event.origin!==url.origin||!d||d.channel!=='sedu-hub-v1'||d.appId!==appId||d.nonce!==nonce)return;
    if (finishLogout) {
      if (d.type === 'signed-out') finishLogout(true);
      // The initial logout message can precede installation of the frame listener.
      if (d.type === 'ready') sendLogout();
      return;
    }
    if(d.type==='ready'&&!busy&&!completed){
      if(!/^[A-Za-z0-9_-]{43}$/.test(d.challenge||''))return;
      startupTimer();startDeadline();
      onState('pending','계정과 앱 사용 권한을 확인하고 있습니다.');
      busy=true;
      try{
        const token=await getIdToken();
        if(closed||finishLogout)return;
        const response=await fetch(brokerUrl+'/ticket',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({appId,nonce,challenge:d.challenge}),signal:AbortSignal.timeout(15000)});
        const result=await response.json();if(!response.ok)throw new Error(result.error||'앱 연결에 실패했습니다.');
        if(!closed&&!finishLogout)target.postMessage({channel:'sedu-hub-v1',type:'ticket',appId,nonce,code:result.code},url.origin);
      }catch(error){if(!closed&&!finishLogout){onState('error',error.message);stop();}}
    }
    if(d.type==='authenticated'&&busy&&!completed){completed=true;timer();slowTimer();onState('ready');}
    if(d.type==='error'){onState('error','앱에서 계정 또는 권한을 확인하지 못했습니다. 다시 연결해 주세요.');stop();}
  }
  windowObject.addEventListener('message',receive);
  const slowTimer=deadline(()=>{if(!closed&&!completed)onState('pending','연결이 지연되고 있습니다. 잠시 기다리거나 상단에서 새 탭으로 열 수 있습니다.',true);},8000,windowObject.document, windowObject);
  // Document startup and the authenticated exchange are separate phases. A deferred
  // iframe must not spend its authentication budget before it can even say ready.
  startupTimer=deadline(()=>{
    if(closed||busy||completed)return;
    stop();
    if(onStartupTimeout)onStartupTimeout();
    else onState('error','앱 화면을 불러오지 못했습니다. 다시 연결해 주세요.');
  },startupTimeoutMs,windowObject.document,windowObject);
  return {url:url.href,get waitingForReady(){return !closed&&!finishLogout&&!busy&&!completed;},stop,setTarget(next){target=next;},logout(){
    if (logoutPromise) return logoutPromise;
    if (closed) return Promise.resolve(false);
    cancelDeadlines();
    logoutPromise = new Promise(resolve => {
      const timeout = setTimeout(() => finishLogout(false), 3000);
      finishLogout = acknowledged => {
        finishLogout = null;
        clearTimeout(timeout);
        if (!closed) stop();
        resolve(acknowledged);
      };
      try {
        sendLogout();
      } catch {
        finishLogout(false);
      }
    });
    return logoutPromise;
  }};
}

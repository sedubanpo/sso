import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConnection} from '../workspace/auth/connection.mjs';
function harness(extra={}){
 const timers=[],states=[],listeners=new Map(),sent=[];
 const target={postMessage:d=>sent.push(d)};
 const win={document:{},addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};
 const deadline=(callback,ms,doc,focus)=>{const timer={callback,ms,cancelled:false,focus};timers.push(timer);return()=>timer.cancelled=true;};
 const c=createConnection({appId:'fees',entry:'https://apps.example/fees',target,brokerUrl:'https://broker.example',getIdToken:async()=> 'fixture',onState:(...s)=>states.push(s),windowObject:win,deadline,...extra});
 const nonce=new URL(c.url).searchParams.get('hub_nonce');
 const emit=(type,extra={})=>listeners.get('message')?.({source:target,origin:'https://apps.example',data:{channel:'sedu-hub-v1',appId:'fees',nonce,type,...extra}});
 return {c,timers,states,sent,win,emit};
}
test('deferred document has independent load budget; auth budget starts only at valid readiness',async()=>{
 const old=globalThis.fetch;globalThis.fetch=async()=>({ok:true,json:async()=>({code:'x'.repeat(43)})});
 try{
  const h=harness({startupTimeoutMs:90000});assert.deepEqual(h.timers.map(t=>t.ms),[8000,90000]);
  assert.ok(h.timers.every(t=>t.focus===h.win));
  await h.emit('ready',{challenge:'bad'});assert.equal(h.timers.length,2);
  await h.emit('ready',{challenge:'c'.repeat(43)});
  assert.equal(h.timers[1].cancelled,true);assert.equal(h.timers[2].ms,60000);assert.equal(h.c.waitingForReady,false);
  await h.emit('ready',{challenge:'c'.repeat(43)});assert.equal(h.sent.length,1);
  await h.emit('authenticated');assert.equal(h.states.at(-1)[0],'ready');assert.equal(h.timers[2].cancelled,true);h.c.stop();
 }finally{globalThis.fetch=old;}
});
test('stalled bootstrap closes listener before recovery and rejects stale completion',async()=>{
 let recoveries=0;const h=harness({onStartupTimeout:()=>recoveries++});
 h.timers[1].callback();assert.equal(recoveries,1);await h.emit('authenticated');assert.equal(h.states.length,0);assert.equal(await h.c.logout(),false);
});
test('startup failure is explicit when no recovery handler exists',()=>{
 const h=harness();h.timers[1].callback();assert.equal(h.states.at(-1)[0],'error');assert.match(h.states.at(-1)[1],/앱 화면/);
});

test('worker switch while token is pending shares logout and never starts the previous login', async () => {
  let provideToken;
  const getIdToken = () => new Promise(resolve => { provideToken = resolve; });
  const h = harness({getIdToken});
  const handshake = h.emit('ready', {challenge: 'c'.repeat(43)});
  const request = h.c.logout();
  assert.equal(h.c.logout(), request);
  await h.emit('authenticated');
  assert.deepEqual(h.states.map(([state]) => state), ['pending']);
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { requests++; throw Error('unexpected request'); };
  try {
    provideToken('fixture');
    await handshake;
    await h.emit('signed-out');
    assert.equal(await request, true);
    assert.equal(requests, 0);
    assert.deepEqual(h.sent.map(d => d.type), ['logout']);
  } finally { globalThis.fetch = originalFetch; }
});

test('an app that becomes ready during logout can acknowledge without starting login', async () => {
  const h = harness();
  const request = h.c.logout();
  assert.equal(h.c.waitingForReady, false);
  await h.emit('ready', {challenge: 'c'.repeat(43)});
  assert.deepEqual(h.sent.map(d => d.type), ['logout', 'logout']);
  await h.emit('signed-out');
  assert.equal(await request, true);
  assert.deepEqual(h.states, []);
});

test('disposing a pending logout resolves waiting callers', async () => {
  const h = harness();
  const request = h.c.logout();
  h.c.stop();
  assert.equal(await request, false);
});

test('a ticket returned during logout is not delivered to the old app', async () => {
  let sendResponse, requestStarted;
  const started = new Promise(resolve => { requestStarted = resolve; });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => new Promise(resolve => {
    sendResponse = resolve;
    requestStarted();
  });
  const h = harness();
  try {
    const handshake = h.emit('ready', {challenge: 'c'.repeat(43)});
    await started;
    const logout = h.c.logout();
    sendResponse({ok: true, json: async () => ({code: 't'.repeat(43)})});
    await handshake;
    assert.deepEqual(h.sent.map(d => d.type), ['logout']);
    await h.emit('signed-out');
    assert.equal(await logout, true);
  } finally {
    h.c.stop();
    globalThis.fetch = originalFetch;
  }
});

test('a slow connection exposes the retry option only after the delay',()=>{
 const h=harness();
 assert.deepEqual(h.states,[]);
 h.timers.find(t=>t.ms===8000).callback();
 assert.equal(h.states[0][0],'pending');
 assert.equal(h.states[0][2],true);
 h.c.stop();
});

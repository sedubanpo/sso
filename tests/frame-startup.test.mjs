import test from 'node:test';
import assert from 'node:assert/strict';
import {presentFrames} from '../workspace/auth/frame-presentation.mjs';

const frame=()=>({hidden:true,inert:true,attributes:{},getAttribute(k){return this.attributes[k]??null;},setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this.attributes[k];}});
test('every selected app can bootstrap behind the gate without interaction',()=>{
 for(const selected of ['timetable','teacher-portal','lms','desk','fees','synchro','intranet']){
  const chosen=frame(),other=frame(),frames=new Map([[selected,chosen],['other',other]]);
  let preparing=false;const host={classList:{toggle(_,value){preparing=value;}}};
  presentFrames(frames,selected,'pending',host);
  assert.equal(preparing,true);assert.equal(chosen.hidden,false);assert.equal(chosen.inert,true);assert.equal(chosen.attributes['aria-hidden'],'true');assert.equal(other.hidden,true);
  presentFrames(frames,selected,'ready',host);
  assert.equal(preparing,false);assert.equal(chosen.hidden,false);assert.equal(chosen.inert,false);assert.equal(chosen.attributes['aria-hidden'],undefined);
  presentFrames(frames,selected,'error',host);
  assert.equal(chosen.hidden,true);assert.equal(chosen.inert,true);
 }
});

test('unchanged frames receive no more writes and returning home disables every frame',()=>{
 let writes=0;
 const watch=()=>new Proxy(frame(),{set(target,key,value){writes++;target[key]=value;return true;},
  get(target,key,receiver){
   if(key==='setAttribute'||key==='removeAttribute')return (...args)=>{writes++;target[key](...args);};
   return Reflect.get(target,key,receiver);
  }});
 const frames=new Map(['desk','lms','fees','synchro','teacher-portal','timetable'].map(id=>[id,watch()]));
 const host={classList:{toggle(){}}};
 presentFrames(frames,'lms','pending',host);
 writes=0;
 presentFrames(frames,'lms','pending',host);
 assert.equal(writes,0);
 presentFrames(frames,'lms','ready',host);
 assert.equal(writes,2);
 writes=0;
 presentFrames(frames,'desk','ready',host);
 assert.equal(writes,6);
 presentFrames(frames,'',null,host);
 for(const f of frames.values()){
  assert.equal(f.hidden,true);assert.equal(f.inert,true);assert.equal(f.getAttribute('aria-hidden'),'true');
 }
});

// Run from the repo root. No network, real users or production browser profiles.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = process.cwd() + '/workspace';
const base = 'http://127.0.0.1:4291';
const ids = ['timetable','teacher-portal','lms','desk','fees','synchro','intranet'];
const appEntries = Object.fromEntries(ids.map(id=>[id,{url:base+'/child/'+id}]));
const session = {uid:'fixture',name:'테스트',role:'staff',apps:ids,appEntries,
 canSwitchWorker:true,selectedAccount:true,canSwitchTeacher:true};
const report = {id:'issue',appId:'teacher-portal',kind:'hours-issue',request:true,restored:true,
 key:'report',state:'active',title:'시수 확인',summary:'테스트 알림',createdAt:new Date().toISOString()};
const html = fs.readFileSync(root+'/index.html','utf8')
  .replace(/<link rel="(?:modulepreload|preconnect)" href="https:[^>]+>/g,'')
  .replace(/<script type="module" data-hub-start[^>]*><\/script>/,
    '<script type="module">import {bootAuthentication} from "/app.js";' +
    'const user={uid:"fixture",getIdToken:async()=>"test-only"};' +
    'await bootAuthentication(async()=>({user:location.hash==="#signed-out"?null:user,' +
    'async login(){this.user=user},async loginWithToken(uid){this.user={...user,uid}},async logout(){this.user=null}}));</script>');
const child = '<script type="module">import {installSso} from "/auth/client.mjs";' +
  'installSso({appId:location.pathname.split("/").pop(),brokerUrl:location.origin,hubOrigins:[location.origin],' +
  'signIn:async()=>document.body.textContent="connected",signOut:async()=>{}});</script>';
const config='window.SEDU_HUB_CONFIG={brokerUrl:location.origin,noticeUrl:"/notice",activitySources:[]};';
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1280,height:840},hasTouch:true,reducedMotion:'reduce'});
  let tickets=0,finishRestore;
  const restoreGate=new Promise(resolve=>{finishRestore=resolve;});
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  await context.route('**/*',async route=>{
   const {origin,pathname}=new URL(route.request().url());
   if(origin==='https://firestore.googleapis.com'&&pathname.endsWith(':runQuery')){
    const field=route.request().postDataJSON().structuredQuery.where.compositeFilter.filters[0].fieldFilter;
    if(field.fieldPath==='endDate')return route.fulfill({json:[{readTime:'test'}]});
    const eventDay=field.value.stringValue;
    const rows=Array.from({length:35},(_,i)=>({document:{fields:{
     school:{stringValue:i<4?'가교':'나교'},date:{stringValue:eventDay},title:{stringValue:'수업 '+i}
    }}}));
    return route.fulfill({json:rows});
   }
   if(origin!==base)return route.abort();
   const serve=(contentType,body)=>route.fulfill({contentType,body});
   if(pathname==='/')return serve('text/html; charset=utf-8',html);
   if(pathname.startsWith('/child/'))return serve('text/html',child);
   if(pathname==='/runtime-config.js')return serve('text/javascript',config);
   if(pathname==='/health')return route.fulfill({json:{ready:true}});
   if(pathname==='/session'){
    await restoreGate;
    return route.fulfill({json:session});
   }
   if(pathname==='/switch-worker'){
    const {uid}=route.request().postDataJSON();
    return route.fulfill({json:{actor:{...session,uid},customToken:uid}});
   }
   if(pathname==='/ticket'){tickets++;return route.fulfill({json:{code:'t'.repeat(43)}});}
   if(pathname==='/exchange')return route.fulfill({json:{uid:'fixture',customToken:'test-only'}});
   if(pathname==='/workers')return route.fulfill({json:{workers:[
    {uid:'fixture',name:'테스트',position:'실장'}, {uid:'dev',name:'codex',position:'사원'},
    ...(!session.selectedAccount?[{uid:'alternate',name:'두번째',position:'사원'}]:[])
   ]}});
   if(pathname==='/teachers')return route.fulfill({json:{workers:Array.from({length:12},(_,i)=>({
    uid:'teacher'+i,name:'강사 '+i,position:i===11?'팀장':'강사'
   }))}});
   if(pathname==='/notice')return route.fulfill({json:{fields:{}}});
   if(pathname==='/inbox'){
    const reports=session.role==='staff'?[report]:[];
    return route.fulfill({json:{active:reports,states:[],history:reports}});
   }
   if(/^\/(?:assets\/[\w.-]+|auth\/[\w.-]+\.mjs|app\.js|styles\.css)$/.test(pathname))
    return route.fulfill({path:root+pathname,contentType:/\.m?js$/.test(pathname)?'text/javascript':undefined});
   return route.abort();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(base,{waitUntil:'commit'});
  await page.getByText('저장된 로그인 확인 중',{exact:true}).waitFor({state:'attached'});
  assert.equal(await page.locator('#login-id').isDisabled(),true);
  assert.equal(await page.locator('#gate-login').isVisible(),false);
  finishRestore();
  const nav=page.locator('#navigation'),tip=page.locator('#tooltip');
  const first=nav.locator('.nav-item').first(),info=nav.locator('.nav-info').first();
  // Keep a laptop's whole launch list visible. Its artwork follows the actual allowed apps.
  await page.locator('#hub-intro').waitFor();
  assert.equal(await page.locator('#intro-trails g').count(),7);
  assert.equal(await page.locator('#intro-replay').isVisible(),false); // reduced motion
  const agenda=page.locator('#agenda-list');
  await agenda.locator('.agenda-tail button').waitFor();
  assert.equal(await agenda.locator('time').count(),20);
  await agenda.locator('.agenda-tail button').click();
  assert.equal(await agenda.locator('time').count(),35);
  assert.equal(await agenda.locator('.agenda-tail button').count(),0);
  await page.locator('#school-filter').selectOption('가교');
  assert.equal(await agenda.locator('time').count(),4);
  await page.locator('#month-grid button[data-date$="-02"]').click();
  assert.equal(await agenda.locator('time').count(),0);
  await page.locator('#month-today').click();
  assert.equal(await agenda.locator('time').count(),20);
  await page.locator('#activity-badge').waitFor();
  await page.locator('#activity-trigger').click();
  assert.equal(await page.locator('[data-activity-filter=hours]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#activity-list .activity-row').count(),1);
  await page.locator('[data-activity-filter=timeline]').click();
  await page.locator('.activity-history-entry summary').click();
  await page.locator('#activity-refresh').click();
  await page.locator('#activity-refresh:enabled').waitFor();
  assert.equal(await page.locator('.activity-history-entry[open]').count(),1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').getAttribute('id'),'activity-trigger');
  await first.hover();
  await tip.waitFor();
  assert.match(await tip.innerText(),/라이브 시간표/);
  assert.equal(await info.isVisible(),false);
  await page.locator('#expand').click();
  await info.waitFor();
  await page.setViewportSize({width:1280,height:720});
  assert.ok(await page.locator('#hub-intro').evaluate(e=>e.scrollHeight<=e.clientHeight));
  await page.locator('#choose-teacher').click();
  const search=page.locator('#worker-query');
  await search.fill('팀장');
  assert.equal(await page.locator('.worker-card:visible').count(),1);
  await search.fill('검색결과없음');
  assert.equal(await page.locator('.worker-card:visible').count(),0);
  assert.match(await page.locator('#worker-result').innerText(),/일치하는 계정/);
  await page.locator('#worker-cancel').click();
  assert.equal(await nav.locator('.nav-row').count(),7);
  assert.equal(await nav.locator('small').count(),0);
  for(const row of await nav.locator('.nav-row').all()){
   const [name,open,help]=await row.locator('button').all();
   assert.equal(await open.getAttribute('class'),'nav-new-tab');
   assert.equal(await help.getAttribute('class'),'nav-info');
   const [n,o,h]=await Promise.all([name,open,help].map(b=>b.boundingBox()));
   assert.ok(n.x+n.width<=o.x&&o.x+o.width<=h.x&&h.width>=40);
   assert.ok(await name.locator('strong').evaluate(el=>el.scrollWidth<=el.clientWidth));
   await help.hover();
   await tip.waitFor();
   assert.equal(await help.getAttribute('aria-describedby'),'tooltip');
   assert.ok((await tip.innerText()).length>0);
  }
  await info.hover();
  assert.equal(await tip.innerText(),'당일 수업 현황과 반 배정 확인');
  await tip.hover();
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});
  await nav.locator('.nav-new-tab').first().focus();
  await page.keyboard.press('Tab');
  await tip.waitFor();
  assert.equal(await page.locator(':focus').getAttribute('class'),'nav-info');
  await page.keyboard.press('Escape');
  assert.equal(tickets,0);
  for(const id of ['fees','synchro','fees']){
   const button=nav.locator('[data-app="'+id+'"]');
   await button.click();
   await page.locator('iframe:not([inert])[title="'+await button.getAttribute('aria-label')+'"]').waitFor();
  }
  assert.equal(tickets,2);
  const [popup]=await Promise.all([page.waitForEvent('popup'),nav.locator('.nav-new-tab').first().click()]);
  await popup.getByText('connected').waitFor();
  await popup.close();
  assert.equal(tickets,3);
  assert.equal(await nav.locator('[aria-current]').getAttribute('data-app'),'fees');
  await page.locator('#home-button').click();
  assert.equal(await page.locator('iframe:not([inert])').count(),0);
  assert.equal(await page.locator('#intro-apps .intro-state.is-open').count(),2);
  await page.locator('#choose-worker').click();
  await page.locator('.worker-card.is-current').waitFor();
  assert.equal(await page.locator('.worker-card').count(),1);
  await page.locator('.worker-card.is-current').click();
  assert.equal(await page.locator('iframe').count(),2);
  await page.setViewportSize({width:390,height:844});
  const lastLink=page.locator('#intro-apps .intro-app').last();
  assert.ok(await lastLink.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
  await page.setViewportSize({width:375,height:560});
  await page.locator('#open-menu').tap();
  for(const button of [info,nav.locator('.nav-info').last()]){
   await button.scrollIntoViewIfNeeded();
   await button.tap();
   await tip.waitFor();
   const box=await tip.boundingBox();
   assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=375&&box.y+box.height<=560);
   await page.keyboard.press('Escape');
   assert.equal(await tip.isVisible(),false);
   assert.equal(await button.isVisible(),true);
  }
  assert.equal(tickets,3);
  await page.locator('#close-menu').tap();
  await page.locator('#intro-apps [data-app=intranet]').click();
  await page.locator('#external-cta').waitFor();
  assert.equal(tickets,3);
  const [externalTab]=await Promise.all([page.waitForEvent('popup'),page.locator('#external-cta').click()]);
  await externalTab.getByText('connected').waitFor();
  await externalTab.close();
  assert.equal(tickets,4);
  await page.locator('#logout').click();
  await page.getByText('로그아웃되었습니다',{exact:true}).waitFor({timeout:2200});
  assert.equal(await nav.locator('.nav-item').count(),0);
  assert.equal(await page.locator('iframe').count(),0);
  assert.equal(await page.locator('#intro-apps .intro-app').count(),0);
  await page.locator('#gate-login').click();
  assert.equal(await page.locator(':focus').getAttribute('id'),'login-id');
  session.role='teacher';session.canSwitchTeacher=false;session.canSwitchWorker=false;
  await page.goto(base);
  await page.locator('#open-menu').tap();
  await first.waitFor();
  assert.deepEqual(await nav.locator('.nav-item').evaluateAll(rows=>rows.map(row=>row.dataset.app)),ids.slice(0,3));
  assert.equal(await page.locator('#intro-trails g').count(),3);
  // Portal links open a new hub tab. The destination survives authentication,
  // but neither a route parameter nor switching accounts may grant app access.
  async function expectConnected(id){
   await page.frameLocator('#frame-host iframe').getByText('connected',{exact:true}).waitFor();
   await page.locator('#frame-host iframe:not([inert])').waitFor();
   assert.equal(await nav.locator('[aria-current]').getAttribute('data-app'),id);
   assert.equal(new URL(page.url()).search,'?app='+id);
   assert.equal(await page.locator('#hub-intro').isVisible(),false);
  }
  for(const id of ['lms','teacher-portal']){
   await page.goto(base+'/?app='+id);
   await expectConnected(id);
   await page.locator('#home-button').click();
   await page.locator('#hub-intro').waitFor();
   assert.equal(new URL(page.url()).search,'');
   assert.equal(await page.locator('iframe:not([inert])').count(),0);
  }
  await page.goto(base+'/?app=lms#signed-out');
  await page.locator('#hub-login #login-id:enabled').waitFor();
  assert.equal(await page.locator('iframe').count(),0);
  await page.locator('#login-id').fill('fixture@example.org');
  await page.locator('#login-password').fill('fixture');
  await page.locator('#login-password').press('Enter');
  await expectConnected('lms');
  const beforeDenied=tickets;
  session.apps=ids.filter(id=>id!=='lms');
  for(const query of ['?app=lms','?app=desk','?app=lms&app=teacher-portal','?app=https://example.org']){
   await page.goto(base+'/'+query);
   await page.locator('#hub-intro').waitFor();
   assert.equal(new URL(page.url()).search,'');
   assert.equal(await page.locator('iframe').count(),0);
  }
  session.apps=ids;
  session.appEntries={...appEntries,lms:undefined};
  await page.goto(base+'/?app=lms');
  await page.locator('#hub-intro').waitFor();
  session.appEntries=appEntries;
  await page.goto(base+'/?app=lms&inquiry=invalid');
  await page.getByText('문의 등록 화면을 열 수 없습니다',{exact:true}).waitFor();
  assert.equal(tickets,beforeDenied);
  session.role='staff';session.canSwitchWorker=true;session.selectedAccount=false;
  await page.goto(base+'/?app=lms');
  await page.locator('.worker-card').first().waitFor();
  assert.equal(tickets,beforeDenied);
  await page.locator('.worker-card').first().click();
  await expectConnected('lms');
  assert.equal(tickets,beforeDenied+1);
  await page.locator('#choose-worker').click();
  await page.locator('.worker-card:not(.is-current)').first().click();
  await page.locator('#hub-intro').waitFor();
  assert.equal(tickets,beforeDenied+1);
  console.log('PASS authorized portal and S-LMS destinations after restore, login and worker selection, no stale launch or forbidden fallback');
  assert.deepEqual(errors,[]);
  console.log('PASS responsive home, matching app routes, account search, current worker, reports-only inbox, history, external launch, login focus');
  console.log('PASS 7 inline menus, hover, focus, touch, Escape, popup isolation, warm return, inert home, closed popup logout, teacher menu');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

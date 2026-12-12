// Run from the repo root. No network, real users or production browser profiles.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = process.cwd() + '/workspace';
const base = 'http://127.0.0.1:4291';
const ids = ['timetable','teacher-portal','lms','desk','fees','synchro','intranet'];
const appEntries = Object.fromEntries(ids.map(id=>[id,{url:base+'/child/'+id}]));
const session = {uid:'fixture',name:'테스트',role:'staff',apps:ids,appEntries};
const html = fs.readFileSync(root+'/index.html','utf8')
  .replace(/<link rel="(?:modulepreload|preconnect)" href="https:[^>]+>/g,'')
  .replace(/<script type="module" data-hub-start[^>]*><\/script>/,
    '<script type="module">import {bootAuthentication} from "/app.js";' +
    'await bootAuthentication(async()=>({user:{uid:"fixture",getIdToken:async()=>"test-only"},logout:async()=>{}}));</script>');
const child = '<script type="module">import {installSso} from "/auth/client.mjs";' +
  'installSso({appId:location.pathname.split("/").pop(),brokerUrl:location.origin,hubOrigins:[location.origin],' +
  'signIn:async()=>document.body.textContent="connected",signOut:async()=>{}});</script>';
const config='window.SEDU_HUB_CONFIG={brokerUrl:location.origin,noticeUrl:"/notice",activitySources:[]};';
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1280,height:840},hasTouch:true,reducedMotion:'reduce'});
  let tickets=0;
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  await context.route('**/*',async route=>{
   const {origin,pathname}=new URL(route.request().url());
   if(origin!==base)return route.abort();
   const serve=(contentType,body)=>route.fulfill({contentType,body});
   if(pathname==='/')return serve('text/html; charset=utf-8',html);
   if(pathname.startsWith('/child/'))return serve('text/html',child);
   if(pathname==='/runtime-config.js')return serve('text/javascript',config);
   if(pathname==='/health')return route.fulfill({json:{ready:true}});
   if(pathname==='/session')return route.fulfill({json:session});
   if(pathname==='/ticket'){tickets++;return route.fulfill({json:{code:'t'.repeat(43)}});}
   if(pathname==='/exchange')return route.fulfill({json:{uid:'fixture',customToken:'test-only'}});
   if(pathname==='/notice'||pathname==='/inbox')return route.fulfill({json:{fields:{},active:[],states:[],history:[]}});
   if(/^\/(?:assets\/[\w.-]+|auth\/[\w.-]+\.mjs|app\.js|styles\.css)$/.test(pathname))
    return route.fulfill({path:root+pathname,contentType:/\.m?js$/.test(pathname)?'text/javascript':undefined});
   return route.abort();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(base,{waitUntil:'domcontentloaded'});
  const nav=page.locator('#navigation'),tip=page.locator('#tooltip');
  const first=nav.locator('.nav-item').first(),info=nav.locator('.nav-info').first();
  await first.hover();
  await tip.waitFor();
  assert.match(await tip.innerText(),/라이브 시간표/);
  assert.equal(await info.isVisible(),false);
  await page.locator('#expand').click();
  await info.waitFor();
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
  await page.locator('#logout').click();
  await page.getByText('로그아웃되었습니다',{exact:true}).waitFor({timeout:2200});
  assert.equal(await nav.locator('.nav-item').count(),0);
  assert.equal(await page.locator('iframe').count(),0);
  session.role='teacher';
  await page.goto(base);
  await page.locator('#open-menu').tap();
  await first.waitFor();
  assert.deepEqual(await nav.locator('.nav-item').evaluateAll(rows=>rows.map(row=>row.dataset.app)),ids.slice(0,3));
  assert.deepEqual(errors,[]);
  console.log('PASS 7 inline menus, hover, focus, touch, Escape, popup isolation, warm return, inert home, closed popup logout, teacher menu');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

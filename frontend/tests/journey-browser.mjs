import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const url = process.env.JOURNEY_QA_URL || 'http://127.0.0.1:4185/travel/'
const out = process.env.JOURNEY_QA_OUTPUT || '/tmp/tongyou-journey-qa'
await fs.mkdir(out, {recursive:true})
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined)})
const results=[]
try {
for (const [name,width,height,dark,android,motion] of [
 ['android-small',320,780,false,true,'reduce'], ['android-dark',390,844,true,true,'no-preference'],
 ['web-mobile',430,932,false,false,'no-preference'], ['desktop',1280,900,false,false,'reduce'],
 ['desktop-dark',1280,900,true,false,'no-preference'], ['landscape',844,390,false,true,'reduce']
]) {
 if (process.env.QA_CASE && process.env.QA_CASE!==name) continue
 const ctx=await browser.newContext({viewport:{width,height},colorScheme:dark?'dark':'light',reducedMotion:motion,hasTouch:width<600,isMobile:width<600,...(android?{hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'}:{})})
 await ctx.addInitScript(()=>{localStorage.setItem('travel_token','fixture');})
 await ctx.addInitScript(level=>localStorage.setItem('travel_winter_snow_v1',level),dark?'heavy':'off')
 await ctx.addInitScript(()=>{
  window.journeyMoves=[]
  new MutationObserver(()=>{
   const motion=document.documentElement.dataset.journeyMotion
   if(motion) window.journeyMoves.push(motion)
  }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-journey-motion']})
 })
 await ctx.route('https://webapi.amap.com/maps**', route => route.abort())
 const calls=[], errors=[]
 let failTrips=false, emptyTrips=false
 const trips=Array.from({length:dark?6:2},(_,i)=>({id:`t${i}`,title:i===0?'杭州的慢周末':i===1?'仙本那跳岛之旅':'吉隆坡与仙本那八天海岛旅行 '+i,destination:i===0?'杭州':'吉隆坡、仙本那',days:i===0?3:8,role:i===1?'editor':'owner',start_date:i===0?'2026-12-26':''}))
 const book={id:'b1',title:'马来西亚',role:'owner',count:1,target_currency:'CNY',totals:{MYR:22000},by_category:[],entries:[]}
 await ctx.route('**/travel/api/**', async route=>{
  const req=route.request(),p=new URL(req.url()).pathname.replace('/travel/api','');calls.push({method:req.method(),p,body:req.postData()})
  let data=[]
  if(p==='/auth/me')data={username:'demo',display_name:'小旅',is_admin:false}
  else if(p.includes('unread'))data={count:0,unread:0}
  else if(p==='/onboarding')data={trending:['武功山','东京','大理','平潭岛'],questions:[]}
  else if(p==='/onboarding/covers')data={covers:{}}
  else if(p==='/trips/import')data={id:'t0'}
  else if(p==='/trips'&&req.method()==='POST')data={id:'t0'}
  else if(p==='/trips') { if(failTrips)return route.fulfill({status:503,body:'{}'});data=emptyTrips?[]:trips }
  else if(p.endsWith('/issues'))data={issues:[],ticket_total:0}
  else if(p.includes('expenses/summary'))data={total:0,count:0,by_category:{},per_person:[],transfers:[],text:''}
  else if(p.includes('day-cities'))data={cities:{},overnight:{}}
  else if(p==='/trips/t0')data={...trips[0],members:[{username:'demo',role:'owner'}],stops:[],day_plans:[],ai_status:null}
  else if(p==='/chat/conversations')data=req.method()==='POST'?{conversation_id:'c2'}:[{id:'c1',title:'杭州两天',updated_at:'2026-10-19T09:00:00'}]
  else if(p.endsWith('/messages'))data=req.method()==='POST'?{ok:true}:{messages:[{id:'m1',role:'assistant',content:'## 杭州两天\n沿湖散步，轻松安排每一天。',meta:{sources:[{title:'旅行指南',url:'https://example.org/'}]}}],running:false}
  else if(p==='/ledger/shared/fixture-link')data={title:'共享旅行账本',inviter:'同伴',role:'viewer',expires_at:'2026-10-27'}
  else if(p==='/ledger/join')data={id:'b2'}
  else if(p==='/ledger')data=[book,{...book,id:'b2',title:'只读账本',role:'viewer'}]
  else if(p==='/ledger/b1')data=book
  else if(p==='/ledger/b2')data={...book,id:'b2',role:'viewer'}
  else if(p.endsWith('/conversion'))data={target_currency:'CNY',total_minor:33000,items:[],missing:[],stale:false}
  return route.fulfill({contentType:'application/json',body:JSON.stringify(data)})
 })
 const page=await ctx.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message)})
 await page.goto(url)
 const nav=page.getByRole('navigation',{name:'主导航',exact:true})
 await page.locator('.travel-book').first().waitFor()
 assert.deepEqual(await nav.locator('small').allTextContents(),['旅行','记账','我的'])
 assert.equal(await page.getByRole('button',{name:'同游圈',exact:true}).count(),0)
 assert.equal(await page.locator('.social-entry').count(),0)
 const shot=async label=>{
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${name}/${label} no horizontal overflow`)

  await page.screenshot({animations:'disabled',path:`${out}/${name}-${label}.png`})
 }
 const hit=async locator=>{await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion);await locator.scrollIntoViewIfNeeded();assert.ok(await locator.evaluate(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),'control reachable')}
 await hit(page.getByLabel('问 AI',{exact:true}))
 await page.locator('.travel-resume').waitFor()
 await page.locator('.album-photo').evaluateAll(images=>Promise.all(images.map(img=>img.decode())))
 await shot('home')
 if(dark) await page.locator('.travel-book[data-snow-shelf-id]').first().waitFor()
 const checkSnowFree=async selector=>{
  if(!dark) return
  const input=page.locator(selector)
  await input.waitFor()
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  await page.waitForTimeout(750) // Allow two full shelf scans after the transition.
  assert.equal(await input.evaluate(el=>el.hasAttribute('data-snow-shelf-id')||!!el.querySelector('[data-snow-shelf-id]')),false,selector)
 }
 const firstBook=page.locator('.travel-book').first()
 if(name==='web-mobile'){
  const cdp=await ctx.newCDPSession(page)
  const {x,y,height}=await firstBook.boundingBox()
  const drag=(type,offset)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:offset?[{x:x+offset,y:y+height/2}]:[]})
  await drag('touchStart',280)
  for(let dx=260;dx>=40;dx-=20) await drag('touchMove',dx)
  await drag('touchEnd')
  await page.waitForFunction(()=>document.querySelector('.travel-book-grid').scrollLeft>50)
  assert.equal(await firstBook.evaluate(e=>e.style.getPropertyValue('--tilt-x')),'')
 }
 if (width>=1200) {
  await firstBook.hover({position:{x:40,y:40}})
  if(motion==='reduce') assert.equal(await firstBook.evaluate(e=>getComputedStyle(e).transform),'none')
  else {
   const rect=await firstBook.boundingBox()
   await page.mouse.move(rect.x+rect.width-55,rect.y+75,{steps:8})
   assert.ok(await firstBook.evaluate(e=>Number(e.style.getPropertyValue('--tilt-x'))>0))
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.travel-book')).transform.startsWith('matrix3d'))
   await firstBook.evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished)))
   await shot('tilt')
   await page.mouse.move(0,0)
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.travel-book')).transform==='none')
  }
 }
 if(name==='web-mobile'||name==='desktop-dark'){
  // Freeze both planes at the same instant to verify perspective and direction.
  for (const [tab,dir,sign] of [['我的','next',1],['旅行','previous',-1]]) {
   await nav.getByRole('button',{name:tab,exact:true}).click()
   await page.waitForFunction(()=>document.getAnimations().some(a=>a.animationName==='journey-arrive'))
   const frame=await page.evaluate(()=>{
    const planes=document.getAnimations().filter(a=>['journey-arrive','journey-recede'].includes(a.animationName))
    for(const a of planes){a.pause();a.currentTime=115}
    return {motion:document.documentElement.dataset.journeyMotion,count:planes.length,
     transform:getComputedStyle(document.documentElement,'::view-transition-new(root)').transform}
   })
   assert.equal(frame.motion,dir)
   assert.equal(frame.count,2)
   assert.match(frame.transform,/^matrix3d/)
   assert.ok((await page.evaluate(t=>new DOMMatrix(t).m41,frame.transform))*sign>0)
   await page.screenshot({path:`${out}/${name}-${dir}.png`})
   await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='paused'&&a.animationName?.startsWith('journey-')).forEach(a=>a.play()))
   await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  }
  // A real click during the transition must reach the control, exactly once.
  const at=async tab=>{const b=await nav.getByRole('button',{name:tab,exact:true}).boundingBox();return [b.x+b.width/2,b.y+b.height/2]}
  const [accountTab,travelTab]=[await at('我的'),await at('旅行')]
  const before=await page.evaluate(()=>window.journeyMoves.length)
  await page.mouse.click(...accountTab)
  await page.waitForFunction(()=>document.getAnimations().some(a=>a.animationName==='journey-arrive'))
  await page.mouse.click(...travelTab)
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  assert.equal(await nav.getAttribute('data-active'),'travel','click during transition is not lost')
  assert.deepEqual(await page.evaluate(n=>window.journeyMoves.slice(n),before),['next','previous'])
  await nav.evaluate(e=>{const b=e.querySelectorAll('button'); b[1].click();b[2].click();b[0].click()})
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  assert.equal(await nav.getAttribute('data-active'),'travel')
  await page.evaluate(()=>{document.startViewTransition=undefined})
  await nav.getByRole('button',{name:'我的',exact:true}).click()
  await page.locator('.mobile-profile-card').waitFor()
  await nav.getByRole('button',{name:'旅行',exact:true}).click()
  await firstBook.waitFor()
  await page.evaluate(()=>{delete document.startViewTransition})
 }
 if(dark){
  // Read the actual snow canvas, including the first microtask before the new view paints.
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  await page.evaluate(()=>{
   const rect=document.querySelector('.travel-book').getBoundingClientRect()
   const canvas=document.querySelector('.winter-snow-canvas')
   const scale=canvas.width/innerWidth
   const sample=()=>{
    const pixels=canvas.getContext('2d').getImageData((rect.x+30)*scale,rect.top*scale,(rect.width-60)*scale,1).data
    let white=0
    for(let i=0;i<pixels.length;i+=4) if(pixels[i]>200&&pixels[i+3]>160) white++
    return white*4/pixels.length
   }
   window.sampleBookSnow=sample
  })
  await page.waitForFunction(()=>window.sampleBookSnow()>.6)
  const coverage=await page.evaluate(async()=>{
   const before=window.sampleBookSnow()
   document.querySelector('.journey-ai-fab').click()
   await Promise.resolve()
   return [before,window.sampleBookSnow()]
  })
  assert.ok(coverage[0]>.6&&coverage[1]<.25,JSON.stringify(coverage))
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  assert.ok(await page.evaluate(()=>window.sampleBookSnow()<.25))
  await page.getByLabel('关闭 AI').click()
  await page.waitForFunction(()=>!document.documentElement.dataset.journeyMotion)
  assert.ok(await page.evaluate(()=>window.sampleBookSnow()>.6))
 }
 await page.getByLabel('问 AI',{exact:true}).click()
 await page.getByRole('button',{name:'找美食'}).click()
 const prompt=page.getByRole('textbox',{name:'旅行需求',exact:true})
 assert.match(await prompt.inputValue(),/当地美食/)
 assert.equal(calls.filter(x=>x.method==='POST').length,0,'shortcut does not submit')
 await prompt.fill('杭州西湖附近，人均100元以内的美食')
 await page.getByLabel('关闭 AI').click();await page.getByLabel('问 AI',{exact:true}).click()
 assert.equal(await prompt.inputValue(),'杭州西湖附近，人均100元以内的美食','draft preserved')
 await checkSnowFree('.inspiration-launchpad')
 await shot('ai')
 await page.getByRole('button',{name:'发送',exact:true}).click()
 await page.locator('.msg-assistant').waitFor()
 await checkSnowFree('.composer-wrap')
 assert.ok(calls.some(x=>x.p==='/chat/c2/messages'&&JSON.parse(x.body).web_search===true),'web search enabled')
 await page.getByLabel('关闭 AI').click();await page.getByLabel('问 AI',{exact:true}).click()
 await page.locator('.msg-assistant').waitFor()
 await page.getByLabel('关闭 AI').click()
 await nav.getByRole('button',{name:'我的',exact:true}).click()
 await shot('account');await page.getByRole('button',{name:'历史对话'}).click();await shot('history')
 await page.getByLabel('搜索历史对话').fill('杭州');await page.locator('.mobile-history-row>button').first().click()
 await page.locator('.msg-assistant').waitFor();await page.getByLabel('关闭 AI').click()
 await nav.getByRole('button',{name:'记账',exact:true}).click();await page.locator('.ledger-book').first().waitFor();await hit(nav.getByRole('button',{name:'我的',exact:true}));await shot('ledger')
 await page.locator('.ledger-book').last().click();await page.locator('.ledger-total').waitFor();assert.equal(await page.getByRole('button',{name:'＋ 记一笔',exact:true}).count(),0,'viewer cannot edit')
 await nav.getByRole('button',{name:'旅行',exact:true}).click();await page.locator('.travel-book').first().waitFor()
 await page.getByRole('button',{name:'新建旅行',exact:true}).click();await page.locator('.trip-create').waitFor()
 await page.getByLabel('行程名称',{exact:true}).fill('杭州的慢周末')
 await page.getByLabel('目的地',{exact:true}).fill('杭州');await shot('create')
 await page.getByRole('button',{name:'＋ 创建空白行程',exact:true}).click()
 await page.locator('.compact-trip-board,.trip-board').waitFor()
 assert.ok(calls.some(x=>x.p==='/trips'&&x.method==='POST'&&JSON.parse(x.body).title==='杭州的慢周末'),'create trip request')
 if(await page.getByLabel('返回行程列表').isVisible())await page.getByLabel('返回行程列表').click()
 await nav.getByRole('button',{name:'旅行',exact:true}).click();await page.locator('.travel-book').first().waitFor()
 await page.getByLabel('打开行程 杭州的慢周末').click();await page.locator('.compact-trip-board,.trip-board').waitFor();await shot('trip-detail');assert.ok(calls.some(x=>x.p==='/trips/t0'),'opens selected trip')
 if(await page.getByLabel('返回行程列表').isVisible())await page.getByLabel('返回行程列表').click()
 await nav.getByRole('button',{name:'旅行',exact:true}).click()
 await firstBook.waitFor()
 const moves=await page.evaluate(()=>window.journeyMoves)
 if(motion==='reduce') assert.deepEqual(moves,[])
 else for(const type of ['next','previous','open','back','rise','lower']) assert.ok(moves.includes(type),type)
 await page.locator('.travel-resume').click()
 await page.getByRole('button',{name:'保存为我的行程'}).waitFor()
 await shot('save')
 await page.getByRole('button',{name:'保存为我的行程'}).click()
 await page.locator('.compact-trip-board,.trip-board').waitFor()
 assert.equal(await page.locator('.ai-workspace').isVisible(),false)
 assert.equal(calls.filter(x=>x.p==='/trips/import').length,1)
 if(await page.getByLabel('返回行程列表').isVisible())await page.getByLabel('返回行程列表').click()
 await nav.getByRole('button',{name:'旅行',exact:true}).click()
 await firstBook.waitFor()
 failTrips=true;await page.reload();await page.getByRole('button',{name:'重新加载',exact:true}).waitFor();await shot('error')
 failTrips=false;emptyTrips=true;await page.getByRole('button',{name:'重新加载',exact:true}).click();await page.getByText('第一本旅行册，等你翻开').waitFor();await shot('empty')
 if(motion==='reduce')assert.equal(await page.locator('.travel-home').evaluate(e=>getComputedStyle(e).animationName),'none')
 await page.goto(url+'?ledger_join=fixture-link')
 await page.getByRole('button',{name:'确认加入账本',exact:true}).click()
 await page.locator('.ledger-total').waitFor()
 assert.equal(await page.getByRole('button',{name:'＋ 记一笔',exact:true}).count(),0,'shared viewer link opens correct book')
 assert.ok(calls.some(x=>x.p==='/ledger/join'&&JSON.parse(x.body).token==='fixture-link'))
 assert.deepEqual(errors,[])
 results.push({name,passed:true,navigation:true,draftPreserved:true,shortcutRequiresSend:true,history:true,ledgerViewer:true,tripOpen:true,errorRetry:true})
 console.log(name+': passed');await ctx.close()
}
await fs.writeFile(out+'/results.json',JSON.stringify(results,null,2))
} finally { await browser.close() }

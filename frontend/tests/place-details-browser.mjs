import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
const out='/tmp/tongyou-place-details-qa';await fs.mkdir(out,{recursive:true})
const title='合肥出发飞哈尔滨（太平机场），落地后前往中央大街'
const table='| 时段 | 地点与体验 | 交通与停留 | 参考费用（人均，当时） |\n| --- | --- | --- | --- |\n'+Array.from({length:7},(_,i)=>`| ${i?'下午':'上午'} | **合肥出发飞哈尔滨（太平机场）**，落地后进城 | 机场 → 中央大街，约 40–60 分钟 | 机票 1200–2000 元；机场进城 25–100 元 |`).join('\n')
try{for(const [name,width,height,dark] of [['desktop',1500,840,false],['mobile',390,844,false],['small-dark',320,720,true]]){
 const context=await browser.newContext({viewport:{width,height},colorScheme:dark?'dark':'light',reducedMotion:'reduce'})
 await context.addInitScript(()=>localStorage.setItem('travel_token','fixture'))
 await context.route('https://webapi.amap.com/**',r=>r.abort())
 await context.route('**/travel/api/**',async r=>{
  const path=new URL(r.request().url()).pathname.replace('/travel/api','');let data=[]
  const stop={id:'s1',day:1,order_no:0,name:title,start_time:'15:55',stay_min:120,note:'**出行提示**\n\n- 提前到达机场\n- 落地后乘机场巴士\n\n[机场资料](https://example.com)',location:'',transport:'飞机',ticket_price:1000,tags:[],nav:null}
  const trip={id:'t0',title:'延吉 + 哈尔滨 5 日',destination:'哈尔滨 延吉',days:5,role:'owner',updated_at:'v1',start_date:'2026-11-14',members:[{username:'demo',role:'owner'}],stops:[stop],day_plans:[],day_titles:{}}
  if(path==='/auth/me')data={username:'demo',is_admin:false}
  else if(path==='/trips')data=[trip]
  else if(path==='/trips/t0')data=trip
  else if(path.endsWith('/details'))data={status:'unavailable',description:stop.note,description_source:'行程说明',guide_excerpt:table,photos:[],facts:[]}
  else if(path.includes('unread'))data={count:0,unread:0}
  else if(path.endsWith('/issues'))data={issues:[],ticket_total:0}
  else if(path.includes('expenses/summary'))data={count:0,total:0,by_category:{},per_person:[],transfers:[]}
  else if(path.includes('day-cities'))data={cities:{},overnight:{}}
  else if(path==='/onboarding')data={trending:[],questions:[]}
  else if(path==='/onboarding/covers')data={covers:{}}
  await r.fulfill({contentType:'application/json',body:JSON.stringify(data)})
 })
 const p=await context.newPage();p.setDefaultTimeout(10000);const errors=[];p.on('pageerror',e=>errors.push(e.message))
 await p.goto(process.env.PLACE_QA_URL||'http://127.0.0.1:4190/travel/#trips=t0')
 await p.getByLabel('查看景点 '+title).click();await p.locator('.place-detail table').waitFor()
 assert.equal(await p.locator('.place-detail thead th').count(),4)
 assert.equal(await p.locator('.place-detail tbody tr').count(),7)
 assert.equal(await p.locator('.place-markdown li').count(),2)
 assert.ok(await p.locator('.place-detail strong').count()>0)
 const panel=p.locator('.compact-trip-sheet'),heading=panel.locator('header h2'),close=p.getByLabel('关闭行程操作')
 const checkHeader=async()=>{const bounds=await panel.boundingBox(),h=await heading.boundingBox();assert.ok(h.y>=bounds.y&&h.y+h.height<=bounds.y+bounds.height,'whole heading visible');assert.ok(await close.isVisible());assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page overflow')}
 await checkHeader();await p.screenshot({path:`${out}/${name}.png`})
 await p.locator('.place-detail').evaluate(e=>e.scrollTop=e.scrollHeight)
 await checkHeader();assert.ok(await close.isEnabled());await close.click();await panel.waitFor({state:'detached'})
 assert.deepEqual(errors,[]);await context.close();console.log(`${name}: table, title, scrolling and close passed`)
}}finally{await browser.close()}

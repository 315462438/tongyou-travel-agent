// Uses the real React UI with controlled APIs to exercise editing, conflicts and retries.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
const out='/tmp/tongyou-quick-edit-qa';await fs.mkdir(out,{recursive:true})
const results=[]
try {for(const [name,width,dark] of [['desktop',1280,false],['mobile',390,false],['mobile-dark',390,true],['small',320,false],['desktop-dark',1280,true]]) {
  if(process.env.QA_CASE&&process.env.QA_CASE!==name)continue
  const ctx=await browser.newContext({viewport:{width,height:1000},colorScheme:dark?'dark':'light',reducedMotion:'reduce'})
  await ctx.addInitScript(()=>localStorage.setItem('travel_token','fixture'))
  const stop=(id,name,day,start_time)=>({id,name,day,start_time,order_no:0,note:'沿着江边慢慢走',location:'',transport:'',stay_min:null,ticket_price:null,tags:['no_location'],nav:null})
  const trip={id:'t0',title:'武汉周末 · 交互预览',destination:'武汉',days:3,role:'owner',start_date:'2026-11-14',budget:null,source_conversation_id:'',ai_status:null,ai_review:'',updated_at:'v0',members:[{username:'demo',role:'owner',online:true},{username:'friend',role:'editor',online:true}],day_plans:[],day_titles:{1:'江城的慢周末'},stops:[stop('s1','黄鹤楼',1,'09:00'),stop('s2','户部巷',1,'12:00'),stop('s3','东湖',2,'')]}
  let revision=0,failPatch=false,loseApply=false,applied=null,patches=0,applyCalls=0
  const touch=()=>trip.updated_at='v'+(++revision)
  await ctx.route('https://webapi.amap.com/**',r=>r.abort())
  await ctx.route('**/travel/api/**',async r=>{
    const req=r.request(),path=new URL(req.url()).pathname.replace('/travel/api','');let data=[]
    const send=(body,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(body)})
    if(path==='/auth/me')data={username:'demo',display_name:'预览用户',is_admin:false}
    else if(path==='/trips')data=[trip]
    else if(path==='/trips/t0')data=trip
    else if(path.match(/^\/trips\/t0\/stops\/s\d+$/)&&req.method()==='PATCH'){
      patches++;if(failPatch){failPatch=false;return r.abort()}
      const s=trip.stops.find(s=>path.endsWith('/'+s.id)),body=req.postDataJSON()
      if(Object.entries(body.expected).some(([k,v])=>s[k]!==v))return send({detail:{message:'这项安排已被修改，你的输入已保留',current:s}},409)
      const {expected:_expected,...changes}=body;Object.assign(s,changes);touch();data=s
    }else if(path==='/trips/t0/quick-plan')data={id:'d1',notice:'未明确的时间已留空，请核对后加入',items:[{name:'江滩',day:1,start_time:'',note:'下午'},{name:'湖北省博物馆',day:2,start_time:'',note:''}]}
    else if(path==='/trips/t0/quick-plan/d1/apply'){
      applyCalls++;if(!applied){applied=req.postDataJSON().items.map((s,i)=>({...stop('s'+(10+i),s.name,s.day,s.start_time),note:s.note}));trip.stops.push(...applied);touch()}
      if(loseApply){loseApply=false;return r.abort()}
      data={ok:true,stops:applied,replayed:applyCalls>1}
    }else if(path.includes('unread'))data={count:0,unread:0}
    else if(path.endsWith('/issues'))data={issues:[],ticket_total:0}
    else if(path.includes('day-cities'))data={cities:{},overnight:{}}
    else if(path.includes('expenses/summary'))data={count:0,total:0,by_category:{},per_person:[],transfers:[]}
    else if(path==='/onboarding')data={trending:[],questions:[]}
    else if(path==='/onboarding/covers')data={covers:{}}
    return send(data)
  })
  const page=await ctx.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(process.env.TRIP_QUICK_QA_URL||'http://127.0.0.1:4190/travel/')
  await page.getByLabel('打开行程 武汉周末 · 交互预览').click()
  await page.getByLabel('修改开始时间 黄鹤楼').waitFor()
  await page.screenshot({path:`${out}/${name}.png`,animations:'disabled'})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page must not overflow horizontally')
  await page.getByLabel('修改开始时间 黄鹤楼').click()
  const time=page.getByRole('textbox',{name:'开始时间 黄鹤楼',exact:true})
  await time.fill('10:30');await time.press('Escape');assert.equal(patches,0,'escape cancels without saving')
  await page.getByLabel('修改开始时间 黄鹤楼').click();await time.fill('1030')
  await time.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true});assert.equal(patches,0,'IME does not submit')
  trip.stops[0].note='同伴改了备注';touch();await page.waitForTimeout(2800)
  assert.equal(await time.inputValue(),'1030','poll does not replace active input')
  await time.press('Enter');await page.getByLabel('修改开始时间 黄鹤楼').waitFor()
  assert.equal(trip.stops[0].start_time,'10:30');assert.equal(trip.stops[0].note,'同伴改了备注')
  const field=page.locator('.trip-inline-start_time').filter({has:page.getByLabel('修改开始时间 黄鹤楼')})
  await field.getByRole('button',{name:'撤销',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.trip-inline-start_time .trip-inline-value')?.textContent.includes('09:00'))
  assert.equal(trip.stops[0].start_time,'09:00')
  // A concurrent same-field save must retain local text and ask for an explicit decision.
  await page.getByLabel('修改开始时间 黄鹤楼').click();await time.fill('11:00')
  trip.stops[0].start_time='12:30';touch();await time.press('Enter')
  await page.getByText('当前内容：12:30').waitFor();assert.equal(await time.inputValue(),'11:00')
  await page.getByRole('button',{name:'保存我的内容',exact:true}).click()
  await page.getByLabel('修改开始时间 黄鹤楼').waitFor();assert.equal(trip.stops[0].start_time,'11:00')
  // Failed saves retain a multiline note and can be retried.
  await page.getByLabel('修改备注 黄鹤楼').click();const note=page.getByRole('textbox',{name:'备注 黄鹤楼',exact:true})
  await note.fill('带水\n留点时间拍照');failPatch=true;await note.press('Control+Enter')
  await page.getByText('网络连接失败，输入已保留，请重试').waitFor()
  assert.equal(await note.inputValue(),'带水\n留点时间拍照');await page.getByRole('button',{name:'重试',exact:true}).click()
  await page.getByLabel('修改备注 黄鹤楼').waitFor();assert.equal(trip.stops[0].note,'带水\n留点时间拍照')
  // Undo cannot silently erase somebody else's subsequent edit.
  trip.stops[0].note='同伴又修改了';touch()
  await page.locator('.trip-inline-note').filter({has:page.getByLabel('修改备注 黄鹤楼')}).getByRole('button',{name:'撤销',exact:true}).click()
  await page.getByText('这项安排已被修改，你的输入已保留').waitFor();assert.equal(trip.stops[0].note,'同伴又修改了')
  // Move happens in the shared itinerary; undo remains accessible after the row leaves this day.
  await page.getByLabel('更多操作 黄鹤楼').click()
  await page.getByLabel('移动 黄鹤楼 到其他天').selectOption('2')
  await page.getByText('「黄鹤楼」已移到第 2 天').waitFor();await page.getByRole('button',{name:'撤销移动'}).click()
  await page.getByLabel('修改开始时间 黄鹤楼').waitFor();assert.equal(trip.stops[0].day,1)
  const toggle=page.getByRole('button',{name:/快速添加安排/})
  if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click()
  await page.getByLabel('想添加的安排').fill('下午去江滩，第二天去湖北省博物馆')
  const count=trip.stops.length
  await page.getByRole('button',{name:'生成草稿',exact:true}).click()
  await page.getByLabel('草稿1地点').waitFor();assert.equal(trip.stops.length,count,'drafting must not write itinerary')
  await page.getByLabel('移除草稿2').click();assert.equal(await page.getByLabel('草稿2地点').count(),0)
  assert.equal(trip.stops.length,count,'removing a draft must not change the itinerary')
  await page.getByRole('button',{name:'返回修改原话',exact:true}).click()
  assert.equal(await page.getByLabel('想添加的安排').inputValue(),'下午去江滩，第二天去湖北省博物馆')
  await page.getByRole('button',{name:'生成草稿',exact:true}).click();await page.getByLabel('草稿2地点').waitFor()
  await page.getByLabel('草稿1地点').fill('汉口江滩');await page.getByLabel('草稿1时间').fill('15:00')
  await page.screenshot({path:`${out}/${name}-draft.png`,animations:'disabled'})
  loseApply=true;await page.getByRole('button',{name:'确认加入 2 项'}).click()
  await page.getByRole('button',{name:'确认加入 2 项'}).waitFor({state:'visible'})
  await page.waitForFunction(()=>!document.querySelector('.trip-quick-add footer button:last-child')?.disabled)
  await page.getByRole('button',{name:'确认加入 2 项'}).click()
  await page.getByText('已加入 2 项安排，位置可在地图中补充').waitFor()
  assert.equal(trip.stops.length,count+2,'retry after lost response must not duplicate stops')
  assert.equal(applied[0].name,'汉口江滩');assert.equal(applyCalls,2);assert.deepEqual(errors,[])
  results.push({name,passed:true});console.log(`${name}: passed`);await ctx.close()
}}finally{await fs.writeFile(out+'/results.json',JSON.stringify(results,null,2));await browser.close()}

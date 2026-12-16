import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
const out='/tmp/tongyou-footprints-qa';await fs.mkdir(out,{recursive:true})
try{for(const [name,width,dark] of [['desktop',1280,false],['mobile',390,false],['small-dark',320,true],['no-webgl',390,false]]){
 const ctx=await browser.newContext({viewport:{width,height:900},colorScheme:dark?'dark':'light',reducedMotion:'reduce'})
 await ctx.addInitScript(()=>localStorage.setItem('travel_token','fixture'))
 if(name==='no-webgl')await ctx.addInitScript(()=>{const old=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return String(kind).includes('webgl')?null:old.call(this,kind,...args)}})
 const city={city:'武汉',country_code:'CN',country:'中国',region:'湖北省',geoname_id:1791247,latitude:30.58,longitude:114.27}
 const trip={id:'t0',title:'武汉三天',destination:'武汉',days:3,role:'owner',updated_at:'1',start_date:'2026-10-01',members:[{username:'demo',role:'owner'}],stops:[],day_plans:[],day_titles:{}}
 const book={id:'b0',title:'旅行花费',role:'owner',count:0,target_currency:'CNY',totals:{},by_category:[],entries:[]}
 let visits=[],footWrites=0,tripWrites=0,billWrites=0,failFoot=true,failRead=true
 await ctx.route('https://webapi.amap.com/**',r=>r.abort())
 await ctx.route('**/travel/api/**',async r=>{
  const req=r.request(),path=new URL(req.url()).pathname.replace('/travel/api','');let data=[]
  const send=(data,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(path==='/auth/me')data={username:'demo',display_name:'测试用户',is_admin:false}
  else if(path==='/footprints/cities')data={cities:[city],notice:'请选择正确的国家和行政区'}
  else if(path==='/footprints')data={visits,city_count:visits.length,country_count:visits.length?1:0,visit_count:visits.length}
  else if(path.startsWith('/footprints/')&&req.method()==='PUT'){
    footWrites++;if(failFoot){failFoot=false;return send({detail:'网络暂时异常，输入已保留'},503)}
    const b=req.postDataJSON();visits=[{...b,version:1}];data=visits[0]
  }else if(path.startsWith('/footprints/')&&req.method()==='DELETE'){visits=[];data={ok:true}}
  else if(path==='/trips')data=[trip]
  else if(path==='/trips/t0')data=trip
  else if(path.endsWith('/screenshot-draft')){
    assert.ok(req.postDataJSON().image);if(failRead){failRead=false;return send({detail:'截图暂时没识别成功'},502)}
    data=path.startsWith('/trips')?{id:'draft1',items:[{name:'酒店入住',day:null,start_time:'15:00',note:'截图日期 10月2日'}],notice:'请核对日期'}:{drafts:[{id:'entry1',title:'早餐店',amount:'25.00',currency:'',currency_guessed:true,category:'餐饮',spent_at:'',note:''}],notice:'请补齐币种和日期',dropped:0}
  }else if(path.endsWith('/quick-plan/draft1/apply')){tripWrites++;data={stops:[{id:'new',...req.postDataJSON().items[0]}]}}
  else if(path==='/ledger')data=[book]
  else if(path==='/ledger/b0')data=book
  else if(path.endsWith('/entries/batch')){billWrites++;const d=req.postDataJSON().entries[0];assert.equal(d.currency,'CNY');assert.equal(d.spent_at,'2026-10-02');data={entries:[]}}
  else if(path.endsWith('/conversion'))data={target_currency:'CNY',total_minor:0,stale:false,source:'test',fetched_at:'',missing:[],items:[]}
  else if(path.includes('unread'))data={count:0,unread:0}
  else if(path.endsWith('/issues'))data={issues:[],ticket_total:0}
  else if(path.includes('expenses/summary'))data={count:0,total:0,by_category:{},per_person:[],transfers:[]}
  else if(path.includes('day-cities'))data={cities:{},overnight:{}}
  else if(path==='/onboarding')data={trending:[],questions:[]}
  else if(path==='/onboarding/covers')data={covers:{}}
  return send(data)
 })
 const page=await ctx.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept())
 const base=process.env.FOOTPRINT_QA_URL||'http://127.0.0.1:4190/travel/'
 await page.goto(base);await page.reload()
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'我的',exact:true}).click()
 const account=page.getByRole('region',{name:'我的账户'});await account.getByText('更多工具与设置',{exact:true}).click();await account.getByRole('button',{name:'旅行足迹',exact:true}).click()
 const panel=page.getByRole('dialog',{name:'旅行足迹'});await panel.getByRole('button',{name:'记录一次到访'}).click()
 await panel.getByLabel('搜索城市').fill('武汉');await panel.getByRole('button',{name:'查找城市'}).click();await panel.getByRole('button',{name:'武汉 湖北省 · 中国'}).click()
 await panel.getByLabel('实际到访日期').fill('2026-10-02');await panel.getByLabel('留下一个小记忆').fill('第一次坐轮渡')
 assert.equal(footWrites,0)
 await panel.getByRole('button',{name:'确认去过，保存足迹'}).click();await panel.getByRole('alert').filter({hasText:'网络暂时异常'}).waitFor()
 assert.equal(await panel.getByLabel('留下一个小记忆').inputValue(),'第一次坐轮渡')
 await panel.getByRole('button',{name:'确认去过，保存足迹'}).click();await panel.getByRole('heading',{name:'武汉',exact:true}).waitFor()
 await panel.getByRole('button',{name:'在地球上看足迹'}).click()
 await page.waitForFunction(()=>document.querySelector('.footprint-globe canvas')||document.body.textContent.includes('当前设备无法显示地球'),{},{timeout:30000}).catch(async e=>{await page.screenshot({path:`${out}/${name}-failed.png`});console.log('errors',errors,'body',(await page.locator('body').innerText()).slice(-2500));throw e})
 assert.ok(await panel.locator('.footprint-visits').isVisible());await page.screenshot({path:`${out}/${name}-footprint.png`})
 await panel.getByRole('button',{name:'编辑',exact:true}).click();await panel.getByLabel('留下一个小记忆').fill('修改后的记忆');await panel.getByRole('button',{name:'确认去过，保存足迹'}).click()
 await panel.getByText('修改后的记忆',{exact:true}).waitFor();await panel.getByRole('button',{name:'删除',exact:true}).click();await panel.getByText('你的故事，从一座城市开始',{exact:true}).waitFor()
 await panel.getByRole('button',{name:'完成',exact:true}).click()
 if(name==='no-webgl'){assert.deepEqual(errors,[]);console.log('no-webgl: footprint list and fallback passed');await ctx.close();continue}
 await page.goto(base+'#trips=t0');await page.reload()
 const quick=page.getByRole('region',{name:'快速添加安排'})
 if(await quick.getByRole('button',{name:'快速添加安排'}).getAttribute('aria-expanded')==='false')await quick.getByRole('button',{name:'快速添加安排'}).click()
 const file={name:'receipt.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9x0AAAAASUVORK5CYII=','base64')}
 await quick.getByLabel('选择截图',{exact:true}).setInputFiles(file);assert.equal(tripWrites,0)
 await quick.getByRole('button',{name:'识别这张截图'}).click();await quick.getByRole('alert').waitFor()
 await quick.getByRole('button',{name:'识别这张截图'}).click();await quick.getByLabel('草稿1地点').waitFor();assert.equal(tripWrites,0)
 await quick.getByRole('button',{name:'确认加入 1 项'}).click();assert.equal(tripWrites,0)
 await quick.getByLabel('草稿1日期').selectOption('2');await quick.getByLabel('草稿1地点').fill('湖畔酒店入住')
 await page.screenshot({path:`${out}/${name}-trip-draft.png`});await quick.getByRole('button',{name:'确认加入 1 项'}).click();await quick.getByRole('status').waitFor();assert.equal(tripWrites,1)
 await page.goto(base);await page.reload()
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'记账',exact:true}).click()
 await page.getByRole('button').filter({has:page.getByRole('heading',{name:'旅行花费'})}).click()
 const ledger=page.getByRole('region',{name:'一句话记账'});await ledger.getByLabel('选择截图',{exact:true}).setInputFiles(file)
 await ledger.getByRole('button',{name:'识别这张截图'}).click();await ledger.getByLabel('金额',{exact:true}).waitFor();assert.equal(billWrites,0)
 assert.ok(await ledger.getByRole('button',{name:'确定，记上 1 笔'}).isDisabled())
 await ledger.getByLabel('币种',{exact:true}).selectOption('CNY');await ledger.getByLabel('日期',{exact:true}).fill('2026-10-02')
 await page.screenshot({path:`${out}/${name}-bill-draft.png`});await ledger.getByRole('button',{name:'确定，记上 1 笔'}).click();await ledger.getByRole('status').waitFor();assert.equal(billWrites,1)
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page overflow')
 assert.deepEqual(errors,[]);console.log(name+': footprint CRUD/retry/globe, trip and ledger screenshot confirmation passed');await ctx.close()
}}finally{await browser.close()}

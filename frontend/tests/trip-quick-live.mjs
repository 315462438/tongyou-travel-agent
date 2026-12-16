// Requires isolated preview_trip_quick.py and a Vite dev server; writes only sample data.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
await fs.mkdir('/tmp/tongyou-quick-edit-qa',{recursive:true})
const url=process.env.TRIP_QUICK_PREVIEW_URL||'http://127.0.0.1:4190/travel/api/preview/start'
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
try{
const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
await p.goto(url);await p.getByLabel('修改开始时间 黄鹤楼').waitFor();
await p.screenshot({path:'/tmp/tongyou-quick-edit-qa/live-desktop.png'});
await p.getByLabel('修改地点名称 黄鹤楼').click();const name=p.getByRole('textbox',{name:'地点名称 黄鹤楼',exact:true});await name.fill('黄鹤楼公园');await name.press('Tab');await p.getByLabel('修改地点名称 黄鹤楼公园').waitFor();
await p.locator('.trip-inline-name').filter({has:p.getByLabel('修改地点名称 黄鹤楼公园')}).getByRole('button',{name:'撤销',exact:true}).click();await p.getByLabel('修改地点名称 黄鹤楼').waitFor();
await p.getByLabel('想添加的安排').fill('第三天上午9点去湖北省博物馆，下午去昙华林散步');await p.getByRole('button',{name:'生成草稿',exact:true}).click();await p.getByLabel('草稿1地点').waitFor({timeout:95000});
assert.equal(await p.getByLabel('草稿1日期').inputValue(),'3');assert.equal(await p.getByLabel('草稿1时间').inputValue(),'09:00');assert.equal(await p.getByLabel('草稿2时间').inputValue(),'');
await p.screenshot({path:'/tmp/tongyou-quick-edit-qa/live-draft.png'});
await p.getByRole('button',{name:'确认加入 2 项'}).click();await p.getByText('已加入 2 项安排，位置可在地图中补充').waitFor();
assert.deepEqual(errors,[]);console.log('Live SQLite + real LLM: rename / blur save / undo / draft / batch commit passed');
const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),mp=await mobile.newPage();await mp.goto(url);await mp.getByLabel('修改开始时间 黄鹤楼').waitFor();await mp.screenshot({path:'/tmp/tongyou-quick-edit-qa/live-mobile.png'});
await mp.getByLabel('修改开始时间 黄鹤楼').click();await mp.getByRole('textbox',{name:'开始时间 黄鹤楼',exact:true}).fill('10:30');await mp.screenshot({path:'/tmp/tongyou-quick-edit-qa/live-edit.png'});await mp.getByRole('textbox',{name:'开始时间 黄鹤楼',exact:true}).press('Escape');
}finally{await browser.close()}

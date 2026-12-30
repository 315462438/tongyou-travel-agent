// 对话页分层：正文铺在底色上，顶栏与输入框各差一个色阶。示例对话、模拟接口，不连真实账号。
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
const out = process.env.AI_QA_OUTPUT || '/tmp/tongyou-ai-surface'
const shotsOnly = process.env.AI_QA_SHOTS_ONLY === '1'
await fs.mkdir(out, { recursive: true })
const guide = `# 合肥 2 日行程\n\n两片区分天走，市区内不折返。\n\n## Day 1 老城烟火\n\n| 时间 | 地点 | 交通 | 人均 |\n| --- | --- | --- | --- |\n| 上午 | 逍遥津公园 | 地铁 | 0 |\n| 下午 | 淮河路步行街 | 步行 | 60 |\n\n> 周一部分展馆闭馆。\n\n- 合肥一日游最佳路线推荐\n- 合肥有哪些景点推荐`
const messages = [
  { id: 'u1', role: 'user', content: '合肥两天怎么玩，想吃本地菜' },
  { id: 'q1', role: 'assistant', content: '合肥适合按「老城烟火 + 政务区文艺」两片区分天走。\n\n天数确认后我再细化到店。', meta: { preliminary: true } },
  { id: 'a1', role: 'assistant', content: guide, meta: { sources: [{ title: '高德', url: 'https://lbs.amap.com/' }, { title: '去哪儿', url: 'https://touch.go.qunar.com/a' }], preference: { destination: '合肥', days: 2 } } },
]
// 第二个对话：把其余会出现在对话里的卡片和按钮各放一个，专查「白卡放在白底上看不见边」
const nav = { google: 'https://maps.google.com/', amap: 'https://uri.amap.com/', apple: 'https://maps.apple.com/', domestic: true }
const parts = [
  { id: 'p1', role: 'user', content: '春熙路附近住哪' },
  { id: 'p2', role: 'progress', content: '这个来源要登录', meta: { confirm: { id: 'k1', question: '要登录后读取吗？', source: { title: '示例来源', domain: 'example.org' } } } },
  { id: 'p3', role: 'progress', content: '请扫码登录', meta: { handoff: { site: 'demo', site_name: '示例站点', url: 'https://example.org/', mode: 'local' } } },
  { id: 'p4', role: 'progress', content: '这个问题适合深度推理', meta: { hint: 'deep_reasoning', hint_prompt: '对比成都和重庆' } },
  { id: 'p5', role: 'assistant', content: '这几个地方都合适：', meta: { candidates: [{ name: '成都', reason: '吃得好', tag: '美食' }, { name: '重庆', reason: '夜景好', tag: '夜景' }] } },
  { id: 'p6', role: 'assistant', content: '预算', meta: { budget: { currency: 'CNY', headcount: 2, total: 800, group_total: 1600, by_category: [{ category: '住宿', amount: 500, pct: 62 }, { category: '餐饮', amount: 300, pct: 38 }], by_day: [{ day: 1, amount: 400 }, { day: 2, amount: 400 }], shared: 0, items: [{ category: '住宿', name: '酒店', day: 1, amount: 500, note: '' }, { category: '餐饮', name: '火锅', day: 2, amount: 300, note: '' }], reservations: [{ name: '博物馆', channel: '官网', advance: '3 天', note: '' }], notes: ['价格会变'] } } },
  { id: 'p7', role: 'user', content: '推荐几家酒店' },
  { id: 'p8', role: 'assistant', content: '- 全季酒店：近太古里 [1]\n- 亚朵酒店：新开业 [2]', reasoning: '先看位置，再看价格', meta: {
    direct: true, sources: messages[2].meta.sources, suggestions: ['帮我看全季的价格', '带爸妈住哪家好', '多久能到太古里'],
    memories_used: [{ kind: 'memory', type: '住宿', content: '喜欢安静' }], memories_saved: [{ op: 'add', type: '同行', content: '带爸妈' }],
    artifacts: [{ name: '行程.xlsx', size: 2048, url: '/artifacts/a' }],
    places: [{ name: '全季酒店(成都春熙路太古里店)', address: '锦江区下东大街段19号', image: '', nav }, { name: '亚朵酒店', address: '大慈寺路', image: '', nav }] } },
]
const page_ = async (name, width, height, scheme, snow) => {
  const label = snow === 'off' ? scheme : 'snow'
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce', deviceScaleFactor: 1 })
  await ctx.addInitScript((snow) => { localStorage.setItem('travel_token', 'fixture'); localStorage.setItem('travel_winter_snow_v1', snow) }, snow)
  await ctx.route('**/travel/api/**', (route) => {
    const p = new URL(route.request().url()).pathname
    let data = []
    if (p.endsWith('/auth/me')) data = { username: 'demo', is_admin: true }
    else if (p.includes('unread')) data = { count: 0, unread: 0 }
    else if (p.endsWith('/onboarding')) data = { trending: [], questions: [] }
    else if (p.endsWith('/covers')) data = { covers: {} }
    else if (p.endsWith('/chat/conversations')) data = [{ id: 'c1', title: '合肥两天怎么玩', updated_at: '2026-12-30T08:00:00Z' }, { id: 'c2', title: '春熙路住哪', updated_at: '2026-12-29T08:00:00Z' }]
    else if (p.endsWith('/chat/c2/messages')) data = { messages: parts, running: false }
    else if (p.endsWith('/chat/c1/messages')) data = { messages, running: false }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  const page = await ctx.newPage()
  await page.goto(process.env.AI_QA_URL || 'http://127.0.0.1:4185/travel/')
  await page.getByLabel('问 AI', { exact: true }).click()
  await page.waitForSelector('.ai-workspace .hero')
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/${name}-${label}-empty.png` })
  await page.getByRole('button', { name: '历史', exact: true }).click()
  await page.getByText('合肥两天怎么玩').first().click()
  await page.waitForSelector('.ai-workspace .composer')
  await page.waitForTimeout(600)
  await page.locator('.ai-workspace .thread').evaluate((e) => { e.scrollTop = 0 })
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${out}/${name}-${label}-top.png` })
  await page.locator('.ai-workspace .thread').evaluate((e) => { e.scrollTop = e.scrollHeight })
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${out}/${name}-${label}.png` })
  return { ctx, page }
}
try {
  for (const [name, width, height] of [['desktop', 1440, 860], ['mobile', 390, 844]]) await Promise.all([['light', 'off'], ['dark', 'off'], ['light', 'on']].map(async ([scheme, snow]) => {
    const { ctx, page } = await page_(name, width, height, scheme, snow)
    const label = `${name}/${snow === 'off' ? scheme : 'snow'}`
    if (!shotsOnly) await check(page, label, name === 'mobile')
    await page.getByRole('button', { name: '历史', exact: true }).click()
    await page.getByText('春熙路住哪').first().click()
    await page.waitForSelector('.ai-workspace .place-card')
    await page.locator('.ai-workspace .sources-toggle').last().click()
    await page.waitForTimeout(300)
    await page.locator('.ai-workspace .thread').evaluate((e) => { e.scrollTop = 0 })
    await page.screenshot({ path: `${out}/${name}-${label.split('/')[1]}-parts1.png` })
    await page.locator('.ai-workspace .budget-card').evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }))
    await page.waitForTimeout(100)
    await page.screenshot({ path: `${out}/${name}-${label.split('/')[1]}-budget.png` })
    await page.locator('.ai-workspace .thread').evaluate((e) => { e.scrollTop = e.scrollHeight })
    await page.waitForTimeout(150)
    await page.screenshot({ path: `${out}/${name}-${label.split('/')[1]}-parts2.png` })
    if (!shotsOnly) await checkEdges(page, label)
    await ctx.close()
    console.log(`${label} ok`)
  }))
} finally { await browser.close() }

async function check(page, label, mobile) {
  const r = await page.evaluate(() => {
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d')
    const rgb = (s) => { context.clearRect(0, 0, 1, 1); context.fillStyle = s; context.fillRect(0, 0, 1, 1); const p = [...context.getImageData(0, 0, 1, 1).data]; return [...p.slice(0, 3), p[3] / 255] }
    const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3])).concat(1)
    const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0)
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05)
    // 雪景的底是竖向渐变（WinterSnow.css 的 --winter-sky-bg），按元素所在高度取色
    const snow = document.documentElement.dataset.winterSnow === 'on', stops = [[0, [8, 19, 38]], [.52, [16, 36, 70]], [1, [24, 54, 97]]]
    const sky = (y) => { const f = Math.min(1, Math.max(0, y / innerHeight)), i = f < .52 ? 0 : 1, [a, ca] = stops[i], [b, cb] = stops[i + 1]; return ca.map((v, k) => v + (cb[k] - v) * (f - a) / (b - a)).concat(1) }
    const middle = (e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2 }
    const bg = (e, y = middle(e)) => { const base = snow ? sky(y) : [255, 255, 255, 1], chain = []; for (let n = e; n; n = n.parentElement) chain.unshift(n); return chain.reduce((b, n) => over(rgb(getComputedStyle(n).backgroundColor), b), base) }
    const $ = (s) => document.querySelector('.ai-workspace ' + s)
    const composer = $('.composer'), box = composer.getBoundingClientRect()
    // 量之前先滚到看得见的位置，否则雪景会按屏幕外的高度取错底色
    const show = (e) => { if ($('.thread').contains(e)) e.scrollIntoView({ block: 'center', behavior: 'instant' }) }
    const tone = (s) => { const e = $(s); show(e); const y = middle(e); return ratio(bg(e, y), bg($('.thread'), y)) } // 和同一高度的正文底色比
    const text = (s, pseudo) => { const e = $(s); show(e); const style = getComputedStyle(e, pseudo); return ratio(over(rgb(style.webkitTextFillColor || style.color), bg(e)), bg(e)) }
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    return {
      snow, tones: { header: tone('.journey-ai-header'), tabs: tone('.chat-tabs'), composer: tone('.composer'), bubble: tone('.msg-user > div'), next: tone('.next-steps') },
      text: { placeholder: text('.composer textarea', '::placeholder'), ...(getComputedStyle($('.composer-hint')).display === 'none' ? {} : { hint: text('.composer-hint') }), bubbleText: text('.msg-user > div'), badge: text('.preliminary-badge') },
      inside: [...composer.querySelectorAll('button,textarea')].every((e) => { const b = e.getBoundingClientRect(); return b.top >= box.top + 3 && b.bottom <= box.bottom - 3 && b.left >= box.left + 3 && b.right <= box.right - 3 }),
      gap: innerHeight - box.bottom,
      align: $('.msg-assistant').getBoundingClientRect().left - box.left,
      snowOverlaps: hit(document.querySelector('.winter-snow-trigger').getBoundingClientRect(), box),
      order: [...document.querySelectorAll('.ai-workspace .msg-assistant')].map((e) => e.classList.contains('is-preliminary')),
      badge: $('.preliminary-badge').textContent,
    }
  })
  for (const [k, v] of Object.entries(r.tones)) assert.ok(v >= 1.04 && v <= 1.8, `${label}: ${k} 与正文底色应差一个小色阶，实际 ${v.toFixed(3)}`)
  for (const [k, v] of Object.entries(r.text)) assert.ok(v >= 4.5, `${label}: ${k} 对比度 ${v.toFixed(2)}`)
  assert.ok(r.inside, `${label}: 输入框里的控件要留出内边距`)
  assert.ok(!r.snowOverlaps, `${label}: 雪花按钮压住了输入框`)
  if (!mobile) assert.ok(Math.abs(r.align) < 1.5, `${label}: 输入框和正文左边差 ${r.align}px`)
  // 手机：输入框贴底；雪景要让出底部的圣诞树
  if (mobile) assert.ok(r.snow ? r.gap >= 88 && r.gap < 110 : r.gap < 24, `${label}: 输入框距底部 ${r.gap}px`)
  assert.deepEqual(r.order, [true, false]); assert.match(r.badge, /完整分析见下方/)
  console.log(label, JSON.stringify({ ...r.tones, ...r.text }, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v))
}

// 凡是圆角的框，底色或边框至少有一样要和它背后的颜色分得开；否则按钮只剩一行字
async function checkEdges(page, label) {
  const faint = await page.evaluate(() => {
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d')
    const rgb = (s) => { context.clearRect(0, 0, 1, 1); context.fillStyle = s; context.fillRect(0, 0, 1, 1); const p = [...context.getImageData(0, 0, 1, 1).data]; return [...p.slice(0, 3), p[3] / 255] }
    const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3])).concat(1)
    const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0)
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05)
    const base = document.documentElement.dataset.winterSnow === 'on' ? [16, 36, 70, 1] : [255, 255, 255, 1]
    const bg = (e) => { const chain = []; for (let n = e; n; n = n.parentElement) chain.unshift(n); return chain.reduce((b, n) => over(rgb(getComputedStyle(n).backgroundColor), b), base) }
    const out = new Set()
    for (const e of document.querySelectorAll('.ai-workspace *')) {
      const style = getComputedStyle(e), box = e.getBoundingClientRect()
      if (!box.width || !box.height || box.height < 20 || parseFloat(style.borderTopLeftRadius) < 6 || style.visibility === 'hidden') continue
      if (style.backgroundImage !== 'none' || /IMG|svg/i.test(e.tagName)) continue
      const line = rgb(style.borderTopColor), hasLine = parseFloat(style.borderTopWidth) > 0 && line[3] > 0, fill = rgb(style.backgroundColor)
      if (!hasLine && !fill[3]) continue // 本来就没打算画框
      const behind = bg(e.parentElement)
      const edge = Math.max(fill[3] ? ratio(bg(e), behind) : 1, hasLine ? ratio(over(line, behind), behind) : 1)
      if (edge < 1.05) out.add(`${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\s+/g, '.')} < ${e.parentElement.className} (${edge.toFixed(3)})`)
    }
    const go = document.querySelector('.ai-workspace .place-card-actions a'), contrast = ratio(rgb(getComputedStyle(go).color), bg(go))
    if (contrast < 4.5) out.add(`导航按钮文字对比度 ${contrast.toFixed(2)}`)
    return [...out]
  })
  assert.deepEqual(faint, [], `${label}: 这些框和背景分不开`)
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  SNOW_INTENSITY_ORDER,
  WINTER_SNOW_STORAGE_KEY,
  clearSnowdrift,
  createWinterSnowState,
  dedupeShelfRects,
  depositShelfSnow,
  depositSnow,
  readSnowEnabled,
  readSnowIntensity,
  relaxSnowdrift,
  resizeWinterSnowState,
  sampleDriftHeight,
  sampleShelfDriftHeight,
  setSnowIntensity,
  stepWinterSnow,
  summonSanta,
  sweepSnow,
  syncSnowShelves,
  targetFlakeCount,
  updateShelfPositions,
  writeSnowEnabled,
  writeSnowIntensity,
} from '../src/winterSnow.ts'

function seededRng(seed = 42) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

test('WS-01: 桌面端与移动端按视口采用不同雪花密度与积雪上限，并自带薄底雪', () => {
  const desktop = createWinterSnowState(1440, 900, { rng: seededRng(1) })
  assert.equal(desktop.compact, false)
  assert.equal(desktop.intensity, 'medium')
  assert.equal(desktop.maxDrift, 46)
  assert.equal(desktop.flakes.length, targetFlakeCount(1440, false, 'medium'))
  assert.ok(sampleDriftHeight(desktop, 720) > 2, '默认应有薄底雪，打开即可体验扫雪')

  const mobile = createWinterSnowState(390, 844, { rng: seededRng(2) })
  assert.equal(mobile.compact, true)
  assert.equal(mobile.maxDrift, 24)
  assert.equal(mobile.flakes.length, targetFlakeCount(390, true, 'medium'))
})

test('WS-02: 雪花落地堆积且受最大高度封顶，休止角松弛能平滑尖峰', () => {
  const state = createWinterSnowState(600, 400, { compact: false, seedDrift: false, rng: seededRng(3) })
  const f = state.flakes[0]
  f.x = 300
  f.y = 398
  f.vy = 60
  stepWinterSnow(state, 0.04, seededRng(4))
  assert.ok(sampleDriftHeight(state, 300) > 0, '雪花落到底部应增加对应位置积雪')
  assert.ok(state.flakes[0].y < 50, '落地后的雪花应从顶部重新生成')

  for (let i = 0; i < 400; i++) depositSnow(state, 300, 5)
  assert.ok(sampleDriftHeight(state, 300) <= state.maxDrift)

  state.drift.fill(0)
  const mid = Math.floor(state.drift.length / 2)
  state.drift[mid] = 30
  relaxSnowdrift(state, 4)
  assert.ok(state.drift[mid] < 30, '尖峰高度应下降')
  assert.ok(state.drift[mid - 1] > 0 && state.drift[mid + 1] > 0, '雪应向两侧滑落')
})

test('WS-03: 鼠标在空中划动吹偏附近雪花并留下微光尾迹，不误铲底部积雪', () => {
  const state = createWinterSnowState(1000, 700, { compact: false, rng: seededRng(5) })
  const f = state.flakes[0]
  f.x = 400
  f.y = 200
  f.vx = 0
  const beforeDrift = sampleDriftHeight(state, 400)

  const res = sweepSnow(state, 350, 200, 410, 200, seededRng(6))
  assert.equal(res.sweptVolume, 0)
  assert.ok(f.vx > 10, '空中雪花应被向右的鼠标风场吹偏')
  assert.equal(state.trails.length, 1, '应生成指针微光尾迹')
  assert.equal(sampleDriftHeight(state, 400), beforeDrift)
})

test('WS-04: 鼠标扫过底部积雪会铲低路径、推高前方雪埂并激起抛物线飞溅雪团', () => {
  const state = createWinterSnowState(1000, 700, { compact: false, seedDrift: false, rng: seededRng(7) })
  state.drift.fill(26)
  const beforePath = sampleDriftHeight(state, 500)
  const beforeBank = sampleDriftHeight(state, 560)

  const res = sweepSnow(state, 460, 685, 515, 685, seededRng(8))
  assert.ok(res.sweptVolume > 5, '扫雪应铲起显著雪量')
  assert.ok(res.spawnedBursts > 0, '扫雪应生成飞溅雪团粒子')
  assert.ok(sampleDriftHeight(state, 500) < beforePath, '被扫路径积雪应降低')
  assert.ok(sampleDriftHeight(state, 560) > beforeBank, '扫动前方雪埂应因推雪而堆高')
  assert.ok(state.bursts.some((b) => b.kind === 'snow' && b.vy < 0), '飞溅雪团应具有向上初速度')

  for (let i = 0; i < 60; i++) stepWinterSnow(state, 0.04, seededRng(9 + i))
  assert.ok(state.bursts.length < 40)
})

test('WS-05: 一键清雪同时归零底部与所有框体积雪，并生成飞雪粒子', () => {
  const state = createWinterSnowState(900, 600, { compact: false, seedDrift: false, rng: seededRng(10) })
  state.drift.fill(20)
  syncSnowShelves(state, [
    { id: 'card-1', left: 60, right: 420, top: 200, height: 200 },
    { id: 'card-2', left: 460, right: 820, top: 200, height: 200 },
  ], { rng: seededRng(101) })
  assert.ok(sampleShelfDriftHeight(state.shelves[0], 240) > 2)
  assert.ok(sampleShelfDriftHeight(state.shelves[1], 640) > 2)

  const cleared = clearSnowdrift(state, seededRng(11))
  assert.ok(cleared > 0)
  assert.equal(sampleDriftHeight(state, 450), 0)
  assert.equal(sampleShelfDriftHeight(state.shelves[0], 240), 0)
  assert.equal(sampleShelfDriftHeight(state.shelves[1], 640), 0)
  assert.ok(state.bursts.length > 0, '清雪应伴随飞雪效果')
})

test('WS-06: 圣诞老人自动定时起飞、沿途撒星尘，且支持手动召唤', () => {
  const state = createWinterSnowState(1000, 600, { compact: false, rng: seededRng(12) })
  assert.equal(state.santa.active, false)

  const rng = seededRng(13)
  for (let i = 0; i < 80; i++) stepWinterSnow(state, 0.045, rng)
  assert.equal(state.santa.active, true, '倒计时结束后圣诞老人应自动起飞')

  const burstsBefore = state.bursts.length
  for (let i = 0; i < 10; i++) stepWinterSnow(state, 0.04, rng)
  assert.ok(state.bursts.length > burstsBefore, '圣诞老人飞行时应拖出星尘或雪花尾迹')

  for (let i = 0; i < 400 && state.santa.active; i++) stepWinterSnow(state, 0.05, rng)
  assert.equal(state.santa.active, false, '飞出视口后圣诞老人应自动离场')
  assert.ok(state.santa.nextSpawnIn >= 30, '离场后应进入下一轮间隔倒计时')

  summonSanta(state, seededRng(14), 1)
  assert.equal(state.santa.active, true)
  assert.equal(state.santa.dir, 1)
})

test('WS-07: 鼠标划过圣诞老人附近触发彩蛋撒花并受冷却保护', () => {
  const state = createWinterSnowState(1000, 600, { compact: false, rng: seededRng(15) })
  summonSanta(state, seededRng(16), 1)
  state.santa.x = 400
  state.santa.y = 120

  const first = sweepSnow(state, 360, 120, 410, 120, seededRng(17))
  assert.equal(first.santaCheered, true)
  assert.ok(state.bursts.some((b) => b.kind === 'gift'), '彩蛋应撒出小礼盒粒子')

  const second = sweepSnow(state, 370, 120, 420, 120, seededRng(18))
  assert.equal(second.santaCheered, false)
})

test('WS-08: 窗口缩放重采样保留积雪形态并同步粒子上限', () => {
  const state = createWinterSnowState(1440, 900, { compact: false, seedDrift: false, rng: seededRng(19) })
  state.drift.fill(35)
  resizeWinterSnowState(state, 390, 844, seededRng(20))
  assert.equal(state.compact, true)
  assert.equal(state.maxDrift, 24)
  assert.ok(sampleDriftHeight(state, 195) <= 24 && sampleDriftHeight(state, 195) > 15)
  assert.ok(state.flakes.length <= 92)
})

test('WS-09: 开关持久化与 prefers-reduced-motion 兼容', () => {
  const store = new Map()
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
  }

  assert.equal(readSnowEnabled(storage, false), true)
  assert.equal(readSnowEnabled(storage, true), false)

  writeSnowEnabled(storage, true)
  assert.equal(store.get(WINTER_SNOW_STORAGE_KEY), 'medium')
  assert.equal(readSnowEnabled(storage, true), true, '用户显式开启时优先于 reduced-motion')

  writeSnowEnabled(storage, false)
  assert.equal(readSnowEnabled(storage, false), false)

  const brokenStorage = {
    getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') },
  }
  assert.equal(readSnowEnabled(brokenStorage, false), true)
  assert.doesNotThrow(() => writeSnowEnabled(brokenStorage, true))
})

test('WS-10: 画布层级高于 AI 工作区且不拦截事件，并同步圣诞冬夜主题与 CSS 规范', () => {
  const css = readFileSync(new URL('../src/components/WinterSnow.css', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const comp = readFileSync(new URL('../src/components/WinterSnow.tsx', import.meta.url), 'utf8')

  assert.match(css, /\.winter-snow-canvas\s*\{[\s\S]*pointer-events:\s*none;/, '雪景画布必须透传所有鼠标与触控事件')
  const zMatch = css.match(/\.winter-snow-canvas\s*\{[\s\S]*?z-index:\s*(\d+);/)
  assert.ok(zMatch, '雪景画布必须显式声明 z-index')
  const canvasZ = Number(zMatch[1])
  assert.ok(canvasZ > 180 && canvasZ < 240, `画布 z-index(${canvasZ}) 必须高于 AI 工作区(170)/历史页(180)且低于模态弹窗(240)`)

  assert.match(css, /html\[data-winter-snow='on'\]/, '应提供可开关的圣诞冬夜主题皮肤')
  assert.match(comp, /root\.dataset\.winterSnow\s*=\s*'on'/, '组件应根据开关同步 data-winter-snow 属性')
  assert.match(comp, /\.travel-book/, '应显式支持我的旅行卡片积雪')
  assert.match(comp, /\.travel-destination/, '应显式支持下一站灵感卡片积雪')
  assert.match(comp, /elementsFromPoint/, '应做顶层遮挡校验避免底层页面卡片穿模')
  assert.match(app, /import WinterSnow from '\.\/components\/WinterSnow'/)
  assert.match(app, /<WinterSnow\s*\/>/)
  assert.match(comp, /\{ passive: true \}/, '全局指针移动监听应保持 passive 避免拖慢滚动')

  for (const [, px] of css.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    assert.ok(parseFloat(px) >= 11, `WinterSnow.css 字号不得低于 11px，发现 ${px}px`)
  }
  for (const [, px] of css.matchAll(/backdrop-filter:\s*blur\((\d+)px\)/g)) {
    assert.ok(Number(px) < 8, `WinterSnow.css 不得绕过 --glass-k 硬编码大模糊: ${px}px`)
  }
})

test('WS-11: 输入框/卡片承雪平台支持初始雪帽、保留积雪与飘雪真实落顶堆积', () => {
  const state = createWinterSnowState(1280, 800, { compact: false, seedDrift: false, rng: seededRng(21) })
  syncSnowShelves(state, [{ id: 'launchpad', left: 300, right: 980, top: 260, height: 180 }], { rng: seededRng(22) })
  assert.equal(state.shelves.length, 1)
  const shelf = state.shelves[0]
  assert.equal(shelf.drift[0], 0, '雪帽左端应自然收尾')
  assert.equal(shelf.drift[shelf.drift.length - 1], 0, '雪帽右端应自然收尾')
  assert.ok(sampleShelfDriftHeight(shelf, 640) > 2, '新出现的框体应自带薄雪帽')

  depositShelfSnow(shelf, 640, 20)
  const thickened = sampleShelfDriftHeight(shelf, 640)
  syncSnowShelves(state, [{ id: 'launchpad', left: 300, right: 980, top: 290, height: 180 }], { rng: seededRng(23) })
  assert.equal(state.shelves[0].top, 290)
  assert.equal(sampleShelfDriftHeight(state.shelves[0], 640), thickened)

  const shelf2 = state.shelves[0]
  shelf2.drift.fill(0)
  const f = state.flakes[0]
  f.x = 640
  f.y = 289
  f.vy = 70
  stepWinterSnow(state, 0.04, () => 0.1)
  assert.ok(sampleShelfDriftHeight(shelf2, 640) > 0, '落到框顶边的雪花应增加平台积雪')
  for (let i = 0; i < 200; i++) depositShelfSnow(shelf2, 640, 4)
  assert.ok(sampleShelfDriftHeight(shelf2, 640) <= shelf2.maxDrift)
})

test('WS-12: 鼠标划过框体顶边可扫开雪帽并激起飞溅雪团', () => {
  const state = createWinterSnowState(1280, 800, { compact: false, seedDrift: false, rng: seededRng(24) })
  syncSnowShelves(state, [{ id: 'launchpad', left: 300, right: 980, top: 260, height: 180 }], { seedDrift: false })
  const shelf = state.shelves[0]
  for (let i = 1; i < shelf.drift.length - 1; i++) shelf.drift[i] = 14
  const before = sampleShelfDriftHeight(shelf, 540)

  const res = sweepSnow(state, 500, 255, 560, 255, seededRng(25))
  assert.ok(res.shelfSweptVolume > 2, '扫过框顶边应铲起平台积雪')
  assert.ok(res.spawnedBursts > 0, '扫框积雪应激起飞溅雪团')
  assert.ok(sampleShelfDriftHeight(shelf, 540) < before, '扫过的雪帽高度应明显降低')
})

test('WS-13: 同顶边套壳去重保留并排独立卡片，且按框体高度自适应积雪上限', () => {
  const deduped = dedupeShelfRects([
    { id: 'grid-wrapper', left: 40, right: 960, top: 200, height: 420 },
    { id: 'card-left', left: 40, right: 480, top: 200, height: 200 },
    { id: 'card-right', left: 520, right: 960, top: 202, height: 200 },
    { id: 'btn-create', left: 40, right: 160, top: 80, height: 44 },
  ], 1280, 900)

  const ids = deduped.map((r) => r.id)
  assert.ok(ids.includes('card-left') && ids.includes('card-right'), '并排两张卡片必须全部保留')
  assert.ok(!ids.includes('grid-wrapper'), '与卡片共享顶边的外层网格套壳应被去重剔除')

  const state = createWinterSnowState(1280, 900, { compact: false, rng: seededRng(26) })
  syncSnowShelves(state, deduped, { rng: seededRng(27) })
  const btn = state.shelves.find((s) => s.id === 'btn-create')
  const card = state.shelves.find((s) => s.id === 'card-left')
  assert.ok(btn && card)
  assert.ok(btn.maxDrift < card.maxDrift, '矮按钮的最大积雪上限应小于高卡片，保持视觉克制')
})

test('WS-14: 把上排卡片边缘的雪扫落出去，真实滚落到下排卡片顶上继续堆积', () => {
  const state = createWinterSnowState(1280, 900, { compact: false, seedDrift: false, rng: seededRng(28) })
  syncSnowShelves(state, [
    { id: 'top-card', left: 100, right: 420, top: 220, height: 180, inset: 0 },
    { id: 'bottom-card', left: 320, right: 640, top: 360, height: 180, inset: 0 },
  ], { seedDrift: false })

  const topCard = state.shelves[0]
  const bottomCard = state.shelves[1]
  for (let i = 1; i < topCard.drift.length - 1; i++) topCard.drift[i] = 15
  bottomCard.drift.fill(0)

  // 从上排卡片右侧边缘向外扫雪，触发边缘滑落
  const res = sweepSnow(state, 370, 215, 422, 215, seededRng(29))
  assert.ok(res.spilledOffEdge > 0, '将雪推过框体右边缘应触发边缘滑落')
  assert.ok(state.bursts.length > 0, '边缘滑落应产生下落雪团粒子')

  // 清掉空中无关雪花，专门验证滚落雪团落到下排卡片上堆积
  state.flakes = []
  for (let i = 0; i < 60; i++) {
    stepWinterSnow(state, 0.035, seededRng(30 + i))
  }
  let bottomSum = 0
  for (let i = 0; i < bottomCard.drift.length; i++) bottomSum += bottomCard.drift[i]
  assert.ok(bottomSum > 0, '从上排卡片扫落出来的雪团应真实落到下排卡片顶上堆积')
})

test('WS-15: 帧级位置同步紧跟页面滚动，滑出视口暂隐且保留积雪厚度', () => {
  const state = createWinterSnowState(1280, 900, { compact: false, seedDrift: false, rng: seededRng(31) })
  syncSnowShelves(state, [{ id: 'card', left: 100, right: 500, top: 240, height: 180, inset: 10 }], { rng: seededRng(32) })
  const before = sampleShelfDriftHeight(state.shelves[0], 300)

  updateShelfPositions(state, new Map([['card', { left: 100, right: 500, top: 340, visible: true }]]))
  assert.equal(state.shelves[0].top, 340)
  assert.equal(state.shelves[0].visible, true)
  assert.equal(sampleShelfDriftHeight(state.shelves[0], 300), before)

  updateShelfPositions(state, new Map([['card', { left: 100, right: 500, top: -80, visible: false }]]))
  assert.equal(state.shelves[0].visible, false)
  assert.equal(sampleShelfDriftHeight(state.shelves[0], 300), before, '滑出视口后再次滚回时积雪厚度不应丢失')
})

test('WS-16: 小雪/中雪/大雪粒子密度与半径严格递增，在线切换保留积雪与圣诞老人', () => {
  const lightCount = targetFlakeCount(1440, false, 'light')
  const mediumCount = targetFlakeCount(1440, false, 'medium')
  const heavyCount = targetFlakeCount(1440, false, 'heavy')
  assert.ok(lightCount < mediumCount && mediumCount < heavyCount, '小雪 < 中雪 < 大雪 粒子数量应严格递增')

  const state = createWinterSnowState(1440, 900, { intensity: 'heavy', seedDrift: false, rng: seededRng(40) })
  state.drift.fill(24)
  summonSanta(state, seededRng(41), 1)
  const heavyAvgR = state.flakes.reduce((s, f) => s + f.radius, 0) / state.flakes.length

  setSnowIntensity(state, 'light', seededRng(42))
  const lightAvgR = state.flakes.reduce((s, f) => s + f.radius, 0) / state.flakes.length
  assert.equal(state.intensity, 'light')
  assert.equal(state.flakes.length, lightCount)
  assert.ok(lightAvgR < heavyAvgR, '切到小雪后雪花平均半径应变小，减少视觉遮挡')
  assert.equal(sampleDriftHeight(state, 500), 24, '调小雪量不得清空已堆好的底部积雪')
  assert.equal(state.santa.active, true, '调雪量不得打断正在飞行的圣诞老人')

  setSnowIntensity(state, 'heavy', seededRng(43))
  assert.equal(state.flakes.length, heavyCount)
})

test('WS-17: 四档雪量存储持久化、兼容旧版 on 值，并具备物理拨档开关', () => {
  assert.deepEqual([...SNOW_INTENSITY_ORDER], ['off', 'light', 'medium', 'heavy'])
  const store = new Map()
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
  }

  assert.equal(readSnowIntensity(storage, false), 'medium')
  assert.equal(readSnowIntensity(storage, true), 'off')

  store.set(WINTER_SNOW_STORAGE_KEY, 'on')
  assert.equal(readSnowIntensity(storage, false), 'medium', '旧版 on 偏好应平滑映射到中雪')

  for (const level of SNOW_INTENSITY_ORDER) {
    writeSnowIntensity(storage, level)
    assert.equal(readSnowIntensity(storage, true), level)
  }

  const comp = readFileSync(new URL('../src/components/WinterSnow.tsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../src/components/WinterSnow.css', import.meta.url), 'utf8')
  assert.match(comp, /role="radiogroup"/, '应提供语义化的四档单选物理开关')
  assert.match(comp, /onPointerDown=\{onSwitchPointerDown\}/, '物理开关应支持拖拽滑动切换')
  assert.match(css, /\.winter-snow-thumb/, '物理开关应具备滑动拨块样式')
})

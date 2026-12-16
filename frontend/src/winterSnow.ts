/**
 * 冬日圣诞互动雪景物理引擎（纯状态与数学逻辑，无 DOM 强依赖，全量可单测）。
 *
 * 包含五套协同物理：
 * 1. 多层景深飘雪（Snowflake）：微风正弦摇摆 + 鼠标局部风场扰动；
 * 2. 底部积雪高度场（drift）：雪花落地堆积 + 休止角松弛平滑 + 上限封顶 + resize 保形重采样；
 * 3. 全站通用承雪框体（shelves）：自动接纳卡片、输入框、按钮、底栏等所有可见框体，独立高度场与自适应上限；
 * 4. 鼠标/触控扫雪与边缘滑落（sweep + edge spill）：在任意框或底部扫雪、推高前方雪埂，推过框边缘的雪真实滚落砸向下排框与地面；
 * 5. 圣诞老人驯鹿雪橇（santa）：定时巡航、沿途撒星尘与飘雪、支持手动召唤与鼠标彩蛋互动。
 */

export const WINTER_SNOW_STORAGE_KEY = 'travel_winter_snow_v1'

export type SnowIntensity = 'off' | 'light' | 'medium' | 'heavy'
export type ActiveSnowIntensity = Exclude<SnowIntensity, 'off'>

export const SNOW_INTENSITY_ORDER: readonly SnowIntensity[] = ['off', 'light', 'medium', 'heavy'] as const

export interface SnowIntensityPreset {
  label: string
  densityScale: number
  radiusScale: number
  speedScale: number
  alphaScale: number
  windScale: number
  depositScale: number
  crystalChance: number
}

export const SNOW_INTENSITY_PRESETS: Record<ActiveSnowIntensity, SnowIntensityPreset> = {
  light: {
    label: '小雪',
    densityScale: 0.36,
    radiusScale: 0.72,
    speedScale: 0.78,
    alphaScale: 0.78,
    windScale: 0.62,
    depositScale: 0.45,
    crystalChance: 0.24,
  },
  medium: {
    label: '中雪',
    densityScale: 0.68,
    radiusScale: 0.88,
    speedScale: 0.94,
    alphaScale: 0.92,
    windScale: 0.92,
    depositScale: 0.78,
    crystalChance: 0.38,
  },
  heavy: {
    label: '大雪',
    densityScale: 1.12,
    radiusScale: 1.08,
    speedScale: 1.12,
    alphaScale: 1.0,
    windScale: 1.25,
    depositScale: 1.18,
    crystalChance: 0.52,
  },
}

export interface Snowflake {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  depth: number       // 0.35 (远景) ~ 1.0 (近景)
  alpha: number
  phase: number
  swayAmp: number
  swaySpeed: number
  rotation: number
  spin: number
  crystal: boolean    // true 画精致六角冰晶，false 画柔光圆雪
}

export interface SnowBurst {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  life: number
  maxLife: number
  kind: 'snow' | 'sparkle' | 'gift'
  colorIndex: number
}

export interface TrailSpark {
  x: number
  y: number
  radius: number
  life: number
  maxLife: number
}

export interface SnowShelfRect {
  id: string
  left: number
  right: number
  top: number
  height?: number
  inset?: number
  maxDrift?: number
}

export interface SnowShelf {
  id: string
  left: number
  right: number
  top: number
  inset: number
  bucketSize: number
  maxDrift: number
  drift: Float32Array
  visible: boolean
}

export interface SantaSleigh {
  active: boolean
  dir: 1 | -1
  x: number
  baseY: number
  y: number
  speed: number
  phase: number
  scale: number
  excited: number
  cheerCooldown: number
  trailCarry: number
  nextSpawnIn: number
}

export interface WinterSnowState {
  width: number
  height: number
  compact: boolean
  intensity: ActiveSnowIntensity
  bucketSize: number
  maxDrift: number
  drift: Float32Array
  shelves: SnowShelf[]
  flakes: Snowflake[]
  bursts: SnowBurst[]
  trails: TrailSpark[]
  santa: SantaSleigh
  wind: number
  time: number
}

export interface SweepResult {
  sweptVolume: number
  shelfSweptVolume: number
  spilledOffEdge: number
  spawnedBursts: number
  santaCheered: boolean
}

const DEFAULT_BUCKET_SIZE = 6
const SHELF_BUCKET_SIZE = 6
const MAX_BURSTS = 320
const MAX_TRAILS = 52
const MAX_SHELVES = 28

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

/** 读取用户持久化的雪量档位（兼容旧版 on/off），未设置时尊重系统减少动态偏好。 */
export function readSnowIntensity(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  reducedMotion: boolean,
): SnowIntensity {
  try {
    const saved = storage?.getItem(WINTER_SNOW_STORAGE_KEY)
    if (saved === 'off' || saved === 'light' || saved === 'medium' || saved === 'heavy') {
      return saved
    }
    if (saved === 'on') return 'medium'
  } catch {
    // 隐私模式或禁用存储时静默回退
  }
  return reducedMotion ? 'off' : 'medium'
}

export function writeSnowIntensity(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  intensity: SnowIntensity,
): void {
  try {
    storage?.setItem(WINTER_SNOW_STORAGE_KEY, intensity)
  } catch {
    // ignore storage quota / privacy errors
  }
}

/** 根据用户持久偏好与系统减少动态设置，决定是否默认启用雪景。 */
export function readSnowEnabled(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  reducedMotion: boolean,
): boolean {
  return readSnowIntensity(storage, reducedMotion) !== 'off'
}

export function writeSnowEnabled(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  enabled: boolean,
): void {
  writeSnowIntensity(storage, enabled ? 'medium' : 'off')
}

export function targetFlakeCount(
  width: number,
  compact: boolean,
  intensity: ActiveSnowIntensity = 'medium',
): number {
  const base = compact || width <= 720
    ? clamp(Math.round(width / 7.8), 58, 92)
    : clamp(Math.round(width / 8.5), 115, 190)
  const scaled = Math.round(base * SNOW_INTENSITY_PRESETS[intensity].densityScale)
  return clamp(scaled, 18, 220)
}

export function maxDriftHeight(compact: boolean): number {
  return compact ? 24 : 46
}

export function maxShelfDriftHeight(compact: boolean, boxHeight = 140, span = 320): number {
  const baseCap = compact ? 13 : 18
  const byHeight = clamp(Math.round(boxHeight * 0.14 + 4), 8, baseCap)
  const bySpan = span < 140 ? Math.min(byHeight, 10) : byHeight
  return clamp(bySpan, 7, baseCap)
}

export function createFlake(
  width: number,
  height: number,
  randomY: boolean,
  rng: () => number = Math.random,
  intensity: ActiveSnowIntensity = 'medium',
): Snowflake {
  const preset = SNOW_INTENSITY_PRESETS[intensity]
  const depth = 0.35 + rng() * 0.65
  const crystal = depth > 0.64 && rng() < preset.crystalChance
  const baseRadius = crystal ? 2.6 + depth * 2.6 : 1.3 + depth * 2.6
  const radius = Math.max(0.9, baseRadius * preset.radiusScale)
  return {
    x: rng() * Math.max(1, width),
    y: randomY ? rng() * Math.max(1, height) : -radius * 2 - rng() * 24,
    vx: (rng() - 0.5) * 14 * preset.windScale,
    vy: (24 + depth * 42 + rng() * 14) * preset.speedScale,
    radius,
    depth,
    alpha: clamp((0.52 + depth * 0.42) * preset.alphaScale, 0.28, 0.98),
    phase: rng() * Math.PI * 2,
    swayAmp: (9 + depth * 16) * preset.windScale,
    swaySpeed: 0.8 + rng() * 1.1,
    rotation: rng() * Math.PI * 2,
    spin: (rng() - 0.5) * 1.2,
    crystal,
  }
}

function buildInitialDrift(count: number, maxDrift: number, rng: () => number): Float32Array {
  const drift = new Float32Array(count)
  const base = Math.min(maxDrift * 0.24, 10.5)
  const phaseA = rng() * Math.PI * 2
  const phaseB = rng() * Math.PI * 2
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1)
    const wave = Math.sin(t * Math.PI * 3.0 + phaseA) * 3.2 + Math.cos(t * Math.PI * 6.5 + phaseB) * 1.4
    drift[i] = clamp(base + wave, 3.0, maxDrift)
  }
  return drift
}

function buildInitialShelfDrift(count: number, maxDrift: number, rng: () => number): Float32Array {
  const drift = new Float32Array(count)
  const base = Math.min(maxDrift * 0.44, 6.8)
  const phase = rng() * Math.PI * 2
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1)
    const edgeTaper = Math.sin(t * Math.PI)
    const taper = Math.pow(clamp(edgeTaper, 0, 1), 0.44)
    const bump = 1 + Math.sin(t * Math.PI * 4.5 + phase) * 0.22 + Math.cos(t * Math.PI * 9 + phase) * 0.1
    drift[i] = clamp(base * taper * bump, 0, maxDrift)
  }
  if (count >= 2) {
    drift[0] = 0
    drift[count - 1] = 0
  }
  return drift
}

function resampleArray(old: Float32Array, nextCount: number, maxDrift: number): Float32Array {
  const next = new Float32Array(nextCount)
  if (old.length > 1) {
    for (let i = 0; i < nextCount; i++) {
      const pos = (i / Math.max(1, nextCount - 1)) * (old.length - 1)
      const lo = Math.floor(pos)
      const hi = Math.min(old.length - 1, lo + 1)
      const frac = pos - lo
      next[i] = clamp(old[lo] * (1 - frac) + old[hi] * frac, 0, maxDrift)
    }
  }
  return next
}

export function createWinterSnowState(
  width: number,
  height: number,
  options?: { compact?: boolean; seedDrift?: boolean; intensity?: ActiveSnowIntensity; rng?: () => number },
): WinterSnowState {
  const safeW = Math.max(120, Math.round(width))
  const safeH = Math.max(120, Math.round(height))
  const compact = options?.compact ?? safeW <= 720
  const intensity: ActiveSnowIntensity = options?.intensity ?? 'medium'
  const rng = options?.rng ?? Math.random
  const bucketSize = DEFAULT_BUCKET_SIZE
  const bucketCount = Math.max(12, Math.ceil(safeW / bucketSize) + 1)
  const maxDrift = maxDriftHeight(compact)
  const drift = options?.seedDrift === false
    ? new Float32Array(bucketCount)
    : buildInitialDrift(bucketCount, maxDrift, rng)
  const flakeCount = targetFlakeCount(safeW, compact, intensity)
  const flakes: Snowflake[] = []
  for (let i = 0; i < flakeCount; i++) {
    flakes.push(createFlake(safeW, safeH, true, rng, intensity))
  }
  return {
    width: safeW,
    height: safeH,
    compact,
    intensity,
    bucketSize,
    maxDrift,
    drift,
    shelves: [],
    flakes,
    bursts: [],
    trails: [],
    santa: {
      active: false,
      dir: 1,
      x: -220,
      baseY: clamp(safeH * 0.14, 72, 136),
      y: clamp(safeH * 0.14, 72, 136),
      speed: compact ? 105 : 138,
      phase: 0,
      scale: compact ? 0.78 : 1.0,
      excited: 0,
      cheerCooldown: 0,
      trailCarry: 0,
      nextSpawnIn: 2.8,
    },
    wind: 0,
    time: 0,
  }
}

/** 窗口尺寸变化时对高度场做线性重采样，保留已有积雪轮廓并同步粒子数量。 */
export function resizeWinterSnowState(
  state: WinterSnowState,
  width: number,
  height: number,
  rng: () => number = Math.random,
): void {
  const safeW = Math.max(120, Math.round(width))
  const safeH = Math.max(120, Math.round(height))
  const compact = safeW <= 720
  const maxDrift = maxDriftHeight(compact)
  const nextCount = Math.max(12, Math.ceil(safeW / state.bucketSize) + 1)
  state.drift = resampleArray(state.drift, nextCount, maxDrift)
  state.width = safeW
  state.height = safeH
  state.compact = compact
  state.maxDrift = maxDrift

  const shelfMax = maxShelfDriftHeight(compact)
  for (const shelf of state.shelves) {
    shelf.maxDrift = Math.min(shelf.maxDrift, shelfMax)
    for (let i = 0; i < shelf.drift.length; i++) {
      shelf.drift[i] = Math.min(shelf.drift[i], shelf.maxDrift)
    }
  }

  const wanted = targetFlakeCount(safeW, compact, state.intensity)
  while (state.flakes.length < wanted) {
    state.flakes.push(createFlake(safeW, safeH, true, rng, state.intensity))
  }
  if (state.flakes.length > wanted) {
    state.flakes.length = wanted
  }
  for (const f of state.flakes) {
    if (f.x > safeW) f.x = rng() * safeW
    if (f.y > safeH) f.y = rng() * safeH
  }
  state.santa.scale = compact ? 0.78 : 1.0
  state.santa.baseY = clamp(state.santa.baseY, 64, Math.max(84, safeH * 0.25))
}

/** 在线切换雪量大小（小雪 / 中雪 / 大雪），保留已有积雪和正在飞行的圣诞老人。 */
export function setSnowIntensity(
  state: WinterSnowState,
  nextIntensity: ActiveSnowIntensity,
  rng: () => number = Math.random,
): void {
  const prevPreset = SNOW_INTENSITY_PRESETS[state.intensity]
  const nextPreset = SNOW_INTENSITY_PRESETS[nextIntensity]
  state.intensity = nextIntensity

  const radiusRatio = nextPreset.radiusScale / prevPreset.radiusScale
  const alphaRatio = nextPreset.alphaScale / prevPreset.alphaScale
  const windRatio = nextPreset.windScale / prevPreset.windScale
  const speedRatio = nextPreset.speedScale / prevPreset.speedScale

  for (const f of state.flakes) {
    f.radius = clamp(f.radius * radiusRatio, 0.9, 6.2)
    f.alpha = clamp(f.alpha * alphaRatio, 0.26, 0.98)
    f.swayAmp = clamp(f.swayAmp * windRatio, 4, 34)
    f.vy = clamp(f.vy * speedRatio, 14, 140)
  }

  const wanted = targetFlakeCount(state.width, state.compact, nextIntensity)
  if (state.flakes.length > wanted) {
    state.flakes.length = wanted
  } else {
    while (state.flakes.length < wanted) {
      // 新增雪花优先从屏幕顶部陆续飘入，过渡更自然
      state.flakes.push(createFlake(state.width, state.height, false, rng, nextIntensity))
    }
  }
}

/**
 * 对页面探测到的候选框体做过滤与同顶边去重：
 * - 过滤过窄或落在视口边缘外的框；
 * - 若外层容器与内层卡片共享几乎同一条顶边（|top 差| < 16 且横向重叠 ≥ 50%），保留更紧凑的内层视觉框；
 * - 按自上而下排序并限制上限，避免单屏过多框拖累渲染。
 */
export function dedupeShelfRects(
  rects: SnowShelfRect[],
  viewportWidth: number,
  viewportHeight: number,
  maxCount = MAX_SHELVES,
): SnowShelfRect[] {
  const candidates: (SnowShelfRect & { effLeft: number; effRight: number; span: number })[] = []
  for (const r of rects) {
    const inset = r.inset ?? 10
    const effLeft = Math.max(0, r.left + inset)
    const effRight = Math.min(viewportWidth, r.right - inset)
    const span = effRight - effLeft
    if (span < 52) continue
    if (r.top < 24 || r.top > viewportHeight - 16) continue
    candidates.push({ ...r, inset, effLeft, effRight, span })
  }

  // 先按宽度从小到大排，保证同顶边时更精确的内层卡片优先占坑，不被外层网格套壳吞掉
  candidates.sort((a, b) => a.span - b.span || a.top - b.top)
  const kept: typeof candidates = []
  for (const c of candidates) {
    const duplicate = kept.some((k) => {
      if (Math.abs(k.top - c.top) >= 16) return false
      const overlap = Math.min(k.effRight, c.effRight) - Math.max(k.effLeft, c.effLeft)
      if (overlap <= 0) return false
      return overlap / Math.min(k.span, c.span) >= 0.5
    })
    if (!duplicate) kept.push(c)
  }

  kept.sort((a, b) => a.top - b.top || a.effLeft - b.effLeft)
  return kept.slice(0, maxCount).map(({ id, left, right, top, height, inset, maxDrift }) => ({
    id,
    left,
    right,
    top,
    height,
    inset,
    maxDrift,
  }))
}

/** 同步页面上可见的承雪框体，保留已有积雪并给新出现的框铺上薄雪帽。 */
export function syncSnowShelves(
  state: WinterSnowState,
  rects: SnowShelfRect[],
  options?: { seedDrift?: boolean; rng?: () => number },
): void {
  const rng = options?.rng ?? Math.random
  const seed = options?.seedDrift !== false
  const cleaned = dedupeShelfRects(rects, state.width, state.height)
  const existing = new Map(state.shelves.map((s) => [s.id, s]))
  const next: SnowShelf[] = []

  for (const r of cleaned) {
    const inset = r.inset ?? 10
    const left = Math.max(0, r.left + inset)
    const right = Math.min(state.width, r.right - inset)
    const span = right - left
    if (span < 52) continue

    const shelfMax = r.maxDrift ?? maxShelfDriftHeight(state.compact, r.height ?? 140, span)
    const bucketCount = Math.max(8, Math.ceil(span / SHELF_BUCKET_SIZE) + 1)
    const prev = existing.get(r.id)
    let drift: Float32Array
    if (prev) {
      drift = prev.drift.length === bucketCount
        ? prev.drift
        : resampleArray(prev.drift, bucketCount, shelfMax)
    } else {
      drift = seed ? buildInitialShelfDrift(bucketCount, shelfMax, rng) : new Float32Array(bucketCount)
    }
    if (drift.length >= 2) {
      drift[0] = 0
      drift[drift.length - 1] = 0
    }
    next.push({
      id: r.id,
      left,
      right,
      top: r.top,
      inset,
      bucketSize: SHELF_BUCKET_SIZE,
      maxDrift: shelfMax,
      drift,
      visible: true,
    })
  }

  state.shelves = next
}

/** 帧级轻量坐标更新：滚动页面时让积雪与框体 60fps 严丝合缝跟随。 */
export function updateShelfPositions(
  state: WinterSnowState,
  positions: ReadonlyMap<string, { left: number; right: number; top: number; visible: boolean }>,
): void {
  for (const shelf of state.shelves) {
    const pos = positions.get(shelf.id)
    if (!pos || !pos.visible) {
      shelf.visible = false
      continue
    }
    const left = Math.max(0, pos.left + shelf.inset)
    const right = Math.min(state.width, pos.right - shelf.inset)
    if (right - left < 44 || pos.top < 18 || pos.top > state.height - 12) {
      shelf.visible = false
      continue
    }
    shelf.left = left
    shelf.right = right
    shelf.top = pos.top
    shelf.visible = true
  }
}

function depositIntoArray(
  arr: Float32Array,
  localX: number,
  bucketSize: number,
  maxDrift: number,
  amount: number,
  pinEdges: boolean,
): void {
  if (amount <= 0 || arr.length === 0) return
  const center = clamp(Math.round(localX / bucketSize), 0, arr.length - 1)
  const weights = [
    [-2, 0.12],
    [-1, 0.24],
    [0, 0.36],
    [1, 0.24],
    [2, 0.12],
  ] as const
  for (const [offset, w] of weights) {
    const idx = center + offset
    if (idx < 0 || idx >= arr.length) continue
    if (pinEdges && (idx === 0 || idx === arr.length - 1)) continue
    const edgeFactor = pinEdges && (idx === 1 || idx === arr.length - 2) ? 0.6 : 1
    arr[idx] = clamp(arr[idx] + amount * w * edgeFactor, 0, maxDrift)
  }
}

function relaxArray(arr: Float32Array, maxDrift: number, maxStep: number, passes: number, pinEdges: boolean): void {
  const len = arr.length
  if (len < 3) return
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < len - 1; i++) {
      const diff = arr[i] - arr[i + 1]
      if (diff > maxStep) {
        const move = (diff - maxStep) * 0.34
        arr[i] -= move
        if (!pinEdges || i + 1 < len - 1) {
          arr[i + 1] = Math.min(maxDrift, arr[i + 1] + move)
        }
      } else if (diff < -maxStep) {
        const move = (-diff - maxStep) * 0.34
        arr[i + 1] -= move
        if (!pinEdges || i > 0) {
          arr[i] = Math.min(maxDrift, arr[i] + move)
        }
      }
    }
    if (pinEdges) {
      arr[0] = 0
      arr[len - 1] = 0
    }
  }
}

function sampleArray(arr: Float32Array, localX: number, bucketSize: number): number {
  if (arr.length === 0) return 0
  const pos = clamp(localX / bucketSize, 0, arr.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(arr.length - 1, lo + 1)
  const frac = pos - lo
  return arr[lo] * (1 - frac) + arr[hi] * frac
}

/** 往某个横向坐标落雪并自然向邻近桶铺开。 */
export function depositSnow(state: WinterSnowState, x: number, amount: number): void {
  depositIntoArray(state.drift, x, state.bucketSize, state.maxDrift, amount, false)
}

/** 往某个承雪框体顶边落雪。 */
export function depositShelfSnow(shelf: SnowShelf, x: number, amount: number): void {
  depositIntoArray(shelf.drift, x - shelf.left, shelf.bucketSize, shelf.maxDrift, amount, true)
}

/** 休止角松弛平滑：相邻桶高差过大时自动向低处滑落，使雪堆边缘柔软自然。 */
export function relaxSnowdrift(state: WinterSnowState, passes = 2): void {
  relaxArray(state.drift, state.maxDrift, 2.6, passes, false)
  for (const shelf of state.shelves) {
    relaxArray(shelf.drift, shelf.maxDrift, 1.8, passes, true)
  }
}

/** 采样某个 x 坐标的底部积雪高度（像素）。 */
export function sampleDriftHeight(state: WinterSnowState, x: number): number {
  return sampleArray(state.drift, x, state.bucketSize)
}

/** 采样某个承雪框体在 x 坐标处的积雪高度（像素）。 */
export function sampleShelfDriftHeight(shelf: SnowShelf, x: number): number {
  if (x < shelf.left || x > shelf.right) return 0
  return sampleArray(shelf.drift, x - shelf.left, shelf.bucketSize)
}

function pushBurst(state: WinterSnowState, burst: SnowBurst): void {
  if (state.bursts.length >= MAX_BURSTS) {
    state.bursts.shift()
  }
  state.bursts.push(burst)
}

/** 召唤圣诞老人立刻起飞（若已在空中则立刻欢呼撒花）。 */
export function summonSanta(
  state: WinterSnowState,
  rng: () => number = Math.random,
  forcedDir?: 1 | -1,
): void {
  const santa = state.santa
  if (santa.active) {
    santa.excited = Math.max(santa.excited, 0.9)
    spawnSantaCheerBursts(state, rng)
    return
  }
  const dir: 1 | -1 = forcedDir ?? (rng() < 0.5 ? 1 : -1)
  santa.active = true
  santa.dir = dir
  santa.x = dir === 1 ? -190 : state.width + 190
  santa.baseY = clamp(state.height * (0.1 + rng() * 0.12), 68, Math.max(88, state.height * 0.26))
  santa.y = santa.baseY
  santa.speed = (state.compact ? 105 : 135) + rng() * 34
  santa.phase = rng() * Math.PI * 2
  santa.excited = 0.35
  santa.cheerCooldown = 0
  santa.trailCarry = 0
}

function spawnSantaCheerBursts(state: WinterSnowState, rng: () => number): void {
  const { x, y } = state.santa
  for (let i = 0; i < 18; i++) {
    const angle = (Math.PI * 2 * i) / 18 + (rng() - 0.5) * 0.35
    const speed = 45 + rng() * 115
    const isGift = i % 4 === 0
    pushBurst(state, {
      x: x + (rng() - 0.5) * 28,
      y: y + (rng() - 0.5) * 16,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 35,
      radius: isGift ? 4.2 : 2.2 + rng() * 2.2,
      life: 0,
      maxLife: 0.95 + rng() * 0.7,
      kind: isGift ? 'gift' : i % 2 === 0 ? 'sparkle' : 'snow',
      colorIndex: i % 4,
    })
  }
}

/** 一键扫清底部与所有框体顶面的积雪，化作一阵解压的飞雪烟雾。 */
export function clearSnowdrift(state: WinterSnowState, rng: () => number = Math.random): number {
  let cleared = 0
  const step = Math.max(1, Math.floor(state.drift.length / 26))
  for (let i = 0; i < state.drift.length; i++) {
    const h = state.drift[i]
    cleared += h
    if (h > 1.5 && i % step === 0) {
      const px = i * state.bucketSize
      const py = state.height - h * 0.65
      for (let k = 0; k < 2; k++) {
        pushBurst(state, {
          x: px + (rng() - 0.5) * 10,
          y: py,
          vx: (rng() - 0.5) * 160,
          vy: -(90 + rng() * 140),
          radius: 1.9 + rng() * 2.5,
          life: 0,
          maxLife: 0.55 + rng() * 0.45,
          kind: 'snow',
          colorIndex: 0,
        })
      }
    }
    state.drift[i] = 0
  }

  for (const shelf of state.shelves) {
    const sStep = Math.max(1, Math.floor(shelf.drift.length / 6))
    for (let i = 0; i < shelf.drift.length; i++) {
      const h = shelf.drift[i]
      cleared += h
      if (shelf.visible && h > 1.2 && i % sStep === 0) {
        pushBurst(state, {
          x: shelf.left + i * shelf.bucketSize,
          y: shelf.top - h * 0.6,
          vx: (rng() - 0.5) * 140,
          vy: -(75 + rng() * 120),
          radius: 1.8 + rng() * 2.2,
          life: 0,
          maxLife: 0.55 + rng() * 0.4,
          kind: 'snow',
          colorIndex: 0,
        })
      }
      shelf.drift[i] = 0
    }
  }
  return cleared
}

/**
 * 指针划过交互：
 * - 空中：对 122px 内的雪花施加柔和定向风力，并留短暂冰晶尾迹；
 * - 圣诞老人附近：触发欢快彩蛋撒雪与礼花；
 * - 任意框体顶面积雪：扫过顶边铲低雪帽、推高前方；推过框体左右边缘的雪转化为受重力下落的滑落雪团；
 * - 底部积雪带：沿指针线段铲低积雪、推高前方雪堆，并抛洒抛物线雪团粒子。
 */
export function sweepSnow(
  state: WinterSnowState,
  prevX: number,
  prevY: number,
  x: number,
  y: number,
  rng: () => number = Math.random,
): SweepResult {
  const dx = x - prevX
  const dy = y - prevY
  const dist = Math.hypot(dx, dy)
  if (dist < 1) {
    return { sweptVolume: 0, shelfSweptVolume: 0, spilledOffEdge: 0, spawnedBursts: 0, santaCheered: false }
  }

  const speed = clamp(dist, 4, 110)
  const dirX = dx / dist
  const dirY = dy / dist

  // 1. 空中微风扰动附近雪花
  const windRadius = state.compact ? 86 : 122
  const windRadiusSq = windRadius * windRadius
  for (const flake of state.flakes) {
    const fx = flake.x - x
    const fy = flake.y - y
    const dSq = fx * fx + fy * fy
    if (dSq < windRadiusSq) {
      const ratio = 1 - Math.sqrt(dSq) / windRadius
      const push = ratio * clamp(speed * 1.45, 16, 120)
      flake.vx = clamp(flake.vx + dirX * push + (rng() - 0.5) * 14, -220, 220)
      flake.vy = clamp(flake.vy + dirY * push * 0.55 - ratio * 18, -90, 180)
    }
  }

  // 2. 极轻冰晶指针尾迹
  if (dist > 6) {
    if (state.trails.length >= MAX_TRAILS) state.trails.shift()
    state.trails.push({
      x,
      y,
      radius: 1.7 + Math.min(2.3, speed / 34),
      life: 0,
      maxLife: 0.34,
    })
  }

  // 3. 圣诞老人彩蛋互动
  let santaCheered = false
  if (state.santa.active && state.santa.cheerCooldown <= 0) {
    const sDist = Math.hypot(x - state.santa.x, y - state.santa.y)
    if (sDist < 96 * state.santa.scale) {
      state.santa.excited = 1.0
      state.santa.cheerCooldown = 1.6
      spawnSantaCheerBursts(state, rng)
      santaCheered = true
    }
  }

  // 4. 底部与全部框体顶面扫雪物理
  let sweptVolume = 0
  let shelfSweptVolume = 0
  let spilledOffEdge = 0
  let spawnedBursts = 0
  const brushRadiusBuckets = state.compact ? 4 : 6
  const shelfBrushBuckets = state.compact ? 3 : 5
  const steps = clamp(Math.ceil(dist / 10), 1, 14)
  const triggerMargin = state.compact ? 26 : 34
  const pushDir = dirX >= 0 ? 1 : -1

  for (let s = 1; s <= steps; s++) {
    const t = s / steps
    const sx = prevX + dx * t
    const sy = prevY + dy * t

    // 4a. 扫任意可见框体顶面积雪
    for (const shelf of state.shelves) {
      if (!shelf.visible) continue
      if (sx < shelf.left - 12 || sx > shelf.right + 12) continue
      const clampedX = clamp(sx, shelf.left, shelf.right)
      const localH = sampleShelfDriftHeight(shelf, clampedX)
      if (localH <= 0.3) continue
      const surfaceY = shelf.top - localH
      if (sy < surfaceY - 22 || sy > shelf.top + 18) continue

      const centerIdx = clamp(Math.round((sx - shelf.left) / shelf.bucketSize), 1, shelf.drift.length - 2)
      const sweepStrength = clamp(0.42 + speed / 82, 0.45, 0.92)
      let stepSwept = 0

      for (let offset = -shelfBrushBuckets; offset <= shelfBrushBuckets; offset++) {
        const idx = centerIdx + offset
        if (idx <= 0 || idx >= shelf.drift.length - 1) continue
        const cur = shelf.drift[idx]
        if (cur <= 0.3) continue
        const falloff = 1 - Math.abs(offset) / (shelfBrushBuckets + 1)
        const removed = cur * sweepStrength * falloff * 0.74
        shelf.drift[idx] = Math.max(0, cur - removed)
        stepSwept += removed
      }

      if (stepSwept > 0.2) {
        shelfSweptVolume += stepSwept
        sweptVolume += stepSwept
        const bankX = sx + pushDir * (shelfBrushBuckets + 1) * shelf.bucketSize
        if (bankX > shelf.left + 8 && bankX < shelf.right - 8) {
          depositShelfSnow(shelf, bankX, stepSwept * 0.36)
        } else {
          // 被推到框边缘外的雪真实化作滚落雪团，砸向下方框体或地面
          spilledOffEdge += stepSwept * 0.45
          const edgeX = pushDir > 0 ? shelf.right + 3 : shelf.left - 3
          const spillCount = clamp(Math.round(stepSwept / 2.6), 1, 5)
          for (let k = 0; k < spillCount; k++) {
            pushBurst(state, {
              x: edgeX + pushDir * rng() * 6,
              y: shelf.top - rng() * 4,
              vx: pushDir * (38 + rng() * 88),
              vy: 8 + rng() * 42,
              radius: 2.0 + rng() * 2.4,
              life: 0,
              maxLife: 1.4 + rng() * 0.8,
              kind: 'snow',
              colorIndex: 0,
            })
            spawnedBursts++
          }
        }

        const count = clamp(Math.round(stepSwept / 3.6), 1, 5)
        for (let k = 0; k < count; k++) {
          pushBurst(state, {
            x: clampedX + (rng() - 0.5) * 14,
            y: surfaceY + rng() * 4,
            vx: dirX * (60 + rng() * 140) + (rng() - 0.5) * 65,
            vy: -(68 + rng() * 135) + Math.min(0, dirY * 40),
            radius: 1.8 + rng() * 2.5,
            life: 0,
            maxLife: 1.15 + rng() * 0.75,
            kind: 'snow',
            colorIndex: 0,
          })
          spawnedBursts++
        }
      }
    }

    // 4b. 扫视口底部积雪
    const localHeight = sampleDriftHeight(state, sx)
    const surfaceY = state.height - localHeight
    if (sy < surfaceY - triggerMargin) continue

    const centerIdx = clamp(Math.round(sx / state.bucketSize), 0, state.drift.length - 1)
    const sweepStrength = clamp(0.38 + speed / 90, 0.42, 0.92)
    let stepSwept = 0

    for (let offset = -brushRadiusBuckets; offset <= brushRadiusBuckets; offset++) {
      const idx = centerIdx + offset
      if (idx < 0 || idx >= state.drift.length) continue
      const cur = state.drift[idx]
      if (cur <= 0.4) continue
      const falloff = 1 - Math.abs(offset) / (brushRadiusBuckets + 1)
      const removed = cur * sweepStrength * falloff * 0.72
      state.drift[idx] = Math.max(0, cur - removed)
      stepSwept += removed
    }

    if (stepSwept > 0.25) {
      sweptVolume += stepSwept
      const bankX = sx + pushDir * (brushRadiusBuckets + 2) * state.bucketSize
      depositSnow(state, bankX, stepSwept * 0.42)

      const count = clamp(Math.round(stepSwept / 4.5), 1, 6)
      for (let k = 0; k < count; k++) {
        pushBurst(state, {
          x: sx + (rng() - 0.5) * 18,
          y: Math.min(state.height - 2, surfaceY + rng() * 6),
          vx: dirX * (65 + rng() * 145) + (rng() - 0.5) * 70,
          vy: -(75 + rng() * 155) + Math.min(0, dirY * 45),
          radius: 1.8 + rng() * 2.8,
          life: 0,
          maxLife: 0.6 + rng() * 0.5,
          kind: 'snow',
          colorIndex: 0,
        })
        spawnedBursts++
      }
    }
  }

  if (sweptVolume > 0) {
    relaxSnowdrift(state, 1)
  }

  return { sweptVolume, shelfSweptVolume, spilledOffEdge, spawnedBursts, santaCheered }
}

/** 步进一帧物理状态（dt 单位秒，内部自动钳位 ≤ 0.05s 防切后台瞬移）。 */
export function stepWinterSnow(
  state: WinterSnowState,
  rawDt: number,
  rng: () => number = Math.random,
): void {
  const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.05)
  if (dt <= 0) return
  const preset = SNOW_INTENSITY_PRESETS[state.intensity]
  state.time += dt
  state.wind = (Math.sin(state.time * 0.27) * 12 + Math.cos(state.time * 0.11) * 6) * preset.windScale

  // 1. 更新雪花位置：逐层检测可见框体顶边，大雪花更易停落堆积，其余飘往下方框体与地面
  for (let i = 0; i < state.flakes.length; i++) {
    const f = state.flakes[i]
    const prevY = f.y
    f.phase += f.swaySpeed * dt
    f.rotation += f.spin * dt
    const sway = Math.sin(f.phase) * f.swayAmp
    f.vx *= Math.pow(0.18, dt)
    const targetVy = (24 + f.depth * 42) * preset.speedScale
    f.vy += (targetVy - f.vy) * Math.min(1, dt * 2.2)

    f.x += (f.vx + state.wind * f.depth + sway) * dt
    f.y += f.vy * dt

    if (f.x < -12) f.x = state.width + 10
    else if (f.x > state.width + 12) f.x = -10

    let landedOnShelf = false
    if (f.vy > 0 && state.shelves.length > 0) {
      for (const shelf of state.shelves) {
        if (!shelf.visible) continue
        if (f.x < shelf.left + 4 || f.x > shelf.right - 4) continue
        const surfaceY = shelf.top - sampleShelfDriftHeight(shelf, f.x)
        if (prevY <= surfaceY + 4 && f.y >= surfaceY - f.radius * 0.3 && f.y <= shelf.top + 10) {
          // 约 52% 的雪花停在当前框体堆积，其余继续飘往下面一排卡片与地面，避免出现“无雪阴影区”
          const catchChance = 0.46 + f.depth * 0.16
          if (rng() < catchChance) {
            depositShelfSnow(shelf, f.x, (0.46 + f.radius * 0.2) * preset.depositScale)
            state.flakes[i] = createFlake(state.width, state.height, false, rng, state.intensity)
            landedOnShelf = true
            break
          }
        }
      }
    }
    if (landedOnShelf) continue

    const groundY = state.height - sampleDriftHeight(state, f.x)
    if (f.y >= groundY - f.radius * 0.3) {
      depositSnow(state, f.x, (0.38 + f.radius * 0.18) * preset.depositScale)
      state.flakes[i] = createFlake(state.width, state.height, false, rng, state.intensity)
    }
  }

  // 2. 更新飞溅雪团、滚落雪团与星尘粒子（支持从上排框扫落到下排框继续堆积）
  for (let i = state.bursts.length - 1; i >= 0; i--) {
    const b = state.bursts[i]
    const prevY = b.y
    b.life += dt
    if (b.life >= b.maxLife) {
      state.bursts.splice(i, 1)
      continue
    }
    const gravity = b.kind === 'sparkle' ? 55 : b.kind === 'gift' ? 190 : 340
    b.vy += gravity * dt
    b.vx *= Math.pow(0.55, dt)
    b.x += b.vx * dt
    b.y += b.vy * dt

    if (b.kind === 'snow' && b.vy > 0) {
      let landed = false
      for (const shelf of state.shelves) {
        if (!shelf.visible) continue
        if (b.x < shelf.left + 4 || b.x > shelf.right - 4) continue
        const surfaceY = shelf.top - sampleShelfDriftHeight(shelf, b.x)
        if (prevY <= surfaceY + 8 && b.y >= surfaceY && b.y <= shelf.top + 12) {
          depositShelfSnow(shelf, b.x, 0.55 + b.radius * 0.15)
          state.bursts.splice(i, 1)
          landed = true
          break
        }
      }
      if (landed) continue

      const groundY = state.height - sampleDriftHeight(state, b.x)
      if (b.y >= groundY) {
        depositSnow(state, b.x, 0.55 + b.radius * 0.14)
        state.bursts.splice(i, 1)
      }
    }
  }

  // 3. 更新指针微光尾迹
  for (let i = state.trails.length - 1; i >= 0; i--) {
    state.trails[i].life += dt
    if (state.trails[i].life >= state.trails[i].maxLife) {
      state.trails.splice(i, 1)
    }
  }

  // 4. 更新圣诞老人与驯鹿雪橇
  const santa = state.santa
  if (santa.cheerCooldown > 0) santa.cheerCooldown = Math.max(0, santa.cheerCooldown - dt)
  if (santa.excited > 0) santa.excited = Math.max(0, santa.excited - dt * 1.1)

  if (!santa.active) {
    santa.nextSpawnIn -= dt
    if (santa.nextSpawnIn <= 0) {
      summonSanta(state, rng)
    }
  } else {
    const boost = 1 + santa.excited * 0.42
    santa.phase += dt * (2.6 + santa.excited * 4.5)
    santa.x += santa.dir * santa.speed * boost * dt
    santa.y = santa.baseY + Math.sin(santa.phase) * (10 + santa.excited * 12)

    santa.trailCarry += dt * (12 + santa.excited * 18)
    while (santa.trailCarry >= 1) {
      santa.trailCarry -= 1
      const tailX = santa.x - santa.dir * 52 * santa.scale
      const tailY = santa.y + 8 * santa.scale + (rng() - 0.5) * 12
      const isSparkle = rng() < 0.65
      pushBurst(state, {
        x: tailX,
        y: tailY,
        vx: -santa.dir * (18 + rng() * 35) + (rng() - 0.5) * 20,
        vy: 12 + rng() * 36,
        radius: isSparkle ? 1.9 + rng() * 1.8 : 2.1 + rng() * 1.7,
        life: 0,
        maxLife: isSparkle ? 0.8 + rng() * 0.55 : 1.2 + rng() * 0.7,
        kind: isSparkle ? 'sparkle' : 'snow',
        colorIndex: isSparkle ? Math.floor(rng() * 3) : 0,
      })
    }

    const outLeft = santa.dir === -1 && santa.x < -230
    const outRight = santa.dir === 1 && santa.x > state.width + 230
    if (outLeft || outRight) {
      santa.active = false
      santa.nextSpawnIn = 30 + rng() * 16
    }
  }

  // 5. 每帧做 1 轮轻柔休止角松弛，保持底部雪堆与所有框体雪帽圆润
  relaxSnowdrift(state, 1)
}

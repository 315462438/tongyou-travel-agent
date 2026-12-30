import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  SNOW_INTENSITY_ORDER,
  SNOW_INTENSITY_PRESETS,
  clearSnowdrift,
  createWinterSnowState,
  readSnowIntensity,
  resizeWinterSnowState,
  setSnowIntensity,
  stepWinterSnow,
  summonSanta,
  sweepSnow,
  syncSnowShelves,
  updateShelfPositions,
  writeSnowIntensity,
  type ActiveSnowIntensity,
  type SantaSleigh,
  type SnowIntensity,
  type Snowflake,
  type SnowShelf,
  type SnowShelfRect,
  type WinterSnowState,
} from '../winterSnow'
import './WinterSnow.css'

const SPARKLE_COLORS = ['#FDE047', '#FEF08A', '#7DD3FC'] as const
const GIFT_COLORS = ['#EF4444', '#22C55E', '#F59E0B', '#38BDF8'] as const
const LIGHT_COLORS = ['#FB7185', '#FDE047', '#4ADE80', '#38BDF8'] as const

const PRIORITY_SHELF_SELECTOR = [
  '.travel-book',
  '.travel-destination',
  '.travel-today',
  '.travel-empty',
  '.travel-primary-actions button',
  '.mobile-bottom-nav',
  '.journey-ai-tasks button',
  '.place-card',
  '.trip-card',
  '.trip-create',
  '.ledger-card',
  '.auth-card',
  '.mobile-profile-card',
  '.mobile-account-links',
  '.mobile-history-row',
].join(', ')

const GENERIC_BOX_SELECTOR = 'section, article, form, nav, aside, button, div'

const STARS = Array.from({ length: 42 }, (_, i) => ({
  rx: ((i * 73 + 19) % 97) / 97,
  ry: ((i * 41 + 11) % 89) / 89 * 0.44 + 0.03,
  size: 0.9 + (i % 3) * 0.55,
  phase: i * 1.37,
  speed: 1.1 + (i % 4) * 0.45,
}))

let nextShelfUid = 0

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function hasVisibleAlpha(color: string): boolean {
  if (!color || color === 'transparent') return false
  const rgba = color.match(/rgba?\(([^)]+)\)/)
  if (!rgba) return true
  const parts = rgba[1].split(/[,\s/]+/).filter(Boolean)
  if (parts.length < 4) return true
  return parseFloat(parts[3]) > 0.08
}

function hasBoxVisual(style: CSSStyleDeclaration): boolean {
  if (style.backgroundImage && style.backgroundImage !== 'none') return true
  if (hasVisibleAlpha(style.backgroundColor)) return true
  if (style.boxShadow && style.boxShadow !== 'none') return true
  const borderTopW = parseFloat(style.borderTopWidth || '0')
  if (borderTopW >= 0.8 && style.borderTopStyle !== 'none' && hasVisibleAlpha(style.borderTopColor)) {
    return true
  }
  return false
}

/** 计算元素被所有 overflow 祖先裁剪后的真实可见顶边区间。 */
function getClippedTopBounds(el: HTMLElement): { left: number; right: number; top: number; height: number } | null {
  const r = el.getBoundingClientRect()
  if (r.width < 84 || r.height < 34) return null
  if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return null

  let left = Math.max(0, r.left)
  let right = Math.min(window.innerWidth, r.right)
  let clipTop = 0
  let clipBottom = window.innerHeight

  let parent = el.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const ps = window.getComputedStyle(parent)
    const clipX = ps.overflowX === 'hidden' || ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowX === 'clip'
    const clipY = ps.overflowY === 'hidden' || ps.overflowY === 'auto' || ps.overflowY === 'scroll' || ps.overflowY === 'clip'
    if (clipX || clipY) {
      const pr = parent.getBoundingClientRect()
      if (clipX) {
        left = Math.max(left, pr.left)
        right = Math.min(right, pr.right)
      }
      if (clipY) {
        clipTop = Math.max(clipTop, pr.top)
        clipBottom = Math.min(clipBottom, pr.bottom)
      }
    }
    parent = parent.parentElement
  }

  if (right - left < 64) return null
  if (r.top < clipTop - 2 || r.top > clipBottom - 10) return null
  return { left, right, top: r.top, height: r.height }
}

/** 用 elementsFromPoint 检查框体顶边中点是否真的暴露在最顶层（不被弹窗/AI全屏层盖住）。 */
function isTopEdgeExposed(el: HTMLElement, left: number, right: number, top: number, height: number): boolean {
  if (typeof document.elementsFromPoint !== 'function') return true
  const probeX = Math.max(1, Math.min(window.innerWidth - 2, (left + right) * 0.5))
  const probeY = Math.max(1, Math.min(window.innerHeight - 2, top + Math.min(12, height * 0.35)))
  const stack = document.elementsFromPoint(probeX, probeY)
  for (const hit of stack) {
    if (hit instanceof HTMLElement) {
      if (hit.classList.contains('winter-snow-canvas') || hit.closest('.winter-snow-ctrl')) continue
      return hit === el || el.contains(hit) || hit.contains(el)
    }
  }
  return false
}

/** 扫描当前页面所有可见的视觉框体（卡片、输入框、按钮、悬浮底栏等），自动纳入真实积雪物理引擎。 */
function collectVisibleShelves(elMap: Map<string, HTMLElement>): SnowShelfRect[] {
  if (typeof document === 'undefined') return []
  const vw = window.innerWidth
  const vh = window.innerHeight
  const seen = new Set<HTMLElement>()
  const rects: SnowShelfRect[] = []
  elMap.clear()

  const tryAdd = (el: HTMLElement, requireVisualCheck: boolean) => {
    if (seen.has(el)) return
    seen.add(el)
    // 两种输入区内部的分隔栏、上传和发送按钮也会命中通用框体扫描；标签栏和标题栏是同一条，中间不该有雪。
    if (el.closest('[inert], .winter-snow-ctrl, [aria-hidden="true"], .inspiration-launchpad, .composer-wrap, .chat-tabs')) return
    const bounds = getClippedTopBounds(el)
    if (!bounds) return

    const fullW = el.getBoundingClientRect().width
    const fullH = el.getBoundingClientRect().height
    // 排除整屏容器 / 大背景壳 / 顶栏大头图
    if (fullW >= vw * 0.92 && fullH >= vh * 0.65) return
    if (bounds.top < 24 || bounds.top > vh - 16) return

    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.15) return
    if (requireVisualCheck && !hasBoxVisual(style)) return
    if (!isTopEdgeExposed(el, bounds.left, bounds.right, bounds.top, bounds.height)) return

    let id = el.dataset.snowShelfId
    if (!id) {
      id = `shelf-${++nextShelfUid}`
      el.dataset.snowShelfId = id
    }

    const radius = parseFloat(style.borderTopLeftRadius || '0')
    const inset = Number.isFinite(radius)
      ? Math.min(Math.round(bounds.right - bounds.left) * 0.18, Math.max(4, Math.min(18, Math.round(radius * 0.45))))
      : 10

    elMap.set(id, el)
    rects.push({
      id,
      left: bounds.left,
      right: bounds.right,
      top: bounds.top,
      height: bounds.height,
      inset,
    })
  }

  // 1. 先收集显式高优卡片、输入框与核心按钮
  for (const el of document.querySelectorAll<HTMLElement>(PRIORITY_SHELF_SELECTOR)) {
    tryAdd(el, false)
  }

  // 2. 再自动探测全站其他有边框/卡片底色的框体（保证“只要是有框的地方都有积雪”）
  const allBoxes = document.querySelectorAll<HTMLElement>(GENERIC_BOX_SELECTOR)
  const cap = Math.min(allBoxes.length, 260)
  for (let i = 0; i < cap; i++) {
    tryAdd(allBoxes[i], true)
  }

  return rects
}

function drawNightStars(ctx: CanvasRenderingContext2D, state: WinterSnowState) {
  ctx.save()
  for (const s of STARS) {
    const twinkle = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(state.time * s.speed + s.phase))
    const x = s.rx * state.width
    const y = s.ry * state.height
    ctx.fillStyle = `rgba(226, 240, 255, ${(twinkle * 0.75).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x, y, s.size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** 顶部微微闪烁的圣诞彩灯串（贴合屏幕最上缘，垂弧克制不挡顶部文字）。 */
function drawTopGarlandLights(ctx: CanvasRenderingContext2D, state: WinterSnowState) {
  const { width, time, compact } = state
  const spans = compact ? 3 : Math.max(4, Math.round(width / 290))
  const spanW = width / spans
  const sag = compact ? 7 : 10

  ctx.save()
  ctx.strokeStyle = 'rgba(34, 84, 61, 0.74)'
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let s = 0; s < spans; s++) {
    const x0 = s * spanW
    const x1 = (s + 1) * spanW
    ctx.moveTo(x0, 1)
    ctx.quadraticCurveTo((x0 + x1) * 0.5, sag * 2, x1, 1)
  }
  ctx.stroke()

  const bulbsPerSpan = compact ? 5 : 7
  for (let s = 0; s < spans; s++) {
    const x0 = s * spanW
    const x1 = (s + 1) * spanW
    for (let b = 1; b < bulbsPerSpan; b++) {
      const t = b / bulbsPerSpan
      const bx = x0 + (x1 - x0) * t
      const by = (1 - t) * (1 - t) + 2 * t * (1 - t) * sag * 2 + t * t
      const idx = s * bulbsPerSpan + b
      const color = LIGHT_COLORS[idx % LIGHT_COLORS.length]
      const pulse = 0.55 + 0.45 * Math.sin(time * 2.4 + idx * 0.9)

      const glow = ctx.createRadialGradient(bx, by + 3, 0.5, bx, by + 3, 9 + pulse * 4)
      glow.addColorStop(0, `${color}CC`)
      glow.addColorStop(0.45, `${color}50`)
      glow.addColorStop(1, `${color}00`)
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(bx, by + 3, 9 + pulse * 4, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = color
      ctx.beginPath()
      ctx.ellipse(bx, by + 3, 2.2, 3.1, 0, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = 'rgba(255, 255, 255, 0.76)'
      ctx.beginPath()
      ctx.arc(bx - 0.6, by + 2.1, 0.8, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, outerR: number, innerR: number) {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const a = (Math.PI / 5) * i - Math.PI / 2
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fill()
}

/** 积雪圣诞松树（带挂灯彩球与树顶发光五角星）。 */
function drawChristmasTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  scale: number,
  time: number,
  seed: number,
) {
  ctx.save()
  ctx.translate(x, baseY)
  ctx.scale(scale, scale)

  ctx.fillStyle = '#5B3720'
  ctx.fillRect(-7, -18, 14, 22)

  const tiers = [
    { topY: -120, botY: -66, halfW: 32 },
    { topY: -94, botY: -36, halfW: 45 },
    { topY: -62, botY: -12, halfW: 56 },
  ]
  for (let i = tiers.length - 1; i >= 0; i--) {
    const t = tiers[i]
    const grad = ctx.createLinearGradient(0, t.topY, 0, t.botY)
    grad.addColorStop(0, '#1B6B46')
    grad.addColorStop(1, '#0F432D')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, t.topY)
    ctx.lineTo(t.halfW, t.botY)
    ctx.quadraticCurveTo(0, t.botY + 9, -t.halfW, t.botY)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = 'rgba(241, 248, 255, 0.92)'
    ctx.beginPath()
    ctx.moveTo(0, t.topY)
    ctx.lineTo(t.halfW * 0.44, t.topY + (t.botY - t.topY) * 0.44)
    ctx.quadraticCurveTo(t.halfW * 0.16, t.topY + (t.botY - t.topY) * 0.56, 0, t.topY + (t.botY - t.topY) * 0.4)
    ctx.quadraticCurveTo(-t.halfW * 0.18, t.topY + (t.botY - t.topY) * 0.56, -t.halfW * 0.44, t.topY + (t.botY - t.topY) * 0.44)
    ctx.closePath()
    ctx.fill()
  }

  const bulbs = [
    [-12, -82], [11, -76], [-22, -52], [4, -56], [24, -46],
    [-31, -24], [-9, -29], [16, -25], [34, -20],
  ]
  for (let i = 0; i < bulbs.length; i++) {
    const [bx, by] = bulbs[i]
    const c = LIGHT_COLORS[(i + seed) % LIGHT_COLORS.length]
    const twinkle = 0.55 + 0.45 * Math.sin(time * 2.8 + i * 1.1 + seed)
    ctx.fillStyle = `${c}55`
    ctx.beginPath()
    ctx.arc(bx, by, 4.5 + twinkle * 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.arc(bx, by, 2.4, 0, Math.PI * 2)
    ctx.fill()
  }

  const starPulse = 0.75 + 0.25 * Math.sin(time * 3.1 + seed)
  const starGlow = ctx.createRadialGradient(0, -124, 1, 0, -124, 18 * starPulse)
  starGlow.addColorStop(0, 'rgba(254, 240, 138, 0.95)')
  starGlow.addColorStop(0.5, 'rgba(250, 204, 21, 0.42)')
  starGlow.addColorStop(1, 'rgba(250, 204, 21, 0)')
  ctx.fillStyle = starGlow
  ctx.beginPath()
  ctx.arc(0, -124, 18 * starPulse, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#FDE047'
  drawStar(ctx, 0, -124, 8.5, 3.8)
  ctx.restore()
}

/** 暖光圣诞小木屋雪屋（含厚雪屋顶、暖橘窗户、圣诞花环与袅袅烟囱烟）。 */
function drawCozySnowCabin(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  scale: number,
  time: number,
) {
  ctx.save()
  ctx.translate(x, baseY)
  ctx.scale(scale, scale)

  const groundGlow = ctx.createRadialGradient(0, 2, 6, 0, 4, 84)
  groundGlow.addColorStop(0, 'rgba(251, 191, 36, 0.28)')
  groundGlow.addColorStop(1, 'rgba(251, 191, 36, 0)')
  ctx.fillStyle = groundGlow
  ctx.beginPath()
  ctx.ellipse(0, 2, 84, 22, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#8C3B2B'
  ctx.fillRect(24, -84, 14, 30)
  ctx.fillStyle = '#F8FAFC'
  ctx.beginPath()
  ctx.ellipse(31, -84, 9, 3.5, 0, 0, Math.PI * 2)
  ctx.fill()

  for (let i = 0; i < 4; i++) {
    const prog = (time * 0.28 + i * 0.25) % 1
    const sx = 31 + Math.sin(prog * Math.PI * 2 + i) * 10 + prog * 14
    const sy = -90 - prog * 48
    const sr = 5 + prog * 11
    const alpha = Math.sin(prog * Math.PI) * 0.34
    ctx.fillStyle = `rgba(226, 240, 255, ${alpha.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(sx, sy, sr, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.fillStyle = '#6B3E26'
  ctx.fillRect(-46, -48, 92, 50)
  ctx.fillStyle = '#59321D'
  ctx.fillRect(-46, -48, 92, 6)

  ctx.fillStyle = '#4A2616'
  ctx.beginPath()
  ctx.roundRect(-11, -30, 22, 32, [10, 10, 0, 0])
  ctx.fill()
  ctx.strokeStyle = '#22C55E'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, -17, 5.2, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#EF4444'
  ctx.beginPath()
  ctx.arc(0, -11.5, 1.8, 0, Math.PI * 2)
  ctx.fill()

  const flicker = 0.88 + 0.12 * Math.sin(time * 4.2)
  const drawWindow = (wx: number, wy: number) => {
    const winGlow = ctx.createRadialGradient(wx + 9, wy + 9, 2, wx + 9, wy + 9, 28)
    winGlow.addColorStop(0, `rgba(253, 224, 71, ${(0.45 * flicker).toFixed(3)})`)
    winGlow.addColorStop(1, 'rgba(251, 146, 60, 0)')
    ctx.fillStyle = winGlow
    ctx.beginPath()
    ctx.arc(wx + 9, wy + 9, 28, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = '#FDBA74'
    ctx.fillRect(wx, wy, 18, 18)
    ctx.fillStyle = '#FEF08A'
    ctx.fillRect(wx + 2, wy + 2, 14, 14)
    ctx.strokeStyle = '#5B321C'
    ctx.lineWidth = 2
    ctx.strokeRect(wx, wy, 18, 18)
    ctx.beginPath()
    ctx.moveTo(wx + 9, wy)
    ctx.lineTo(wx + 9, wy + 18)
    ctx.moveTo(wx, wy + 9)
    ctx.lineTo(wx + 18, wy + 9)
    ctx.stroke()
  }
  drawWindow(-36, -34)
  drawWindow(18, -34)

  ctx.fillStyle = '#7F1D1D'
  ctx.beginPath()
  ctx.moveTo(-58, -44)
  ctx.lineTo(0, -86)
  ctx.lineTo(58, -44)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = '#F8FBFF'
  ctx.beginPath()
  ctx.moveTo(-60, -45)
  ctx.lineTo(0, -90)
  ctx.lineTo(60, -45)
  ctx.quadraticCurveTo(46, -37, 34, -44)
  ctx.quadraticCurveTo(18, -36, 0, -44)
  ctx.quadraticCurveTo(-18, -36, -34, -44)
  ctx.quadraticCurveTo(-46, -37, -60, -45)
  ctx.closePath()
  ctx.fill()

  ctx.restore()
}

/** 圆顶爱斯基摩雪屋（Igloo）+ 门口暖光。 */
function drawIgloo(ctx: CanvasRenderingContext2D, x: number, baseY: number, scale: number, time: number) {
  ctx.save()
  ctx.translate(x, baseY)
  ctx.scale(scale, scale)

  const domeGrad = ctx.createLinearGradient(0, -48, 0, 2)
  domeGrad.addColorStop(0, '#F8FCFF')
  domeGrad.addColorStop(0.65, '#DCEEFF')
  domeGrad.addColorStop(1, '#BCD7F6')
  ctx.fillStyle = domeGrad
  ctx.beginPath()
  ctx.arc(0, 2, 42, Math.PI, 0)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.arc(0, 2, 31, Math.PI * 1.12, Math.PI * 1.88)
  ctx.moveTo(-36, -15)
  ctx.quadraticCurveTo(0, -23, 36, -15)
  ctx.moveTo(-24, -30)
  ctx.quadraticCurveTo(0, -35, 24, -30)
  ctx.stroke()

  ctx.fillStyle = '#EAF4FF'
  ctx.beginPath()
  ctx.arc(16, 2, 16, Math.PI, 0)
  ctx.closePath()
  ctx.fill()

  const flicker = 0.85 + 0.15 * Math.sin(time * 3.5 + 1.4)
  ctx.fillStyle = `rgba(251, 191, 36, ${(0.82 * flicker).toFixed(3)})`
  ctx.beginPath()
  ctx.arc(16, 2, 10, Math.PI, 0)
  ctx.closePath()
  ctx.fill()

  ctx.restore()
}

/** 戴红帽系红围巾的小雪人 + 树下小礼盒。 */
function drawSnowmanAndGifts(ctx: CanvasRenderingContext2D, x: number, baseY: number, scale: number) {
  ctx.save()
  ctx.translate(x, baseY)
  ctx.scale(scale, scale)

  ctx.fillStyle = '#F8FBFF'
  ctx.beginPath()
  ctx.arc(0, -14, 15, 0, Math.PI * 2)
  ctx.arc(0, -35, 10.5, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = '#78350F'
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-12, -20)
  ctx.lineTo(-24, -27)
  ctx.moveTo(12, -20)
  ctx.lineTo(24, -26)
  ctx.stroke()

  ctx.fillStyle = '#DC2626'
  ctx.beginPath()
  ctx.roundRect(-10, -27, 20, 5, 2.5)
  ctx.fill()
  ctx.fillRect(4, -25, 4.5, 11)

  ctx.fillStyle = '#1E293B'
  ctx.beginPath()
  ctx.arc(-3.5, -37, 1.4, 0, Math.PI * 2)
  ctx.arc(3.5, -37, 1.4, 0, Math.PI * 2)
  ctx.arc(0, -17, 1.4, 0, Math.PI * 2)
  ctx.arc(0, -10, 1.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#F97316'
  ctx.beginPath()
  ctx.moveTo(0, -35)
  ctx.lineTo(8, -33.5)
  ctx.lineTo(0, -32.2)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = '#DC2626'
  ctx.beginPath()
  ctx.moveTo(-9, -43)
  ctx.quadraticCurveTo(0, -56, 12, -48)
  ctx.lineTo(8, -43)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.ellipse(0, -43, 10, 2.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(12.5, -48, 2.8, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#EF4444'
  ctx.fillRect(19, -13, 12, 12)
  ctx.fillStyle = '#FDE047'
  ctx.fillRect(24, -13, 2.4, 12)
  ctx.fillRect(19, -8.2, 12, 2.4)

  ctx.fillStyle = '#22C55E'
  ctx.fillRect(33, -10, 10, 9)
  ctx.fillStyle = '#FEF08A'
  ctx.fillRect(37, -10, 2, 9)

  ctx.restore()
}

/** 底部圣诞村落场景（远山雪坡 + 左右圣诞树 + 暖光木屋雪屋 + 冰屋 + 小雪人）。 */
function drawChristmasVillage(ctx: CanvasRenderingContext2D, state: WinterSnowState) {
  const { width, height, compact, time } = state

  ctx.save()
  const hillGrad = ctx.createLinearGradient(0, height - 92, 0, height)
  hillGrad.addColorStop(0, 'rgba(186, 214, 248, 0.24)')
  hillGrad.addColorStop(1, 'rgba(148, 188, 236, 0.42)')
  ctx.fillStyle = hillGrad
  ctx.beginPath()
  ctx.moveTo(0, height)
  ctx.lineTo(0, height - (compact ? 40 : 62))
  ctx.quadraticCurveTo(width * 0.16, height - (compact ? 62 : 96), width * 0.34, height - (compact ? 26 : 36))
  ctx.quadraticCurveTo(width * 0.5, height - (compact ? 14 : 20), width * 0.68, height - (compact ? 30 : 40))
  ctx.quadraticCurveTo(width * 0.86, height - (compact ? 64 : 100), width, height - (compact ? 42 : 66))
  ctx.lineTo(width, height)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  const groundY = height - (compact ? 12 : 20)
  if (compact) {
    drawChristmasTree(ctx, 42, groundY, 0.66, time, 1)
    drawSnowmanAndGifts(ctx, 84, groundY + 4, 0.58)
    drawChristmasTree(ctx, width - 38, groundY, 0.68, time, 3)
    drawCozySnowCabin(ctx, width - 102, groundY + 4, 0.62, time)
    return
  }

  drawChristmasTree(ctx, 96, groundY - 4, 1.02, time, 1)
  drawChristmasTree(ctx, 160, groundY + 2, 0.78, time, 2)
  if (width >= 960) {
    drawIgloo(ctx, 232, groundY + 6, 0.9, time)
    drawSnowmanAndGifts(ctx, 300, groundY + 6, 0.85)
  } else {
    drawSnowmanAndGifts(ctx, 218, groundY + 6, 0.8)
  }

  drawChristmasTree(ctx, width - 74, groundY - 6, 1.12, time, 4)
  drawCozySnowCabin(ctx, width - 182, groundY + 4, 0.98, time)
  if (width >= 980) {
    drawChristmasTree(ctx, width - 278, groundY + 2, 0.84, time, 5)
  }
}

function strokeSixArmStar(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i
    const cx = Math.cos(a)
    const sy = Math.sin(a)
    ctx.moveTo(0, 0)
    ctx.lineTo(cx * r, sy * r)
    const bx = cx * r * 0.58
    const by = sy * r * 0.58
    const branch = r * 0.3
    ctx.moveTo(bx, by)
    ctx.lineTo(bx + Math.cos(a + 0.6) * branch, by + Math.sin(a + 0.6) * branch)
    ctx.moveTo(bx, by)
    ctx.lineTo(bx + Math.cos(a - 0.6) * branch, by + Math.sin(a - 0.6) * branch)
  }
  ctx.stroke()
}

function drawCrystalFlake(ctx: CanvasRenderingContext2D, f: Snowflake) {
  ctx.save()
  ctx.translate(f.x, f.y)
  ctx.rotate(f.rotation)
  const r = f.radius * 1.55

  ctx.lineCap = 'round'
  ctx.strokeStyle = `rgba(147, 197, 253, ${(f.alpha * 0.45).toFixed(3)})`
  ctx.lineWidth = 2.6
  strokeSixArmStar(ctx, r)

  ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(1, f.alpha + 0.14).toFixed(3)})`
  ctx.lineWidth = 1.35
  strokeSixArmStar(ctx, r)
  ctx.restore()
}

function drawSoftFlake(ctx: CanvasRenderingContext2D, f: Snowflake) {
  const outer = f.radius * 1.8
  const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, outer)
  grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, f.alpha + 0.14).toFixed(3)})`)
  grad.addColorStop(0.5, `rgba(235, 246, 255, ${(f.alpha * 0.82).toFixed(3)})`)
  grad.addColorStop(1, 'rgba(186, 224, 255, 0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(f.x, f.y, outer, 0, Math.PI * 2)
  ctx.fill()
}

/** 绘制落在页面所有可见框体（卡片/输入框/按钮/底栏）顶边的蓬松雪帽与柔美雪檐。 */
function drawShelfSnowdrifts(ctx: CanvasRenderingContext2D, shelves: SnowShelf[]) {
  for (const shelf of shelves) {
    if (!shelf.visible) continue
    const { drift, left, right, top, bucketSize, maxDrift } = shelf
    const span = right - left
    if (drift.length < 3 || span < 44) continue
    let peak = 0
    for (let i = 0; i < drift.length; i++) {
      if (drift[i] > peak) peak = drift[i]
    }
    if (peak < 0.5) continue

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(left, top + 1)
    for (let i = 0; i < drift.length - 1; i++) {
      const x0 = left + (i / (drift.length - 1)) * span
      const y0 = top - drift[i]
      const x1 = left + ((i + 1) / (drift.length - 1)) * span
      const y1 = top - drift[i + 1]
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5)
    }
    ctx.lineTo(right, top + 1)

    const scallops = Math.max(3, Math.round(span / 46))
    const stepW = span / scallops
    for (let i = scallops - 1; i >= 0; i--) {
      const sx1 = left + (i + 1) * stepW
      const sx0 = left + i * stepW
      const midX = (sx0 + sx1) * 0.5
      const idx = Math.min(drift.length - 1, Math.max(0, Math.round(((midX - left) / Math.max(1, span)) * (drift.length - 1))))
      const hang = Math.min(5.2, drift[idx] * 0.4)
      ctx.quadraticCurveTo(midX, top + 1 + hang, sx0, top + 1)
    }
    ctx.closePath()

    const grad = ctx.createLinearGradient(0, top - maxDrift, 0, top + 6)
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)')
    grad.addColorStop(0.7, 'rgba(238, 247, 255, 0.95)')
    grad.addColorStop(1, 'rgba(202, 226, 252, 0.88)')
    ctx.fillStyle = grad
    ctx.fill()

    // 淡蓝底影 + 白高光边，让雪帽在卡片顶边立体感十足
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)'
    ctx.lineWidth = bucketSize > 0 ? 1.05 : 1
    ctx.stroke()
    ctx.restore()
  }
}

function drawSnowdrift(ctx: CanvasRenderingContext2D, state: WinterSnowState) {
  const { drift, bucketSize, width, height, maxDrift } = state
  if (drift.length < 2) return

  let peak = 0
  for (let i = 0; i < drift.length; i++) {
    if (drift[i] > peak) peak = drift[i]
  }
  if (peak < 0.6) return

  const buildTopPath = (yOffset: number) => {
    ctx.beginPath()
    ctx.moveTo(0, height)
    ctx.lineTo(0, height - drift[0] + yOffset)
    for (let i = 0; i < drift.length - 1; i++) {
      const x0 = i * bucketSize
      const y0 = height - drift[i] + yOffset
      const x1 = Math.min(width, (i + 1) * bucketSize)
      const y1 = height - drift[i + 1] + yOffset
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5)
    }
    ctx.lineTo(width, height - drift[drift.length - 1] + yOffset)
    ctx.lineTo(width, height)
    ctx.closePath()
  }

  ctx.save()
  buildTopPath(-1.5)
  ctx.fillStyle = 'rgba(186, 224, 255, 0.34)'
  ctx.fill()

  buildTopPath(0)
  const snowGrad = ctx.createLinearGradient(0, height - maxDrift - 6, 0, height)
  snowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)')
  snowGrad.addColorStop(0.55, 'rgba(239, 247, 255, 0.96)')
  snowGrad.addColorStop(1, 'rgba(205, 227, 252, 0.95)')
  ctx.fillStyle = snowGrad
  ctx.fill()

  ctx.beginPath()
  ctx.moveTo(0, height - drift[0])
  for (let i = 0; i < drift.length - 1; i++) {
    const x0 = i * bucketSize
    const y0 = height - drift[i]
    const x1 = Math.min(width, (i + 1) * bucketSize)
    const y1 = height - drift[i + 1]
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5)
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.restore()
}

function drawReindeer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  legPhase: number,
  isRudolph: boolean,
) {
  ctx.save()
  ctx.translate(x, y)

  const strideA = Math.sin(legPhase) * 5
  const strideB = Math.cos(legPhase) * 5
  ctx.strokeStyle = '#92542A'
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-8, 6)
  ctx.lineTo(-12 - strideA, 17)
  ctx.moveTo(-4, 6)
  ctx.lineTo(-5 + strideB, 17)
  ctx.moveTo(7, 5)
  ctx.lineTo(10 + strideA, 16)
  ctx.moveTo(10, 5)
  ctx.lineTo(14 - strideB, 15)
  ctx.stroke()

  ctx.fillStyle = '#B46934'
  ctx.beginPath()
  ctx.ellipse(0, 2, 13, 7, -0.06, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#FEF3C7'
  ctx.beginPath()
  ctx.arc(-13, 0, 2.6, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#B46934'
  ctx.beginPath()
  ctx.ellipse(10, -5, 4.4, 7, 0.35, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(15, -10, 6.2, 4.4, -0.1, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = '#EF4444'
  ctx.lineWidth = 2.2
  ctx.beginPath()
  ctx.moveTo(6, -3)
  ctx.lineTo(13, -1)
  ctx.stroke()
  ctx.fillStyle = '#FDE047'
  ctx.beginPath()
  ctx.arc(12, 1, 2.2, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = '#784421'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(12, -14)
  ctx.lineTo(9, -22)
  ctx.moveTo(10, -18)
  ctx.lineTo(14, -21)
  ctx.moveTo(15, -14)
  ctx.lineTo(16, -21)
  ctx.stroke()

  ctx.fillStyle = '#0F172A'
  ctx.beginPath()
  ctx.arc(16.5, -11, 1.1, 0, Math.PI * 2)
  ctx.fill()

  if (isRudolph) {
    const glow = ctx.createRadialGradient(21, -9.5, 0.5, 21, -9.5, 9)
    glow.addColorStop(0, 'rgba(248, 113, 113, 0.98)')
    glow.addColorStop(1, 'rgba(239, 68, 68, 0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(21, -9.5, 9, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = isRudolph ? '#EF4444' : '#3B2314'
  ctx.beginPath()
  ctx.arc(21, -9.5, isRudolph ? 2.6 : 1.7, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

function drawSantaSleigh(ctx: CanvasRenderingContext2D, santa: SantaSleigh) {
  if (!santa.active) return

  ctx.save()
  ctx.translate(santa.x, santa.y)
  ctx.scale(santa.dir * santa.scale, santa.scale)
  const tilt = Math.cos(santa.phase) * 0.055 - santa.excited * 0.07
  ctx.rotate(tilt)

  const aura = ctx.createRadialGradient(8, -2, 8, 8, -2, 92)
  aura.addColorStop(0, santa.excited > 0.1 ? 'rgba(253, 224, 71, 0.34)' : 'rgba(254, 240, 138, 0.18)')
  aura.addColorStop(1, 'rgba(254, 240, 138, 0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(8, -2, 92, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(4, -2)
  ctx.quadraticCurveTo(22, 4, 38, -2)
  ctx.quadraticCurveTo(56, 3, 74, -4)
  ctx.stroke()

  drawReindeer(ctx, 36, -1 + Math.sin(santa.phase + 0.7) * 2.5, santa.phase * 2.4 + 1.2, false)
  drawReindeer(ctx, 72, -3 + Math.sin(santa.phase) * 3.2, santa.phase * 2.4, true)

  ctx.fillStyle = '#92400E'
  ctx.beginPath()
  ctx.ellipse(-30, -8, 12, 13, -0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#22C55E'
  ctx.fillRect(-36, -21, 9, 9)
  ctx.fillStyle = '#FDE047'
  ctx.fillRect(-32.5, -21, 2, 9)
  ctx.fillStyle = '#38BDF8'
  ctx.fillRect(-26, -18, 7, 7)

  ctx.fillStyle = '#EF4444'
  ctx.beginPath()
  ctx.ellipse(-12, -8, 11, 12, 0.08, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.ellipse(-11, -16, 8.5, 3.2, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#FDE2C8'
  ctx.beginPath()
  ctx.arc(-11, -22, 6.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.arc(-8.5, -18.5, 5.2, 0, Math.PI)
  ctx.fill()
  ctx.fillStyle = '#0F172A'
  ctx.beginPath()
  ctx.arc(-8.5, -22.5, 1.0, 0, Math.PI * 2)
  ctx.fill()

  const pomWave = Math.sin(santa.phase * 2.2) * 2.5
  ctx.fillStyle = '#EF4444'
  ctx.beginPath()
  ctx.moveTo(-17, -24)
  ctx.quadraticCurveTo(-13, -35, -24, -31 + pomWave)
  ctx.lineTo(-5, -25)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.ellipse(-11, -24.5, 7, 2.3, -0.1, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(-24.5, -30.5 + pomWave, 2.8, 0, Math.PI * 2)
  ctx.fill()

  const waveAngle = Math.sin(santa.phase * 3.1) * 0.35 + santa.excited * 0.45
  ctx.save()
  ctx.translate(-5, -13)
  ctx.rotate(-0.55 - waveAngle)
  ctx.strokeStyle = '#EF4444'
  ctx.lineWidth = 4.2
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(10, -5)
  ctx.stroke()
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.arc(11, -5.5, 2.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = '#DC2626'
  ctx.beginPath()
  ctx.moveTo(-42, -5)
  ctx.lineTo(-40, 8)
  ctx.quadraticCurveTo(-18, 12, 8, 8)
  ctx.quadraticCurveTo(16, 4, 14, -4)
  ctx.quadraticCurveTo(6, -1, 0, 1)
  ctx.lineTo(-28, 1)
  ctx.quadraticCurveTo(-36, -2, -42, -5)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = '#FDE047'
  ctx.lineWidth = 2.1
  ctx.beginPath()
  ctx.moveTo(-40, -3)
  ctx.quadraticCurveTo(-16, 3, 12, -2)
  ctx.stroke()

  ctx.strokeStyle = '#F59E0B'
  ctx.lineWidth = 2.6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-42, 15)
  ctx.lineTo(11, 15)
  ctx.quadraticCurveTo(21, 15, 22, 6)
  ctx.moveTo(-31, 9)
  ctx.lineTo(-31, 15)
  ctx.moveTo(-4, 9)
  ctx.lineTo(-4, 15)
  ctx.stroke()

  ctx.restore()
}

function drawBurstsAndTrails(ctx: CanvasRenderingContext2D, state: WinterSnowState) {
  for (const t of state.trails) {
    const progress = t.life / t.maxLife
    const alpha = (1 - progress) * 0.55
    ctx.fillStyle = `rgba(186, 230, 253, ${alpha.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(t.x, t.y, t.radius * (1 - progress * 0.4), 0, Math.PI * 2)
    ctx.fill()
  }

  for (const b of state.bursts) {
    const alpha = Math.max(0, 1 - b.life / b.maxLife)
    if (b.kind === 'snow') {
      ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.96).toFixed(3)})`
      ctx.strokeStyle = `rgba(186, 230, 253, ${(alpha * 0.6).toFixed(3)})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    } else if (b.kind === 'sparkle') {
      ctx.save()
      ctx.globalAlpha = alpha * 0.95
      ctx.fillStyle = SPARKLE_COLORS[b.colorIndex % SPARKLE_COLORS.length]
      ctx.translate(b.x, b.y)
      const r = b.radius * 1.45
      ctx.beginPath()
      ctx.moveTo(0, -r)
      ctx.lineTo(r * 0.35, -r * 0.35)
      ctx.lineTo(r, 0)
      ctx.lineTo(r * 0.35, r * 0.35)
      ctx.lineTo(0, r)
      ctx.lineTo(-r * 0.35, r * 0.35)
      ctx.lineTo(-r, 0)
      ctx.lineTo(-r * 0.35, -r * 0.35)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    } else {
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.translate(b.x, b.y)
      ctx.rotate(b.life * 4)
      const s = b.radius * 2.1
      ctx.fillStyle = GIFT_COLORS[b.colorIndex % GIFT_COLORS.length]
      ctx.fillRect(-s / 2, -s / 2, s, s)
      ctx.fillStyle = '#FEF08A'
      ctx.fillRect(-1, -s / 2, 2, s)
      ctx.fillRect(-s / 2, -1, s, 2)
      ctx.restore()
    }
  }
}

function renderWinterSnow(ctx: CanvasRenderingContext2D, state: WinterSnowState) {
  ctx.clearRect(0, 0, state.width, state.height)

  drawNightStars(ctx, state)
  drawTopGarlandLights(ctx, state)
  drawChristmasVillage(ctx, state)

  for (const f of state.flakes) {
    if (f.depth <= 0.7) drawSoftFlake(ctx, f)
  }

  drawSantaSleigh(ctx, state.santa)
  drawShelfSnowdrifts(ctx, state.shelves)

  for (const f of state.flakes) {
    if (f.depth > 0.7) {
      if (f.crystal) drawCrystalFlake(ctx, f)
      else drawSoftFlake(ctx, f)
    }
  }

  drawSnowdrift(ctx, state)
  drawBurstsAndTrails(ctx, state)
}

const INTENSITY_LABELS: Record<SnowIntensity, string> = {
  off: '关',
  light: SNOW_INTENSITY_PRESETS.light.label,
  medium: SNOW_INTENSITY_PRESETS.medium.label,
  heavy: SNOW_INTENSITY_PRESETS.heavy.label,
}

export default function WinterSnow() {
  const [intensity, setIntensity] = useState<SnowIntensity>(() =>
    readSnowIntensity(typeof localStorage !== 'undefined' ? localStorage : null, prefersReducedMotion()),
  )
  const enabled = intensity !== 'off'
  const [menuOpen, setMenuOpen] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ctrlRef = useRef<HTMLDivElement | null>(null)
  const switchRef = useRef<HTMLDivElement | null>(null)
  const stateRef = useRef<WinterSnowState | null>(null)
  const intensityRef = useRef<SnowIntensity>(intensity)
  const shelfElsRef = useRef<Map<string, HTMLElement>>(new Map())
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const pendingSantaRef = useRef(false)
  const draggingSwitchRef = useRef(false)

  intensityRef.current = intensity

  // 同步圣诞冬夜主题属性到根元素；关闭时立即移除，无损还原原浅色页面
  useEffect(() => {
    const root = document.documentElement
    if (enabled) {
      root.dataset.winterSnow = 'on'
    } else {
      delete root.dataset.winterSnow
    }
    return () => {
      delete root.dataset.winterSnow
    }
  }, [enabled])

  // 在小雪 / 中雪 / 大雪间实时调节雪量，不清空已有积雪与圣诞老人
  useEffect(() => {
    if (intensity !== 'off' && stateRef.current) {
      setSnowIntensity(stateRef.current, intensity)
    }
  }, [intensity])

  const applyIntensity = useCallback((next: SnowIntensity) => {
    setIntensity((prev) => {
      if (prev === next) return prev
      writeSnowIntensity(typeof localStorage !== 'undefined' ? localStorage : null, next)
      return next
    })
  }, [])

  const pickIntensityFromClientX = useCallback((clientX: number) => {
    const el = switchRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(0.999, (clientX - rect.left) / rect.width))
    const idx = Math.floor(ratio * SNOW_INTENSITY_ORDER.length)
    applyIntensity(SNOW_INTENSITY_ORDER[idx])
  }, [applyIntensity])

  const onSwitchPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    draggingSwitchRef.current = true
    e.currentTarget.setPointerCapture?.(e.pointerId)
    pickIntensityFromClientX(e.clientX)
  }, [pickIntensityFromClientX])

  const onSwitchPointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingSwitchRef.current) return
    pickIntensityFromClientX(e.clientX)
  }, [pickIntensityFromClientX])

  const onSwitchPointerEnd = useCallback(() => {
    draggingSwitchRef.current = false
  }, [])

  const onSwitchKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    const idx = SNOW_INTENSITY_ORDER.indexOf(intensity)
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      applyIntensity(SNOW_INTENSITY_ORDER[Math.min(SNOW_INTENSITY_ORDER.length - 1, idx + 1)])
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      applyIntensity(SNOW_INTENSITY_ORDER[Math.max(0, idx - 1)])
    } else if (e.key === 'Home') {
      e.preventDefault()
      applyIntensity(SNOW_INTENSITY_ORDER[0])
    } else if (e.key === 'End') {
      e.preventDefault()
      applyIntensity(SNOW_INTENSITY_ORDER[SNOW_INTENSITY_ORDER.length - 1])
    }
  }, [applyIntensity, intensity])

  const handleSummonSanta = useCallback(() => {
    if (!enabled) {
      pendingSantaRef.current = true
      applyIntensity('light')
      return
    }
    if (stateRef.current) {
      summonSanta(stateRef.current)
    }
  }, [applyIntensity, enabled])

  const handleClearSnow = useCallback(() => {
    if (stateRef.current) {
      clearSnowdrift(stateRef.current)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (ctrlRef.current && !ctrlRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // Canvas 动画循环、全站框体探测 + 帧级跟随 + 全局指针扫雪监听
  useEffect(() => {
    if (!enabled) {
      stateRef.current = null
      pointerRef.current = null
      shelfElsRef.current.clear()
      return
    }

    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const rescanShelves = () => {
      if (stateRef.current && canvas.clientWidth && !document.documentElement.dataset.journeyMotion) {
        syncSnowShelves(stateRef.current, collectVisibleShelves(shelfElsRef.current))
      }
    }

    const trackShelfFrames = () => {
      const st = stateRef.current
      if (!st || st.shelves.length === 0) return
      const posMap = new Map<string, { left: number; right: number; top: number; visible: boolean }>()
      for (const shelf of st.shelves) {
        const el = shelfElsRef.current.get(shelf.id)
        if (!el || !el.isConnected || el.closest('[inert]')) {
          posMap.set(shelf.id, { left: 0, right: 0, top: -999, visible: false })
          continue
        }
        const bounds = getClippedTopBounds(el)
        if (!bounds) {
          posMap.set(shelf.id, { left: 0, right: 0, top: -999, visible: false })
          continue
        }
        posMap.set(shelf.id, { left: bounds.left, right: bounds.right, top: bounds.top, visible: true })
      }
      updateShelfPositions(st, posMap)
    }

    const syncCanvasSize = () => {
      const w = window.innerWidth
      const h = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!stateRef.current) {
        const activeLevel: ActiveSnowIntensity = intensityRef.current === 'off' ? 'medium' : intensityRef.current
        stateRef.current = createWinterSnowState(w, h, { intensity: activeLevel })
      } else {
        resizeWinterSnowState(stateRef.current, w, h)
      }
      rescanShelves()
    }

    syncCanvasSize()
    if (pendingSantaRef.current && stateRef.current) {
      pendingSantaRef.current = false
      summonSanta(stateRef.current)
    }

    const onPointerMove = (e: PointerEvent) => {
      const st = stateRef.current
      if (!st || !canvas.clientWidth) {
        pointerRef.current = null
        return
      }
      const prev = pointerRef.current
      if (prev) {
        sweepSnow(st, prev.x, prev.y, e.clientX, e.clientY)
      }
      pointerRef.current = { x: e.clientX, y: e.clientY }
    }

    const onPointerLeave = () => {
      pointerRef.current = null
    }

    let rafId = 0
    let lastTs = 0
    let shelfScanAccum = 0

    // 转场时雪景画布固定在页面上方，必须在旧页面快照前清掉框体积雪。
    const navigation = new MutationObserver(() => {
      const st = stateRef.current
      if (!st) return
      shelfScanAccum = 0
      if (document.documentElement.dataset.journeyMotion) {
        shelfElsRef.current.clear()
        syncSnowShelves(st, [])
      } else {
        rescanShelves()
      }
      renderWinterSnow(ctx, st)
    })
    navigation.observe(document.documentElement, { attributeFilter: ['data-journey-motion'] })

    const frame = (ts: number) => {
      rafId = 0
      if (document.hidden || !canvas.clientWidth) return
      const dt = lastTs ? (ts - lastTs) / 1000 : 1 / 60
      lastTs = ts
      shelfScanAccum += dt
      const st = stateRef.current
      if (st) {
        if (shelfScanAccum >= 0.32) {
          shelfScanAccum = 0
          rescanShelves()
        } else {
          trackShelfFrames()
        }
        stepWinterSnow(st, dt)
        renderWinterSnow(ctx, st)
      }
      rafId = window.requestAnimationFrame(frame)
    }

    const startLoop = () => {
      if (!rafId && !document.hidden && canvas.clientWidth) {
        lastTs = 0
        rafId = window.requestAnimationFrame(frame)
      }
    }

    const onVisibility = () => {
      if (document.hidden || !canvas.clientWidth) {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      } else {
        rescanShelves()
        startLoop()
      }
    }

    const onScroll = () => {
      if (!canvas.clientWidth) return
      trackShelfFrames()
      shelfScanAccum = Math.max(shelfScanAccum, 0.24)
    }

    window.addEventListener('resize', syncCanvasSize)
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerup', onPointerLeave, { passive: true })
    window.addEventListener('pointercancel', onPointerLeave, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    // The route workspace hides the entire snow layer without changing the saved theme.
    const visibility = new ResizeObserver(onVisibility)
    visibility.observe(canvas)
    startLoop()

    return () => {
      navigation.disconnect()
      visibility.disconnect()
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', syncCanvasSize)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerLeave)
      window.removeEventListener('pointercancel', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled])

  const activeIndex = SNOW_INTENSITY_ORDER.indexOf(intensity)
  const badgeText = intensity === 'off' ? '不下雪' : INTENSITY_LABELS[intensity]

  return (
    <>
      {enabled && <canvas ref={canvasRef} className="winter-snow-canvas" aria-hidden="true" />}
      <div ref={ctrlRef} className="winter-snow-ctrl">
        {menuOpen && (
          <div className="winter-snow-panel" role="dialog" aria-label="冬日圣诞雪景设置">
            <div className="winter-snow-head">
              <strong>雪量调节</strong>
              <span className="winter-snow-badge">{badgeText}</span>
            </div>
            <div
              ref={switchRef}
              className="winter-snow-switch"
              role="radiogroup"
              aria-label="选择下雪大小"
              style={{ '--snow-step': activeIndex } as CSSProperties}
              onPointerDown={onSwitchPointerDown}
              onPointerMove={onSwitchPointerMove}
              onPointerUp={onSwitchPointerEnd}
              onPointerCancel={onSwitchPointerEnd}
              onKeyDown={onSwitchKeyDown}
            >
              <span className="winter-snow-thumb" aria-hidden="true" />
              {SNOW_INTENSITY_ORDER.map((level) => (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={intensity === level}
                  className="winter-snow-stop"
                  onClick={() => applyIntensity(level)}
                >
                  {INTENSITY_LABELS[level]}
                </button>
              ))}
            </div>
            <div className="winter-snow-actions">
              <button type="button" className="winter-snow-action" onClick={handleSummonSanta}>
                召唤圣诞老人
              </button>
              <button
                type="button"
                className="winter-snow-action"
                disabled={!enabled}
                onClick={handleClearSnow}
              >
                扫清积雪
              </button>
            </div>
            <p className="winter-snow-tip">可点选或左右拖动拨块切换雪量；划动框顶与底部可扫雪</p>
          </div>
        )}
        <button
          type="button"
          className="winter-snow-trigger"
          data-active={enabled ? 'true' : 'false'}
          data-intensity={intensity}
          aria-expanded={menuOpen}
          aria-label={`圣诞冬夜雪景设置（当前：${badgeText}）`}
          title={`雪量：${badgeText}（点击调节）`}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2v20M4.93 7.5l14.14 9M19.07 7.5l-14.14 9" />
            <path d="M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5" />
            <path d="M5.5 10.5 8 10l-.5-2.5M18.5 13.5 16 14l.5 2.5" />
            <path d="M16.5 7.5 16 10l2.5.5M7.5 16.5 8 14l-2.5-.5" />
          </svg>
        </button>
      </div>
    </>
  )
}

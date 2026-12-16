import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

type Drag = {
  panel: HTMLElement; pointer: number; start: number; height: number
  y: number; time: number; speed: number; stops: number[]
}

function release(panel: HTMLElement) {
  delete panel.dataset.dragging
  panel.style.removeProperty('--drag-height')
}

export default function TripPanelHandle({ level, change }: { level: number; change: (level: number) => void }) {
  const drag = useRef<Drag | null>(null)
  useLayoutEffect(() => () => {
    if (drag.current) release(drag.current.panel)
    drag.current = null
  }, [level])

  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || drag.current || (e.target as Element).closest('button')) return
    const panel = e.currentTarget.parentElement
    const size = panel?.offsetParent?.clientHeight
    if (!panel || !size) return
    const height = panel.getBoundingClientRect().height
    const high = Math.max(0, Math.min(size - 100, size * .83))
    const stops = [Math.min(high, Math.max(220, size * .28)), Math.min(high, Math.max(300, size * .58)), high]
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      panel, pointer: e.pointerId, start: e.clientY, height, time: e.timeStamp, y: e.clientY, speed: 0,
      stops,
    }
    panel.style.setProperty('--drag-height', height + 'px')
    panel.dataset.dragging = ''
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    const dt = e.timeStamp - d.time
    if (dt > 0) d.speed = (dt > 80 ? 0 : .35 * d.speed) + .65 * (d.y - e.clientY) / dt
    d.y = e.clientY
    d.time = e.timeStamp
    const height = d.height + d.start - d.y
    const bounded = Math.max(d.stops[0], Math.min(d.stops[2], height))
    const excess = height - bounded
    d.panel.style.setProperty('--drag-height', bounded + excess / (4 + Math.abs(excess) / 24) + 'px')
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    drag.current = null
    release(d.panel)
    if (e.type !== 'pointerup' || Math.abs(d.start - e.clientY) < 4) return
    const speed = e.timeStamp - d.time > 80 ? 0 : d.speed
    const projected = d.height + d.start - e.clientY + Math.max(-230, Math.min(230, speed * 140))
    change(d.stops.reduce((best, h, i) => Math.abs(h - projected) < Math.abs(d.stops[best] - projected) ? i : best, level))
  }
  return <div className="trip-panel-handle" onPointerDown={start} onPointerMove={move}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
    <i aria-hidden /><span>当天行程</span>
    <button type="button" aria-label={level === 2 ? '收起行程面板' : '展开行程面板'} onClick={() => change((level + 1) % 3)}>
      {level === 2 ? <ChevronDown size={18}/> : <ChevronUp size={18}/>}
    </button>
  </div>
}

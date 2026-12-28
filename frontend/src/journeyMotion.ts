import { flushSync } from 'react-dom'

type Motion = 'next' | 'previous' | 'open' | 'back' | 'rise' | 'lower'
let active: ViewTransition | undefined
let seq = 0

// 转场期间浏览器把点击都算到 <html> 上，按钮收不到（每次约 0.4 秒点了没反应）。
// 所以按下时立刻结束转场，抬起后把这次点击交还给指针下的控件。
if (typeof document !== 'undefined') {
  let interrupted = false
  document.addEventListener('pointerdown', () => {
    interrupted = !!active
    active?.skipTransition()
  }, { capture: true, passive: true })
  document.addEventListener('click', (e) => {
    if (!interrupted) return
    interrupted = false
    if (e.target !== document.documentElement) return
    const control = document.elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('button, a, input, textarea, select, summary, label, [role="button"]')
    control?.focus({ preventScroll: true })
    control?.click()
  }, true)
}

export function navigateWithMotion(motion: Motion | null, update: () => void, book?: HTMLElement) {
  const root = document.documentElement
  const id = ++seq
  active?.skipTransition()
  active = undefined
  delete root.dataset.journeyMotion
  delete root.dataset.journeyBook
  document.querySelector('[data-opening-book]')?.removeAttribute('data-opening-book')
  if (!motion || !document.startViewTransition || document.hidden ||
    matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return
  }

  root.dataset.journeyMotion = motion
  if (book) {
    root.dataset.journeyBook = 'open'
    book.dataset.openingBook = ''
  }
  const transition = document.startViewTransition(() => {
    // skipTransition still calls the update callback. Only the newest navigation owns it.
    if (id === seq) flushSync(update)
  })
  if (id !== seq) {
    transition.skipTransition()
    return
  }
  active = transition
  transition.ready.catch(() => {}) // Interrupted captures reject ready, even on normal double taps.
  const clear = () => {
    if (id !== seq) return
    active = undefined
    delete root.dataset.journeyMotion
    delete root.dataset.journeyBook
    book?.removeAttribute('data-opening-book')
  }
  transition.finished.then(clear, clear)
}

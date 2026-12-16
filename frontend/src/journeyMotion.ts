import { flushSync } from 'react-dom'

type Motion = 'next' | 'previous' | 'open' | 'back' | 'rise' | 'lower'
let active: ViewTransition | undefined
let seq = 0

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

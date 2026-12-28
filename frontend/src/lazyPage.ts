import { lazy, type ComponentType } from 'react'

// 页面代码按需加载 + 空闲时预取：点卡片时不必再等几百 KB 的下载。
// 预取失败不能打断用户（不刷新）：脚本没下来，点击时会重新下载；样式没下来 Vite 不会重试，
// 直接打开会是没样式的页面，所以记下来，真的要打开时再刷新一次。
let prefetching = false
let opening = 0
let cssMissing = false
const loaded = new Map<() => Promise<unknown>, unknown>()

function reloadOnce() {
  if (sessionStorage.getItem('reloaded_for_new_version')) return
  sessionStorage.setItem('reloaded_for_new_version', '1')
  window.location.reload()
}

export function handlePreloadError(event: Event) {
  if (prefetching && !opening) {
    const { payload } = event as Event & { payload?: Error }
    if (/preload CSS/i.test(payload?.message ?? '')) cssMissing = true
    event.preventDefault()
    return
  }
  reloadOnce()
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => {
    // 已经下载好：同步交给 React，不闪「正在打开…」占位页（那一闪会让内容再晚约半秒）。
    const page = loaded.get(load) as { default: T } | undefined
    if (page) return { then: (done: (page: { default: T }) => void) => done(page) } as Promise<{ default: T }>
    if (cssMissing) reloadOnce()
    opening++
    return load().finally(() => { opening-- })
  })
}

/** 首屏稳定后逐个预取；省流量模式不预取。返回取消函数。 */
export function prefetchPages(loads: (() => Promise<unknown>)[], delay = 1200) {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return () => {}
  let alive = true
  const timer = window.setTimeout(async () => {
    for (const load of loads) {
      if (!alive) return
      prefetching = true
      try {
        const page = await load()
        if (page && !cssMissing) loaded.set(load, page)
      } catch { return } finally { prefetching = false }
    }
  }, delay)
  return () => { alive = false; window.clearTimeout(timer) }
}

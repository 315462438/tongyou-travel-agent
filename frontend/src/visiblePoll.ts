type PollDocument = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>

/**
 * 只在页面可见时轮询；切回来立即补拉一次，不等下一个周期。返回停止函数。
 *
 * 不要用在通知未读上：标签页标题的 (3) 就是给切走的人看的，那条轮询必须在后台继续。
 */
export function pollWhileVisible(run: () => void, ms: number, doc: PollDocument = document): () => void {
  const timer = setInterval(() => { if (!doc.hidden) run() }, ms)
  const onVisibility = () => { if (!doc.hidden) run() }
  doc.addEventListener('visibilitychange', onVisibility)
  return () => {
    clearInterval(timer)
    doc.removeEventListener('visibilitychange', onVisibility)
  }
}

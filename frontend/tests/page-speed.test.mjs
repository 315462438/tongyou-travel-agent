import test from 'node:test'
import assert from 'node:assert/strict'

const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) } }
let reloads = 0
globalThis.localStorage = store()
globalThis.sessionStorage = store()
globalThis.window = { setTimeout, clearTimeout, location: { reload: () => { reloads++ } } }
const { viewCache, cached, setToken, clearToken } = await import('../src/api.ts')
const { handlePreloadError, lazyPage, prefetchPages } = await import('../src/lazyPage.ts')
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms))
const failure = message => { const e = new Event('vite:preloadError', { cancelable: true }); e.payload = new Error(message); return e }

test('cached page data never survives a change of account', () => {
  for (const change of [clearToken, () => setToken('other')]) {
    viewCache.set('trips', [{ id: 't1' }])
    assert.equal(cached('trips').length, 1)
    change()
    assert.equal(cached('trips'), undefined)
  }
})

test('prefetch loads pages one by one and stops when cancelled', async () => {
  const seen = []
  prefetchPages([async () => { seen.push('a') }, async () => { seen.push('b') }], 0)
  await tick()
  assert.deepEqual(seen, ['a', 'b'])
  prefetchPages([async () => { seen.push('c') }], 5)()
  await tick()
  assert.deepEqual(seen, ['a', 'b'])
})

test('a prefetched page renders on the first pass instead of suspending', async () => {
  const Page = () => 'ready'
  const open = page => page._init(page._payload)
  const load = async () => ({ default: Page })
  assert.throws(() => open(lazyPage(load)), 'not downloaded yet: suspends')
  prefetchPages([load], 0)
  await tick()
  assert.equal(open(lazyPage(load)), Page)
})

test('a failed prefetch never reloads the page under the user; a failed open still does, once', async () => {
  const quiet = failure('Failed to fetch dynamically imported module')
  prefetchPages([async () => { handlePreloadError(quiet) }], 0)
  await tick()
  assert.ok(quiet.defaultPrevented)
  assert.equal(reloads, 0)
  handlePreloadError(failure('Failed to fetch dynamically imported module'))
  handlePreloadError(failure('Failed to fetch dynamically imported module'))
  assert.equal(reloads, 1)
})

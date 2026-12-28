export const API = '/travel/api'

const TOKEN_KEY = 'travel_token'

export const getToken = () => localStorage.getItem(TOKEN_KEY) || ''
// 看过的页面数据：再次打开先显示它，同时照常请求最新的。只在内存里，换账号即清空。
export const viewCache = new Map<string, unknown>()
export const cached = <T,>(key: string) => viewCache.get(key) as T | undefined

export const setToken = (t: string) => { viewCache.clear(); localStorage.setItem(TOKEN_KEY, t) }
export const clearToken = () => { viewCache.clear(); localStorage.removeItem(TOKEN_KEY) }

let onUnauthorized: (() => void) | null = null
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn
}

/** 带登录令牌的 fetch；401 时清 token 并回登录页。 */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {})
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(input, { ...init, headers })
  if (res.status === 401) {
    clearToken()
    onUnauthorized?.()
  }
  return res
}

import { API, authFetch } from './api'
import type { TripStop } from './pages/Trips'

export type QuickField = 'name' | 'note' | 'start_time'
export type StopValues = Partial<Pick<TripStop, QuickField | 'day' | 'location'>>
export class StopEditError extends Error {
  current?: TripStop
  constructor(message: string, current?: TripStop) { super(message); this.current = current }
}

export function guardedEdit(stop: TripStop, changes: StopValues) {
  const expected: StopValues = {}
  for (const key of Object.keys(changes) as (keyof StopValues)[]) Object.assign(expected, {[key]: stop[key]})
  // A rename invalidates coordinates. Check them as well so undo cannot erase a subsequent location fix.
  if ('name' in changes) expected.location = stop.location
  return {...changes, expected}
}

export function reverseEdit(before: TripStop, after: TripStop, changes: StopValues) {
  const previous: StopValues = {}
  for (const key of Object.keys(changes) as (keyof StopValues)[]) Object.assign(previous, {[key]: before[key]})
  if ('name' in changes) previous.location = before.location
  return guardedEdit(after, previous)
}

export async function patchTripStop(tripId: string, stopId: string, body: StopValues & {expected: StopValues}): Promise<TripStop> {
  let response: Response
  const controller = new AbortController(), timeout = window.setTimeout(()=>controller.abort(),20000)
  try {
    response = await authFetch(`${API}/trips/${tripId}/stops/${stopId}`, {
      method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: controller.signal,
    })
  } catch { throw new StopEditError('网络连接失败，输入已保留，请重试') }
  finally { window.clearTimeout(timeout) }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new StopEditError(typeof data.detail === 'string' ? data.detail : data.detail?.message || '保存失败，请重试', data.detail?.current)
  return data
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { coverCity, tripCaption } from '../src/tripCover.ts'

test('cover uses first destination', () => {
  assert.equal(coverCity('杭州、上海'), '杭州')
  assert.equal(coverCity('武汉→长沙'), '武汉')
})

test('calendar dates for planned, upcoming, ongoing and past trips', () => {
  const at = today => tripCaption('2026-12-31', 3, today)
  assert.equal(at('2026-12-30').status, '还有 1 天出发')
  assert.equal(at('2026-12-31').dates, '12.31 – 2027.01.02')
  assert.equal(at('2027-01-02').status, '旅行中 · 第 3 天')
  assert.equal(at('2027-01-03').status, '已结束')
  assert.equal(tripCaption(undefined, 1, '2026-12-31').status, '规划中')
  assert.equal(tripCaption('2026-02-31', 1, '2026-12-31').dates, '日期待定')
})

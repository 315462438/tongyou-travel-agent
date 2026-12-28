import test from 'node:test'
import assert from 'node:assert/strict'
import { coverCity, tripCaption, fillCities } from '../src/tripCover.ts'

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

test('inspiration row is always topped up to four distinct cities', () => {
  const spare = ['杭州', '平潭岛', '武功山', '武汉']
  assert.deepEqual(fillCities(['郑州'], spare), ['郑州', '杭州', '平潭岛', '武功山'])
  assert.deepEqual(fillCities(['杭州市', '福建平潭岛'], spare), ['杭州市', '福建平潭岛', '武功山', '武汉'])
  assert.deepEqual(fillCities(['东京', '大理', '延吉', '成都', '西安'], spare), ['东京', '大理', '延吉', '成都'])
  assert.deepEqual(fillCities(spare, spare), spare)
})

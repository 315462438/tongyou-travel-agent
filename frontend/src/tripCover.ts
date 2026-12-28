export function coverCity(destination: string) {
  return destination.split(/[、,，→/;；\s]+/)[0].trim().slice(0, 12)
}

/** 真实热门不足一排时用备选补齐，否则剩下的卡片会被拉宽、图片糊成一条。 */
export function fillCities(cities: string[], spare: string[], size = 4) {
  const out = cities.slice(0, size)
  for (const city of spare) {
    if (out.length < size && !out.some((x) => x.includes(city) || city.includes(x))) out.push(city)
  }
  return out
}

// Both arguments are local calendar dates. UTC day arithmetic avoids DST jumps.
export function tripCaption(start: string | undefined, days: number, today: string) {
  const time = Date.parse(start || '')
  if (!start || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== start) {
    return { status: '规划中', dates: '日期待定' }
  }
  const offset = (Date.parse(today) - time) / 86400000
  const end = new Date(time + (days - 1) * 86400000).toISOString().slice(0, 10)
  const status = offset < 0 ? `还有 ${-offset} 天出发` : offset < days ? `旅行中 · 第 ${offset + 1} 天` : '已结束'
  const date = (day: string) => day.slice(day.slice(0, 4) === today.slice(0, 4) ? 5 : 0).replaceAll('-', '.')
  return { status, dates: days === 1 ? date(start) : date(start) + ' – ' + date(end) }
}

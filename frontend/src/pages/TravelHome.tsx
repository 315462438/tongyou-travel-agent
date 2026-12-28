import { useEffect, useState, type PointerEvent } from 'react'
import { ArrowUpRight, Bell, CalendarDays, ChevronRight, Import, MapPin, MessageCircle, Plus, Users } from 'lucide-react'
import { BrandIcon } from '../components/Brand'
import { coverCity, tripCaption } from '../tripCover'
import flight from '../assets/travel-1436491865332-7a61a109cc05.webp'
import lake from '../assets/travel-1476514525535-07fb3b4ae5f1.webp'
import beach from '../assets/travel-1507525428034-b723cf961d3e.webp'
import hills from '../assets/travel-1469474968028-56623f02e42e.webp'
import { API, authFetch, cached, viewCache } from '../api'

import { pickNavUrl, type NavLinks } from '../interaction'

function resetTilt({ currentTarget }: PointerEvent<HTMLButtonElement>) {
  currentTarget.style.removeProperty('--tilt-x')
  currentTarget.style.removeProperty('--tilt-y')
}

const cardTilt = {
  onPointerMove({ currentTarget: card, clientX, clientY, pointerType }: PointerEvent<HTMLButtonElement>) {
    if (pointerType !== 'mouse' || !matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return
    const rect = card.getBoundingClientRect()
    const axis = (ratio: number) => Math.max(-1, Math.min(1, ratio * 2 - 1)).toFixed(3)
    card.style.setProperty('--tilt-x', axis((clientX - rect.left) / rect.width))
    card.style.setProperty('--tilt-y', axis((clientY - rect.top) / rect.height))
  },
  onPointerLeave: resetTilt,
  onPointerCancel: resetTilt,
}

const themes = [lake, beach, hills, flight]
function Photo({ url, fallback }: { url?: string; fallback: string }) {
  return <img className="album-photo" alt="" decoding="async"
    src={url ? `${API}/img?u=${encodeURIComponent(url)}` : fallback}
    onError={e => { if (e.currentTarget.getAttribute('src') !== fallback) e.currentTarget.src = fallback }} />
}

interface Trip { start_date?: string; id: string; title: string; destination: string; days: number; role: string }
interface TodayTrip {
  id: string; title: string; destination: string; days: number
  day?: number; day_title?: string; starts_in?: number
  stops?: { id: string; name: string; start_time: string; note: string; nav: NavLinks | null }[]
}
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export default function TravelHome({ name, recent, onResume, cities, covers, unread, onTrip, onAll, onCreate, onAsk, onNotifications }: {
  recent?: string; onResume: () => void
  name: string; unread: number; cities: string[]; covers: Record<string, string>
  onTrip: (id: string, source?: HTMLButtonElement) => void; onAll: () => void; onCreate: () => void
  onAsk: (prompt?: string) => void; onNotifications: () => void
}) {
  const [trips, setTrips] = useState<Trip[]>(() => cached<Trip[]>('trips') ?? [])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(() => viewCache.has('trips') ? 'ready' : 'loading')
  const [retry, setRetry] = useState(0)
  // 出行期间（或临出发）首页先给今天的安排，不用再去翻行程
  const [today, setToday] = useState<TodayTrip | null>(() => cached<TodayTrip | null>(`today:${localDate()}`) ?? null)
  useEffect(() => {
    const controller = new AbortController()
    const date = localDate()
    authFetch(`${API}/trips/today?date=${date}`, { signal: controller.signal })
      .then(async r => {
        if (!r.ok) return
        const { trip } = await r.json()
        if (!controller.signal.aborted) { setToday(trip); viewCache.set(`today:${date}`, trip) }
      }).catch(() => {})
    return () => controller.abort()
  }, [retry])
  useEffect(() => {
    const controller = new AbortController()
    if (!viewCache.has('trips')) setState('loading')
    authFetch(`${API}/trips`, { signal: controller.signal }).then(async r => {
      if (!r.ok) throw new Error('trips')
      const data = await r.json()
      if (!controller.signal.aborted) { setTrips(data); setState('ready'); viewCache.set('trips', data) }
    }).catch(() => { if (!controller.signal.aborted && !viewCache.has('trips')) setState('error') })
    return () => controller.abort()
  }, [retry])
  const [album, setAlbum] = useState<Record<string, string>>(() => cached<Record<string, string>>('album') ?? {})
  const visible = trips.slice(0, 4)
  const params = new URLSearchParams()
  for (const city of new Set(visible.map(t => coverCity(t.destination || '')))) {
    if (city && !cities.includes(city)) params.append('destinations', city)
  }
  const query = params.toString()
  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    authFetch(`${API}/onboarding/covers?${query}`, { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (!controller.signal.aborted && data?.covers) { setAlbum(data.covers); viewCache.set('album', data.covers) } })
      .catch(() => {})
    return () => controller.abort()
  }, [query])

  return <section className="travel-home" aria-label="旅行首页">
    <header className="travel-toolbar">
      <span className="travel-wordmark"><BrandIcon size={32} />17同游</span>
      <span className="travel-greeting">{name}，你好</span>
      <button onClick={onNotifications} aria-label={unread ? `通知，${unread} 条未读` : '通知'} title="通知">
        <Bell size={20} />{unread > 0 && <span className="travel-unread">{unread > 99 ? '99+' : unread}</span>}
      </button>
    </header>
    {today && <section className="travel-today" aria-label={today.day ? '今天的行程' : '即将出发'}>
      <button className="travel-today-head" onClick={() => onTrip(today.id)}>
        <span><small>{today.day ? `今天 · 第 ${today.day} / ${today.days} 天` : today.starts_in === 1 ? '明天出发' : `还有 ${today.starts_in} 天出发`}</small><strong>{today.day_title || today.title}</strong></span>
        <i aria-hidden>打开行程 ↗</i>
      </button>
      {today.day && !today.stops?.length && <p className="travel-today-empty">今天还没有安排，打开行程加几个地点。</p>}
      {!!today.stops?.length && <ol>{today.stops.slice(0, 5).map(stop => <li key={stop.id}>
        <span>{stop.start_time && <time>{stop.start_time}</time>}<b>{stop.name}</b></span>
        {stop.nav && <a href={pickNavUrl(stop.nav, navigator.userAgent)} target="_blank" rel="noopener noreferrer" aria-label={`导航到 ${stop.name}`}>导航</a>}
      </li>)}{today.stops.length > 5 && <li className="more"><span>还有 {today.stops.length - 5} 个地点</span></li>}</ol>}
    </section>}
    <section className="travel-library" aria-labelledby="my-travel-title">
      <div className="travel-section-head">
        <h1 id="my-travel-title">我的旅行</h1>
        <button className="travel-all" onClick={onAll}>全部行程<ChevronRight size={15} /></button>
        <div className="travel-primary-actions">
          <button className="travel-secondary" onClick={() => onAsk('帮我把这篇攻略整理成行程：')}><Import size={17}/>导入攻略</button>
          <button className="travel-primary" onClick={onCreate}><Plus size={18}/>新建旅行</button>
        </div>
      </div>
      {state === 'loading' && <div className="travel-loading" role="status">正在打开旅行册…</div>}
      {state === 'error' && <div className="travel-empty" role="alert"><p>暂时没能加载行程</p><button onClick={() => setRetry(v => v + 1)}>重新加载</button></div>}
      {state === 'ready' && !trips.length && <div className="travel-start">
        <Photo fallback={lake}/>
        <h2>第一本旅行册，等你翻开</h2>
        <button onClick={() => onAsk('帮我规划一次轻松的周末旅行')}>一起想想去哪儿 <ArrowUpRight size={17}/></button>
      </div>}
      {state === 'ready' && !!visible.length && <div className="travel-book-grid">
        {visible.map((trip, i) => {
          const city = coverCity(trip.destination || '')
          const { status, dates } = tripCaption(trip.start_date, trip.days, localDate())
          return <button {...cardTilt} key={trip.id} className="travel-book" onClick={e => onTrip(trip.id, e.currentTarget)} aria-label={`打开行程 ${trip.title}`}>
            <Photo url={covers[city] || album[city]} fallback={themes[i]} />
            <span className="travel-book-top"><span>{status}</span>
              {trip.role !== 'owner' && <span><Users size={14}/>一起规划</span>}
            </span>
            <span className="travel-place"><MapPin size={15}/>{trip.destination || '目的地待定'}</span>
            <strong>{trip.title}</strong>
            <span className="travel-book-footer"><CalendarDays size={15}/>{dates}<i/>{trip.days} 天</span>
            <ArrowUpRight className="book-open" size={22}/>
          </button>
        })}
      </div>}
      {recent && <button className="travel-resume" onClick={onResume}>
        <MessageCircle size={17}/><b>继续规划</b><span>{recent}</span><ChevronRight size={16}/>
      </button>}
    </section>
    {!!cities.length && <section className="travel-inspiration" aria-labelledby="travel-inspiration-title">
      <h2 id="travel-inspiration-title">下一站灵感</h2>
      <div className="travel-destinations">{cities.slice(0, 4).map((city, i) =>
        <button {...cardTilt} key={city} className="travel-destination" onClick={() => onAsk(`我想去${city}，帮我规划一次旅行`)} aria-label={`聊聊${city}`}>
          <Photo url={covers[city]} fallback={themes[(i + 2) % themes.length]} />
          <strong>{city}</strong><ArrowUpRight size={18}/>
        </button>
      )}</div>
    </section>}
  </section>
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { formatTripTimeRange, pickNavUrl } from '../interaction'
import type { TripDetail, TripStop } from './Trips'
import './MobileTripWorkspace.css'
import TripStopThumbnail from './TripStopThumbnail'
import { InlineStopField, StopDaySelect } from '../components/TripQuickEdit'

export function MobileTripToolbar({title, onBack, onMore, chat}: {title: string; onBack: () => void; onMore: () => void; chat: ReactNode}) {
  return <header className="compact-trip-toolbar">
    <button aria-label="返回行程列表" onClick={onBack}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m14 5-7 7 7 7" /></svg></button>
    <strong>{title}</strong>{chat}
    <button aria-label="行程更多操作" aria-haspopup="dialog" onClick={onMore}>···</button>
  </header>
}

export function MobileTripOverview({trip, days, day, dateControl, status, title, date, count, aiBusy, onDay, onAdd, onAI, onTitle, onMembers}: {
  trip: TripDetail; days: number[]; day: number; dateControl: ReactNode; status: ReactNode; title: string; date: string; count: number; located: number; aiBusy: boolean;
  onDay: (day: number) => void; onAdd: () => void; onAI: () => void; onTitle: () => void; onMembers: () => void;
}) {
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Scroll only the date strip; scrollIntoView would also jump the entire page.
    const el=selected.current, strip=el?.parentElement
    if(el && strip) strip.scrollTo({left: el.offsetLeft-(strip.clientWidth-el.offsetWidth)/2, behavior:'auto'})
  },[day])
  return <>
    <section className="compact-trip-intro">

      <div className="compact-trip-facts"><span>{trip.destination || '目的地待定'}</span><span>{trip.days} 天</span>{dateControl}{trip.budget != null && <span>预算 ¥{trip.budget.toLocaleString()}</span>}</div>
      <button className="compact-trip-members" onClick={onMembers} aria-label="查看同行成员">
        <span aria-hidden="true">{trip.members.slice(0,5).map(m=><i key={m.username}>{m.username.slice(0,1)}</i>)}</span>
        {trip.members.length} 人同行 <b aria-hidden="true">›</b>
      </button>
    </section>
    {status}
    <nav className="compact-trip-days" role="tablist" aria-label="选择行程日期">{days.map(d=><button key={d} ref={d===day?selected:undefined} role="tab" aria-selected={d===day} onClick={()=>onDay(d)}><b>Day {d}</b></button>)}</nav>
    <section className="compact-trip-day-card">
      <div className="trip-day-heading"><button className="compact-trip-day-title" onClick={onTitle} aria-label="修改当天标题"><h2>{/^Day\s*\d+$|^第\s*\d+\s*天$/i.test(title)?"当天安排":title}</h2><span aria-hidden="true">✎</span></button>
      <p>{count} 个地点{date && <small>{date}</small>}</p></div>
      <div className="trip-day-actions"><button className="primary" onClick={onAdd} disabled={trip.ai_status==='seeding'}>＋ 添加</button><button onClick={onAI} disabled={aiBusy}>✦ AI 调整</button></div>
    </section>
  </>
}

export function MobileTripTimeline({tripId,days,onSaved,onMoveDay,stops, selectedId, locating, onOpen, onEdit, onMove, onDelete, onMap, onAdd, stopRef}: {
  days: number; onSaved: () => void; onMoveDay: (stop: TripStop, day: number) => void;
  tripId: string; onOpen: (stop: TripStop) => void;
  stops: TripStop[]; selectedId: string | null; locating: boolean; onEdit: (stop: TripStop) => void; onMove: (stop: TripStop, direction: -1 | 1) => void;
  onDelete: (stop: TripStop) => void; onMap: (stop: TripStop) => void; onAdd: () => void; stopRef: (id: string, el: HTMLDivElement | null) => void;
}) {
  return <section key={stops[0]?.day ?? 0} className="compact-trip-timeline" aria-label="当天地点安排">
    {!stops.length && <div className="compact-trip-empty"><strong>这一天还没有安排</strong><p>添加一个地点，或者让 AI 帮你规划。</p></div>}
    {stops.map((stop,i)=><div className={`compact-trip-stop${selectedId === stop.id ? ' selected' : ''}`} data-stop-id={stop.id} key={stop.id} ref={el=>stopRef(stop.id,el)}>
      <article>
        <header><button className="trip-stop-focus" aria-label={`查看景点 ${stop.name}`} aria-pressed={selectedId === stop.id} onClick={()=>onOpen(stop)}>
          <TripStopThumbnail tripId={tripId} stopId={stop.id} identity={stop.name+'@'+stop.location} index={i+1}/>
        </button><InlineStopField tripId={tripId} stop={stop} field="name" onSaved={onSaved}/></header>
        <div className="trip-stop-summary">
          <div className="trip-stop-summary-head">
            <InlineStopField tripId={tripId} stop={stop} field="start_time" display={formatTripTimeRange(stop.start_time,stop.stay_min,stops[i+1]?.start_time)||'时间待安排'} onSaved={onSaved}/>
            <button onClick={()=>onEdit(stop)} aria-label={`编辑 ${stop.name}`} title="编辑安排"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m16 3 5 5-12 12H4v-5L16 3Z M14 5l5 5 M3 23h18"/></svg></button>
          </div>
          <InlineStopField tripId={tripId} stop={stop} field="note" onSaved={onSaved}/>
          <div className="compact-trip-stop-facts">
            {stop.ticket_price!=null&&<span>参考 ¥{stop.ticket_price}</span>}
            {!stop.location&&!stop.tags?.includes('no_location')&&<span>{locating?'位置补充中':'位置待补充'}</span>}
          </div>
        </div>
        <div className="compact-trip-stop-actions">
          <details><summary aria-label={`更多操作 ${stop.name}`}>···</summary><div onClick={e=>{if(!(e.target as HTMLElement).closest('select,label'))e.currentTarget.parentElement?.removeAttribute('open')}}>
            <StopDaySelect stop={stop} days={days} onMove={onMoveDay}/>
            <button onClick={()=>onMap(stop)}>在地图上看</button>
            {stop.nav && <a href={pickNavUrl(stop.nav,navigator.userAgent)} target="_blank" rel="noopener noreferrer">导航</a>}
            <button disabled={i===0} onClick={()=>onMove(stop,-1)} aria-label={`上移 ${stop.name}`}>上移</button>
            <button disabled={i===stops.length-1} onClick={()=>onMove(stop,1)} aria-label={`下移 ${stop.name}`}>下移</button>
            <button className="danger" onClick={()=>onDelete(stop)} aria-label={`删除 ${stop.name}`}>删除地点</button>
          </div></details>
        </div>
      </article>
    </div>)}
    <button className="compact-trip-add" onClick={onAdd}>＋ 继续添加</button>
  </section>
}

export function MobileTripSheet({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}) {
  const panel=useRef<HTMLElement>(null)
  const [closing,setClosing]=useState(false)
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
  const close=useRef(onClose);close.current=onClose
  const dismiss=()=>{
    if(timer.current)return
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){close.current();return}
    setClosing(true);timer.current=setTimeout(()=>close.current(),180)
  }
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[])
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true})
    const key=(e:KeyboardEvent)=>{
      const top=[...document.querySelectorAll('[role=dialog],.modal-mask')].filter(el=>el.getClientRects().length).at(-1)
      if(top && top!==panel.current && !panel.current?.contains(top)) return
      if(e.key==='Escape'){e.stopPropagation();dismiss()}if(e.key==='Tab'){
      const all=[...panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,a[href]')].filter(x=>x.getClientRects().length)
      if(!all.length)return
      if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1)?.focus()}
      else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0].focus()}
    }}
    document.addEventListener('keydown',key,true)
    return()=>{document.removeEventListener('keydown',key,true);previous?.focus({preventScroll:true})}
  },[title])
  return createPortal(<div className={`compact-trip-sheet-mask${closing?' is-closing':''}`} onClick={dismiss}><section key={title} ref={panel} className="compact-trip-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e=>e.stopPropagation()}><header><h2>{title}</h2><button disabled={closing} onClick={dismiss} aria-label="关闭行程操作">完成</button></header>{children}</section></div>,document.body)
}

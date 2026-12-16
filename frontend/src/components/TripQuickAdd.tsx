import { useEffect, useRef, useState } from 'react'
import { API, authFetch } from '../api'
import './TripQuickEdit.css'
import ScreenshotImport from './ScreenshotImport'

interface DraftItem {name: string; day: number | null; start_time: string; note: string}
interface Draft {id: string; items: DraftItem[]; notice: string}

export default function TripQuickAdd({tripId, day, days, compact = false, onAdded, onExpand}: {tripId: string; day: number; days: number; compact?: boolean; onAdded: () => void; onExpand?: () => void}) {
  const [expanded, setExpanded] = useState(!compact)
  const touched = useRef(false)
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState<'draft'|'save'|null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const pending = useRef(false), alive = useRef(true)
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  useEffect(()=>{
    if(!touched.current && !draft && !busy && !text.trim()) setExpanded(!compact)
  },[compact, draft, busy, text])
  const request = async (path: string, body: unknown) => {
    const controller = new AbortController(), timeout = window.setTimeout(()=>controller.abort(),90000)
    try {
      const res=await authFetch(`${API}/trips/${tripId}/quick-plan${path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal})
      const data=await res.json().catch(()=>({}))
      if(!res.ok)throw new Error(typeof data.detail==='string'?data.detail:'内容未能保存，请检查日期和时间后重试')
      return data
    } catch (e) {
      if (e instanceof TypeError) throw new Error('网络连接失败，内容已保留，请重试')
      throw e
    } finally {window.clearTimeout(timeout)}
  }
  const generate = async () => {
    if(pending.current || !text.trim())return
    pending.current=true;setBusy('draft');setError('');setNotice('')
    try {const data=await request('',{text:text.trim(),day});if(alive.current)setDraft(data)}
    catch(e){if(alive.current)setError(e instanceof Error&&e.name!=='AbortError'?e.message:'等待超时，原话已保留，请重试')}
    finally{pending.current=false;if(alive.current)setBusy(null)}
  }
  const save = async () => {
    if(!draft || pending.current)return
    if(!draft.items.length || draft.items.some(s=>!s.name.trim()||s.day===null||s.day<1||s.day>days)){setError('请填写地点名称，并为每项选择行程内的日期');return}
    pending.current=true;setBusy('save');setError('')
    try {const result=await request(`/${draft.id}/apply`,{items:draft.items});if(alive.current){setNotice(`已加入 ${result.stops.length} 项安排，位置可在地图中补充`);setDraft(null);setText('');onAdded()}}
    catch(e){if(alive.current)setError(e instanceof Error&&e.name!=='AbortError'?e.message:'暂未收到保存结果，请重试；不会重复添加')}
    finally{pending.current=false;if(alive.current)setBusy(null)}
  }
  const edit = (index:number, value:Partial<DraftItem>)=>{setDraft(d=>d?{...d,items:d.items.map((s,i)=>i===index?{...s,...value}:s)}:d);setError('')}
  return <section className="trip-quick-add" aria-label="快速添加安排">
    <header><button type="button" className="trip-quick-toggle" aria-expanded={expanded} disabled={!!busy} onClick={()=>{touched.current=true;if(!expanded)onExpand?.();setExpanded(v=>!v)}}><span className="trip-quick-spark" aria-hidden="true">✦</span><strong>快速添加安排</strong><span aria-hidden="true">{expanded?'⌃':'⌄'}</span></button><small>{expanded?'先看草稿，再一起加入':'一句话或截图'}</small></header>
    {expanded && (!draft ? <div className="trip-quick-compose">
      <ScreenshotImport<Draft> path={`trips/${tripId}`} disabled={!!busy} onBusy={v=>setBusy(v?'draft':null)} onResult={data=>{setDraft(data);setText('截图导入');setError('')}}/>
      <textarea aria-label="想添加的安排" rows={2} maxLength={2000} value={text} disabled={!!busy}
        placeholder="例如：上午去黄鹤楼，中午户部巷吃饭，下午逛江滩" onChange={e=>setText(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing){e.preventDefault();void generate()}}}/>
      <div><small>{busy==='draft'?'正在整理地点与日期，通常需要一些时间…':`未指定日期的安排，默认放在第 ${day} 天`}</small><button type="button" className="trip-btn primary" disabled={!!busy||!text.trim()} onClick={()=>void generate()}>{busy==='draft'?'整理中…':'生成草稿'}</button></div>
    </div> : <>
      <p className="trip-quick-original">{text}</p>
      {draft.notice && <p className="trip-quick-notice">{draft.notice}</p>}
      <div className="trip-quick-drafts">{draft.items.map((item,index)=><article key={index}>
        <span className="trip-quick-number">{index+1}</span><div>
          <input aria-label={`草稿${index+1}地点`} value={item.name} maxLength={128} disabled={!!busy} onChange={e=>edit(index,{name:e.target.value})}/>
          <div className="trip-quick-draft-meta"><select aria-label={`草稿${index+1}日期`} value={item.day??''} disabled={!!busy} onChange={e=>edit(index,{day:e.target.value?Number(e.target.value):null})}>
            <option value="">选择日期</option>{Array.from({length:days},(_,i)=><option key={i} value={i+1}>第 {i+1} 天</option>)}
          </select><input type="time" aria-label={`草稿${index+1}时间`} value={item.start_time} disabled={!!busy} onChange={e=>edit(index,{start_time:e.target.value})}/><small>未填写的时间保持待定</small></div>
          <input className="trip-quick-note" aria-label={`草稿${index+1}备注`} placeholder="备注（选填）" value={item.note} maxLength={4000} disabled={!!busy} onChange={e=>edit(index,{note:e.target.value})}/>
        </div><button type="button" className="trip-quick-remove" disabled={!!busy} aria-label={`移除草稿${index+1}`} onClick={()=>setDraft(d=>d?{...d,items:d.items.filter((_,i)=>i!==index)}:d)}>×</button>
      </article>)}</div>
      {!draft.items.length && <p>已移除所有草稿，可以返回修改原话。</p>}
      <footer><button type="button" className="trip-btn" disabled={!!busy} onClick={()=>{setDraft(null);setError('')}}>返回修改原话</button><button type="button" className="trip-btn primary" disabled={!!busy||!draft.items.length} onClick={()=>void save()}>{busy==='save'?'正在加入…':`确认加入 ${draft.items.length} 项`}</button></footer>
    </>)}
    {error&&<p className="trip-inline-error" role="alert">{error}</p>}{notice&&<p className="trip-quick-notice" role="status">{notice}</p>}
  </section>
}

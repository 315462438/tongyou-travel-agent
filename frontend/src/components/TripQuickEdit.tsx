import { useRef, useState } from 'react'
import type { TripStop } from '../pages/Trips'
import { guardedEdit, patchTripStop, reverseEdit, StopEditError, type QuickField } from '../tripQuickEdit'
import './TripQuickEdit.css'

const LABELS = {name: '地点名称', start_time: '开始时间', note: '备注'}
export function InlineStopField({tripId, stop, field, display, onSaved}: {
  tripId: string; stop: TripStop; field: QuickField; display?: string; onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<TripStop | null>(null)
  const [undo, setUndo] = useState<{before: TripStop; after: TripStop} | null>(null)
  const [status, setStatus] = useState('')
  const base = useRef(stop), pending = useRef(false), active = useRef(false)
  const label = `${LABELS[field]} ${stop.name}`
  const begin = () => {
    if (pending.current) return
    base.current = stop; active.current = true; setText(stop[field]); setEditing(true); setError(''); setConflict(null); setStatus('')
  }
  const close = () => { active.current = false; setEditing(false); setError(''); setConflict(null) }
  const save = async (from = base.current) => {
    if (!active.current || pending.current) return
    const raw = text.trim().replace('：', ':')
    // 手机数字键盘没有冒号，0930 / 930 同样可直接保存为 09:30。
    const value = field === 'start_time' && /^\d{3,4}$/.test(raw)
      ? `${raw.slice(0,-2).padStart(2,'0')}:${raw.slice(-2)}` : field === 'start_time' ? raw : text.trim()
    if (value === from[field]) { close(); return }
    if (field === 'name' && !value) { setError('请填写地点名称'); return }
    if (field === 'start_time' && value && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) { setError('请填写时间，如 09:30'); return }
    pending.current = true; setBusy(true); setError('')
    try {
      const after = await patchTripStop(tripId, stop.id, guardedEdit(from, {[field]: value}))
      setUndo({before: from, after}); close(); setStatus('已保存'); onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，输入已保留')
      if (e instanceof StopEditError && e.current) setConflict(e.current)
    } finally { pending.current = false; setBusy(false) }
  }
  const revert = async () => {
    if (!undo || pending.current) return
    pending.current = true; setBusy(true); setError('')
    try {
      await patchTripStop(tripId, stop.id, reverseEdit(undo.before, undo.after, {[field]: undo.after[field]}))
      setUndo(null); setStatus('已撤销'); onSaved()
    } catch (e) { setError(e instanceof Error ? e.message : '撤销失败'); setStatus('') }
    finally { pending.current = false; setBusy(false) }
  }
  return <div className={`trip-inline-field trip-inline-${field}${editing ? ' is-editing' : ''}`} onClick={e=>e.stopPropagation()}
    onDragStart={e=>e.stopPropagation()} onBlur={e=>{
      if (active.current && !e.currentTarget.contains(e.relatedTarget as Node) && !error && !conflict) void save()
    }}>
    {editing ? <>
      {field === 'note' ? <textarea aria-label={label} value={text} maxLength={4000} autoFocus disabled={busy}
        onChange={e=>{setText(e.target.value);setError('')}} rows={3}
        onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Escape'){e.preventDefault();close()}else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();void save()}}}/>
        : <input aria-label={label} type="text" inputMode={field==='start_time'?'numeric':undefined} placeholder={field==='start_time'?'09:30':''}
          value={text} maxLength={field==='name'?128:5} autoFocus disabled={busy} onChange={e=>{setText(e.target.value);setError('')}}
          onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Escape'){e.preventDefault();close()}else if(e.key==='Enter'){e.preventDefault();void save()}}}/>}
      <small className="trip-inline-hint">{busy ? '正在保存…' : field==='note'?'离开自动保存 · Ctrl/⌘ + Enter 完成':field==='start_time'?'可填 0930 · 离开自动保存':'离开自动保存 · Esc 取消'}</small>
    </> : <button type="button" className="trip-inline-value" disabled={busy} aria-label={`修改${label}`} onClick={begin}>
      <span>{display || stop[field] || (field==='note'?'＋ 添加备注':'＋ 设置时间')}</span><i aria-hidden="true">✎</i>
    </button>}
    {error && <div className="trip-inline-error" role="alert"><span>{error}</span>
      {conflict && editing ? <><p>当前内容：{conflict[field] || '空'}</p>
        <button type="button" disabled={busy} onClick={()=>{setText(conflict[field]);base.current=conflict;setConflict(null);setError('');close();onSaved()}}>采用最新内容</button>
        <button type="button" disabled={busy} onClick={()=>void save(conflict)}>保存我的内容</button>
      </> : <button type="button" disabled={busy} onClick={()=>editing?void save():void revert()}>重试</button>}
    </div>}
    {!editing && status && <span className="trip-inline-status" role="status">{busy?'正在保存…':status}
      {undo && <button type="button" disabled={busy} onClick={()=>void revert()}>撤销</button>}
    </span>}
  </div>
}

export function StopDaySelect({stop, days, onMove}: {stop: TripStop; days: number; onMove: (stop: TripStop, day: number) => void}) {
  return <label className="trip-quick-day">移至<select aria-label={`移动 ${stop.name} 到其他天`} value={stop.day} onChange={e=>onMove(stop,Number(e.target.value))}>
    {Array.from({length:days},(_,i)=><option key={i+1} value={i+1}>第 {i+1} 天</option>)}
  </select></label>
}

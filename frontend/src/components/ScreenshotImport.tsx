import './ScreenshotImport.css'
import {useEffect, useRef, useState} from 'react'
import {API, authFetch} from '../api'

export default function ScreenshotImport<T>({path, disabled, onResult, onBusy}: {path:string; disabled?:boolean; onResult:(data:T)=>void; onBusy?:(busy:boolean)=>void}) {
  const [file,setFile]=useState<File|null>(null), [busy,setBusy]=useState(false), [error,setError]=useState('')
  const abort=useRef<AbortController|null>(null)
  useEffect(()=>()=>abort.current?.abort(),[])
  const read=async()=>{
    if(!file||busy)return
    if(file.size>10*1024*1024){setError('请选择不超过 10 MB 的图片');return}
    setBusy(true);onBusy?.(true);setError('')
    const controller=new AbortController();abort.current=controller
    const timer=window.setTimeout(()=>controller.abort(),95000)
    try{
      const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('图片读取失败'));reader.readAsDataURL(file)})
      if(controller.signal.aborted)return
      const response=await authFetch(`${API}/${path}/screenshot-draft`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image}),signal:controller.signal})
      const data=await response.json();if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail:'图片未能识别，请换一张图片')
      if(!controller.signal.aborted){onBusy?.(false);onResult(data)}
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'识别失败');else setError('已停止识别，可以重试')}
    finally{clearTimeout(timer);setBusy(false);onBusy?.(false)}
  }
  return <div className="screenshot-import">
    <label>截图导入<input aria-label="选择截图" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy||disabled} onChange={e=>{setFile(e.target.files?.[0]||null);setError('')}}/></label>
    <small>车票、酒店订单或小票 · 图片仅用于识别，确认后才保存内容</small>
    {file&&<button type="button" disabled={busy||disabled} onClick={()=>void read()}>{busy?'正在识别截图…':'识别这张截图'}</button>}
    {busy&&<button type="button" onClick={()=>abort.current?.abort()}>取消识别</button>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

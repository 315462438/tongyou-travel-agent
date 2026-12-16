import {useCallback,useEffect,useRef,useState,lazy,Suspense} from 'react'
import {API,authFetch} from '../api'
import './Footprints.css'
const FootprintGlobe=lazy(()=>import('../components/FootprintGlobe'))
export interface City {city:string;country_code:string;country:string;region:string;geoname_id:number|null;latitude:number|null;longitude:number|null}
interface Visit extends City {id:string;visited_on:string;note:string;trip_id:string|null;trip_title?:string;version?:number}
interface Result {visits:Visit[];city_count:number;country_count:number;visit_count:number}
async function footprintRequest<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const res=await authFetch(`${API}/${path}`,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined})
 const data=await res.json();if(!res.ok)throw new Error(typeof data.detail==='string'?data.detail:'请检查城市和到访日期后重试');return data
}
const blank=():Visit=>({id:crypto.randomUUID(),city:'',country:'中国',country_code:'CN',region:'',geoname_id:null,latitude:null,longitude:null,visited_on:'',note:'',trip_id:null})
const regionNames=new Intl.DisplayNames(['zh-CN'],{type:'region'})
const countries:Record<string,string>=Object.fromEntries(Array.from({length:676},(_,i)=>String.fromCharCode(65+Math.floor(i/26),65+i%26)).map(code=>[code,regionNames.of(code)||code]).filter(([code,name])=>code!==name&&!['ZZ','XA','XB','EU','UN'].includes(code)))

export default function Footprints({onClose,onTrip}:{onClose:()=>void;onTrip:(id:string)=>void}){
 const [data,setData]=useState<Result|null>(null),[error,setError]=useState(''),[editing,setEditing]=useState<Visit|null>(null),[busy,setBusy]=useState(false)
 const [map,setMap]=useState(false)
 const close=useRef<HTMLButtonElement>(null)
 const load=useCallback(async()=>{try{setData(await footprintRequest<Result>('footprints'));setError('')}catch(e){setError((e as Error).message)}},[])
 useEffect(()=>{void load();close.current?.focus({preventScroll:true})},[load])
 return <div className="footprints-overlay"><section className="footprints" role="dialog" aria-modal="true" aria-label="旅行足迹">
  <header><div><small>只属于你的旅行记录</small><h1>旅行足迹</h1></div><button ref={close} onClick={onClose}>完成</button></header>
  {error&&<p role="alert">{error}<button onClick={()=>void load()}>重试加载</button></p>}
  {editing?<VisitEditor initial={editing} onCancel={()=>setEditing(null)} onSaved={()=>{setEditing(null);void load()}}/>:<>
   <div className="footprint-stats"><div><b>{data?.city_count??'—'}</b><span>座城市</span></div><div><b>{data?.country_count??'—'}</b><span>个国家 / 地区</span></div><div><b>{data?.visit_count??'—'}</b><span>次到访</span></div></div>
   <p>记下真正去过的地方。规划中的行程不会自动计入，默认仅自己可见。</p>
   <div className="footprint-actions"><button className="primary" onClick={()=>setEditing(blank())}>记录一次到访</button><button aria-expanded={map} onClick={()=>setMap(!map)}>{map?'收起地球':'在地球上看足迹'}</button></div>
   {map&&data&&<Suspense fallback={<p>正在展开地球…</p>}><FootprintGlobe visits={data.visits}/></Suspense>}
   {data?.visits.length===0&&<div className="footprint-empty"><span aria-hidden>◎</span><h2>你的故事，从一座城市开始</h2><p>第一条足迹可以是家乡，也可以是最近一次旅行。</p></div>}
   <div className="footprint-visits">{data?.visits.map(v=><article key={v.id}><div><time>{v.visited_on}</time><h2>{v.city}</h2><p>{v.region} · {v.country}</p>{v.note&&<p>{v.note}</p>}{v.trip_id&&<button onClick={()=>onTrip(v.trip_id!)}>{v.trip_title} ›</button>}{v.latitude===null&&<small>未定位，已计入足迹</small>}</div><div className="footprint-row-actions"><button onClick={()=>setEditing(v)}>编辑</button><button disabled={busy} onClick={async()=>{if(!confirm(`删除 ${v.visited_on} 的${v.city}足迹？`))return;setBusy(true);try{await footprintRequest(`footprints/${v.id}?version=${v.version}`,'DELETE');await load()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}}>删除</button></div></article>)}</div>
  </>}
 </section></div>
}
function VisitEditor({initial,onCancel,onSaved}:{initial:Visit;onCancel:()=>void;onSaved:()=>void}){
 const [v,setV]=useState(initial),[query,setQuery]=useState(initial.city),[cities,setCities]=useState<City[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[manual,setManual]=useState(false)
 const [trips,setTrips]=useState<{id:string;title:string;destination:string}[]>([]),[notice,setNotice]=useState('')
 useEffect(()=>{footprintRequest<typeof trips>('trips').then(setTrips).catch(()=>setNotice('行程暂时无法加载，仍可独立记录足迹'))},[])
 const edit=(patch:Partial<Visit>)=>setV(x=>({...x,...patch}))
 const search=async()=>{if(query.trim().length<2)return;setBusy(true);setError('');try{const r=await footprintRequest<{cities:City[];notice:string}>(`footprints/cities?q=${encodeURIComponent(query.trim())}`);setCities(r.cities);setNotice(r.notice)}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <form className="footprint-editor" inert={busy} onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{await footprintRequest(`footprints/${v.id}`,'PUT',v);onSaved()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}}>
  <h2>{initial.version?'编辑足迹':'确认一次到访'}</h2>
  <label>参考行程（选填）<select value={v.trip_id??''} disabled={busy} onChange={e=>{edit({trip_id:e.target.value||null});const t=trips.find(x=>x.id===e.target.value);if(t)setQuery(t.destination||'')}}><option value="">独立记录</option>{trips.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
  <p>参考行程只提供搜索起点，请选择实际到访的城市。</p>
  <label>搜索城市<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="例如：武汉、Paris" maxLength={80}/></label><button type="button" disabled={busy||query.trim().length<2} onClick={()=>void search()}>查找城市</button>
  {cities.map(c=><button className="footprint-city" type="button" key={c.geoname_id} disabled={busy} onClick={()=>{edit(c);setCities([]);setManual(false)}}><strong>{c.city}</strong><span>{c.region} · {c.country}</span></button>)}
  <button type="button" disabled={busy} onClick={()=>setManual(!manual)}>找不到？手动填写城市</button>
  {manual&&<fieldset><label>国家 / 地区<select value={v.country_code} onChange={e=>edit({country_code:e.target.value,country:countries[e.target.value],geoname_id:null,latitude:null,longitude:null})}>{!countries[v.country_code]&&<option value={v.country_code}>{v.country}</option>}{Object.entries(countries).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label><label>省 / 州 / 行政区<input required value={v.region} onChange={e=>edit({region:e.target.value,geoname_id:null,latitude:null,longitude:null})}/></label><label>城市<input required value={v.city} onChange={e=>edit({city:e.target.value,geoname_id:null,latitude:null,longitude:null})}/></label></fieldset>}
  {v.city&&<p className="footprint-selected">已选：{v.city} · {v.region} · {v.country}</p>}
  <label>实际到访日期<input required type="date" value={v.visited_on} max={new Date().toLocaleDateString('en-CA')} onChange={e=>edit({visited_on:e.target.value})}/></label>
  <label>留下一个小记忆（选填）<textarea maxLength={500} value={v.note} onChange={e=>edit({note:e.target.value})}/></label>
  {notice&&<p>{notice}</p>}{error&&<p role="alert">{error}</p>}
  <div className="footprint-actions"><button type="button" disabled={busy} onClick={onCancel}>取消</button><button className="primary" disabled={busy||!v.city||!v.region||!v.visited_on}>{busy?'处理中…':'确认去过，保存足迹'}</button></div>
 </form>
}

import {useEffect,useRef,useState} from 'react'
import type {City} from '../pages/Footprints'
import type {GlobeInstance} from 'globe.gl'
export default function FootprintGlobe({visits}:{visits:City[]}){
 const host=useRef<HTMLDivElement>(null),globe=useRef<GlobeInstance|null>(null),[failed,setFailed]=useState(false)
 useEffect(()=>{
  let disposed=false;let observer:ResizeObserver|undefined
  const points=visits.filter(v=>v.latitude!==null&&v.longitude!==null)
  import('globe.gl').then(({default:Globe})=>{
   if(disposed||!host.current)return
   const g=new Globe(host.current,{animateIn:false,rendererConfig:{antialias:false,alpha:true}})
    .backgroundColor('#0c1931').height(innerWidth<600?300:340).width(host.current.clientWidth)
    .globeImageUrl(`${import.meta.env.BASE_URL}footprints/earth-blue-marble.jpg`)
    .pointsData(points).pointLat('latitude').pointLng('longitude').pointAltitude(.025).pointRadius(.7).pointColor(()=>'#ffc667')
    .pointLabel(v=>{const c=v as City;const el=document.createElement('span');el.textContent=`${c.city} · ${c.country}`;return el})
    .pointsTransitionDuration(0)
    .labelsData(points).labelLat('latitude').labelLng('longitude').labelText('city').labelSize(.8).labelAltitude(.035).labelColor(()=>'#ffe8b7').labelResolution(2)
   g.controls().enableZoom=false;g.controls().autoRotate=false
   g.pointOfView({lat:points[0]?.latitude??30,lng:points[0]?.longitude??105,altitude:2.3},0)
   globe.current=g
   observer=new ResizeObserver(()=>{if(host.current)g.width(host.current.clientWidth)});observer.observe(host.current)
  }).catch(()=>{if(!disposed)setFailed(true)})
  return()=>{disposed=true;observer?.disconnect();globe.current?._destructor();globe.current=null}
 },[visits])
 return <div><div className="footprint-globe" ref={host} role="img" aria-label="已确认到访城市的地球，可拖动旋转" hidden={failed}/><p>{failed?'当前设备无法显示地球，下面的城市记录仍可使用。':'拖动地球查看城市；没有坐标的记录仍计入足迹。'}</p></div>
}

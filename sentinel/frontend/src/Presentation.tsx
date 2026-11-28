import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Activity, ArrowLeft, ArrowRight, Boxes, ChevronLeft, ChevronRight, CirclePlay, ClipboardList, Cpu, Expand, NotebookPen, Snowflake, Thermometer, Timer, Zap } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Chart } from './chart'
import { ResultsChart, useExperiments } from './AnalysisPages'
import { Factory } from './Factory'
import { FormulaLab, NetworkGraphic } from './Network'
import { api, fmt, usePlant } from './store'
import slides from './slides.json'

export function Brand({light=false}:{light?:boolean}) {
  return <div className={'brand '+(light?'brand-light':'')}><img src="/sentinel.svg" alt=""/><div><strong>SENTINEL</strong><span>CARE BEFORE FAILURE</span></div></div>
}
const startKey = 'sentinel-talk-start'
const elapsedKey = 'sentinel-talk-seconds'
const startFromSession = () => sessionStorage.getItem(startKey) ? Number(sessionStorage.getItem(startKey)) : null
function elapsed(start: number | null) {
  return start == null ? Number(sessionStorage.getItem(elapsedKey) ?? 0) : Math.max(0, Math.floor((Date.now() - start) / 1000))
}

export function Presentation() {
  const [params,setParams]=useSearchParams()
  const index=Math.max(0,Math.min(slides.length-1,(Math.trunc(Number(params.get('slide')))||1)-1))
  const [notes,setNotes]=useState(false)
  const [network,setNetwork]=useState(false)
  const [start,setStart]=useState<number|null>(startFromSession)
  const [seconds,setSeconds]=useState(() => elapsed(startFromSession()))
  const frame=useRef<HTMLDivElement>(null)
  const {config,data,selected,reduced}=usePlant()
  const unit=data?.units.find(u=>u.id===selected)
  const slide=slides[index]
  const {data:results}=useExperiments()
  const go = useCallback((next:number) => {
    const value=Math.max(0,Math.min(slides.length-1,next))
    setParams({slide:String(value+1)},{replace:true})
  }, [setParams])
  useLayoutEffect(()=>{
    function key(event:KeyboardEvent){
      if(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement)return
      if(event.key==='ArrowRight'||event.key==='ArrowLeft'){
        event.preventDefault()
        go(index + (event.key==='ArrowRight'?1:-1))
      }
      if(event.key.toLowerCase()==='n')setNotes(v=>!v)
    }
    window.addEventListener('keydown',key)
    return()=>window.removeEventListener('keydown',key)
  },[go,index])
  useEffect(()=>{
    if(start===null)return
    const id=setInterval(()=>setSeconds(elapsed(start)),350)
    return()=>clearInterval(id)
  },[start])
  function toggleTimer() {
    if (start === null) {
      const next = Date.now() - seconds * 1000
      sessionStorage.setItem(startKey, String(next))
      setStart(next)
    } else {
      const current = elapsed(start)
      sessionStorage.removeItem(startKey)
      sessionStorage.setItem(elapsedKey, String(current))
      setSeconds(current)
      setStart(null)
    }
  }
  const statuses=Object.fromEntries((data?.units??[]).map(u=>[u.id,{state:u.state,rpm:data?.paused?0:u.telemetry.rpm}]))
  const full=()=>void(document.fullscreenElement?document.exitFullscreen():frame.current?.requestFullscreen())
  return <div className={'presentation '+(notes?'with-notes':'')} ref={frame}>
    <header className="pres-header"><Link to="/" className="pres-back"><ArrowLeft size={17}/> К приложению</Link><Brand/>
      <div><button aria-label="Заметки докладчика" className={notes?'active':''} onClick={()=>setNotes(v=>!v)}><NotebookPen size={17}/></button>
        <button aria-label={start===null?'Запустить таймер':'Остановить таймер'} onClick={toggleTimer}><Timer size={17}/> {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</button>
        <button aria-label="Полноэкранный режим" onClick={full}><Expand size={17}/></button></div></header>
    <AnimatePresence mode="wait" initial={false}>
      <motion.main key={index} initial={reduced?false:{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={reduced?undefined:{opacity:0,y:-6}} transition={{duration:reduced?0:.18}}
        className={'slide slide-'+slide.type}>
        <div className="slide-copy"><div className="eyebrow">{slide.tag}</div><h1>{slide.title}</h1><p>{slide.lead}</p>
          {(slide.type==='cover'||slide.type==='final')&&<div className="slide-logos"><img src="/safia.png" alt="SAFIA"/><Brand/></div>}
          {slide.type==='demo'&&<Link className="button primary" to="/demo" state={{returnSlide:index}} onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen()}}><CirclePlay size={19}/> Почувствовать фабрику <ArrowRight size={17}/></Link>}
          {slide.type==='economy'&&<Link className="button secondary" to="/business">Экономическая модель <ArrowRight size={17}/></Link>}
        </div>
        {slide.type==='cover'||slide.type==='demo'
          ? <div className="pres-scene">{config?<Factory profiles={config.profiles} statuses={statuses} reduced={reduced} compact/>:<img className="factory-image" src="/factory-preview.webp" alt="Изометрическая модель линии"/>}</div>
          :slide.type==='chain'?<div className="slide-chain">{slide.items?.map((item,i)=>{
            const Icon=[Boxes,Activity,Cpu,ClipboardList,ChevronRight][i]
            return <div key={item}><Icon size={28}/>{item}</div>
          })}</div>
          :slide.type==='lead'?<LeadChart/>
          :slide.type==='neural'?<div className="slide-module"><FormulaLab/>
            <button className="button secondary" onClick={()=>setNetwork(value=>!value)}><Cpu size={16}/>{network?'Свернуть сеть':'Открыть живые активации'}</button>
            {network&&config&&unit?.analysis&&<NetworkGraphic config={config} analysis={unit.analysis} compact/>}</div>
          :slide.type==='physics'?<div className="slide-chain">{slide.items?.map((item,i)=>{const Icon=[Thermometer,Activity,Zap][i];return <div key={item}><Icon size={31}/><b>{item}</b><p>{['T и скорость нагрева','RMS и оконный FFT','Остаток относительно нагрузки'][i]}</p></div>})}</div>
          :slide.type==='results'&&results?<div className="slide-module"><ResultsChart data={results}/><div className="slide-metrics">
            {[['Ранние',results.methods.SANN.early+' / '+results.methods.SANN.failures],['Ложные',fmt(results.methods.SANN.false_positive_rate==null?null:results.methods.SANN.false_positive_rate*100,1)+'%'],
              ['Lead time',fmt(results.methods.SANN.lead.median)+' с'],['Forward pass',fmt(results.inference_us.mean,1)+' мкс']].map(([key,value])=><div key={key}><strong>{value}</strong><span>{key}</span></div>)}</div></div>
          :slide.type==='economy'||slide.type==='integration'?<div className="slide-chain">{slide.items?.map((item,i)=>{const Icon=(slide.type==='integration'?[Activity,Boxes]:[Zap,Snowflake])[i];return <div key={item}><Icon size={30}/><b>{item}</b><p>{(slide.type==='integration'?['Событие о риске и окно обслуживания','Архитектурная концепция обмена']:['Ремонт + простой + потери','Сервис + ложные выезды + OPEX'])[i]}</p></div>})}</div>:null}
      </motion.main>
    </AnimatePresence>
    {notes&&<aside className="speaker-notes"><NotebookPen size={18}/><p>{slide.notes}</p></aside>}
    <footer className="pres-footer"><button aria-label="Предыдущий слайд" disabled={index===0} onClick={()=>go(index-1)}><ChevronLeft size={22}/></button>
      <div>{slides.map((item,i)=><button key={item.tag+'-'+i} aria-label={'Слайд '+(i+1)} className={i===index?'active':''} onClick={()=>go(i)}/>)}</div>
      <span>{String(index+1).padStart(2,'0')} / {slides.length}</span>
      <button aria-label="Следующий слайд" disabled={index===slides.length-1} onClick={()=>go(index+1)}><ChevronRight size={22}/></button></footer>
  </div>
}

function LeadChart() {
  const [result,setResult]=useState<{history:{time:number;wear:number;state:string}[]}[]|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{let active=true;api<NonNullable<typeof result>>('/comparison?scenario=bearing&baseline=reactive').then(x=>{if(active)setResult(x)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[])
  if(!result)return <div className="slide-module muted">{error||'Расчёт парного прогона…'}</div>
  const trajectory=result[0].history
  const alert=result[1].history.find(x=>x.state==='warning'||x.state==='critical')?.time
  const fail=trajectory.find(x=>x.state==='failed')?.time
  const first=trajectory.find(x=>x.wear>0)?.time
  const trajectoryToFailure=trajectory.filter(x=>!fail||x.time<=fail)
  return <div className="slide-module">
    <Chart height={320} label="Расчётный график роста износа до остановки" option={{animationDuration:500,grid:{top:50,left:50,right:30,bottom:36},tooltip:{trigger:'axis'},
      xAxis:{type:'value',name:'с'},yAxis:{type:'value',name:'Износ',max:1},series:[{type:'line',symbol:'none',data:trajectoryToFailure.map(f=>[f.time,f.wear]),lineStyle:{color:'#a77345',width:3},areaStyle:{color:'#d6b58742'},
      markLine:{symbol:'none',label:{formatter:'{b}',color:'#4c3526'},data:[[first,'Начало деградации','#ac9473'],[alert,'Предупреждение','#618260'],[fail,'Фактический отказ','#b8544f']].flatMap(([time,name,color])=>time==null?[]:[{xAxis:time,name,lineStyle:{color}}])}}]}}/>
  </div>
}

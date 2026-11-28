import { useEffect, useState } from 'react'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Boxes, Check, ChevronDown, ChevronRight, CircleAlert,
  ClipboardCheck, Cpu, Expand, FlaskConical, Gauge, Play, Radio, ShieldCheck, Thermometer, TriangleAlert, Zap,
} from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Factory } from './Factory'
import { Chart, metrics, TelemetryChart } from './chart'
import { api, command, fmt, money, type Profile, type Sample, type Unit, usePlant } from './store'
import { ClockControls, Empty, EventList, Heading, LinkButton, PanelHeading, Pill } from './ui'

function Health({value}:{value:number|null|undefined}) {
  const circumference=2*Math.PI*25
  return <div className="health-card">
    <div className="gauge"><svg width="62" height="62" viewBox="0 0 62 62" aria-hidden="true"><circle cx="31" cy="31" r="25" stroke="#e3e8dd" strokeWidth="5" fill="none"/>
      <circle cx="31" cy="31" r="25" stroke={value!=null&&value<61?'#bd792f':'#708b66'} strokeWidth="5" strokeLinecap="round" fill="none"
        transform="rotate(-90 31 31)" strokeDasharray={circumference} strokeDashoffset={circumference*(1-(value??0)/100)}/></svg><strong>{fmt(value)}</strong></div>
    <div><strong>Health Score</strong><small>Индекс состояния · 0–100</small></div>
  </div>
}
export function DevicePanel({profile,unit}:{profile:Profile;unit?:Unit}) {
  const load=unit?.telemetry.load
  return <div className="device-panel">
    <div className="inspector-header">
      <div className="device-glyph"><Cpu size={21}/></div>
      <div><span className="eyebrow">ВЫБРАННОЕ УСТРОЙСТВО</span><h2>{profile.name}</h2><div className="device-meta"><span className="mono">{profile.id}</span><i/>{profile.zone}</div></div>
    </div>
    <div className="device-state"><Pill state={unit?.state??'healthy'}/><span>Риск <b>{fmt(unit?.analysis?.risk)}</b> / 100</span></div>
    <Health value={unit?.analysis?.health}/>
    <div className="sensor-grid">
      {([
        [Thermometer,'Температура',unit?.telemetry.temperature,'°C'],[Activity,'Вибрация RMS',unit?.telemetry.vibration,'мм/с'],
        [Zap,'Ток',unit?.telemetry.current,'А'],[Gauge,'Обороты',unit?.telemetry.rpm,'об/мин'],
      ] as const).map(([Icon,name,value,suffix])=><div key={name}><span><Icon size={14}/>{name}</span><strong>{fmt(value,suffix==='об/мин'?0:2)} <small>{suffix}</small></strong></div>)}
    </div>
    <div className="load-meter"><div><span>Производственная нагрузка</span><strong>{load==null?'—':fmt(load*100)+'%'}</strong></div><span><i style={{width:(load??0)*100+'%'}}/></span></div>
    {unit?.diagnosis&&unit.state!=='healthy'&&unit.state!=='maintenance'&&<div className="inspector-diagnosis">
      <strong>{unit.diagnosis.name}</strong><small>{unit.deviations.join(' · ')}</small><small>{unit.diagnosis.recommendation}</small>
    </div>}
    <Link className="inline-link" to={'/equipment/'+profile.id}>Телеметрия устройства <ArrowUpRight size={15}/></Link>
  </div>
}
function Stats() {
  const data=usePlant(s=>s.data)
  const running=data?.units.filter(unit=>unit.telemetry.running).length
  const anomalies=data?.units.filter(unit=>['observation','warning','critical'].includes(unit.state)).length
  const critical=data?.units.filter(unit=>['critical','failed'].includes(unit.state)).length
  const health=data?.units.flatMap(unit=>unit.analysis?[unit.analysis.health]:[])
  const mean=health?.length?health.reduce((a,b)=>a+b,0)/health.length:null
  return <div className="stat-grid">
    {([
      [Boxes,'Работают',running,data?'/ '+data.units.length:'', 'green'],
      [Activity,'Аномалии',anomalies,'устройств','amber'],
      [TriangleAlert,'Критические',critical,'событий','red'],
      [ShieldCheck,'Средний Health Score',mean,'/ 100','green'],
    ] as const).map(([Icon,label,value,note,color])=><div className="stat" key={label}><div className={'stat-icon '+color}><Icon size={17}/></div><div><div className="stat-label">{label}</div><strong>{fmt(value)} <small>{note}</small></strong></div></div>)}
  </div>
}
export function FactoryPage({mode='overview'}:{mode?:'overview'|'factory'|'demo'}) {
  const {config,data,selected,select,reduced,online}=usePlant()
  const profile=config?.profiles.find(item=>item.id===selected)
  const unit=data?.units.find(item=>item.id===selected)
  const demo=mode==='demo'
  const avoidedLoss=usePlant(s=>s.avoidedLoss)
  const location=useLocation()
  const back=typeof location.state?.returnSlide==='number'?location.state.returnSlide:6
  const statuses=Object.fromEntries((data?.units??[]).map(item=>{
    const zone=config?.profiles.find(p=>p.id===item.id)?.zone??''
    return [item.id,{state:item.state,rpm:data?.paused||!online?0:item.telemetry.rpm,
      flow:data?.flows?.[zone],queue:data?.queues?.[zone]}]
  }))
  return <>
    <Heading eyebrow={demo?'КОНКУРСНАЯ ДЕМОНСТРАЦИЯ':'ПРЕДИКТИВНОЕ ОБСЛУЖИВАНИЕ'}
      title={demo?'Демонстрация SENTINEL':mode==='factory'?'Фабрика в 3D':'Пульс производства'}
      subtitle={demo?'Выберите машину, запустите деградацию и проверьте предупреждение SANN.':'Цифровой двойник кондитерской линии и состояние оборудования в реальном времени.'}
      actions={demo?<><button className="icon-btn" title="Развернуть демонстрацию" aria-label="Развернуть демонстрацию" onClick={()=>{
        void (document.fullscreenElement ? document.exitFullscreen() : document.querySelector('.demo-shell')?.requestFullscreen())
      }}><Expand size={17}/></button><LinkButton to={'/presentation?slide='+(back+1)}>К презентации</LinkButton></>:<>
        <Link className="button primary" to="/demo"><Play size={16} fill="currentColor"/> Запустить демо</Link></>}/>
    {!demo&&<Stats/>}
    <div className={'factory-layout '+(demo?'demo-layout':'')}>
      <section className="card factory-card">
        <PanelHeading title="Кондитерская фабрика" meta="Цифровой двойник · синтетическая площадка"><ClockControls/></PanelHeading>
        {config?<Factory profiles={config.profiles} selected={selected} statuses={statuses} reduced={reduced} tour={demo} onSelect={select}/>:
          <div className="scene scene-fallback">Подключение к симулятору…</div>}
        <div className="scene-footer"><span><i/> В норме</span><span><i/> Внимание</span><span><i/> Критично</span><span className="scene-counter">{config?.profiles.length??'—'} устройств · 9 зон</span></div>
        {demo&&data?.queues&&<div className="queue-status"><strong>Буферы партий</strong>{['Замешивание','Выпечка','Упаковка'].map(zone=><span key={zone}>{zone} <b>{fmt(data.queues[zone],1)}</b></span>)}</div>}
      </section>
      <aside className="card inspector">
        {profile?<DevicePanel profile={profile} unit={unit}/>:<Empty>Загрузка профилей оборудования</Empty>}
        {demo&&profile&&<FaultControls key={profile.id+data?.run} profile={profile} unit={unit}/>}
        {demo&&unit?.diagnosis&&(unit.state==='warning'||unit.state==='critical')&&<div className="demo-alert" role="status">
          <TriangleAlert size={17}/><div><strong>{unit.diagnosis.name}</strong><p>{unit.deviations.join(' · ')}</p>
          <a className="inline-link" href="#demo-decision">Решение по оборудованию <ArrowRight size={14}/></a></div>
        </div>}
      </aside>
    </div>
    {demo&&profile&&<section className="card" id="demo-decision"><PanelHeading title="След решения" meta="Сигналы, устойчивость аномалии и действие"><LinkButton to="/network">Открыть SANN</LinkButton></PanelHeading>
      <Decision profile={profile} unit={unit}/><EventList events={(data?.events??[]).filter(e=>e.id===profile.id)} compact/>
    </section>}
    {mode==='overview'&&<div className="below-grid"><section className="card"><PanelHeading title="Журнал линии" meta="Изменения состояния оборудования"><LinkButton to="/maintenance">Журнал</LinkButton></PanelHeading>
      <EventList events={data?.events??[]} compact/></section><section className="card throughput"><PanelHeading title="Выпуск продукции" meta="С начала текущего прогона"/>
      <strong>{fmt(data?.output,1)} <small>условных партий</small></strong>{avoidedLoss!==null&&<p className="impact-note">Разница затрат в последнем парном прогоне <b>{money(avoidedLoss)}</b></p>}<Link to="/comparison" className="inline-link">Оценить потери на двух фабриках <ArrowUpRight size={16}/></Link></section></div>}
  </>
}

export function FaultControls({profile,unit}:{profile:Profile;unit?:Unit}) {
  const scenarios=usePlant(s=>s.config?.scenarios)
  const [scenario,setScenario]=useState('bearing')
  const [intensity,setIntensity]=useState(1)
  const [delay,setDelay]=useState(0)
  const [blind,setBlind]=useState(false)
  const [notice,setNotice]=useState('')
  async function inject() {
    const result=await command('/equipment/'+profile.id+'/fault',{scenario:blind?null:scenario,intensity,delay})
    setNotice(result?'Сценарий запущен · '+profile.id:'')
  }
  return <div className="fault-controls">
    <label>Сценарий деградации<select aria-label="Сценарий деградации" value={scenario} disabled={blind} onChange={e=>setScenario(e.target.value)}>
      {Object.entries(scenarios??{}).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label>
    <div className="fault-range"><label>Интенсивность <strong>{fmt(intensity,1)}×</strong><input type="range" min=".2" max="2.5" step=".1" value={intensity} onChange={e=>setIntensity(+e.target.value)}/></label>
      <label>Задержка, с<input type="number" min="0" max="120" value={delay} onChange={e=>setDelay(+e.target.value)}/></label></div>
    <label className="checkbox"><input type="checkbox" checked={blind} onChange={e=>setBlind(e.target.checked)}/> Скрытый сценарий</label>
    <button className="button primary wide" onClick={inject} disabled={!scenarios||unit?.state==='failed'||unit?.state==='maintenance'}><FlaskConical size={16}/> Симулировать деградацию</button>
    {notice&&<p role="status" className="notice"><Check size={15}/>{notice}</p>}
  </div>
}
export function Decision({profile,unit}:{profile:Profile;unit?:Unit}) {
  const actions=usePlant(s=>s.config?.actions)
  const run=usePlant(s=>s.data?.run)
  const reduced=usePlant(s=>s.reduced)
  const [action,setAction]=useState('')
  const [choice,setChoice]=useState('')
  const diagnosis=unit?.diagnosis
  const suggested=action||diagnosis?.action||'inspection'
  const details=actions?.[suggested]
  const actionable=unit?.state==='warning'||unit?.state==='critical'||unit?.state==='failed'
  useEffect(()=>{setAction('');setChoice('')},[profile.id,run])
  async function service() {
    if(await command('/equipment/'+profile.id+'/service',{action:suggested})) setChoice('Обслуживание назначено')
  }
  return <div className="decision">
    <AnimatePresence initial={false}>
      {actionable&&<motion.div initial={reduced?false:{opacity:0,y:6}} animate={{opacity:1,y:0}} exit={{opacity:0}} className="warning-message" role="status">
        <CircleAlert size={21}/><div><strong>{diagnosis?.name??'Оборудование остановлено'}</strong><span className="warning-priority">{unit?.state==='warning'?'Приоритет · высокий':'Приоритет · срочный'}</span>
        <p>{profile.id} · {unit?.alert_time!=null?'первое предупреждение на '+fmt(unit.alert_time)+' с · ':''}{unit?.deviations.join(', ')||'проверьте журнал'}</p>
        {diagnosis&&<p>Инженерная гипотеза · {diagnosis.recommendation}</p>}</div>
      </motion.div>}
    </AnimatePresence>
    <div className="decision-row">
      <label className="decision-action">Действие<select value={suggested} onChange={e=>setAction(e.target.value)}>
        {Object.entries(actions??{}).map(([key,value])=><option key={key} value={key}>{value[0]}</option>)}</select></label>
      <button className="button secondary" onClick={()=>setChoice('Линия оставлена в текущем режиме')}>Продолжить производство</button>
      <button className="button primary" disabled={!details||unit?.state==='maintenance'} onClick={service}><ClipboardCheck size={16}/> На обслуживание</button>
    </div>
    {details&&<p className="muted decision-cost">Плановый простой {details[1]} с · {money(details[2])} по сценарию</p>}
    {choice&&<p className="notice" role="status"><Check size={15}/>{choice}</p>}
  </div>
}
export function FaultPage() {
  const {config,data,selected,select}=usePlant()
  const profile=config?.profiles.find(item=>item.id===selected)
  const unit=data?.units.find(item=>item.id===selected)
  return <><Heading eyebrow="СЦЕНАРИИ" title="Симулятор отказов" subtitle="Задайте момент начала и интенсивность. SANN получает телеметрию выбранного устройства." actions={<ClockControls/>}/>
    {profile&&<div className="split"><section className="card"><PanelHeading title="Редактор сценария"><DeviceSelect/></PanelHeading><FaultControls profile={profile} unit={unit}/></section>
      <section className="card"><DevicePanel profile={profile} unit={unit}/><label className="field">Рабочая нагрузка<select value={''} onChange={e=>command('/equipment/'+profile.id+'/load',{load:+e.target.value})}><option value="" disabled>Изменить нагрузку</option>
        {[.25,.45,.68,.85,1].map(value=><option key={value} value={value}>{fmt(value*100)}%</option>)}</select></label></section></div>}
    <section className="card"><PanelHeading title="Предупреждение и решение"/>{profile&&<Decision profile={profile} unit={unit}/>}</section>
    <div className="mobile-hidden">{config?.profiles.map(p=><button className="text-btn" key={p.id} onClick={()=>select(p.id)}>{p.id}</button>)}</div>
  </>
}
export function DeviceSelect() {
  const {config,selected,select}=usePlant()
  return <label className="select-device"><span className="sr-only">Оборудование</span><select value={selected} onChange={e=>select(e.target.value)}>
    {config?.profiles.map(p=><option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</select><ChevronDown size={14}/></label>
}
export function EquipmentPage({monitoring=false}:{monitoring?:boolean}) {
  const {id}=useParams()
  const {config,data,selected,select}=usePlant()
  const profile=config?.profiles.find(item=>item.id===(id??selected))
  const unit=data?.units.find(item=>item.id===profile?.id)
  useEffect(()=>{if(id&&profile)select(id)},[id,profile,select])
  if(id&&!profile&&config) return <><Heading title="Устройство не найдено" eyebrow="РЕЕСТР"/><LinkButton to="/equipment">К реестру</LinkButton></>
  if(id||monitoring) return <><Heading eyebrow={monitoring?'ПРЯМОЙ ЭФИР':profile?.id??'ТЕЛЕМЕТРИЯ'} title={monitoring?'Поток телеметрии':profile?.name??'Оборудование'}
    subtitle={profile?.zone} actions={monitoring?<DeviceSelect/>:<ClockControls/>}/>{profile&&<div className="split telemetry-layout">
      <section className="card"><Telemetry profile={profile} unit={unit}/></section><section className="card"><DevicePanel profile={profile} unit={unit}/></section></div>}
    {!monitoring&&profile&&<section className="card"><PanelHeading title="Решение по устройству"><LinkButton to="/network">Посмотреть SANN</LinkButton></PanelHeading><Decision profile={profile} unit={unit}/></section>}</>
  return <><Heading eyebrow="РЕЕСТР · 9 ЗОН" title="Оборудование" subtitle="Профили оборудования, состояния и текущая телеметрия."/>
    <section className="card table-wrap"><table><thead><tr>{['Устройство','Зона','Состояние','Температура','Вибрация','Health Score',''].map((label,i)=><th key={i}>{label}</th>)}</tr></thead>
      <tbody>{config?.profiles.map(p=>{
        const item=data?.units.find(a=>a.id===p.id)
        return <tr key={p.id}><td><Link to={'/equipment/'+p.id}><strong>{p.name}</strong><small className="mono">{p.id}</small></Link></td><td>{p.zone}</td><td><Pill state={item?.state??'healthy'}/></td>
          <td>{fmt(item?.telemetry.temperature,1)} °C</td><td>{fmt(item?.telemetry.vibration,2)} мм/с</td><td>{fmt(item?.analysis?.health)}</td>
          <td><Link to={'/equipment/'+p.id} aria-label={p.name}><ChevronRight size={18}/></Link></td></tr>
      })}</tbody></table></section></>
}
function Telemetry({profile,unit}:{profile:Profile;unit?:Unit}) {
  const {data,reduced}=usePlant()
  const [history,setHistory]=useState<Sample[]>([])
  const [index,setIndex]=useState(0)
  const [cursor,setCursor]=useState<number|null>(null)
  const [error,setError]=useState('')
  const point=cursor===null?history.at(-1):history[cursor]
  useEffect(()=>{
    let current=true
    api<{samples:Sample[];run:string}>('/equipment/'+profile.id+'/history').then(result=>{
      if(current&&result.run===data?.run){setHistory(result.samples);setError('')}
    }).catch(error=>{if(current)setError(error.message)})
    return ()=>{current=false}
  },[profile.id,data?.run,data?.time])
  useEffect(()=>{setHistory([]);setCursor(null)},[profile.id,data?.run])
  return <><PanelHeading title="История сигналов" meta={profile.id+' · последние 360 отсчётов'}><ClockControls/></PanelHeading>
    <div className="metric-tabs">{metrics.map((item,i)=><button key={item[0]} className={i===index?'active':''} onClick={()=>setIndex(i)}>{item[1]}</button>)}<button className={index===7?'active':''} onClick={()=>setIndex(7)}>FFT</button></div>
    {error&&<p className="form-error">{error}</p>}
    {index<metrics.length?<TelemetryChart samples={history} events={(data?.events??[]).filter(event=>event.id===profile.id)} metric={metrics[index]} reduced={reduced}/>:
      <Chart option={{animation:false,tooltip:{trigger:'axis'},grid:{left:55,right:35,top:26,bottom:35},xAxis:{type:'value',name:'Гц'},yAxis:{type:'value'},series:[{type:'line',symbol:'none',lineStyle:{color:'#a0753d'},data:unit?.telemetry.spectrum??[]}]}} label="Текущий спектр вибрации"/>}
    <div className="replay"><label>Отсчёт · {fmt(point?.time)} с <input type="range" min="0" max={Math.max(0,history.length-1)} value={cursor??Math.max(0,history.length-1)}
      onChange={e=>setCursor(+e.target.value)} disabled={!history.length}/></label>
      <button className="button secondary" onClick={()=>setCursor(null)}><Radio size={15}/> Последний</button></div>
    {point&&<div className="sample-strip">{metrics.map(([key,label,units])=><div key={key}><small>{label}</small><strong>{fmt(point[key]===null?null:key==='load'?point[key]*100:point[key],2)} <small>{units}</small></strong></div>)}</div>}
  </>
}
export function MaintenancePage() {
  const {data,config,selected}=usePlant()
  const [journal,setJournal]=useState<import('./store').Event[]|null>(null)
  const p=config?.profiles.find(p=>p.id===selected)
  const unit=data?.units.find(p=>p.id===selected)
  async function load() {
    try {setJournal(await api('/journal'))}
    catch (error) {usePlant.getState().setError((error as Error).message)}
  }
  return <><Heading eyebrow="ПРЕДУПРЕЖДЕНИЯ" title="Обслуживание" subtitle="Устойчивые отклонения, инженерные гипотезы и журнал решений." actions={<DeviceSelect/>}/>
    <section className="card"><PanelHeading title={p?.name??'План обслуживания'} meta={p?.id}/>{p&&<Decision profile={p} unit={unit}/>}</section>
    <section className="card"><PanelHeading title={journal?'Архив прогонов':'События текущего прогона'}><button className="button secondary" onClick={()=>journal?setJournal(null):load()}>{journal?'Текущий прогон':'Открыть архив'}<ArrowDownRight size={16}/></button></PanelHeading>
    <EventList events={journal??data?.events??[]}/></section></>
}

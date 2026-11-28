import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChartNoAxesCombined, ChevronRight, CirclePlay, FlaskConical, Layers, Pause, RotateCcw, ShieldCheck, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Factory } from './Factory'
import { Chart } from './chart'
import { DeviceSelect } from './Dashboard'
import { FormulaLab } from './Network'
import { api, command, fmt, money, type MachineStatus, type State, usePlant } from './store'
import { Empty, Heading, PanelHeading, Pill } from './ui'

export interface Metric {
  runs:number; failures:number; early:number; missed:number; false_alerts:number; precision:number|null; recall:number|null;
  f1:number|null; false_positive_rate:number|null; false_negative_rate:number|null; lead:{median:number|null;p10:number|null;p90:number|null};
  latency:{median:number|null}
}
export interface Experiments {
  version:string; runs:number; seeds:number; methods:Record<string,Metric>; cases:Record<string,Metric>; devices:Record<string,Metric>;
  inference_us:{mean:number;median:number;p90:number};
  maintenance:{case:string;baseline:string;side:string;planned:number;unplanned:number;failures:number;maintenance_cost:number;cost:number;lost:number;output:number}[]
}
export function useExperiments() {
  const [data,setData]=useState<Experiments|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{let current=true;api<Experiments>('/experiments').then(data=>{if(current)setData(data)}).catch(error=>{if(current)setError(error.message)});return()=>{current=false}},[])
  return {data,error}
}
const pct=(value:number|null)=>value==null?'—':fmt(value*100,1)+'%'
export function ResultsChart({data,large=false}:{data:Experiments;large?:boolean}) {
  const names=Object.keys(data.methods)
  const rows=Object.values(data.methods)
  return <Chart height={large?300:245} label="Сравнение шести методов по раннему обнаружению" option={{
    animationDuration:450,grid:{left:45,right:28,bottom:60,top:38},legend:{top:4,textStyle:{color:'#665749'}},
    tooltip:{trigger:'axis'},xAxis:{type:'category',data:names,axisLabel:{interval:0,rotate:16,color:'#6d6055',fontSize:10}},
    yAxis:{type:'value',max:100,axisLabel:{formatter:'{value}%'},splitLine:{lineStyle:{color:'#ece4d9'}}},
    series:[{type:'bar',name:'Раннее обнаружение',data:rows.map(row=>row.recall==null?null:+(row.recall*100).toFixed(1)),itemStyle:{color:'#748d6d',borderRadius:[4,4,0,0]},barMaxWidth:32},
      {type:'bar',name:'Ложные тревоги',data:rows.map(row=>row.false_positive_rate==null?null:+(row.false_positive_rate*100).toFixed(1)),itemStyle:{color:'#c9975d',borderRadius:[4,4,0,0]},barMaxWidth:32}],
  }}/>
}
export function ExperimentsPage() {
  const {data,error}=useExperiments()
  const [group,setGroup]=useState('methods')
  const model=data?.methods.SANN
  return <><Heading eyebrow="ВОСПРОИЗВОДИМАЯ ПРОВЕРКА" title="Эксперименты" subtitle="Синтетические прогоны с одинаковыми входами для всех детекторов."/>
    {error&&<section className="card"><Empty>{error}</Empty></section>}
    {data&&model&&<>
      <div className="stat-grid">{[['Прогоны',data.runs,'сценариев'],['Раннее обнаружение',model.early,'/ '+model.failures],['Ложные тревоги',model.false_alerts,'эпизодов'],['CPU forward pass',data.inference_us.mean,'мкс, среднее']].map(([label,value,unit])=><div key={label} className="stat"><div><div className="stat-label">{label}</div><strong>{fmt(Number(value),2)} <small>{unit}</small></strong></div></div>)}</div>
      <section className="card"><PanelHeading title="Шесть подходов" meta={data.seeds+' seed на конфигурацию · SANN '+data.version}/><ResultsChart data={data} large/></section>
      <section className="card"><PanelHeading title="Метрики по эпизодам" meta="Предупреждение считается ранним, если оно предшествует фактическому отказу">
        <select aria-label="Группировка результатов" value={group} onChange={e=>setGroup(e.target.value)}><option value="methods">По методам</option><option value="cases">По сценариям SANN</option><option value="devices">По устройствам SANN</option></select></PanelHeading>
        <div className="table-wrap"><table><thead><tr>{['Группа','Прогоны','Ранние','Пропуски','Ложные','Precision','Recall','F1','FPR','FNR','Lead, с','Latency, с'].map(x=><th key={x}>{x}</th>)}</tr></thead>
          <tbody>{Object.entries(data[group as 'methods'|'cases'|'devices']).map(([name,m])=><tr key={name}><td><strong>{name}</strong></td><td>{m.runs}</td><td>{m.early}</td><td>{m.missed}</td><td>{m.false_alerts}</td><td>{m.early+m.false_alerts?pct(m.precision):'—'}</td><td>{m.failures?pct(m.recall):'—'}</td><td>{m.failures?pct(m.f1):'—'}</td><td>{m.runs>m.failures?pct(m.false_positive_rate):'—'}</td><td>{m.failures?pct(m.false_negative_rate):'—'}</td><td>{fmt(m.lead.median,1)}</td><td>{fmt(m.latency.median,1)}</td></tr>)}</tbody></table></div>
      </section>
      <section className="card"><PanelHeading title="Экономические прогоны" meta="Средние по независимым парным прогонам · условные сумы"/>
        <div className="table-wrap"><table><thead><tr>{['Сценарий','Baseline','Стратегия','Плановый простой, с','Аварийный простой, с','Отказы','Сервис, сум','Затраты, сум'].map(x=><th key={x}>{x}</th>)}</tr></thead>
          <tbody>{data.maintenance.map(m=><tr key={m.case+m.baseline+m.side}><td>{m.case}</td><td>{m.baseline}</td><td>{m.side}</td><td>{fmt(m.planned,1)}</td><td>{fmt(m.unplanned,1)}</td><td>{fmt(m.failures,2)}</td><td>{fmt(m.maintenance_cost)}</td><td>{fmt(m.cost)}</td></tr>)}</tbody></table></div></section>
    </>}
  </>
}

type Trace={time:number;wear:number;state:State;output:number;units:Record<string,MachineStatus>}
type Result={history:Trace[];actions:{time:number;kind:string;action:string}[];output:number;lost:number;planned:number;unplanned:number;failures:number;maintenance_cost:number;cost:number}
export function ComparisonPage() {
  const {config,reduced,selected}=usePlant()
  const [result,setResult]=useState<Result[]|null>(null)
  const [scenario,setScenario]=useState('bearing')
  const [baseline,setBaseline]=useState('reactive')
  const [cursor,setCursor]=useState(0)
  const [runDevice,setRunDevice]=useState('MX-02')
  const [running,setRunning]=useState(false)
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const runId=useRef(0)
  const limit=result?.[0].history.length??0
  useEffect(()=>{
    if(!running||cursor>=limit-1)return
    const timeout=setTimeout(()=>setCursor(i=>i+1),140)
    return()=>clearTimeout(timeout)
  },[running,cursor,limit])
  async function run() {
    const id=++runId.current
    setPending(true);setRunning(false);setError('')
    const params=new URLSearchParams({scenario,baseline,identifier:selected})
    try {const data=await api<Result[]>('/comparison?'+params);if(runId.current===id){setResult(data);setRunDevice(selected);setCursor(0);setRunning(true);usePlant.setState({avoidedLoss:data[0].cost-data[1].cost})}}
    catch(error){setError((error as Error).message)}
    finally{if(runId.current===id)setPending(false)}
  }
  return <><Heading eyebrow="ПАРНЫЙ ЭКСПЕРИМЕНТ" title="Две фабрики. Одно событие." subtitle="Идентичные начальные условия и шумы. Меняется стратегия обслуживания." actions={<DeviceSelect/>}/>
    <section className="card compare-form"><label>Сценарий<select value={scenario} onChange={e=>setScenario(e.target.value)}>{Object.entries(config?.scenarios??{}).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label>
      <label>Стратегия слева<select value={baseline} onChange={e=>setBaseline(e.target.value)}><option value="reactive">Ремонт после отказа</option><option value="threshold">Пороговая сигнализация</option></select></label>
      <button className="button primary" onClick={run} disabled={pending||!config}><FlaskConical size={16}/>{pending?'Расчёт прогона…':'Запустить сравнение'}</button>
    </section>
    {error&&<p className="form-error" role="alert">{error}</p>}
    {result&&config&&<>
      <div className="split compare-scenes">{result.map((side,i)=>{
        const frame=side.history[cursor]
        const statuses=running&&cursor<limit-1?frame.units:Object.fromEntries(Object.entries(frame.units).map(([k,v])=>[k,{...v,rpm:0}]))
        return <section className="card" key={i}><PanelHeading title={i?'WITH SENTINEL':'WITHOUT SENTINEL'} meta={runDevice+' · '+fmt(frame.time)+' с'}><Pill state={frame.state}/></PanelHeading>
          <Factory profiles={config.profiles} statuses={statuses} reduced={reduced} compact selected={runDevice}/>
          <div className="compare-metrics">{[['Выпуск к отсчёту',fmt(frame.output,1)],['Износ к отсчёту',pct(frame.wear)],['Плановый простой',fmt(side.planned)+' с'],['Аварийный простой',fmt(side.unplanned)+' с'],['Отказы',fmt(side.failures)],['Потери продукции',fmt(side.lost,1)],['Плановое обслуживание',money(side.maintenance_cost)],['Затраты за прогон',money(side.cost)]].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
          <p className="muted compare-actions">{side.actions.length?side.actions.map(a=>(a.kind==='planned'?'План':'Ремонт')+' · '+a.time+' с · '+config.actions[a.action][0]).join(' / '):'Действий обслуживания не было'}</p>
        </section>
      })}</div>
      <section className="card"><PanelHeading title="Траектория износа" meta="Скрытый износ открыт только в разборе парного эксперимента">
        <button className="button secondary" onClick={()=>{if(cursor>=limit-1)setCursor(0);setRunning(!running||cursor>=limit-1)}}>{running&&cursor<limit-1?<Pause size={16}/>:<CirclePlay size={16}/>} {running&&cursor<limit-1?'Пауза':'Воспроизвести'}</button>
      </PanelHeading>
      <div className="replay"><label>Отсчёт · {fmt(result[0].history[cursor].time)} с<input type="range" min="0" max={limit-1} value={cursor} onChange={e=>{setCursor(+e.target.value);setRunning(false)}}/></label></div>
      <Chart label="Скрытый износ по обеим стратегиям" height={215} option={{animation:false,legend:{top:0},grid:{left:42,right:30,top:30,bottom:30},tooltip:{trigger:'axis'},
        xAxis:{type:'value',name:'с'},yAxis:{min:0,max:1,type:'value'},series:result.map((r,i)=>({name:i?'SANN':'Baseline',type:'line',symbol:'none',itemStyle:{color:i?'#678367':'#b5764d'},data:r.history.slice(0,cursor+1).map(f=>[f.time,f.wear])}))}}/>
      </section>
    </>}
  </>
}

const expenses=[
  ['service','Плановое обслуживание, сум',620000],['repair','Аварийный ремонт, сум',4800000],
  ['downtime','Час простоя, сум',1100000],['product','Повреждённая продукция, сум',700000],
  ['overtime','Сверхурочная работа, сум',360000],['supply','Нарушение поставок, сум',400000],
  ['duration','Часы аварийного простоя',4],['prevented','Предотвращённые отказы / мес.',3],
  ['wrong','Ложные выезды / мес.',2],['sensors','Установка датчиков, сум',12000000],
  ['integration','Программное внедрение, сум',18000000],['opex','Эксплуатация / мес., сум',1600000],
] as const
export function BusinessPage() {
  const [values,setValues]=useState<Record<string,number>>(Object.fromEntries(expenses.map(([key,,value])=>[key,value])))
  const incident=values.repair+values.downtime*values.duration+values.product+values.overtime+values.supply
  const upkeep=(values.prevented+values.wrong)*values.service
  const benefit=incident*values.prevented-upkeep-values.opex
  const payback=benefit>0?(values.sensors+values.integration)/benefit:null
  return <><Heading eyebrow="ОКУПАЕМОСТЬ" title="Экономика раннего решения" subtitle="Редактируемые сценарные допущения в UZS для одной линии." actions={<Link to="/comparison" className="button secondary">Парный эксперимент <ArrowRight size={16}/></Link>}/>
    <div className="stat-grid">{[[Wallet,'Один аварийный отказ',money(incident)],[Layers,'Сервис и ложные выезды',money(upkeep)],[ChartNoAxesCombined,'Чистый эффект / мес.',money(benefit)],[ShieldCheck,'Окупаемость',payback===null?'Нет положительного эффекта':fmt(payback,2)+' мес.']].map(([Icon,label,value])=>{const Graphic=Icon as typeof Wallet;return <div className="stat" key={String(label)}><div className="stat-icon amber"><Graphic size={17}/></div><div><div className="stat-label">{String(label)}</div><strong className="money-stat">{String(value)}</strong></div></div>})}</div>
    <section className="card"><PanelHeading title="Данные сценария" meta="Все суммы заданы для демонстрации"><button className="button secondary" onClick={()=>setValues(Object.fromEntries(expenses.map(([key,,value])=>[key,value])))}><RotateCcw size={16}/> Сбросить</button></PanelHeading>
      <div className="manual-grid">{expenses.map(([key,label])=><label key={key}>{label}<input type="number" min="0" value={values[key]} onChange={e=>setValues({...values,[key]:Math.max(0,Math.min(1e12,+e.target.value))})}/></label>)}</div>
    </section>
    <section className="card math-card"><PanelHeading title="Как считается эффект"/><p className="formula">Net Benefit = Prevented Loss − Maintenance Cost − OPEX</p><p>Плановый сервис включает выезды по ложным тревогам. CAPEX складывается из датчиков и внедрения. Срок окупаемости рассчитывается только при положительном месячном эффекте.</p></section>
  </>
}

export function MathPage() {
  return <><Heading eyebrow="ФИЗИКА И АРХИТЕКТУРА" title="Математическая модель" subtitle="Упрощённые уравнения, измеряемые признаки и веса с объяснимым происхождением."/>
    <div className="split">{[
      ['Тепловой баланс','Cₜₕ · dT/dt = Pₕₑₐₜ − h(T − Tₑₙᵥ)','Точное решение на шаге с постоянными коэффициентами ограничивает температуру между старым значением и тепловым равновесием.'],
      ['Вибрация','v(t) = Σ Aₖ sin(2π fₖt + φₖ) + ε(t)','Оконный FFT выделяет оборотную и внепорядковую энергию. Гармоники интерпретируются относительно профиля.'],
      ['Электродвигатель','P = √3 · U · I · cos φ','Рабочая нагрузка определяет опорный ток. Измеренный ток и скорость сравниваются с нагрузочно-зависимой нормой.'],
      ['Износ','dₙ₊₁ = min(1, dₙ + Δt · k · stress)','Сценарий влияет на механическую или электрическую часть. Скрытый износ используется для оценки прогонов.'],
    ].map(([title,formula,description])=><section key={title} className="card math-card"><PanelHeading title={title}/><p className="formula">{formula}</p><p>{description}</p></section>)}</div>
    <section className="card math-card"><PanelHeading title="Нейрон отклонения"/><FormulaLab/><p>Сеть объединяет отклонения в шесть сигнатур и переводит сумму активаций в индекс 0–100. Заданные пороги и коэффициенты требуют проверки с паспортными и эксплуатационными данными.</p><Link className="inline-link" to="/network">Исследовать фактические веса <ChevronRight size={16}/></Link></section>
  </>
}
export function SettingsPage() {
  const {data,reduced,setReduced,config,selected}=usePlant()
  const p=config?.profiles.find(p=>p.id===selected)
  const range=p?.operating_range
  const span=(pair:[number,number]|undefined, unit:string)=>pair?pair.map(value=>fmt(value,1)).join('–')+' '+unit:'—'
  return <><Heading eyebrow="КОНФИГУРАЦИЯ" title="Настройки" subtitle="Темп симуляции, визуальные эффекты и параметры оборудования."/>
    <div className="split"><section className="card math-card"><PanelHeading title="Симуляция"/>
      <label className="setting-row">Скорость<select value={data?.speed??1} onChange={e=>command('/control',{speed:+e.target.value})}>{[1,2,3,4,5].map(i=><option key={i} value={i}>{i}×</option>)}</select></label>
      <label className="setting-row">Уменьшить движение<input type="checkbox" checked={reduced} onChange={e=>setReduced(e.target.checked)}/></label>
      <button className="button secondary" onClick={()=>command('/control',{reset:true})}><RotateCcw size={16}/> Сбросить прогон</button>
    </section><section className="card math-card"><PanelHeading title="Инженерный профиль" meta={'SANN '+(config?.network.version??'')}><DeviceSelect/></PanelHeading>
      {p&&<dl className="profile-data">{[['Номинал',fmt(p.rpm)+' об/мин'],['Мощность',fmt(p.watts)+' Вт'],['Теплоёмкость',fmt(p.capacitance)+' Дж/К'],['Теплоотдача',fmt(p.cooling)+' Вт/К'],['Критическая температура',fmt(p.limit)+' °C'],['Опорная температура',span(range?.temperature,'°C')],['Опорный ток',span(range?.current,'А')],['Оборотная частота',span(range?.shaft_frequency_hz,'Гц')],['Смоделированные порядки',p.characteristic_orders?.join(' · ')??'—']].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
      <label className="setting-row">Нагрузка устройства<select value={data?.units.find(u=>u.id===p?.id)?.telemetry.load.toFixed(2)??'0.68'} onChange={e=>p&&command('/equipment/'+p.id+'/load',{load:+e.target.value})}>
        {[.2,.35,.5,.68,.8,.9,1].map(i=><option key={i} value={i.toFixed(2)}>{fmt(i*100)}%</option>)}</select></label>
    </section></div>
  </>
}

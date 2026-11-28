import { useState } from 'react'
import { ArrowRight, ChevronLeft, CirclePlay, Download, Equal, FlaskConical, RotateCcw } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { api, fmt, type Analysis, type Config, type Unit, usePlant } from './store'
import { DeviceSelect } from './Dashboard'
import { Empty, Heading, PanelHeading } from './ui'

type Stage = 'input'|'directional'|'signatures'|'aggregation'
const stages: Stage[]=['input','directional','signatures','aggregation']
const stageNames=['Нормализация','Отклонения','Сигнатуры','Индекс риска']
const cols=[155,380,615,825]
function positions(count:number) {return Array.from({length:count},(_,index)=>count===1?185:25+index*320/(count-1))}
function stageValues(stage:Stage, analysis:Analysis) {
  return stage==='input'?analysis.z:stage==='aggregation'?[analysis.risk]:analysis[stage]
}
export function NetworkGraphic({config,analysis,features,compact=false}:{config:Config;analysis:Analysis;features?:Unit['features'];compact?:boolean}) {
  const [node,setNode]=useState<{stage:Stage;index:number}>({stage:'signatures',index:1})
  const [step,setStep]=useState(3)
  const reduced=usePlant(s=>s.reduced)
  const labels=[config.network.features.map(f=>f[1]),...stages.slice(1).map(s=>config.network.layers[s].labels)]
  const weights=stages.slice(1).map(stage=>config.network.layers[stage].weights)
  const y=labels.map(list=>positions(list.length))
  const values=stages.map(stage=>stageValues(stage,analysis))
  const column=stages.indexOf(node.stage)
  const feature=node.stage==='input'?features?.[node.index]:undefined
  const layer=config.network.layers[node.stage]
  const raw=node.stage==='aggregation'?analysis.aggregate:node.stage==='directional'?analysis.directional_raw[node.index]:node.stage==='signatures'?analysis.signatures_raw[node.index]:analysis.z[node.index]
  return <div className={'network-workspace '+(compact?'compact-network':'')}>
    <div className="network-main">
      <div className="stage-labels">{stageNames.map((name,i)=><span key={name} className={step>=i?'active':''}>{name}<b>{labels[i].length}</b></span>)}</div>
      <div className="network-viewport">
        <svg viewBox="0 0 910 372" aria-label="Матрица фиксированных нейронных связей">
          {weights.flatMap((matrix,i)=>matrix.flatMap((row,target)=>row.flatMap((value,origin)=>{
            if(!value)return []
            const highlight=(column===i+1&&node.index===target)||(column===i&&node.index===origin)
            const x1=cols[i], x2=cols[i+1], y1=y[i][origin],y2=y[i+1][target]
            const path='M '+x1+' '+y1+' C '+(x1+90)+' '+y1+', '+(x2-90)+' '+y2+', '+x2+' '+y2
            return <motion.path key={i+':'+target+':'+origin} d={path} fill="none" stroke={value<0?'#69828a':'#aa7d41'}
              strokeWidth={(highlight?1.2:.5)+Math.abs(value)*2.5}
              animate={{opacity:step<i+1?.09:highlight?.86:Math.min(.52,.18+Math.abs(values[i][origin]??0)*.045)}} transition={{duration:reduced?0:.21}}/>
          })))}
          {labels.flatMap((list,i)=>list.map((label,j)=>{
            const active=column===i&&node.index===j
            const value=values[i][j]
            return <g key={i+':'+j} role="button" tabIndex={0} aria-label={label+' '+fmt(value,2)} aria-pressed={active}
              onClick={()=>setNode({stage:stages[i],index:j})}
              onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setNode({stage:stages[i],index:j})}}}
              className="network-node" opacity={step>=i?1:.28}>
              <circle cx={cols[i]} cy={y[i][j]} r={i===3?17:i===1?4.25:6.8} fill={active?'#5b412c':Math.abs(value)>.25?'#d9b982':'#f0e4d1'} stroke={active?'#39251b':'#a98656'}/>
              {i===0&&<text x={cols[i]-13} y={y[i][j]+3.7} textAnchor="end">{label}</text>}
              {i===1&&active&&<text x={cols[i]+10} y={y[i][j]+3.7}>{label}</text>}
              {i===2&&<text x={cols[i]+13} y={y[i][j]+3.7}>{label}</text>}
              {i===3&&<text x={cols[i]} y={y[i][j]+3.7} fill={active?'#fff':'#3b2b21'} textAnchor="middle">{fmt(value)}</text>}
            </g>
          }))}
        </svg>
      </div>
      <div className="network-controls"><span><i/> + вес <i/> − вес</span>
        <button className="icon-btn" onClick={()=>setStep(Math.max(0,step-1))} title="Предыдущий слой" aria-label="Предыдущий слой"><ChevronLeft size={16}/></button>
        <button className="button secondary" onClick={()=>setStep((step+1)%4)}><CirclePlay size={16}/>{step===3?'Начать forward pass':'Следующий слой'} <ArrowRight size={15}/></button></div>
    </div>
    <div className="neuron-inspector">
      <div className="eyebrow">ВЫЧИСЛЕНИЕ НЕЙРОНА</div>
      <h3>{labels[column][node.index]}</h3>
      <p>{node.stage==='input'?'Отклонение измерения от нормы в единицах инженерного допуска.':node.stage==='directional'?'Знак веса определяет направление отклонения. Bias задаёт допустимый порог.':node.stage==='signatures'?'Фиксированная комбинация признаков для инженерной гипотезы.':'Экспоненциальное отображение суммы сигнатур на шкалу 0–100.'}</p>
      <div className="formula">{node.stage==='input'?'(x − μ) / σ':node.stage==='aggregation'?'100 × (1 − exp(−Σwᵢaᵢ))':'ReLU(Σwᵢxᵢ + b)'}</div>
      <dl>{feature&&<><div><dt>Величина</dt><dd>{fmt(feature.value,3)} {config.network.features[node.index][2]}</dd></div>
        <div><dt>Опорное значение</dt><dd>{fmt(feature.expected,3)}</dd></div><div><dt>Допуск</dt><dd>{fmt(feature.tolerance,3)}</dd></div></>}
        <div><dt>До активации</dt><dd>{fmt(raw,3)}</dd></div><div><dt>Выход</dt><dd>{fmt(values[column][node.index],3)}</dd></div>{layer&&<div><dt>Bias</dt><dd>{fmt(layer.bias[node.index],3)}</dd></div>}</dl>
      {layer&&<table className="weight-table"><thead><tr><th>Вход</th><th>Значение</th><th>Вес</th></tr></thead><tbody>
        {layer.weights[node.index].map((weight,i)=>weight!==0&&<tr key={i}><td>{labels[column-1][i]}</td><td>{fmt(values[column-1][i],3)}</td><td>{fmt(weight,3)}</td></tr>)}
      </tbody></table>}
      <p className="neuron-health">Health Score <strong>{fmt(analysis.health,1)}</strong></p>
    </div>
  </div>
}

export function NetworkPage() {
  const {config,data,selected}=usePlant()
  const unit=data?.units.find(u=>u.id===selected)
  const live=unit?.analysis
  const [manual,setManual]=useState<number[]|null>(null)
  const [result,setResult]=useState<Analysis|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const analysis=result??live
  async function execute() {
    if(!manual)return
    setBusy(true);setError('')
    try {setResult(await api<Analysis>('/network/forward',{z:manual}))}
    catch(error){setError((error as Error).message)}
    finally{setBusy(false)}
  }
  function download() {
    const url=URL.createObjectURL(new Blob([JSON.stringify(config?.network,null,2)],{type:'application/json'}))
    const a=document.createElement('a');a.href=url;a.download='weights.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <><Heading eyebrow="SENTINEL ANALYTICAL NEURAL NETWORK" title="Как SANN принимает решение" subtitle="Исследуйте фиксированные веса и активации реального forward pass." actions={<DeviceSelect/>}/>
    <section className="card"><PanelHeading title={result?'Ручной forward pass':'Live Forward Pass'} meta={result?'Входы лаборатории':'Сигнал устройства · '+selected}>
      <button className="button secondary" disabled={!config} onClick={download}><Download size={16}/> Веса JSON</button></PanelHeading>
      {analysis&&config?<NetworkGraphic analysis={analysis} config={config} features={result?undefined:unit?.features}/>:<Empty>Ожидание телеметрии. Ручной forward pass доступен ниже.</Empty>}</section>
    <section className="card"><PanelHeading title="Лаборатория входов" meta="Редактируйте нормализованные признаки от −18 до +18">
      <button className="button secondary" onClick={()=>{setManual(null);setResult(null)}}><RotateCcw size={16}/> К телеметрии</button></PanelHeading>
      <div className="manual-grid">{config?.network.features.map(([,label],i)=><label key={label}>{label}
        <input type="number" min="-18" max="18" step=".1" value={manual?.[i]??Number((live?.z[i]??0).toFixed(2))}
          onChange={e=>{const copy=[...(manual??live?.z??Array(12).fill(0))];copy[i]=Math.max(-18,Math.min(18,+e.target.value));setManual(copy)}}/></label>)}</div>
      {error&&<p className="form-error" role="alert">{error}</p>}
      <div className="card-actions"><button className="button primary" onClick={execute} disabled={!manual||busy}><FlaskConical size={16}/> Вычислить сеть</button></div>
    </section></>
}

export function FormulaLab() {
  const [z,setZ]=useState(2.5)
  const [threshold,setThreshold]=useState(1.25)
  return <div className="formula-lab">
    <div className="formula big">h = ReLU(z − τ)</div>
    <div className="formula-inputs">
      <label>Сигнал z · {fmt(z,2)}<input type="range" min="-2" max="8" step=".05" value={z} onChange={e=>setZ(+e.target.value)}/></label>
      <label>Порог τ · {fmt(threshold,2)}<input type="range" min="0" max="4" step=".05" value={threshold} onChange={e=>setThreshold(+e.target.value)}/></label>
    </div>
    <AnimatePresence mode="popLayout"><motion.strong key={z-threshold} initial={{opacity:.75}} animate={{opacity:1}} className="formula-result"><Equal size={26}/>{fmt(Math.max(0,z-threshold),2)}</motion.strong></AnimatePresence>
  </div>
}

import type { ReactNode } from 'react'
import { Activity, ArrowRight, ChevronRight, CirclePause, CirclePlay, RotateCcw } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { command, fmt, states, type Event, type State, usePlant } from './store'

export function Pill({state}: {state:State}) {
  return <span className={'pill '+state}><i/>{states[state]}</span>
}
export function Heading({eyebrow, title, subtitle, actions}: {eyebrow:string;title:string;subtitle?:string;actions?:ReactNode}) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{actions&&<div className="heading-actions">{actions}</div>}</div>
}
export function Empty({children}: {children:ReactNode}) {return <div className="empty">{children}</div>}
export function PanelHeading({title, meta, children}: {title:string;meta?:string;children?:ReactNode}) {
  return <div className="panel-heading"><div><h2>{title}</h2>{meta&&<p>{meta}</p>}</div>{children}</div>
}
export function ClockControls() {
  const data=usePlant(s=>s.data)
  return <div className="clock-controls">
    <span title="Секунды симуляции" className="clock"><Activity size={14}/>{fmt(data?.time)} с</span>
    <button className="icon-btn" title={data?.paused?'Продолжить':'Пауза'} aria-label={data?.paused?'Продолжить симуляцию':'Пауза'}
      disabled={!data} onClick={()=>command('/control',{paused:!data?.paused})}>{data?.paused?<CirclePlay size={17}/>:<CirclePause size={17}/>}</button>
    <button className="icon-btn" title="Сбросить симуляцию" aria-label="Сбросить симуляцию" disabled={!data} onClick={()=>command('/control',{reset:true})}><RotateCcw size={16}/></button>
  </div>
}
export function LinkButton({to,children}: {to:string;children:ReactNode}) {
  return <Link to={to} className="button secondary">{children}<ArrowRight size={16}/></Link>
}
export function EventList({events, compact=false}:{events:Event[];compact?:boolean}) {
  const select=usePlant(s=>s.select)
  const navigate=useNavigate()
  if(!events.length) return <Empty>Пока нет событий. Изменения состояния появятся здесь.</Empty>
  return <div className="event-list">{events.slice(0,compact?4:28).map((event,index)=><button key={event.id+event.time+index}
    onClick={()=>{select(event.id);navigate('/equipment/'+event.id)}} className="event-row">
    <span className="mono">{fmt(event.time)} с</span><strong>{event.id}</strong><Pill state={event.state}/>
    <span>{event.diagnosis?.name??'Изменение состояния'}{!compact && event.deviations.length>0 && <small>{event.deviations.join(' · ')}</small>}</span><ChevronRight size={16}/>
  </button>)}</div>
}

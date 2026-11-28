import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import {
  Activity, ArrowUpRight, Box, ChartNoAxesCombined, ChevronRight, CircleHelp, ClipboardCheck, Cpu,
  Factory, FlaskConical, GitCompareArrows, LayoutDashboard, Menu, Network, Presentation as Screen, Settings, Sigma, Wallet, X,
} from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { FactoryPage, EquipmentPage, FaultPage, MaintenancePage } from './Dashboard'
import { NetworkPage } from './Network'
import { BusinessPage, ComparisonPage, ExperimentsPage, MathPage, SettingsPage } from './AnalysisPages'
import { Brand, Presentation } from './Presentation'
import { connect, usePlant } from './store'
import { Empty, LinkButton } from './ui'
import './styles.css'

const groups=[
  {title:'ПРОИЗВОДСТВО',routes:[['/','Обзор',LayoutDashboard],['/factory','Фабрика 3D',Factory],['/equipment','Оборудование',Box],['/monitoring','Телеметрия',Activity],['/maintenance','Обслуживание',ClipboardCheck]]},
  {title:'АНАЛИТИКА',routes:[['/network','Нейронная сеть',Network],['/simulator','Симулятор отказов',FlaskConical],['/comparison','Две фабрики',GitCompareArrows],['/experiments','Эксперименты',ChartNoAxesCombined],['/business','Экономика',Wallet],['/model','Математика',Sigma]]},
  {title:'ЗАЩИТА',routes:[['/demo','Демо-режим',Cpu],['/presentation','Презентация',Screen]]},
] as const

function App() {
  const location=useLocation()
  const {online,data,error,setError,reduced}=usePlant()
  const [nav,setNav]=useState(false)
  useEffect(connect,[])
  useEffect(()=>{window.scrollTo(0,0);setNav(false)},[location.pathname])
  if(location.pathname==='/presentation')return <MotionConfig reducedMotion={reduced?'always':'never'}><Presentation/></MotionConfig>
  const route=groups.flatMap(group=>[...group.routes]).find(([path])=>path===location.pathname || (path==='/equipment'&&location.pathname.startsWith('/equipment/')))
  const shellClass=location.pathname==='/demo'?'shell demo-shell':'shell'
  return <MotionConfig reducedMotion={reduced?'always':'never'}>
    <div className={shellClass+(reduced?' reduced':'')}>
      <aside className={'sidebar '+(nav?'open':'')}>
        <Link className="brand-link" to="/"><Brand/></Link>
        <nav aria-label="Разделы приложения">{groups.map(group=><section key={group.title}><div className="nav-label">{group.title}</div>
          {group.routes.map(([to,label,Icon])=><NavLink to={to} end={to!=='/equipment'} key={to}><Icon size={16}/><span>{label}</span>{to==='/presentation'&&<ArrowUpRight size={13} className="nav-out"/>}</NavLink>)}</section>)}
        </nav>
        <div className="side-bottom"><NavLink to="/settings"><Settings size={17}/> Настройки</NavLink><div className="side-brand"><img src="/safia.png" alt="Safia Café & Bakery"/><span>Конкурсный<br/>прототип для SAFIA</span></div></div>
      </aside>
      {nav&&<button className="scrim" aria-label="Закрыть меню" onClick={()=>setNav(false)}/>}
      <main className="app-main">
        <header className="topbar"><div><button className="icon-btn mobile-menu" aria-label={nav?'Закрыть меню':'Открыть меню'} onClick={()=>setNav(v=>!v)}>{nav?<X size={18}/>:<Menu size={18}/>}</button>
          <span className="breadcrumb-root">Рабочее пространство</span><ChevronRight size={13}/><strong>{route?.[1]??'Настройки'}</strong></div>
          <div><span className={'connection '+(online?'online':'')}><i/>{online?(data?.paused?'Симуляция на паузе':'Симуляция активна'):'Подключение'}</span>
          <Link className="icon-btn help" aria-label="О математической модели" title="О математической модели" to="/model"><CircleHelp size={18}/></Link></div>
        </header>
        <div className="content">
          {error&&<div className="form-error toast" role="alert">{error}<button className="icon-btn" aria-label="Закрыть сообщение" onClick={()=>setError('')}><X size={16}/></button></div>}
          <Routes>
            <Route path="/" element={<FactoryPage/>}/><Route path="/factory" element={<FactoryPage mode="factory"/>}/><Route path="/demo" element={<FactoryPage mode="demo"/>}/>
            <Route path="/equipment" element={<EquipmentPage/>}/><Route path="/equipment/:id" element={<EquipmentPage/>}/><Route path="/monitoring" element={<EquipmentPage monitoring/>}/>
            <Route path="/maintenance" element={<MaintenancePage/>}/><Route path="/network" element={<NetworkPage/>}/><Route path="/simulator" element={<FaultPage/>}/>
            <Route path="/comparison" element={<ComparisonPage/>}/><Route path="/experiments" element={<ExperimentsPage/>}/><Route path="/business" element={<BusinessPage/>}/>
            <Route path="/model" element={<MathPage/>}/><Route path="/settings" element={<SettingsPage/>}/>
            <Route path="*" element={<><Empty>Страница не найдена</Empty><LinkButton to="/">К обзору</LinkButton></>}/>
          </Routes>
          <footer className="app-footer"><span>SAFIA SENTINEL</span><span>Синтетический симулятор · SANN 1.0.0</span></footer>
        </div>
      </main>
    </div>
  </MotionConfig>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><App/></BrowserRouter>)

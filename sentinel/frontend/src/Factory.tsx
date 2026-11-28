import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, RoundedBox } from '@react-three/drei'
import { ACESFilmicToneMapping, CanvasTexture, Color, Group, PCFShadowMap, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import { Box as BoxIcon, Camera, Compass, Expand, LocateFixed, ScanLine } from 'lucide-react'
import { colors, type MachineStatus, type Profile, type State } from './store'

const STEEL = '#bcc5c5'
const DARK = '#3b484a'
const BRASS = '#b88c56'
const WHITE = '#ede8db'
const GREEN = '#748775'
let occlusionTexture: CanvasTexture | undefined
function softOcclusion() {
  if (occlusionTexture) return occlusionTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')!
  const falloff = context.createRadialGradient(32,32,2,32,32,31)
  falloff.addColorStop(0,'rgba(62,45,31,.35)')
  falloff.addColorStop(.35,'rgba(62,45,31,.24)')
  falloff.addColorStop(1,'rgba(62,45,31,0)')
  context.fillStyle=falloff
  context.fillRect(0,0,64,64)
  occlusionTexture=new CanvasTexture(canvas)
  occlusionTexture.colorSpace=SRGBColorSpace
  return occlusionTexture
}
type Point = [number, number, number]
type View = 'iso' | 'top' | 'focus' | 'tour'

function Block({at, size, color = STEEL, metal = .16, round = false}: {at: Point; size: Point; color?: string; metal?: number; round?: boolean}) {
  const material = <meshStandardMaterial color={color} metalness={metal} roughness={.4}/>
  return round
    ? <RoundedBox args={size} position={at} radius={.055} smoothness={2} castShadow receiveShadow>{material}</RoundedBox>
    : <mesh position={at} castShadow receiveShadow><boxGeometry args={size}/>{material}</mesh>
}
function Cylinder({at, radius, length, lower = radius, color = STEEL, rotation = [0, 0, 0], metal = .55}: {
  at: Point; radius: number; length: number; lower?: number; color?: string; rotation?: Point; metal?: number
}) {
  return <mesh position={at} rotation={rotation} castShadow receiveShadow>
    <cylinderGeometry args={[radius, lower, length, 24]}/><meshStandardMaterial color={color} metalness={metal} roughness={.32}/>
  </mesh>
}
function Table({width = 3.25}: {width?: number}) {
  return <group>
    <Block at={[0, .91, 0]} size={[width, .12, 1.55]} round/>
    <Block at={[0, .27, 0]} size={[width - .3, .08, 1.25]}/>
    {[-1,1].flatMap(x => [-.63,.63].map(z => <Block key={x+':'+z} at={[x*(width/2-.18),.47,z]} size={[.11,.95,.11]} color={DARK}/>))}
  </group>
}
function Rotor({at, rpm, axis = 'z', children}: {at: Point; rpm: number; axis?: 'x'|'y'|'z'; children: ReactNode}) {
  const ref = useRef<Group>(null)
  useFrame((_, dt) => {if (ref.current) ref.current.rotation[axis] += Math.min(dt, .05) * rpm * .0034})
  return <group ref={ref} position={at}>{children}</group>
}
function Press({at, rpm}: {at:Point;rpm:number}) {
  const ref=useRef<Group>(null)
  const phase=useRef(0)
  useFrame((_,dt)=>{
    phase.current+=Math.min(dt,.05)*rpm*.002
    if(ref.current) ref.current.position.y=at[1]-.19*(1-Math.cos(phase.current))
  })
  return <group ref={ref} position={at}>
    <Block at={[0,0,0]} size={[.52,.09,.67]} color={BRASS} round/>
    <Cylinder at={[0,.19,0]} radius={.075} length={.36} color={DARK}/>
  </group>
}
function Fan({at, rpm, radius = .58}: {at:Point; rpm:number; radius?:number}) {
  return <group position={at}>
    <Cylinder at={[0,0,0]} radius={radius} length={.12} rotation={[Math.PI/2,0,0]} color={DARK}/>
    <Rotor at={[0,0,.09]} rpm={rpm}>
      {[0,1,2,3,4].map(i => <group key={i} rotation={[0,0,i*Math.PI*2/5]}><Block at={[0,radius*.54,0]} size={[radius*.38,radius*.67,.04]} color={STEEL} round/></group>)}
      <Cylinder at={[0,0,.025]} radius={radius*.23} length={.10} rotation={[Math.PI/2,0,0]} color={BRASS}/>
    </Rotor>
    <mesh position={[0,0,.16]}><torusGeometry args={[radius,.033,8,32]}/><meshStandardMaterial color={STEEL}/></mesh>
  </group>
}
function Batches({rpm, flow, queue, length = 3.5, parcel = false}: {rpm:number; flow?:number; queue?:number|null; length?:number; parcel?:boolean}) {
  const refs = useRef<(Group | null)[]>([])
  const travel = useRef(0)
  const ratio = Math.min(1.2, (flow??.42) / .42)
  const count = Math.min(4, Math.ceil(queue == null ? ratio * 3 : queue * 2.4))
  useFrame((_,dt) => {
    travel.current = (travel.current + Math.min(dt,.05) * rpm * .0007 * ratio) % length
    refs.current.forEach((ref,i) => {if (ref) ref.position.x = (travel.current + i * length/4) % length - length/2})
  })
  return <>{[0,1,2,3].map(i => <group key={i} visible={i<count} ref={ref => {refs.current[i] = ref}} position={[i*length/4 - length/2,.91,0]}>
    <Block at={[0,0,0]} size={[.53,.055,.67]} color={STEEL}/>
    {parcel ? <Block at={[0,.12,0]} size={[.44,.23,.48]} color="#c29a6c" round/> :
      [-.14,.14].flatMap(x => [-.18,.18].map(z => <Cylinder key={x+':'+z} at={[x,.085,z]} radius={.105} length={.11} lower={.125} color="#b88754" metal={0}/>))}
  </group>)}</>
}
function Belt({rpm, flow, queue, parcel = false}: {rpm:number; flow?:number; queue?:number|null; parcel?:boolean}) {
  return <>
    <Block at={[0,.72,0]} size={[3.85,.2,1.15]} color={DARK} round/>
    {[-.59,.59].map(z => <Block key={z} at={[0,.88,z]} size={[4,.17,.11]} round/>)}
    {[-1.58,1.58].flatMap(x => [-.43,.43].map(z => <Block key={x+':'+z} at={[x,.35,z]} size={[.12,.7,.12]}/>))}
    {Array.from({length:13},(_,i) => <Block key={i} at={[-1.79+i*.3,.826,0]} size={[.022,.024,1.06]} color="#697573"/>)}
    <Batches rpm={rpm} parcel={parcel} flow={flow} queue={queue}/>
  </>
}
function Panel({at}: {at:Point}) {
  return <group position={at}>
    <Block at={[0,0,0]} size={[.47,.42,.18]} color={DARK} round/>
    <Block at={[0,.06,.105]} size={[.29,.13,.023]} color="#80a7a0"/>
    {[-.12,0,.12].map((x,i) => <Cylinder key={x} at={[x,-.09,.11]} radius={.032} length={.025} rotation={[Math.PI/2,0,0]} color={['#c8aa67','#8d9b72','#9e6253'][i]}/>)}
  </group>
}
function Equipment({shape, rpm, flow, queue}: {shape:string; rpm:number; flow?:number; queue?:number|null}) {
  switch (shape) {
    case 'mixer':
      return <>
        <Block at={[0,.18,0]} size={[2.77,.32,2.02]} color={DARK} round/>
        <Block at={[-.91,1.13,-.37]} size={[.7,1.91,.89]} color={WHITE} round/>
        <Block at={[-.23,2.14,-.26]} size={[2.32,.36,.99]} color={WHITE} round/>
        <Cylinder at={[.53,.65,.14]} radius={.85} lower={.67} length={.68}/>
        <Cylinder at={[.53,1.01,.14]} radius={.88} length={.09} color="#d8dedd"/>
        <Cylinder at={[.53,1.066,.14]} radius={.72} length={.027} color="#d9b484" metal={0}/>
        <Cylinder at={[.53,1.61,.14]} radius={.12} length={.7} color={DARK}/>
        <Rotor at={[.53,1.24,.14]} rpm={rpm} axis="y"><Block at={[0,0,0]} size={[1.23,.11,.11]} round/><Cylinder at={[.48,-.082,0]} radius={.09} length={.2}/></Rotor>
        <Panel at={[-.78,1.76,.39]}/>
      </>
    case 'oven':
      return <>
        <Block at={[0,1.32,0]} size={[3.68,2.64,2.03]} round/>
        <Block at={[0,.33,1.04]} size={[3.47,.54,.12]} color={DARK}/>
        {[-1.04,.38].map(x => <group key={x} position={[x,1.43,1.025]}>
          <Block at={[0,0,0]} size={[1.35,1.43,.11]} color={DARK} round/>
          <Block at={[0,.07,.079]} size={[1.09,1,.038]} color="#a37147" metal={.25} round/>
          {[-.19,.05,.29].map(y => <Block key={y} at={[0,y,.117]} size={[.91,.042,.025]} color="#dec292"/>)}
          <Block at={[0,.61,.17]} size={[.85,.06,.11]} color={WHITE} round/>
        </group>)}
        <Panel at={[1.39,1.89,1.053]}/>
        <Block at={[0,2.69,0]} size={[3.87,.12,2.19]} color={WHITE}/>
        <Cylinder at={[.83,2.93,-.48]} radius={.22} length={.48}/>
        <Cylinder at={[.83,3.16,-.48]} radius={.31} length={.1}/>
      </>
    case 'cooler':
      return <>
        <Block at={[0,1.17,0]} size={[3.8,2.34,1.95]} color={GREEN} round/>
        <Block at={[0,.24,.99]} size={[3.58,.24,.12]} color={DARK}/>
        <Fan at={[-.91,1.42,1.03]} rpm={rpm}/><Fan at={[.69,1.42,1.03]} rpm={rpm}/>
        <Panel at={[1.58,1.99,1.03]}/>
        {[-1.18,0,1.18].map(x => <Block key={x} at={[x,2.40,0]} size={[.8,.10,1.43]}/>)}
      </>
    case 'silo':
      return <>
        {[-1.03,.99].map(x => <group position={[x,0,0]} key={x}>
          <Cylinder at={[0,1.82,0]} radius={.7} length={1.49} color={WHITE}/>
          <Cylinder at={[0,.84,0]} radius={.7} lower={.18} length={.54}/>
          <Cylinder at={[0,2.62,0]} radius={.62} length={.14}/>
          <Cylinder at={[0,2.81,0]} radius={.15} length={.27} color={BRASS}/>
          {[-.44,.44].flatMap(a => [-.42,.42].map(z => <Block key={a+':'+z} at={[a,.55,z]} size={[.1,1.11,.1]} color={DARK}/>))}
          <Panel at={[.15,1.38,.73]}/>
        </group>)}
        <Block at={[0,2.91,0]} size={[2.13,.09,.13]} color={BRASS}/>
      </>
    case 'packer':
      return <>
        <Belt rpm={rpm} flow={flow} queue={queue} parcel/>
        <Block at={[.56,1.12,-.68]} size={[1.8,2.22,.33]} color={GREEN} round/>
        <Block at={[.55,2.08,.04]} size={[2.19,.42,1.71]} color={GREEN} round/>
        <Press at={[.47,1.7,.43]} rpm={rpm}/>
        <Panel at={[1.24,1.95,.94]}/>
      </>
    case 'belt': case 'shipping':
      return <>
        <Belt rpm={rpm} flow={flow} queue={queue} parcel={shape === 'shipping'}/>
        <Cylinder at={[-1.66,.72,.69]} radius={.22} length={.32} rotation={[Math.PI/2,0,0]} color={GREEN}/>
        {shape==='belt' ? <><Block at={[.65,1.55,-.64]} size={[.87,1.53,.2]} color={WHITE}/>
          <Block at={[.65,1.8,0]} size={[1.19,.28,1.59]} color={WHITE} round/><Panel at={[.65,1.71,.82]}/></> :
          <Block at={[1.5,.25,1.17]} size={[1.21,.49,.91]} color="#c09d77" round/>}
      </>
    case 'pump':
      return <>
        <Table/><Cylinder at={[-.82,1.51,-.16]} radius={.57} length={1.02}/>
        <Cylinder at={[.65,1.31,.19]} radius={.36} length={.88} rotation={[0,0,Math.PI/2]} color={GREEN}/>
        <Fan at={[.65,1.34,.57]} radius={.27} rpm={rpm}/>
        <Cylinder at={[-.82,2.05,-.15]} radius={.105} length={.68} color={BRASS}/>
        <Cylinder at={[-.25,2.37,-.15]} radius={.105} length={1.12} color={BRASS} rotation={[0,0,Math.PI/2]}/>
        <Panel at={[-.82,1.49,.46]}/>
      </>
    case 'compressor': case 'motor':
      return <>
        <Block at={[0,.17,0]} size={[2.8,.28,1.54]} color={DARK} round/>
        {shape==='compressor' && <Cylinder at={[0,.63,0]} radius={.42} length={2.46} rotation={[0,0,Math.PI/2]} color={GREEN}/>}
        <Cylinder at={[0,shape==='motor'?.86:1.3,0]} radius={.49} length={1.7} rotation={[0,0,Math.PI/2]} color={GREEN}/>
        {Array.from({length:8},(_,i) => <Cylinder key={i} at={[-.7+i*.2,shape==='motor'?.86:1.3,0]} radius={.53} length={.055} rotation={[0,0,Math.PI/2]} color={DARK}/>)}
        <group position={[.89,shape==='motor'?.86:1.3,0]} rotation={[0,Math.PI/2,0]}><Fan at={[0,0,0]} radius={.43} rpm={rpm}/></group>
        <Panel at={[-.44,1.38,.42]}/>
      </>
    case 'fan':
      return <>
        <Block at={[0,.19,0]} size={[2.25,.32,1.6]} color={DARK} round/>
        <Block at={[0,1.05,-.28]} size={[1.8,1.73,1.1]} color={STEEL} round/>
        <Fan at={[0,1.16,.31]} radius={.73} rpm={rpm}/>
        <Cylinder at={[0,2.02,-.29]} radius={.44} length={.31}/>
      </>
    default:
      return <><Table/>
        <Block at={[-.58,1.31,-.45]} size={[2.04,.67,.42]} color={WHITE}/>
        <Rotor at={[.51,1.06,.3]} rpm={rpm} axis="y"><Cylinder at={[0,0,0]} radius={.48} length={.085}/><Block at={[0,.09,0]} size={[.49,.12,.49]} color="#d2a675" round/></Rotor>
        {[0,1,2].map(i => <Cylinder key={i} at={[-1.19+i*.31,1.05,.25]} radius={.12} length={.18} color={['#af8766','#e3cbae','#bcb76d'][i]} metal={0}/>)}
        <Panel at={[-.93,1.39,-.19]}/>
      </>
  }
}

function Floor() {
  const tile = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle='#ddd5c6'; ctx.fillRect(0,0,128,128)
    ctx.fillStyle='#eee9db'; ctx.fillRect(1,1,126,126)
    for(let i=0;i<600;i++) {
      ctx.fillStyle = i%2 ? '#f3eddf' : '#e6dfd0'
      ctx.fillRect((i*47.19)%128,(i*73.91)%128,1.4,.9)
    }
    const texture = new CanvasTexture(canvas)
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.set(26,19); texture.anisotropy = 4; texture.colorSpace = SRGBColorSpace
    return texture
  },[])
  useEffect(() => () => tile.dispose(), [tile])
  return <>
    <Block at={[0,-.5,0]} size={[26,.74,18.8]} color="#b8a58d" round/>
    <Block at={[0,-.81,0]} size={[26.18,.18,18.98]} color="#805d3e" round/>
    <mesh rotation={[-Math.PI/2,0,0]} receiveShadow><planeGeometry args={[25.9,18.7]}/><meshStandardMaterial map={tile} roughness={.78}/></mesh>
    <Block at={[0,1.49,-9.15]} size={[25.7,2.98,.32]} color="#e7d7bc"/>
    <Block at={[0,3.04,-9.15]} size={[25.85,.15,.45]} color="#fff2da"/>
    <Block at={[-12.65,1.48,-.7]} size={[.31,2.96,16.66]} color="#eadcc4"/>
    <Block at={[-12.65,3.02,-.7]} size={[.44,.14,16.8]} color="#fff2da"/>
    <Block at={[0,.32,-8.95]} size={[25.5,.57,.1]} color="#778277"/>
    <Block at={[-12.44,.32,-.7]} size={[.1,.57,16.6]} color="#778277"/>
    {[-10,-6,-2,2,6,10].map(x => <group key={x}>
      <Block at={[x,1.93,-8.944]} size={[2.71,1.43,.13]} color="#9e9587"/>
      <Block at={[x,1.93,-8.86]} size={[2.56,1.29,.045]} color="#bacccc" metal={.38}/>
      <Block at={[x,1.93,-8.82]} size={[.055,1.29,.036]} color={WHITE}/>
      <Block at={[x,1.93,-8.81]} size={[2.56,.052,.034]} color={WHITE}/>
      <Block at={[x,1.2,-8.82]} size={[2.83,.08,.2]} color={WHITE}/>
    </group>)}
    {[-6.5,-2.3,1.9,6.1].map(z => <group key={z}>
      <Block at={[-12.43,1.9,z]} size={[.07,1.36,2.58]} color="#aabdbd" metal={.32}/>
      <Block at={[-12.37,1.9,z]} size={[.038,1.36,.055]} color={WHITE}/>
      <Block at={[-12.36,1.9,z]} size={[.038,.053,2.58]} color={WHITE}/>
    </group>)}
    {[-3.2,2.9].map(z => <group key={z}>
      <Block at={[0,.015,z]} size={[24.3,.025,.055]} color="#bda174"/>
      {Array.from({length:21},(_,i) => <Block key={i} at={[-11.4+i*1.14,.017,z+.26]} size={[.42,.025,.033]} color="#cdba96"/>)}
    </group>)}
    {[-6,0,6].flatMap(x=>[-6,0,5.6].map(z=><Block key={x+':'+z} at={[x,.012,z]} size={[.036,.019,4.2]} color="#bbac94"/>))}
    {[-10.9,-10.1].map(x => <group key={x}>
      {[0,1,2].map(i => <Block key={i} at={[x,.16+i*.31,6.7]} size={[.67,.3,.75]} color={i%2?'#b88b61':'#c4a17b'} round/>)}
    </group>)}
    <group position={[-11.26,0,5.7]}><Table width={1.2}/><Block at={[0,1.2,0]} size={[.63,.5,.53]} color="#b58c68" round/></group>
    {[-10.9,-4.7,2.05,8.2].map(x=><Cylinder key={x} at={[x,.29,8.87]} radius={.08} length={.54} color={BRASS}/>)}
  </>
}

function Device({profile, state, rpm, flow, queue, selected, labels, interactive, onSelect}: {
  profile:Profile; state:State; rpm:number; flow?:number; queue?:number|null; selected:boolean; labels:boolean; interactive:boolean; onSelect:()=>void
}) {
  const signal = colors[state]
  return <group position={[profile.x,0,profile.z]} onClick={interactive ? e => {e.stopPropagation(); onSelect()} : undefined}>
    <mesh position={[0,.021,0]} rotation={[-Math.PI/2,0,0]}>
      <planeGeometry args={[4.8,3.35]}/><meshBasicMaterial map={softOcclusion()} transparent depthWrite={false}/>
    </mesh>
    <mesh position={[0,.024,0]} rotation={[-Math.PI/2,0,0]}>
      <planeGeometry args={[4.27,3.32]}/><meshBasicMaterial color={selected?'#d6bb86':signal} transparent opacity={selected?.34:state==='healthy'?.042:.22} depthWrite={false}/>
    </mesh>
    {selected && <group>
      {[-1.6,1.6].map(z => <Block key={z} at={[0,.034,z]} size={[4.24,.022,.042]} color={BRASS}/>)}
      {[-2.12,2.12].map(x => <Block key={x} at={[x,.034,0]} size={[.042,.022,3.25]} color={BRASS}/>)}
    </group>}
    <Equipment shape={profile.geometry} rpm={rpm} flow={flow} queue={queue}/>
    <Cylinder at={[1.71,.36,1.14]} radius={.044} length={.7} color={DARK}/>
    <mesh position={[1.71,.75,1.14]}><cylinderGeometry args={[.092,.092,.13,12]}/>
      <meshStandardMaterial emissive={signal} emissiveIntensity={1.15} color={signal}/>
    </mesh>
    {labels && <Html position={[.05, profile.geometry === 'oven' || profile.geometry === 'silo' ? 3.12 : 2.45, .87]} center zIndexRange={[8,1]}>
      <button disabled={!interactive} type="button" className={'device-tag '+(selected?'tag-selected':'')} onClick={onSelect} title={profile.name}>
        <i style={{background:signal}}/>{profile.id}
      </button>
    </Html>}
  </group>
}

function CameraRig({view, target, reduced, serial}: {view: View; target?: Profile; reduced:boolean; serial:number}) {
  const {camera,invalidate} = useThree()
  const orbit = useRef<Controls>(null)
  const move = useRef(true)
  const phase = useRef(0)
  const currentGoal = useMemo(() => new Vector3(), [])
  const focus = useMemo(() => new Vector3(), [])
  useEffect(() => {move.current = true; phase.current = 0; invalidate()},[view,target,serial,invalidate])
  useFrame((_,dt) => {
    if (!move.current || !orbit.current) return
    const top = view === 'top'
    if (view==='focus' && target) {
      focus.set(target.x, 1.1, target.z); currentGoal.set(target.x+7, 6.8,target.z+8)
    } else if (view==='tour' && !reduced) {
      phase.current += Math.min(dt,.05)*.105
      focus.set(0,.22,0); const angle=.64+.36*Math.sin(phase.current)
      currentGoal.set(33*Math.sin(angle),22,33*Math.cos(angle))
    } else {
      focus.set(0,.35,0); currentGoal.set(top?0:20, top?37:22, top?.01:27)
    }
    const targetZoom = view==='focus'?2.35:top?.96:1
    if ('zoom' in camera) {
      camera.zoom += (targetZoom-camera.zoom) * (reduced ? 1 : Math.min(dt*4,1))
      camera.updateProjectionMatrix()
    }
    const factor = reduced?1:1-Math.exp(-dt*4.5)
    camera.position.lerp(currentGoal,factor)
    orbit.current.target.lerp(focus,factor)
    orbit.current.update()
    if (view!=='tour' && camera.position.distanceTo(currentGoal)<.025 && Math.abs(camera.zoom-targetZoom)<.02) move.current=false
  })
  return <OrbitControls ref={orbit} makeDefault enableDamping={!reduced} minZoom={.55} maxZoom={4.2} maxPolarAngle={Math.PI/2.09} minPolarAngle={.001}
    onStart={() => {move.current = false}}/>
}

class SceneBoundary extends Component<{children:ReactNode}, {error:boolean}> {
  state = {error:false}
  static getDerivedStateFromError() {return {error:true}}
  render() {
    return this.state.error ? <div className="scene-fallback scene-preview">
      <img src="/factory-preview.webp" alt="Снимок модели фабрики"/>
      <p>WebGL недоступен. Телеметрия и выбор доступны в реестре оборудования.</p>
    </div> : this.props.children
  }
}

export function Factory({profiles, statuses, selected, onSelect, reduced, compact=false, tour=false}: {
  profiles:Profile[]; statuses:Record<string,MachineStatus>; selected?: string; onSelect?:(id:string)=>void; reduced:boolean; compact?:boolean; tour?:boolean
}) {
  const [view,setView] = useState<View>(tour?'tour':'iso')
  const [serial,setSerial] = useState(0)
  const [labels,setLabels] = useState(!compact)
  const root = useRef<HTMLDivElement>(null)
  const target = profiles.find(profile=>profile.id===selected)
  const animated = !reduced && (view === 'tour' || !compact || Object.values(statuses).some(status => status.rpm > 0))
  function change(next:View) {setView(next);setSerial(i=>i+1)}
  function select(id:string) {onSelect?.(id);change('focus')}
  return <div className={'scene '+(compact?'scene-compact':'')} ref={root}>
    <SceneBoundary>
      <Canvas orthographic frameloop="demand" shadows={compact ? false : {type:PCFShadowMap}} dpr={[1,compact ? 1 : 1.25]}
        camera={{position:[20,22,27],zoom:1,near:.1,far:150}}
        gl={{antialias:true,toneMapping:ACESFilmicToneMapping}} onCreated={({gl})=>{gl.setClearColor(new Color('#f0e8db')); gl.toneMappingExposure=1.02}}>
        <AdaptiveCamera compact={compact}/>
        <FrameCadence animated={animated}/>
        <hemisphereLight args={['#fff8e6','#8f8177',1.75]}/>
        <directionalLight position={[-8,19,11]} intensity={2.05} color="#fff0d8" castShadow={!compact}
          shadow-mapSize={[1024,1024]} shadow-camera-left={-19} shadow-camera-right={19}
          shadow-camera-top={17} shadow-camera-bottom={-17} shadow-bias={-.00014} shadow-normalBias={.055}/>
        <directionalLight position={[13,8,-8]} intensity={.9} color="#e1edf0"/>
        <Suspense fallback={null}>
          {!compact && <Environment frames={1} resolution={96}>
            <Lightformer intensity={2.2} position={[1,8,0]} rotation={[Math.PI/2,0,0]} scale={[16,8,1]} color="#fff2dc"/>
            <Lightformer intensity={1.4} position={[5,2,-6]} scale={[8,4,1]} color="#dcebf4"/>
          </Environment>}
          {!compact && <ContactShadows position={[0,-.906,0]} scale={37} opacity={.26} blur={2.2} far={5} resolution={256} frames={1}/>}
          <Floor/>
          {profiles.map(profile=><Device key={profile.id} profile={profile} selected={selected===profile.id} labels={labels}
            interactive={Boolean(onSelect)} onSelect={()=>select(profile.id)}
            state={statuses[profile.id]?.state ?? 'healthy'} flow={statuses[profile.id]?.flow} queue={statuses[profile.id]?.queue} rpm={reduced?0:statuses[profile.id]?.rpm??0}/>)}
        </Suspense>
        <CameraRig view={view} target={target} reduced={reduced} serial={serial}/>
      </Canvas>
    </SceneBoundary>
    {!compact && <>
      <div className="scene-controls">
        <button aria-label="Изометрия" title="Изометрия" className={view==='iso'?'active':''} onClick={()=>change('iso')}><BoxIcon size={17}/></button>
        <button aria-label="Вид сверху" title="Вид сверху" className={view==='top'?'active':''} onClick={()=>change('top')}><ScanLine size={17}/></button>
        <button aria-label="Крупный план" title="Крупный план" className={view==='focus'?'active':''} onClick={()=>change('focus')}><LocateFixed size={17}/></button>
        <button aria-label="Автообзор" title="Автообзор" className={view==='tour'?'active':''} onClick={()=>change('tour')}><Compass size={17}/></button>
        <button aria-label="Подписи" title="Подписи" className={labels?'active':''} onClick={()=>setLabels(v=>!v)}><Camera size={17}/></button>
        <button aria-label="На весь экран" title="На весь экран" onClick={()=>{void (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen())}}><Expand size={17}/></button>
      </div>
      <span className="scene-hint">Перетащите для поворота · колесо для масштаба</span>
    </>}
  </div>
}

function FrameCadence({animated}:{animated:boolean}) {
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    invalidate()
    if (!animated) return
    const timer = window.setInterval(() => {if (!document.hidden) invalidate()}, 33)
    return () => window.clearInterval(timer)
  }, [animated, invalidate])
  return null
}

function AdaptiveCamera({compact}:{compact:boolean}) {
  const {camera,size} = useThree()
  useEffect(()=>{
    if ('left' in camera && 'right' in camera && 'top' in camera && 'bottom' in camera) {
      const aspect = size.width / Math.max(size.height,1)
      const w = compact?35:37
      const h = Math.max(compact?25:23, w / aspect)
      camera.left = -h*aspect/2; camera.right = h*aspect/2
      camera.top = h/2; camera.bottom = -h/2
      camera.updateProjectionMatrix()
    }
  },[camera,size.width,size.height,compact])
  return null
}

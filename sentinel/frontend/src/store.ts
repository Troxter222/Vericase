import { create } from 'zustand'

export interface Profile {
  id: string; name: string; zone: string; geometry: string; x: number; z: number;
  rpm: number; watts: number; capacitance: number; cooling: number; limit: number; nominal_load: number
  operating_range?: Record<string, [number, number]>; characteristic_orders?: number[]; supported_scenarios?: string[]
}
export interface Analysis {
  risk: number; health: number; z: number[]; directional_raw: number[]; directional: number[];
  signatures_raw: number[]; signatures: number[]; aggregate: number
}
export type State = 'healthy' | 'observation' | 'warning' | 'critical' | 'failed' | 'maintenance'
export interface Sensor {
  temperature: number; vibration: number | null; peak: number | null; current: number;
  rpm: number; load: number; airflow: number; running: boolean; spectrum: [number, number][]
}
export interface MachineStatus {state: State; rpm: number; flow?: number; queue?: number|null}
export interface Unit {
  id: string; state: State; telemetry: Sensor; analysis: Analysis | null; alert_time: number | null;
  features: {value: number | null; expected: number; tolerance: number}[]; deviations: string[];
  diagnosis: {key: string; name: string; action: string; recommendation: string} | null
}
export interface Event {time: number; id: string; state: State; risk: number | null; action?: string | null; diagnosis: Unit['diagnosis']; deviations: string[]}
export interface Snapshot {time: number; units: Unit[]; events: Event[]; output: number; paused: boolean; speed: number; run: string; failures: number; queues: Record<string, number>; flows: Record<string, number>}
export interface Layer {weights: number[][]; bias: number[]; labels: string[]; activation: string}
export interface Config {
  profiles: Profile[]; scenarios: Record<string, string>; actions: Record<string, [string, number, number]>;
  network: {version: string; features: [string, string, string][]; layers: Record<string, Layer>}
}
export interface Sample {time: number; temperature: number; vibration: number | null; current: number; rpm: number; load: number; risk: number | null; health: number | null}
export const states: Record<State, string> = {
  healthy: 'В норме', observation: 'Наблюдение', warning: 'Предупреждение', critical: 'Критично',
  failed: 'Остановлено', maintenance: 'Обслуживание',
}
export const colors: Record<State, string> = {
  healthy: '#6c8763', observation: '#a88a4c', warning: '#bd792f', critical: '#b8544f', failed: '#a0443c', maintenance: '#637f94',
}
export const fmt = (value: number | null | undefined, places = 0) => value == null ? '—' : new Intl.NumberFormat('ru', {maximumFractionDigits: places}).format(value)
export const money = (value: number) => fmt(value) + ' сум'

const motionSetting = localStorage.getItem('sentinel-motion')
interface Store {
  config: Config | null; data: Snapshot | null; selected: string; online: boolean; error: string; reduced: boolean; avoidedLoss: number | null;
  select: (id: string) => void; setError: (error: string) => void; setReduced: (reduced: boolean) => void
}
export const usePlant = create<Store>((set) => ({
  config: null, data: null, selected: 'MX-02', online: false, error: '', avoidedLoss: null,
  reduced: motionSetting === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : motionSetting === 'true',
  select: selected => set({selected}), setError: error => set({error}),
  setReduced: reduced => {localStorage.setItem('sentinel-motion', String(reduced)); set({reduced})},
}))

export async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? undefined : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(typeof result.detail === 'string' ? result.detail : 'Ошибка API ' + response.status)
  }
  return response.json()
}
export async function command(path: string, body: object) {
  try {
    usePlant.getState().setError('')
    return await api(path, body)
  } catch (error) {
    usePlant.getState().setError((error as Error).message)
    return null
  }
}

export function connect() {
  let socket: WebSocket | undefined
  let retry: number | undefined
  let disposed = false
  async function open() {
    try {
      if (!usePlant.getState().config) {
        const config = await api<Config>('/config')
        if (disposed) return
        usePlant.setState({config})
      }
      socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws')
      socket.onopen = () => usePlant.setState({online: true})
      socket.onmessage = event => usePlant.setState({data: JSON.parse(event.data)})
      socket.onerror = () => socket?.close()
      socket.onclose = () => {
        if (disposed) return
        usePlant.setState({online: false})
        retry = window.setTimeout(open, 1500)
      }
    } catch {
      if (!disposed) retry = window.setTimeout(open, 1500)
    }
  }
  open()
  return () => {disposed = true; window.clearTimeout(retry); socket?.close()}
}

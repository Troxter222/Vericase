import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { LineChart, BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, DataZoomComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import { colors, states, type Event, type Sample, usePlant } from './store'

echarts.use([LineChart,BarChart,GridComponent,TooltipComponent,LegendComponent,MarkLineComponent,DataZoomComponent,CanvasRenderer])
export function Chart({option,label,height=285}: {option:EChartsCoreOption;label:string;height?:number}) {
  const div=useRef<HTMLDivElement>(null)
  const reduced=usePlant(state=>state.reduced)
  const chart=useRef<echarts.EChartsType>(null)
  useEffect(()=>{
    if (!div.current) return
    const item=echarts.init(div.current,undefined,{devicePixelRatio:Math.min(devicePixelRatio,2)})
    chart.current=item
    const observer=new ResizeObserver(()=>item.resize())
    observer.observe(div.current)
    return ()=>{observer.disconnect();item.dispose();chart.current=null}
  },[])
  useEffect(()=>{chart.current?.setOption(reduced?{...option,animation:false}:option,{notMerge:true})},[option,reduced])
  return <div className="chart" role="img" aria-label={label} ref={div} style={{height}}/>
}
export const metrics = [
  ['temperature','Температура','°C','#b87352'],['vibration','Вибрация RMS','мм/с','#907445'],
  ['current','Потребляемый ток','А','#637e83'],['rpm','Частота вращения','об/мин','#627e67'],
  ['load','Нагрузка','%','#927a99'],['risk','Индекс риска','/ 100','#af634e'],['health','Health Score','/ 100','#6b8765'],
] as const

export function TelemetryChart({samples,events,metric,reduced}:{samples:Sample[];events:Event[];metric:typeof metrics[number];reduced:boolean}) {
  const [key,label,unit,color]=metric
  const mark=events.filter(e=>e.state!=='healthy' && e.time >= (samples[0]?.time??0) && e.time <= (samples.at(-1)?.time??0))
    .map(e=>({xAxis:e.time,label:{formatter:states[e.state],fontSize:10,rotate:90,color:colors[e.state]},lineStyle:{color:colors[e.state],type:'dashed'}}))
  const option={
    animation:!reduced,animationDuration:200,animationDurationUpdate:150,
    grid:{left:54,right:30,top:25,bottom:65},
    textStyle:{fontFamily:'Manrope, sans-serif'},
    tooltip:{trigger:'axis',valueFormatter:(value:number)=>Number(value).toLocaleString('ru',{maximumFractionDigits:2})+' '+unit},
    xAxis:{type:'value',name:'с',nameGap:9,min:(range:{min:number})=>Math.max(0,range.min),axisLabel:{color:'#80746a'},splitLine:{show:false}},
    yAxis:{type:'value',scale:true,axisLabel:{color:'#80746a'},splitLine:{lineStyle:{color:'#eae3d8'}}},
    dataZoom:[{type:'inside'},{type:'slider',height:18,bottom:10,borderColor:'#e4d9ca',fillerColor:'#dfceb04a',textStyle:{color:'#6f6153'}}],
    series:[{type:'line',name:label,data:samples.map(s=>[s.time,s[key]===null?null:key==='load'?Number(s[key])*100:s[key]]),symbol:'none',
      lineStyle:{color,width:2.5},itemStyle:{color},areaStyle:{color:color+'19'},
      markLine:{symbol:'none',data:mark}}],
  }
  return <Chart option={option} label={label+' во времени'} />
}

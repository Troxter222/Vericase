import { useEffect, useRef } from 'react';
import { init, use, type EChartsCoreOption, type EChartsType } from 'echarts/core';
import { BarChart, BoxplotChart, HeatmapChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { color } from '../brand/theme';

use([BarChart, BoxplotChart, HeatmapChart, LineChart, ScatterChart, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

export function Chart({ option, name }: { option: EChartsCoreOption; name: string }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType>(null);
  const latest = useRef(option);
  latest.current = option;

  const update = () => {
    const muted = color('text-secondary');
    const axis = { axisLabel: { color: muted }, nameTextStyle: { color: muted }, splitLine: { lineStyle: { color: color('border') } } };
    const withAxis = (value: unknown) => Array.isArray(value)
      ? value.map(item => ({ ...axis, ...item }))
      : { ...axis, ...(value && typeof value === "object" ? value : {}) };
    const config = latest.current;
    chart.current?.setOption({
      ...config,
      animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      animationDurationUpdate: 360,
      textStyle: { color: muted, fontFamily: 'Inter' },
      color: [color('chart-baseline'), color('chart-phoenix'), color('chart-alternate'), color('chart-secondary')],
      legend: config.legend && { textStyle: { color: muted }, ...config.legend },
      xAxis: withAxis(config.xAxis),
      yAxis: withAxis(config.yAxis),
    }, { replaceMerge: ['series'] });
  };

  useEffect(() => {
    if (!host.current) return;
    const instance = init(host.current);
    chart.current = instance;
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(host.current);
    const theme = new MutationObserver(update);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      resize.disconnect();
      theme.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(update, [option]);
  return <div className="chart" role="img" aria-label={name} ref={host} />;
}

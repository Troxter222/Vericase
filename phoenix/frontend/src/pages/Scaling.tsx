import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { request } from '../api/client';
import { DeferredChart as Chart } from '../charts/DeferredChart';
import { ErrorBox, num, Panel, percent, Status } from '../components/ui';

interface ScalingRow {
  algorithm: string; variant: string; scenario_size: number; status: string; model_build_ms: number | null;
  solver_ms: number | null; validation_ms: number | null; request_ms: number | null; peak_process_rss_mib: number | null;
  variables: number | null; constraints: number | null; gap: number | null; plan_rate: number | null;
}
const metrics = { request_ms: 'Весь цикл, мс', solver_ms: 'Поиск, мс', model_build_ms: 'Построение, мс',
  validation_ms: 'Валидация, мс', peak_process_rss_mib: 'Пиковая память, МиБ', plan_rate: 'Доля выпуска' } as const;
const variants: Record<string, string> = { standard: 'Базовый', shorter_route: 'Четыре операции', denser_route: 'Больше зависимостей',
  fixed_machines: 'Без альтернатив', larger_crew: 'Дополнительный оператор', outages: 'События отказов' };

export function ScalingPanel() {
  const [variant, setVariant] = useState('standard');
  const [metric, setMetric] = useState<keyof typeof metrics>('request_ms');
  const results = useQuery({ queryKey: ['scientific-scaling'], queryFn: () => request<ScalingRow[]>('/research/scaling') });
  const rows = results.data?.filter(row => row.variant === variant || (variant === 'standard' && !row.variant)) ?? [];
  const algorithms = [...new Set(rows.map(row => row.algorithm))];
  return <Panel title="Масштабирование · прогоны V0.4" meta="Синтетические данные">
    <ErrorBox error={results.error} />
    {results.isPending && <p role="status">Читаем результаты измерений…</p>}
    <div className="toolbar">
      <label>Вариант<select value={variant} onChange={event => setVariant(event.target.value)}>{Object.entries(variants).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Показатель<select value={metric} onChange={event => setMetric(event.target.value as keyof typeof metrics)}>{Object.entries(metrics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    {!!rows.length && <><Chart name="Масштабирование вычислений" option={{
      tooltip: { trigger: 'axis' }, legend: {}, grid: { top: 55, left: 70 },
      xAxis: { type: 'value', name: 'партий' }, yAxis: { type: 'value', name: metrics[metric] },
      series: algorithms.map(name => ({ type: 'line', name, showSymbol: true, data: rows.filter(row => row.algorithm === name && row[metric] !== null)
        .map(row => [row.scenario_size, row[metric]]) })),
    }} />
    <div className="table-scroll"><table><thead><tr>{['Партий', 'Алгоритм', 'Статус', 'Модель, мс', 'Поиск, мс', 'Проверка, мс', 'Переменных',
      'Ограничений', 'Пик МиБ', 'Gap', 'Выполнение плана'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.algorithm + row.scenario_size + row.variant}>
        <td>{row.scenario_size}</td><td>{row.algorithm}</td><td><Status value={row.status} /></td><td>{num(row.model_build_ms, 1)}</td>
        <td>{num(row.solver_ms, 1)}</td><td>{num(row.validation_ms, 1)}</td><td>{num(row.variables)}</td><td>{num(row.constraints)}</td>
        <td>{num(row.peak_process_rss_mib, 1)}</td><td>{percent(row.gap)}</td><td>{percent(row.plan_rate)}</td>
      </tr>)}</tbody></table></div></>}
  </Panel>;
}

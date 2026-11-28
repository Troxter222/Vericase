import { Language, useUi } from '../i18n';
import { useContext, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Play, Table2 } from 'lucide-react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

import { download, request, url } from '../api/client';
import { DeferredChart as Chart } from '../charts/DeferredChart';
import { ScalingPanel } from './Scaling';
import { ComparisonTable } from './Live';
import { Gantt } from '../charts/Gantt';
import { Button, Empty, ErrorBox, money, num, Panel, percent, Status } from '../components/ui';
import { algorithms, objectives, type Algorithm, type Assumptions, type Benchmark, type Config,
  type Economics, type Report, type Result, type Scenario, type ScenarioRow, type Task, type Weights } from '../types/model';

const values = (initial = 0): Weights => ({ delay: 1, cost: 1, waste: 1, unfulfilled: 1, stability: initial, makespan: 0 });
const algorithmName = (algorithm: string) => algorithm === 'cp_sat' ? 'Phoenix CP-SAT' : algorithm === 'hybrid' ? 'Phoenix Hybrid' : algorithm === 'critical_ratio' ? 'Critical Ratio' : algorithm === 'brute_force' ? 'Brute Force' : algorithm.toUpperCase();
const taskStates = { queued: 'В очереди', running: 'Вычисляется', completed: 'Расчёт завершён', failed: 'Ошибка', cancelled: 'Отменено' };
const metricNames: Record<string, string> = {
  economic_loss: 'Экономические потери', weighted_tardiness: 'Взвешенное опоздание', on_time_rate: 'Партии вовремя',
  completed_quantity: 'Выпуск', makespan: 'Makespan', cost: 'Операционные расходы', unfulfilled_quantity: 'Недопоставка',
  rescheduling_latency_ms: 'Задержка перепланирования', computational_time_ms: 'Время расчёта',
  completed_jobs: 'Завершено партий', late_jobs: 'Просрочено партий', total_tardiness: 'Суммарное опоздание',
  mean_tardiness: 'Среднее опоздание', max_tardiness: 'Максимальное опоздание', on_time_quantity_rate: 'Объём вовремя',
  wasted_quantity: 'Списано изделий', machine_utilization: 'Загрузка оборудования', worker_utilization: 'Загрузка персонала',
};
const metricFormat = (key: string, value?: number | null) =>
  key === 'economic_loss' || key === 'cost' ? money(value) : (key.includes('_rate') || key.endsWith('_utilization')) ? percent(value) : num(value, 2);

function useJobs<T>(endpoint: string) {
  const [id, select] = useState('');
  const client = useQueryClient();
  const list = useQuery({ queryKey: [endpoint], queryFn: () => request<Task<T>[]>(endpoint) });
  const current = useQuery({
    queryKey: [endpoint, id], enabled: !!id, queryFn: () => request<Task<T>>(endpoint + '/' + id),
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.state ?? '') ? 500 : false,
  });
  useEffect(() => {
    const item = current.data;
    if (item) client.setQueryData<Task<T>[]>([endpoint], records => [
      item, ...(records ?? []).filter(record => record.id !== item.id),
    ]);
  }, [client, current.data, endpoint]);
  const launch = useMutation({
    mutationFn: (data: unknown) => request<Task<T>>(endpoint, 'POST', data),
    onSuccess: async record => { select(record.id); await client.invalidateQueries({ queryKey: [endpoint] }); },
  });
  const cancel = useMutation({
    mutationFn: () => request<Task<T>>(endpoint + '/' + id, 'DELETE'),
    onSuccess: value => client.setQueryData([endpoint, id], value),
  });
  return { id, select, list, current, launch, cancel };
}
function TaskControls<T>({ jobs }: { jobs: ReturnType<typeof useJobs<T>> }) {
  const t = useUi();
  const active = jobs.current.data;
  return <div className="toolbar">
    <label>{t("История запусков")}<select value={jobs.id} onChange={event => jobs.select(event.target.value)}>
      <option value="">{t("Выберите запуск")}</option>{jobs.list.data?.map(item => <option key={item.id} value={item.id}>{item.id.slice(0, 8)}{item.input?.configuration && typeof item.input.configuration === 'object' && 'algorithm' in item.input.configuration ? ' · ' + String(item.input.configuration.algorithm) : ''}</option>)}
    </select></label>
    {active && <span role="status">{t(taskStates[active.state])}{active.partial_runs?.length ? ' · ' + active.partial_runs.length + ' прогонов' : ''}</span>}
    {active && ['queued', 'running'].includes(active.state) && <Button onClick={() => jobs.cancel.mutate()}>{t("Отменить запуск")}</Button>}
    <ErrorBox error={jobs.launch.error || jobs.current.error || jobs.cancel.error || active?.error} />
  </div>;
}

export function Lab({ scenario, row }: { scenario?: Scenario; row?: ScenarioRow }) {
  const t = useUi();
  const [config, setConfig] = useState<Config>({ algorithm: 'cp_sat', objective: 'tardiness', time_limit: 2, seed: 1, threads: 1, gap: 0, allow_drop: false, weights: values() });
  const [comparison, setComparison] = useState('');
  const jobs = useJobs<Result>('/optimization/runs');
  const other = useQuery({ queryKey: ['optimization', comparison], enabled: !!comparison,
    queryFn: () => request<Task<Result>>('/optimization/runs/' + comparison) });
  const otherResult = other.data?.result;
  const result = jobs.current.data?.result;
  const simulated = jobs.current.data?.input.scenario as Scenario | undefined;
  const update = <K extends keyof Config>(key: K, value: Config[K]) => setConfig(old => ({ ...old, [key]: value }));
  return <>
    <Panel title={t("Конфигурация оптимизатора")}>
      <form className="toolbar" onSubmit={event => { event.preventDefault(); if (row) jobs.launch.mutate({ scenario_id: row.id, scenario_version: row.version, configuration: config }); }}>
        <label>{t("Алгоритм")}<select value={config.algorithm} onChange={event => update('algorithm', event.target.value as Algorithm)}>{algorithms.map(item => <option key={item} value={item}>{algorithmName(item)}</option>)}</select></label>
        <label>{t("Цель")}<select value={config.objective} onChange={event => update('objective', event.target.value as Config['objective'])}>{objectives.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>{t("Лимит, с")}<input type="number" min=".01" max="60" step=".01" value={config.time_limit} onChange={event => update('time_limit', +event.target.value)} /></label>
        <label>Seed<input type="number" min="0" value={config.seed} onChange={event => update('seed', +event.target.value)} /></label>
        <label>{t("Потоки")}<input type="number" min="1" max="8" value={config.threads} onChange={event => update('threads', +event.target.value)} /></label>
        <label>{t("Допустимый gap")}<input type="number" min="0" max=".5" step=".01" value={config.gap} onChange={event => update('gap', +event.target.value)} /></label>
        <label>{t("Горизонт, мин")}<input type="number" min="1" max={scenario?.horizon} placeholder={String(scenario?.horizon ?? '—')} value={config.horizon ?? ''} onChange={event => update('horizon', +event.target.value || undefined)} /></label>
        <label className="inline"><input type="checkbox" checked={config.allow_drop} onChange={event => update('allow_drop', event.target.checked)} /> {t("Разрешить отмену партий")}</label>
        {['weighted', 'economic'].includes(config.objective) && <div className="toolbar weight-bar">{Object.entries(config.weights ?? {}).map(([key, value]) => <label key={key}>{key}<input type="number" min="0" value={value} onChange={event => update('weights', { ...config.weights!, [key]: +event.target.value })} /></label>)}</div>}
        <Button variant="primary" type="submit" disabled={!row || jobs.launch.isPending}><Play size={16} /> {t("Рассчитать")}</Button>
      </form>
    </Panel>
    <Panel title={t("Запуски")}><TaskControls jobs={jobs} />
      <label>{t("Сравнить с другим запуском")}<select value={comparison} onChange={event => setComparison(event.target.value)}><option value="">{t("Выберите запуск")}</option>
        {jobs.list.data?.filter(item => item.id !== jobs.id).map(item => <option key={item.id} value={item.id}>{item.id.slice(0, 8)}</option>)}
      </select></label>
    </Panel>
    {result && <><Panel title={t("Показатели решателя")} meta={<Status value={result.status} />}>
      <table><thead><tr><th>{t("Показатель")}</th><th>{algorithmName(result.algorithm)}</th>{otherResult && <th>{algorithmName(otherResult.algorithm)} · {comparison.slice(0, 8)}</th>}</tr></thead>
        <tbody>{[['Loss', result.objective_value, otherResult?.objective_value], ['Best bound', result.best_bound, otherResult?.best_bound],
          ['Gap, %', result.gap == null ? null : result.gap * 100, otherResult?.gap == null ? null : otherResult.gap * 100],
          ['Время, мс', result.elapsed_ms, otherResult?.elapsed_ms]].map(([label, a, b]) => <tr key={String(label)}><td>{label}</td><td>{num(a as number | null, 2)}</td>{otherResult && <td>{num(b as number | null, 2)}</td>}</tr>)}
          {['weighted_tardiness', 'makespan', 'late_jobs', 'completed_quantity', 'cost', 'economic_loss'].map(key => <tr key={key}><td>{t(metricNames[key])}</td><td>{metricFormat(key, result.metrics[key])}</td>{otherResult && <td>{metricFormat(key, otherResult.metrics[key])}</td>}</tr>)}
        </tbody></table>
        {result.profile && <p className="muted">Модель {num(result.profile.build_ms, 1)} мс · Поиск {num(result.profile.solver_ms, 1)} мс · Валидация {num(result.profile.validation_ms, 1)} мс · Переменных {num(result.profile.variables)} · Ограничений {num(result.profile.constraints)} · Ветвей {num(result.profile.branches)} · Конфликтов {num(result.profile.conflicts)} · Статус {result.profile.solver_status ?? '—'}</p>}
        {result.diagnostics.map(line => <p className="muted" key={line}>{line}</p>)}
      </Panel>
      {(result.progress?.length ?? 0) > 0 && <Panel title={t("Найденные решателем решения")}><Chart name={t("Ход оптимизации CP-SAT")} option={{
        tooltip: { trigger: 'axis' }, legend: {}, xAxis: { type: 'value', name: 'с' }, yAxis: { type: 'value' },
        series: [{ type: 'line', name: 'Допустимое значение', step: 'end', data: result.progress.map(point => [point.time_s, point.value]) },
          { type: 'line', name: 'Граница на момент решения', step: 'end', data: result.progress.map(point => [point.time_s, point.bound]) }],
      }} /></Panel>}
      <Panel title={t("Вычисленное расписание")}><Gantt rows={result.schedule} machines={simulated?.machines ?? []} jobs={simulated?.jobs}
        horizon={Math.min(simulated?.horizon ?? 0, Number((jobs.current.data?.input.configuration as Config | undefined)?.horizon ?? simulated?.horizon ?? 0)) || 1} /></Panel></>}
  </>;
}

export function Bench({ scenarios }: { scenarios?: ScenarioRow[] }) {
  const t = useUi();
  const jobs = useJobs<Benchmark>('/benchmarks');
  const [preset, setPreset] = useState('mixer');
  const [size, setSize] = useState(5);
  const [limit, setLimit] = useState(2);
  const [seeds, setSeeds] = useState('1,2,3');
  const [benchmarkObjective, setObjective] = useState<Config['objective']>('tardiness');
  const [execution, setExecution] = useState('idealized');
  const [staticMode, setStatic] = useState(true);
  const [picked, select] = useState<Algorithm[]>(algorithms.filter(item => item !== 'brute_force'));
  const [chosenMetric, setMetric] = useState('economic_loss');
  const [showScale, setScale] = useState(false);
  const [seedFilter, filterSeed] = useState('');
  const [algorithmFilter, filterAlgorithm] = useState('');
  const result = jobs.current.data?.result;
  const metric = result?.summary[0]?.metrics[chosenMetric] ? chosenMetric : 'economic_loss';
  const observed = (algorithm: string, adaptive: boolean) => result?.runs.filter(run => run.algorithm === algorithm && run.adaptive === adaptive) ?? [];
  const groups = result?.summary.map(group => observed(group.algorithm, group.adaptive).flatMap(run => typeof run[metric] === 'number' ? [Number(run[metric])] : []).sort((a, b) => a - b)) ?? [];
  const quantile = (values: number[], ratio: number) => {
    if (!values.length) return null;
    const at = (values.length - 1) * ratio;
    return values[Math.floor(at)] + (values[Math.ceil(at)] - values[Math.floor(at)]) * (at % 1);
  };
  const history = jobs.list.data?.filter(item => item.result) ?? [];
  const names = result?.summary.map(row => algorithmName(row.algorithm) + (row.adaptive ? ' • A' : ' • S')) ?? [];
  const means = result?.summary.map(row => row.metrics[metric].mean) ?? [];
  return <>
    <div className="segments"><Button variant={!showScale ? 'primary' : 'subtle'} onClick={() => setScale(false)}>Эксперименты</Button>
      <Button variant={showScale ? 'primary' : 'subtle'} onClick={() => setScale(true)}>Масштабирование</Button></div>
    {showScale ? <ScalingPanel /> : <>
    <Panel title={t("Воспроизводимый эксперимент")}>
      <form className="toolbar" onSubmit={event => { event.preventDefault(); jobs.launch.mutate({
        preset, size, time_limit: limit, seeds: seeds.split(/[\s,]+/).filter(Boolean).map(Number),
        compare_static: staticMode, algorithms: picked, objective: benchmarkObjective, execution,
      }); }}>
        <label>{t("Генератор")}<select value={preset} onChange={event => setPreset(event.target.value)}>{scenarios?.filter(item => item.preset).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label>{t("Размер")}<select value={[3, 5, 10, 20, 50, 100, 200, 500].includes(size) ? size : 0} onChange={event => setSize(+event.target.value || 10)}>{[3, 5, 10, 20, 50, 100, 200, 500, 0].map(value => <option value={value} key={value}>{value || t('Другой')}</option>)}</select></label>
        {![3, 5, 10, 20, 50, 100, 200, 500].includes(size) && <label>{t("Партий")}<input type="number" min="1" max="500" value={size} onChange={event => setSize(+event.target.value)} /></label>}
        <label>Целевая функция<select value={benchmarkObjective} onChange={event => setObjective(event.target.value as Config['objective'])}>{objectives.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Задержка<select value={execution} onChange={event => setExecution(event.target.value)}><option value="idealized">Идеализированная</option><option value="operational">Операционная</option></select></label>
        <label>Seeds<input value={seeds} onChange={event => setSeeds(event.target.value)} /></label>
        <label>{t("Лимит на расчёт, с")}<input type="number" min=".01" max="20" step=".01" value={limit} onChange={event => setLimit(+event.target.value)} /></label>
        <label className="inline"><input type="checkbox" checked={staticMode} onChange={event => setStatic(event.target.checked)} /> {t("Сравнить со статическим планом")}</label>
        <div className="toolbar weight-bar">{algorithms.filter(item => item !== 'brute_force').map(item => <label className="inline" key={item}>
          <input type="checkbox" checked={picked.includes(item)} onChange={event => select(old => event.target.checked ? [...old, item] : old.filter(value => value !== item))} />{algorithmName(item)}
        </label>)}</div>
        <Button type="submit" variant="primary" disabled={!picked.length || jobs.launch.isPending}><Play size={16} /> {t("Запустить эксперимент")}</Button>
      </form>
    </Panel>
    <Panel title={t("История экспериментов")}><TaskControls jobs={jobs} /></Panel>
    {result && <><div className="toolbar">
      <label>{t("Метрика")}<select value={metric} onChange={event => setMetric(event.target.value)}>{Object.keys(result.summary[0]?.metrics ?? {}).map(item => <option value={item} key={item}>{t(metricNames[item] ?? item)}</option>)}</select></label>
      <Button asChild><a href={url('/benchmarks/' + jobs.id + '?format=csv')}><Download size={15} /> CSV</a></Button>
      <Button onClick={() => download(result, 'phoenix-benchmark.json')}><Download size={15} /> JSON</Button>
    </div>
    <div className="two-up"><Panel title={t("Средние по стратегиям")}>
      <Chart name={t("Средняя метрика для алгоритмов")} option={{ tooltip: {}, grid: { left: 100, right: 25 }, xAxis: { type: 'value' },
        yAxis: { type: 'category', data: names }, series: [{ type: 'bar', data: means }] }} />
    </Panel><Panel title={t("Результаты по seed")}><Chart name={t("Результат для каждого seed")} option={{ tooltip: { trigger: 'axis' },
      legend: { type: 'scroll' }, grid: { left: 75, top: 55 }, xAxis: { type: 'category', data: [...new Set(result.runs.map(row => row.seed))] }, yAxis: { type: 'value' },
      series: result.summary.map((row, index) => ({ type: 'line', name: names[index],
        data: observed(row.algorithm, row.adaptive).map(run => run[metric]) })) }} /></Panel></div>
    <div className="two-up"><Panel title={t("Разброс по сериям")}><Chart name={t("Ящики с квартилями выборок")} option={{
      tooltip: { trigger: 'item' }, grid: { bottom: 85, left: 65 }, xAxis: { type: 'category', data: names, axisLabel: { rotate: 28 } },
      yAxis: { type: 'value', scale: true }, series: [{ type: 'boxplot', data: groups.map(group => [0, .25, .5, .75, 1].map(q => quantile(group, q))) }],
    }} /></Panel><Panel title={t("Тепловая карта по seed")}><Chart name={t("Метрика по алгоритму и seed")} option={{
      tooltip: { position: 'top' }, grid: { left: 110, bottom: 55 }, xAxis: { type: 'category', data: [...new Set(result.runs.map(row => row.seed))] },
      yAxis: { type: 'category', data: names }, visualMap: { min: groups.flat().length ? Math.min(...groups.flat()) : 0, max: groups.flat().length ? Math.max(...groups.flat()) : 1, bottom: 0, orient: 'horizontal', left: 'center' },
      series: [{ type: 'heatmap', data: result.summary.flatMap((row, index) => observed(row.algorithm, row.adaptive).map((run, seedIndex) => [seedIndex, index, run[metric]])) }],
    }} /></Panel></div>
    <Panel title={t("Распределение выбранной метрики")}><Chart name={t("Гистограмма экспериментальных прогонов")} option={(() => {
      const all = groups.flat();
      const start = all.length ? Math.min(...all) : 0, high = all.length ? Math.max(...all) : 1;
      const width = (high - start) / 8 || 1;
      const histogram = groups.map(group => {
        const counts = new Array<number>(8).fill(0);
        for (const value of group) counts[Math.min(7, Math.floor((value - start) / width))] += 1;
        return counts;
      });
      return { tooltip: { trigger: 'axis' }, legend: { type: 'scroll' }, grid: { top: 52, left: 58 },
        xAxis: { type: 'category', data: (histogram[0] ?? []).map((_, index) => num(start + index * width, 2)) },
        yAxis: { type: 'value', minInterval: 1 }, series: histogram.map((counts, index) => ({
          name: names[index], type: 'bar', stack: 'count', data: counts,
        })) };
    })()} /></Panel>
    <Panel title={t("Время расчёта по размеру сценария")}><Chart name={t("Масштабирование по числу партий")} option={{
      tooltip: { trigger: 'axis' }, legend: { type: 'scroll' }, grid: { top: 55, left: 70 },
      xAxis: { type: 'value', name: 'партий' }, yAxis: { type: 'value', name: 'мс' },
      series: result.summary.map((group, index) => ({ name: names[index], type: 'line', showSymbol: true,
        data: history.map(run => [Number(run.input.size), run.result?.summary.find(item => item.algorithm === group.algorithm &&
          item.adaptive === group.adaptive)?.metrics.computational_time_ms.mean]).filter(point => typeof point[1] === 'number').sort((a, b) => Number(a[0]) - Number(b[0])) })),
    }} /></Panel>
    <Panel title={t("Парные сравнения и сводная статистика")} meta={<Table2 size={17} />}>
      <div className="table-scroll"><table><thead><tr>{['Алгоритм', 'Режим', 'Состояния плана', 'Среднее', 'Медиана', 'σ', 'Min', 'Max', '95% ДИ', 'Победы Phoenix', 'Парная разница'].map(item => <th key={item}>{t(item)}</th>)}</tr></thead><tbody>
        {result.summary.map((row, index) => { const data = row.metrics[metric]; return <tr key={names[index]}><td>{algorithmName(row.algorithm)}</td><td>{t(row.adaptive ? 'Адаптивный' : 'Статический')}</td><td>{[...new Set(observed(row.algorithm, row.adaptive).map(run => run.status))].join(', ')}</td>
          <td>{metricFormat(metric, data.mean)}</td><td>{num(data.median, 2)}</td><td>{num(data.std, 2)}</td><td>{num(data.min, 2)}</td><td>{num(data.max, 2)}</td>
          <td>{data.ci95?.map(value => num(value, 2)).join(' … ') ?? '—'}</td><td>{percent(row.phoenix_win_rate)}</td><td>{money(row.paired_economic_delta?.mean)}</td></tr>; })}
      </tbody></table></div>
    </Panel>
    {result.paired && <Panel title="Победы, ничьи и поражения CP-SAT">
      <div className="table-scroll"><table><thead><tr><th>Сравнение</th><th>Пары</th><th>Победы</th><th>Ничьи</th><th>Поражения</th><th>95% ДИ экономической разницы</th></tr></thead>
        <tbody>{result.paired.filter(row => row.adaptive && row.metric === 'economic_loss').map(row => <tr key={row.algorithm}>
          <td>{algorithmName(row.algorithm)}</td><td>{row.pairs}</td><td>{row.win}</td><td>{row.tie}</td><td>{row.loss}</td>
          <td>{row.delta.ci95?.map(value => num(value, 1)).join(' … ') ?? '—'}</td>
        </tr>)}</tbody></table></div>
    </Panel>}
    <Panel title="Результаты по сценариям">
      <div className="toolbar"><label>Алгоритм<select value={algorithmFilter} onChange={event => filterAlgorithm(event.target.value)}><option value="">Все</option>
        {[...new Set(result.runs.map(row => row.algorithm))].map(algorithm => <option key={algorithm} value={algorithm}>{algorithmName(algorithm)}</option>)}</select></label>
        <label>Seed<select value={seedFilter} onChange={event => filterSeed(event.target.value)}><option value="">Все</option>
          {[...new Set(result.runs.map(row => row.seed))].map(seed => <option key={seed} value={seed}>{seed}</option>)}</select></label></div>
      <div className="table-scroll"><table><thead><tr><th>Seed</th><th>Алгоритм</th><th>Режим</th><th>Статус</th><th>Потери</th><th>Выпуск</th><th>Доля успешных поисков</th></tr></thead>
        <tbody>{result.runs.filter(row => (!seedFilter || String(row.seed) === seedFilter) && (!algorithmFilter || row.algorithm === algorithmFilter)).map(row =>
          <tr key={row.seed + row.algorithm + row.adaptive}><td>{row.seed}</td><td>{algorithmName(row.algorithm)}</td><td>{row.adaptive ? 'Адаптивный' : 'Статический'}</td>
            <td><Status value={row.status} /></td><td>{typeof row.economic_loss === 'number' ? money(row.economic_loss) : '—'}</td>
            <td>{typeof row.completed_quantity === 'number' ? num(row.completed_quantity) : '—'}</td><td>{typeof row.solver_feasibility_rate === 'number' ? percent(row.solver_feasibility_rate) : '—'}</td></tr>)}</tbody></table></div>
    </Panel>
    {seedFilter && <Panel title="Недоминируемые фактические варианты для seed"><Chart name="Потери и своевременный выпуск" option={(() => {
      const points = result.runs.filter(row => String(row.seed) === seedFilter && typeof row.economic_loss === 'number' && typeof row.on_time_quantity_rate === 'number')
        .map(row => ({ name: algorithmName(row.algorithm) + (row.adaptive ? ' · A' : ' · S'), x: Number(row.economic_loss), y: Number(row.on_time_quantity_rate) * 100 }));
      const front = points.filter(candidate => !points.some(point => point.x <= candidate.x && point.y >= candidate.y && (point.x < candidate.x || point.y > candidate.y)));
      return { tooltip: { trigger: 'item' }, legend: {}, grid: { left: 70, top: 50 }, xAxis: { type: 'value', name: 'UZS' },
        yAxis: { type: 'value', name: 'Вовремя, %' }, series: [
          { name: 'Наблюдаемые варианты', type: 'scatter', data: points.map(point => ({ name: point.name, value: [point.x, point.y] })) },
          { name: 'Недоминируемые', type: 'line', data: [...front].sort((a,b) => a.x-b.x).map(point => ({ name: point.name, value: [point.x, point.y] })) },
        ] };
    })()} /></Panel>}</>}
    </>}
  </>;
}

export function Reports({ selected, select }: { selected: string; select: (value: string) => void }) {
  const t = useUi();
  const reports = useQuery({ queryKey: ['reports'], queryFn: () => request<Report[]>('/reports') });
  const detail = reports.data?.find(report => report.id === selected);
  return <><Panel title={t("Сохранённые отчёты")}><ErrorBox error={reports.error} />
    <label>{t("Сравнение")}<select value={selected} onChange={event => select(event.target.value)}><option value="">{t("Выберите отчёт")}</option>
      {reports.data?.map(report => <option key={report.id} value={report.id}>{report.configuration.scenario.name} · {report.id.slice(0, 8)}</option>)}</select></label>
  </Panel>
  {!detail && <Empty>{t("Отчёт формируется в конце симуляции. Его также можно сохранить в режиме демонстрации.")}</Empty>}
  {detail && <Panel title={detail.configuration.scenario.name} meta={detail.state.synthetic ? 'Синтетические данные' : 'Импортированные данные'}>
    <div className="toolbar"><Button asChild><a href={url('/reports/' + selected + '?format=csv')}><Download size={16} /> CSV</a></Button>
      <Button onClick={() => download(detail, 'phoenix-report.json')}><Download size={16} /> JSON</Button></div>
    <table><thead><tr><th>{t("Показатель")}</th><th>Baseline</th><th>Phoenix</th></tr></thead><tbody>
      {['economic_loss', 'weighted_tardiness', 'on_time_rate', 'completed_quantity', 'unfulfilled_quantity', 'makespan', 'cost'].map(key => <tr key={key}><td>{t(metricNames[key])}</td>
        <td>{metricFormat(key, detail.state.baseline.actual[key])}</td><td>{metricFormat(key, detail.state.phoenix.actual[key])}</td></tr>)}
    </tbody></table>
  </Panel>}{detail && <ComparisonTable state={detail.state} />}</>;
}

function FinancialWaterfall({ monthly, opex }: { monthly: number; opex: number }) {
  const gross = monthly + opex;
  const ranges = [[0, gross], [gross, monthly], [0, monthly]].map(values => values.sort((a, b) => a - b));
  const positive = ranges.map(([from, to]) => Math.max(0, to) - Math.max(0, from));
  const negative = ranges.map(([from, to]) => Math.min(0, from) - Math.min(0, to));
  return <Chart name="Переход от месячного эффекта до расходов к чистому эффекту" option={{
    xAxis: { type: 'category', data: ['До OPEX', 'OPEX', 'Чистый эффект'] }, yAxis: { type: 'value', name: 'UZS/мес.' },
    tooltip: { trigger: 'axis', valueFormatter: (value: number) => money(value) },
    series: [
      { type: 'bar', stack: 'waterfall', silent: true, tooltip: { show: false }, itemStyle: { opacity: 0 }, data: ranges.map(([from]) => Math.max(0, from)) },
      { type: 'bar', stack: 'waterfall', name: 'Положительная часть', data: positive },
      { type: 'bar', stack: 'waterfall', silent: true, tooltip: { show: false }, itemStyle: { opacity: 0 }, data: ranges.map(([, to]) => Math.min(0, to)) },
      { type: 'bar', stack: 'waterfall', name: 'Отрицательная часть', data: negative },
    ],
  }} />;
}

export function Business({ selected, select }: { selected: string; select: (value: string) => void }) {
  const t = useUi();
  const reports = useQuery({ queryKey: ['reports'], queryFn: () => request<Report[]>('/reports') });
  const [assumptions, set] = useState<Assumptions>({ capex: 25_000_000, monthly_opex: 1_000_000, failures_per_month: 8, realization: 1, idle_minute_cost: 0, repair_minutes: 0, calibrated_effect_per_repair_minute: 0, extra_maintenance_per_failure: 0, margin_multiplier: 1 });
  const assumptionsLabels = { capex: 'Инвестиции, сум', monthly_opex: 'Расходы в месяц, сум', failures_per_month: 'Отказов в месяц', realization: 'Доля переноса эффекта', idle_minute_cost: 'Независимая цена простоя, сум/мин', calibrated_avoidable_loss: 'Измеренные устранимые потери за случай',
    repair_minutes: 'Средний ремонт, мин', calibrated_effect_per_repair_minute: 'Калиброванный эффект за минуту ремонта',
    extra_maintenance_per_failure: 'Дополнительное обслуживание за отказ', margin_multiplier: 'Коэффициент маржи' };
  const calculated = useMutation({ mutationFn: () => request<Economics>('/economics', 'POST', { report_id: selected, assumptions }) });
  const result = calculated.data;
  return <>
    <Panel title={t("Финансовые предположения")}>
      <form className="toolbar" onSubmit={event => { event.preventDefault(); calculated.mutate(); }}>
        <label>{t("Отчёт")}<select value={selected} onChange={event => { select(event.target.value); calculated.reset(); }}><option value="">{t("Выберите отчёт")}</option>
          {reports.data?.map(report => <option key={report.id} value={report.id}>{report.configuration.scenario.name} · {report.id.slice(0, 8)}</option>)}</select></label>
        {(Object.keys(assumptionsLabels) as (keyof Assumptions)[]).map(key => <label key={key}>{t(assumptionsLabels[key])}<input type="number"
          min={key === 'calibrated_effect_per_repair_minute' ? undefined : 0} step="any" value={assumptions[key] ?? ''}
          onChange={event => { set(old => ({ ...old, [key]: key === 'calibrated_avoidable_loss' && !event.target.value ? undefined : +event.target.value })); calculated.reset(); }} /></label>)}
        <Button type="submit" variant="primary" disabled={!selected || calculated.isPending}>{t("Рассчитать эффект")}</Button>
      </form><p className="muted">{t("Цена простоя добавляется к расчёту, если этот расход учитывается отдельно от штрафов и потерянной маржи.")}</p><ErrorBox error={calculated.error || reports.error} />
    </Panel>
    {result && <><Panel title={t("Оценка бизнес-эффекта")} meta="Оценка внедрения">
      <div className="kpis business-kpis">{([
        ['Разница потерь в симуляции', money(result.expected.scenario_delta)],
        ['Чистый эффект в месяц', money(result.expected.monthly_benefit)],
        ['Инвестиции / расходы в месяц', money(assumptions.capex) + ' / ' + money(assumptions.monthly_opex)],
        ['Окупаемость', result.expected.payback_months == null ? 'Не достигнута' : num(result.expected.payback_months, 1) + ' мес.'],
      ]).map(([label, value]) => <article className="kpi" key={label}><span className="kpi-label">{label}</span><strong>{value}</strong></article>)}</div>
      {result.synthetic && <p className="notice">{t("Расчёт использует синтетические сценарии и заданную частоту отказов.")}</p>}
      <div className="table-scroll"><table><thead><tr>{['Сценарий', 'Сохранённые потери', 'Выгода в месяц', 'Окупаемость, мес.', 'Безубыточность, отказов/мес.', 'ROI 1 год', 'ROI 3 года', 'ROI 5 лет'].map(value => <th key={value}>{t(value)}</th>)}</tr></thead><tbody>
        {(['conservative', 'expected', 'optimistic'] as const).map((key, index) => <tr key={key}><td>{t(['Консервативный', 'Ожидаемый', 'Оптимистичный'][index])}</td>
          <td>{money(result[key].saved_loss)}</td><td>{money(result[key].monthly_benefit)}</td><td>{num(result[key].payback_months, 1)}</td><td>{num(result[key].break_even_events_per_month, 2)}</td><td>{percent(result[key].annual_roi)}</td><td>{percent(result[key].roi_3_years)}</td><td>{percent(result[key].roi_5_years)}</td></tr>)}
      </tbody></table></div>
    </Panel>
    <Panel title="Месячный эффект" meta="Оценочный расчёт"><FinancialWaterfall monthly={result.expected.monthly_benefit} opex={assumptions.monthly_opex} /></Panel>
    <Panel title="Накопленный финансовый эффект"><Chart name="Накопленный эффект за 5 лет" option={{
      tooltip: { trigger: 'axis' }, legend: {}, xAxis: { type: 'category', name: 'месяцы', data: result.expected.cumulative_effect.map(point => point.months) },
      yAxis: { type: 'value', name: 'UZS' }, series: (['conservative', 'expected', 'optimistic'] as const).map(key => ({
        name: key, type: 'line', data: result[key].cumulative_effect.map(point => point.effect) })),
    }} /></Panel><Panel title={t("Чувствительность модельного эффекта")}><Chart name={t("ROI при изменении предположений")} option={{
      tooltip: { trigger: 'axis' }, legend: { type: 'scroll' }, xAxis: { type: 'category', data: ['−25%', 'Исходное', '+25%'] }, yAxis: { type: 'value' },
      series: (Object.keys(assumptionsLabels) as (keyof Assumptions)[]).map(key => ({ name: assumptionsLabels[key], type: 'line',
        data: result.sensitivity.filter(row => row.factor === key).map(row => row.annual_roi == null ? null : row.annual_roi * 100) })),
    }} /></Panel></>}
  </>;
}

const explanations = [
  [
    "Производственное расписание",
    "Production scheduling",
    "C_{max}=max_i C_i",
    "Cᵢ — завершение партии. Makespan показывает конец расписания.",
    "Две партии заканчиваются на 17-й и 24-й минутах. Makespan равен 24.",
    "optimization/objective.py"
  ],
  [
    "Job Shop",
    "Job Shop",
    "E_a\\le S_b\\;\\lor\\;E_b\\le S_a",
    "S и E — начало и конец. Две операции на единичной машине не могут перекрываться.",
    "Исполнение A с 0 до 4 позволяет начать B на 4-й минуте.",
    "optimization/cp_sat.py · NoOverlap"
  ],
  [
    "Flexible Job Shop",
    "Flexible Job Shop",
    "\\sum_{m\\in M_o}x_{om}=y_i",
    "Mₒ — допустимые ресурсы операции o. yᵢ показывает, включена ли партия в план.",
    "Операция с режимами 8 и 11 минут занимает выбранную машину на длительность её режима.",
    "optimization/cp_sat.py · optional intervals"
  ],
  [
    "Теория графов",
    "Graph theory",
    "A\\to B\\Rightarrow S_B\\ge E_A",
    "Стрелка обозначает технологическую зависимость. Циклы запрещены валидатором сценария.",
    "Выпечка после формования может начаться на 12-й минуте, если формование закончилось в 12.",
    "domain/model.py"
  ],
  [
    "Критический путь",
    "Critical path",
    "P(o)=p_o+\\max_{a\\in\\operatorname{pred}(o)}P(a)",
    "pₒ — длительность операции в быстрейшем режиме. P даёт нижнюю границу без очередей.",
    "Для цепочки 4, 9 и 12 минут критический путь равен 25.",
    "analytics/diagnostics.py"
  ],
  [
    "Бинарные переменные",
    "Binary variables",
    "x_{om}\\in\\{0,1\\}",
    "x равно единице, если операция выполняется на данном устройстве.",
    "Если x для MX-01 равно 0, а для MX-02 равно 1, операция назначена MX-02.",
    "optimization/cp_sat.py"
  ],
  [
    "Интервальные переменные",
    "Interval variables",
    "E_o=S_o+p_{om}\\quad(x_{om}=1)",
    "Выбранный интервал держит мощность устройства и назначенных сотрудников.",
    "На печи мощностью 2 одновременно допустимы две партии с нагрузкой 1 каждая.",
    "optimization/cp_sat.py · Cumulative"
  ],
  [
    "Программирование в ограничениях",
    "Constraint programming",
    "x\\in\\Omega=\\bigcap_j \\Omega_j",
    "Ωⱼ — отдельное правило доступности, мощности, персонала или технологии.",
    "Если смена сотрудника начинается в 10, операция с ним в минуту 8 исключена.",
    "optimization/validator.py"
  ],
  [
    "Взвешенное опоздание",
    "Weighted tardiness",
    "L_T=\\sum_i w_i\\max(0,C_i-D_i)",
    "wᵢ — приоритет, Dᵢ — срок. Запас времени одной партии не компенсирует опоздание другой.",
    "Приоритет 5 и опоздание 3 минуты дают 15 единиц потерь.",
    "optimization/objective.py"
  ],
  [
    "Целевая функция",
    "Objective function",
    "\\min\\;\\sum_j w_j\\left\\lfloor L_j/s_j\\right\\rfloor",
    "Lⱼ — компонент, sⱼ — постоянный шаг нормировки для сценария. Денежная цель имеет отдельные единицы.",
    "При цене шкалы 10 и компоненте 27 нормированный вклад до умножения на вес равен 2.",
    "optimization/objective.py · normalization_limits"
  ],
  [
    "Argmin",
    "Argmin",
    "\\min_{x\\in\\Omega} L(x) \\quad\\text{vs.}\\quad \\arg\\min_{x\\in\\Omega}L(x)",
    "min — значение. argmin — расписания, которые его достигают.",
    "Два плана с Loss 0 могут оба принадлежать argmin. Учебный пример выше вычисляется API.",
    "api/routes.py · math_queue"
  ],
  [
    "CP-SAT",
    "CP-SAT",
    "B\\le L^*\\le L_{\\mathrm{inc}}",
    "B — нижняя граница. Lᵢₙ꜀ — независимо проверенный найденный план.",
    "При границе 30 и плане 42 оптимум может лежать между 30 и 42.",
    "optimization/cp_sat.py"
  ],
  [
    "Динамическое перепланирование",
    "Dynamic rescheduling",
    "S_o\\ge t_{\\mathrm{now}}\\quad(o\\notin F)",
    "F — зафиксированные операции. Выполненные и незатронутые запущенные работы сохраняются.",
    "После отказа на минуте 12 у операции, которая должна была закончиться в 20, остаётся 8 минут по политике Resume.",
    "simulation/engine.py · interrupt"
  ],
  [
    "Скользящий горизонт",
    "Rolling horizon",
    "[t_{\\mathrm{now}},H]\\quad\\text{and}\\quad\\sum_o |S_o-S_o^{\\mathrm{old}}|",
    "H — конец смены. Штраф учитывает сдвиг запуска и смену ресурса при выбранной цели.",
    "Перенос старта с 16 на 21 даёт 5 единиц сдвига до штрафа за ресурс.",
    "simulation/engine.py · replan"
  ],
  [
    "Разрыв оптимальности",
    "Optimality gap",
    "g=\\frac{\\max(0,L_{\\mathrm{inc}}-B)}{\\max(1,|L_{\\mathrm{inc}}|)}",
    "Число характеризует разницу между планом и границей поиска.",
    "При 42 и 30 разрыв около 28,6%. FEASIBLE сам по себе не является сертификатом оптимума.",
    "optimization/base.py"
  ],
  [
    "Экономические потери",
    "Economic loss",
    "L_\\mathrm{econ}=C_\\mathrm{delay}+C_\\mathrm{work}+C_\\mathrm{waste}+C_\\mathrm{margin}",
    "Издержки, списание и недопоставка заданы отдельно в UZS. Выпущенная продукция — отдельный показатель.",
    "Штраф 100, работа 500, списание 30 и потерянная маржа 40 дают 670 UZS.",
    "optimization/objective.py · components"
  ],
  [
    "Экспериментальная методика",
    "Experimental methodology",
    "\\Delta_i=L_{\\mathrm{baseline},i}-L_{\\mathrm{phoenix},i}",
    "В паре один сценарий и одна внешняя лента. Случайность решателя и сценария разделена.",
    "Потери 600 и 500 UZS дают парную разницу +100 UZS в пользу Phoenix.",
    "analytics/benchmark.py · clustered_interval"
  ]
];
function Formula({ value }: { value: string }) {
  const html = useMemo(() => katex.renderToString(value, { displayMode: true, throwOnError: false }), [value]);
  return <div className="formula" dangerouslySetInnerHTML={{ __html: html }} />;
}
export function MathPage() {
  const t = useUi();
  const locale = useContext(Language);
  const [incumbent, setIncumbent] = useState(42);
  const [bound, setBound] = useState(30);
  const queues = ['A,B,C', 'A,C,B', 'B,A,C', 'B,C,A', 'C,A,B', 'C,B,A'];
  const [queue, setQueue] = useState(queues[5]);
  const demo = useQuery({ queryKey: ['math', queue], queryFn: () => request<{ rows: { job: string; start: number; end: number; deadline: number; loss: number }[]; loss: number }>('/math/queue', 'POST', queue.split(',')) });
  return <><Panel title={t("Учебный пример")}>
    <Formula value={String.raw`L(x)=\sum_i w_i\max(0,C_i-D_i),\qquad x^*\in\arg\min_{x\in\Omega}L(x)`} />
    <p><code>min</code> {t('возвращает минимальное значение функции потерь.')} <code>argmin</code> {t('возвращает расписания, которые достигают этого значения.')}</p>
    <label>{t("Очередь на одной машине")}<select value={queue} onChange={event => setQueue(event.target.value)}>{queues.map(sequence => <option key={sequence} value={sequence}>{sequence.replaceAll(',', ' → ')}</option>)}</select></label>
    <ErrorBox error={demo.error} />
    {demo.isPending && <p role="status">{t("Расчёт…")}</p>}
    {demo.data && <><table><thead><tr>{['Партия', 'Начало', 'Конец', 'Дедлайн', 'Loss'].map(column => <th key={column}>{t(column)}</th>)}</tr></thead><tbody>
      {demo.data.rows.map(row => <tr key={row.job}><td>{row.job}</td><td>{row.start}</td><td>{row.end}</td><td>{row.deadline}</td><td>{row.loss}</td></tr>)}
    </tbody></table><strong>Loss {num(demo.data.loss)}</strong></>}
  </Panel>
  <Panel title="Калькулятор разрыва"><div className="toolbar">
    <label>Найденное значение<input type="number" min="0" value={incumbent} onChange={event => setIncumbent(Math.max(0, +event.target.value))} /></label>
    <label>Нижняя граница<input type="number" value={bound} onChange={event => setBound(+event.target.value)} /></label>
    <strong>{bound <= incumbent ? percent((incumbent - bound) / Math.max(1, Math.abs(incumbent))) : 'Граница выше найденного значения'}</strong>
  </div></Panel>
  <div className="two-up">{explanations.map(([title, en, formula, description, example, source]) => <Panel key={title} title={locale === 'en' ? en : title}>
    <Formula value={formula} /><p>{description}</p><p>{example}</p><p><code>{source}</code></p>
  </Panel>)}</div></>;
}

import { lazy, Suspense, useContext, useState } from 'react';
import { Activity, ArrowDownUp, CircleAlert, Clock3, Factory as FactoryIcon, Gauge, Maximize2, PackageCheck, Pause, Play, RotateCcw, SkipForward, Zap } from 'lucide-react';
import type { useSimulation } from '../hooks/useSimulation';
import { Language, pair, useUi } from '../i18n';
import { DeferredChart as Chart } from '../charts/DeferredChart';
import { Gantt } from '../charts/Gantt';
import { FactoryFloor } from '../components/FactoryFloor';

import { Button, Empty, ErrorBox, money, num, Panel, percent, Status } from '../components/ui';
import type { Equipment, ExternalEvent, Factory, Policy, Scenario, Simulation } from '../types/model';

const FactoryMap = lazy(() => import('../components/FactoryMap').then(module => ({ default: module.FactoryMap })));

type Live = ReturnType<typeof useSimulation>;
const metrics = [
  ['plan_rate', 'Выполнение плана', 'Plan completion', percent, PackageCheck, 'Выпущенные изделия / плановый объём.'],
  ['on_time_rate', 'Партии вовремя', 'On-time jobs', percent, Clock3, 'Доля партий, завершённых до дедлайна.'],
  ['weighted_tardiness_accrued', 'Накопленное опоздание', 'Accrued weighted delay', num, Activity, 'Минуты опоздания с учётом приоритета.'],
  ['economic_loss', 'Экономические потери', 'Economic loss', money, Gauge, 'Потери, рассчитанные по событиям симуляции.'],
  ['availability', 'Доступность оборудования', 'Equipment availability', percent, Activity, 'Доля ресурсов без отказа или обслуживания на текущую минуту.'],
] as const;

const availability = (factory: Factory) => factory.equipment.length
  ? factory.equipment.filter(item => !['FAILED', 'MAINTENANCE'].includes(item.status)).length / factory.equipment.length
  : null;

export function FactoryKpis({ factory, baseline, demo = false }: { factory: Factory; baseline?: Factory; demo?: boolean }) {
  const locale = useContext(Language);
  return <div className="kpis">{metrics.filter(([key]) => demo ? key !== 'availability' : key !== 'weighted_tardiness_accrued').map(([key, ru, en, format, Icon, definition]) => {
    const value = key === 'availability' ? availability(factory) : factory.actual[key];
    const prior = baseline ? (key === 'availability' ? availability(baseline) : baseline.actual[key]) : null;
    const delta = value == null || prior == null ? null : value - prior;
    const isRate = key.endsWith('_rate') || key === 'availability';
    const favor = key === 'economic_loss' || key === 'weighted_tardiness_accrued' ? -1 : 1;
    return <article key={key} className="kpi" title={definition}>
      <span className="kpi-label"><Icon size={16} />{pair(locale, ru, en)}</span><strong>{format(value)}</strong>
      {!demo && <small className="kpi-note">{definition}</small>}
      {delta !== null && <small className={'kpi-note ' + (delta * favor < 0 ? 'negative-value' : delta * favor > 0 ? 'positive-value' : '')}>
        {delta > 0 ? '+' : ''}{isRate ? num(delta * 100, 1) + ' п.п.' : format(delta)} · Baseline</small>}
    </article>;
  })}</div>;
}

export function LiveControls({ live }: { live: Live }) {
  const locale = useContext(Language);
  const state = live.state;
  if (!state) return null;
  const control = (action: string, payload?: unknown) => live.control.mutate({ action, payload });
  const over = state.time >= state.horizon;
  return <><div className="live-controls">
    <Button variant="primary" onClick={() => control(state.running ? 'pause' : 'start')} disabled={over || live.control.isPending}>
      {state.running ? <Pause size={17} /> : <Play size={17} />}{state.running ? pair(locale, 'Пауза', 'Pause') : pair(locale, 'Запустить', 'Start')}
    </Button>
    <Button onClick={() => control('step')} disabled={over || state.running || live.control.isPending}><SkipForward size={17} /> {pair(locale, 'Следующее событие', 'Next event')}</Button>
    <Button onClick={() => control('reset')} disabled={live.control.isPending}><RotateCcw size={16} /> {pair(locale, 'Сброс', 'Reset')}</Button>
    <label className="inline"><span>{pair(locale, 'Скорость', 'Speed')}</span><select value={state.speed} disabled={live.control.isPending} onChange={event => control('speed', { minutes: +event.target.value })}>
      {[1, 5, 15, 45, 240].map(value => <option key={value} value={value}>{value} мин/такт</option>)}
    </select></label>
    <div className="clock"><Clock3 size={15} /> <b>{state.time}</b><span>/ {state.horizon} мин</span></div>
  </div><ErrorBox error={live.control.error} /></>;
}

export function FailureForm({ live, selection, simple = false }: { live: Live; selection?: string; simple?: boolean }) {
  const t = useUi();
  const [machine, setMachine] = useState(selection || live.state?.phoenix.equipment[0]?.id || '');
  const [duration, setDuration] = useState(30);
  const [estimate, setEstimate] = useState(25);
  const [policy, setPolicy] = useState<Policy | ''>('');
  const state = live.state;
  if (!state) return null;
  const disabled = live.control.isPending || state.time >= state.horizon || !machine;
  const send = (action: 'failure' | 'repair' | 'estimate') => {
    const kind = { failure: 'MACHINE_FAILURE', repair: 'MACHINE_REPAIRED', estimate: 'REPAIR_ESTIMATE_UPDATED' } as const;
    const event: ExternalEvent = { time: state.time, type: kind[action], resource: machine };
    if (action === 'estimate' && estimate > 0) event.estimate = estimate;
    if (action === 'failure') {
      if (duration > 0) event.duration = duration;
      if (estimate > 0) event.estimate = estimate;
      if (policy) event.policy = policy;
    }
    live.control.mutate({ action: 'events', payload: event });
  };
  const advanced = <>
    <label>{t("Ремонт, мин")}<input type="number" min="0" max="100000" value={duration} onChange={event => setDuration(+event.target.value)} title={t("Фактическая длительность известна только симулятору. Ноль означает ручное восстановление.")} /></label>
    <label>{t("Оценка, мин")}<input type="number" min="0" max="100000" value={estimate} onChange={event => setEstimate(+event.target.value)} title={t("Оценка доступна диспетчеру. Ноль означает неизвестную длительность.")} /></label>
    <label>{t("Действие при отказе")}<select value={policy} onChange={event => setPolicy(event.target.value as Policy | '')}>
      <option value="">{t("Из маршрута")}</option><option value="resume">{t("Продолжить")}</option><option value="restart">{t("Перезапустить")}</option>
      <option value="transfer">{t("Переназначить")}</option><option value="scrap">{t("Списать")}</option>
    </select></label>
    <Button type="button" onClick={() => send('estimate')} disabled={disabled || !estimate || !state.phoenix.equipment.some(item => item.id === machine && ['FAILED', 'MAINTENANCE'].includes(item.status))}>Уточнить оценку</Button>
  </>;
  return <form className="toolbar failure-form" onSubmit={event => { event.preventDefault(); send('failure'); }}>
    <label>{t("Устройство")}<select aria-label={t("Устройство отказа")} value={machine} onChange={event => setMachine(event.target.value)}>
      {state.phoenix.equipment.map(item => <option value={item.id} key={item.id}>{item.id} · {item.name}</option>)}
    </select></label>
    {simple ? <details className="failure-options"><summary>Параметры поломки</summary><div className="toolbar">{advanced}</div></details> : advanced}
    <Button type="submit" variant="danger" disabled={disabled}><Zap size={16} /> {simple ? 'Симулировать поломку' : t("Инициировать отказ")}</Button>
    <Button type="button" onClick={() => send('repair')} disabled={disabled || !state.phoenix.equipment.some(item => item.id === machine && ['FAILED', 'MAINTENANCE'].includes(item.status))}>{t("Восстановить")}</Button>
  </form>;
}

function EquipmentList({ equipment, select }: { equipment: Equipment[]; select: (item: Equipment) => void }) {
  return <div className="equipment-list">{equipment.map(item => <button key={item.id} onClick={() => select(item)} className="equipment-line">
    <span><strong>{item.id}</strong><small>{item.name}</small></span><span className="meter"><i style={{ width: (item.utilization * 100) + '%' }} /></span>
    <span className="mono">{percent(item.utilization)}</span>
    <Status value={item.status} />
  </button>)}</div>;
}

function EquipmentInfo({ machine, live }: { machine?: Equipment; live: Live }) {
  const t = useUi();
  if (!machine) return <Empty>{t("Выберите устройство на карте или в списке.")}</Empty>;
  return <><div className="machine-display"><strong>{machine.id} · {machine.name}</strong><Status value={machine.status} /></div>
    <p>{t("Мощность")} {machine.capacity} · Очередь {machine.queue} · Загрузка {percent(machine.utilization)}</p>
    {machine.estimated_repair !== null && <p>Расчётное восстановление на {machine.estimated_repair}-й минуте.</p>}
    {machine.running.map((row, index) => <p key={row.job + row.operation}>{row.job} · {row.operation} · {percent(machine.progress[index])}</p>)}
    {!!machine.history.length && <p>{t("История остановок")} {machine.history.map(item => item.start + '–' + item.end).join(', ')} мин</p>}
    <FailureForm key={machine.id} live={live} selection={machine.id} />
  </>;
}

const eventNames: Record<string, string> = { MACHINE_FAILURE: 'Отказ оборудования', MACHINE_REPAIRED: 'Оборудование восстановлено',
  MACHINE_MAINTENANCE: 'Обслуживание', WORKER_UNAVAILABLE: 'Сотрудник недоступен', MATERIAL_UNAVAILABLE: 'Сырьё недоступно',
  REPAIR_ESTIMATE_UPDATED: 'Оценка ремонта уточнена', REPAIR_ESTIMATE_EXPIRED: 'Ремонт дольше оценки',
  PLAN_APPLIED: 'План применён', RESCHEDULE_COMPLETED: 'План пересчитан', SHIPMENT_DEPARTED: 'Отгрузка', PRODUCT_DISCARDED: 'Партия списана' };

function EventLog({ factory }: { factory: Factory }) {
  const t = useUi();
  const records = factory.events.filter(event => event.type in eventNames).slice(-10).reverse();
  return records.length ? <ol className="events">{records.map(event => <li key={event.id}>
    <time>{event.time}′</time><span>{t(eventNames[event.type])}</span><small>{String(event.payload.resource ?? event.payload.job ?? event.payload.status ?? '')}</small>
  </li>)}</ol> : <Empty>{t("Критических событий пока нет.")}</Empty>;
}

function Explanation({ factory }: { factory: Factory }) {
  const t = useUi();
  const detail = factory.explanation;
  if (!detail) return <Empty>{t("Решение оптимизатора появится после расчёта.")}</Empty>;
  return <div className="explanation">
    <div className="machine-display"><code>{detail.reason}</code><Status value={factory.plan.status} /></div>
    {detail.affected.length > 0 && <p>Затронутые партии {detail.affected.join(', ')}</p>}
    <p>Loss предыдущего допустимого плана {num(detail.previous_feasible_loss)} · Новый Loss {num(detail.new_loss)}</p>
    <p>Цель {num(factory.plan.objective_value)} · Граница {num(factory.plan.best_bound)} · <span title="Расстояние до доказанной границы оптимума">Разрыв {percent(factory.plan.gap)}</span> · {num(factory.plan.elapsed_ms)} мс</p>
    <p>Переназначено на другие устройства {detail.changed_machines ?? 0} · Без назначений {(detail.new_dropped ?? []).join(', ') || '—'}</p>
    {Object.keys(detail.queue_delta ?? {}).length > 0 && <p>Изменение плановой очереди {Object.entries(detail.queue_delta ?? {}).map(([resource, change]) => resource + ' ' + (change > 0 ? '+' : '') + change).join(' · ')}</p>}
    <p>Прогноз затрат {money(detail.previous_metrics.cost)} → {money(detail.new_metrics.cost)} · Взвешенное опоздание {num(detail.previous_metrics.delay)} → {num(detail.new_metrics.delay)}</p>
    {detail.changes.length > 0 && <details><summary>Изменённые операции ({detail.changes.length})</summary><table><thead><tr><th>{t("Операция")}</th><th>{t("До")}</th><th>{t("После")}</th></tr></thead>
      <tbody>{detail.changes.map(item => <tr key={item.job + '/' + item.operation}><td>{item.job} / {item.operation}</td>
        {[item.before, item.after].map((row, index) => <td key={index}>{row ? row.machine + ' · ' + row.start + '–' + row.end : '—'}</td>)}</tr>)}</tbody></table></details>}
    {(detail.job_delta?.length ?? 0) > 0 && <details><summary>Изменения сроков партий</summary>
      <div className="table-scroll"><table><thead><tr><th>Партия</th><th>Дедлайн</th><th>Завершение до → после</th><th>Опоздание до → после</th></tr></thead>
        <tbody>{detail.job_delta?.map(job => <tr key={job.job}><td>{job.job}</td><td>{job.deadline}</td>
          <td>{num(job.before)} → {num(job.after)}</td><td>{num(job.tardiness_before)} → {num(job.tardiness_after)}</td></tr>)}</tbody></table></div></details>}
    {factory.plan.diagnostics.map(item => <p className="muted" key={item}>{item}</p>)}
  </div>;
}

function ProductionProgress({ state }: { state: Simulation }) {
  const t = useUi();
  const option = {
    tooltip: { trigger: 'axis' }, legend: {},
    grid: { top: 38, left: 55, right: 24, bottom: 32 },
    xAxis: { type: 'value', max: state.horizon, name: 'мин' }, yAxis: { type: 'value', name: 'шт.' },
    series: (['baseline', 'phoenix'] as const).map(side => ({ name: side === 'phoenix' ? 'Phoenix' : 'Baseline',
      type: 'line', step: 'end', data: state[side].progress.map(point => [point.time, point.quantity]) })),
  };
  return <Chart option={option} name={t("Выпуск продукции по минутам")} />;
}

export function ComparisonTable({ state }: { state: Simulation }) {
  if (!state.comparison) return null;
  const ordered = {
    plan_rate: 'Выполнение плана', on_time_rate: 'Партии вовремя', on_time_quantity_rate: 'Объём вовремя',
    weighted_tardiness: 'Опоздание с учётом приоритета', total_tardiness: 'Суммарное опоздание',
    max_tardiness: 'Максимальное опоздание', wasted_quantity: 'Списано изделий',
    cost: 'Операционные расходы', economic_loss: 'Расчётные потери', computational_time_ms: 'Время расчёта, мс',
  };
  return <Panel title={state.time >= state.horizon ? 'Итог сравнения' : 'Сравнительный срез'} meta={state.synthetic ? 'Синтетические данные' : 'Импортированные данные'}>
    <div className="table-scroll"><table><thead><tr><th>Фактический показатель</th><th>Baseline</th><th>Phoenix</th><th>Эффект Phoenix</th><th>Относительно baseline</th></tr></thead>
      <tbody>{Object.entries(ordered).map(([key, label]) => {
        const metric = state.comparison?.metrics[key];
        if (!metric) return null;
        const rate = key.endsWith('_rate');
        const format = rate ? percent : key === 'cost' || key === 'economic_loss' ? money : num;
        return <tr key={key}><td>{label}</td><td>{format(metric.baseline)}</td><td>{format(metric.phoenix)}</td>
          <td className={metric.improvement < 0 ? 'negative-value' : metric.improvement > 0 ? 'positive-value' : ''}>
            {rate ? num(metric.improvement * 100, 2) + ' п.п.' : format(metric.improvement)}</td>
          <td>{percent(metric.relative_improvement)}</td></tr>;
      })}</tbody></table></div>
    <p>Партии, восстановленные к сроку {state.comparison.recovered_on_time_jobs.join(', ') || '—'} · Дополнительный своевременный выпуск {state.comparison.net_extra_on_time_quantity} шт.</p>
    {!!state.comparison.lost_on_time_jobs.length && <p>Партии, которые только baseline выполнил вовремя {state.comparison.lost_on_time_jobs.join(', ')}.</p>}
    <p>Статусы расчёта <Status value={state.baseline.plan.status} /> <Status value={state.phoenix.plan.status} /></p>
  </Panel>;
}

export function LivePage({ page, live, scenario, engineer, saveReport }: { page: string; live: Live; scenario?: Scenario; engineer: boolean; saveReport: () => void }) {
  const t = useUi();
  const [machineId, setMachine] = useState<string>();
  const [view, setView] = useState('phoenix');
  const [twinView, setTwinView] = useState<'floor' | 'graph'>('floor');
  const locale = useContext(Language);
  const state = live.state;
  if (!state) return <Empty>{pair(locale, 'Загрузите фабрику, чтобы начать расчёт.', 'Load a factory to calculate its schedule.')}</Empty>;
  const factory = state.phoenix;
  const machine = factory.equipment.find(item => item.id === machineId);
  const selectedFactory = view === 'static' ? state.static_baseline ?? state.baseline : view === 'baseline' ? state.baseline : factory;
  const planView = view === 'initial' ? factory.initial_plan : selectedFactory.plan;
  if (page === 'products') return <Panel title={t("Партии в текущей смене")}><div className="table-scroll"><table><thead><tr>
    {['Партия', 'Статус', 'План, шт.', 'Готово, шт.', 'Списано, шт.', 'Дедлайн', 'Отгрузка'].map(item => <th key={item}>{t(item)}</th>)}
    </tr></thead><tbody>{factory.jobs?.map(item => <tr key={item.job}><td>{item.job}</td><td><Status value={item.status} /></td>
      <td>{item.quantity}</td><td>{item.completed_quantity}</td><td>{item.wasted_quantity}</td><td>{item.deadline} мин</td><td>{item.shipment || '—'}</td>
    </tr>)}</tbody></table></div></Panel>;
  if (page === 'demo') return <>
    <div className="toolbar demo-tools"><LiveControls live={live} /><Button disabled={!document.fullscreenEnabled} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}><Maximize2 size={16} /> {t("Полный экран")}</Button>
      <Button onClick={saveReport}>{t("Сохранить отчёт")}</Button></div>
    <Panel className="demo-fault" title={t("Общее событие для двух фабрик")}><FailureForm key={machineId} live={live} selection={machineId} simple /></Panel>
    <div className="comparison">{(['baseline', 'phoenix'] as const).map(side => {
      const branch = state[side];
      return <Panel key={side} title={side === 'phoenix' ? 'PHOENIX FACTORY' : 'BASELINE FACTORY'} meta={engineer ? <Status value={branch.plan.status} /> : side === 'baseline' ? 'Обычное планирование' : 'Адаптивное планирование'}>
        <small className="metric-basis">Факт · {branch.execution === 'operational' ? 'с задержкой применения' : 'мгновенное применение'}</small>
        <FactoryKpis factory={branch} baseline={side === 'phoenix' ? state.baseline : undefined} demo />
        <FactoryFloor factory={branch} time={state.time} scenario={scenario} topology={state.topology} selectMachine={setMachine} compact />
        <div className="forecast-strip"><strong>Прогноз</strong>{branch.actual.forecast_valid ? <>
          <span>Выполнение {percent(branch.plan.metrics.plan_rate)}</span>
          <span>Объём вовремя {percent(branch.plan.metrics.on_time_quantity_rate)}</span>
          <span>Потери {money(branch.plan.metrics.economic_loss)}</span>
        </> : <span>Допустимый актуальный прогноз отсутствует</span>}</div>
        <details><summary>Расписание фабрики</summary><Gantt rows={branch.plan.schedule} machines={branch.equipment} horizon={state.horizon}
          time={state.time} blocked={branch.blocks} jobs={scenario?.jobs} factory={branch} compact /></details>
        {engineer && <><details><summary>{t("Оборудование и очереди")}</summary>
          <table><thead><tr><th>{t("Ресурс")}</th><th>{t("Статус")}</th><th>{t("В работе")}</th><th>{t("Очередь")}</th></tr></thead><tbody>
            {branch.equipment.map(item => <tr key={item.id}><td>{item.id}</td><td><Status value={item.status} /></td>
              <td>{item.running.map(row => row.job).join(', ') || '—'}</td><td>{item.queue}</td></tr>)}
          </tbody></table>
        </details></>}<EventLog factory={branch} />
      </Panel>;
    })}</div>
    {engineer && <Panel title="Последнее решение Phoenix"><Explanation factory={factory} /></Panel>}
    {state.time === state.horizon && <div className="demo-result" aria-live="polite">
      <Panel title="Смена завершена" meta={state.synthetic ? 'Синтетические данные' : 'Импортированные данные'}>
        <p>{scenario?.name} · {scenario?.jobs.length ?? factory.jobs.length} партий · {state.horizon} мин</p>
        <p>Стратегии {state.baseline.plan.algorithm.toUpperCase()} / {factory.plan.algorithm.toUpperCase()} · Последний расчёт PHOENIX {num(factory.plan.elapsed_ms)} мс.</p>
      </Panel><ComparisonTable state={state} />
    </div>}
    <Panel title={t("Сравнение по фактическому выпуску")} meta={<ArrowDownUp size={16} />}><ProductionProgress state={state} />
      <p>Разница в экономических потерях {money((state.baseline.actual.economic_loss ?? 0) - (factory.actual.economic_loss ?? 0))}</p>
    </Panel></>;
  if (page === 'schedule') return <><LiveControls live={live} />
    <Panel title={t("Операции по оборудованию")} meta={<div className="segments">
      {[['initial', 'Исходный'], ['static', 'Статический'], ['baseline', 'Baseline'], ['phoenix', 'Phoenix']].map(([value, label]) => <Button key={value} variant={view === value ? 'primary' : 'subtle'} onClick={() => setView(value)}>{t(label)}</Button>)}
    </div>}><Gantt rows={planView.schedule} machines={view === 'initial' ? (scenario?.machines ?? factory.equipment) : selectedFactory.equipment} jobs={scenario?.jobs} horizon={state.horizon}
      time={state.time} blocked={view === 'initial' ? {} : selectedFactory.blocks} factory={view === 'initial' ? undefined : selectedFactory} /></Panel>
    <Panel title={t("Решение оптимизатора")}><Explanation factory={factory} /></Panel>
  </>;
  if (page === 'twin') return <><LiveControls live={live} /><Panel title={t("Маршрут производства")} meta={<div className="segments">
      <Button variant={twinView === 'floor' ? 'primary' : 'subtle'} onClick={() => setTwinView('floor')}>Производственный цех</Button>
      <Button variant={twinView === 'graph' ? 'primary' : 'subtle'} onClick={() => setTwinView('graph')}>Граф зависимостей</Button></div>}>
    {twinView === 'graph' ? <Suspense fallback={<div className="flow-host" aria-busy="true" />}><FactoryMap graph={state.topology} equipment={factory.equipment} onSelect={setMachine} /></Suspense>
      : <FactoryFloor factory={factory} time={state.time} scenario={scenario} topology={state.topology} selectMachine={setMachine} />}</Panel>
    <div className="two-up"><Panel title={t("Устройство")}><EquipmentInfo machine={machine} live={live} /></Panel>
      <Panel title={t("Альтернативные назначения")}><details><summary>{t("Маршруты с альтернативами")}</summary>
        {Object.entries(state.topology.alternatives).map(([key, choices]) => <p key={key}>{key} · {choices.join(', ')}</p>)}</details>
      <p>Участок с наибольшей посреднической центральностью {state.topology.nodes.slice().sort((a, b) => b.centrality - a.centrality)[0]?.id ?? '—'}.</p></Panel></div></>;
  if (page === 'equipment') return <div className="two-up"><Panel title={t("Состояние оборудования")}><EquipmentList equipment={factory.equipment} select={item => setMachine(item.id)} /></Panel>
    <Panel title={t("Параметры устройства")}><EquipmentInfo machine={machine} live={live} /></Panel></div>;
  if (page === 'workforce') return <Panel title={t("Матрица навыков и загрузка")}><div className="table-scroll"><table><thead><tr>
    {['Сотрудник', ...[...new Set(factory.workforce.flatMap(worker => Object.keys(worker.skills)))], 'Загрузка', 'Простой', 'Сверхурочные'].map(item => <th key={item}>{t(item)}</th>)}</tr></thead><tbody>
    {factory.workforce.map(worker => <tr key={worker.id}><td>{worker.id} · {worker.name}</td>
      {[...new Set(factory.workforce.flatMap(item => Object.keys(item.skills)))].map(skill => <td key={skill}>{worker.skills[skill] ?? '—'}</td>)}
      <td>{percent(worker.utilization)}</td><td>{worker.idle_minutes} мин</td><td>{worker.overtime_minutes} мин</td></tr>)}</tbody></table></div></Panel>;
  if (!engineer) return <>
    <LiveControls live={live} />
    <FactoryKpis factory={factory} baseline={state.baseline} />
    <div className="overview-grid">
      <Panel title={pair(locale, 'Карта производства', 'Production map')}><FactoryFloor factory={factory} time={state.time} scenario={scenario} topology={state.topology} selectMachine={setMachine} compact /></Panel>
      <Panel title={t("Критические события")}><EventLog factory={factory} /><EquipmentList equipment={factory.equipment} select={item => setMachine(item.id)} /></Panel>
      <Panel title="Последнее решение PHOENIX"><p>{factory.explanation
        ? 'Операций переназначено: ' + (factory.explanation.changed_machines ?? 0) + '. Изменения можно проверить в расписании.'
        : 'Новое решение появится после пересчёта.'}</p>
        <Button asChild><a href="#schedule">Открыть расписание</a></Button>
      </Panel>
      {machine && <Panel className="wide" title={t("Выбранное устройство")}><EquipmentInfo machine={machine} live={live} /></Panel>}
    </div>
    <div className="two-up"><Panel title="Ожидаемый результат смены">
      {factory.actual.forecast_valid ? <><p>Выполнение плана <strong>{percent(factory.plan.metrics.plan_rate)}</strong> · Объём к сроку <strong>{percent(factory.plan.metrics.on_time_quantity_rate)}</strong></p>
        <p>Расчётные потери {money(factory.plan.metrics.economic_loss)}</p></> : <p>Актуальный прогноз недоступен. Проверьте состояние оборудования и запас рабочего времени.</p>}
      {(factory.actual.open_overdue_jobs ?? 0) > 0 && <p>Просроченные партии в работе или очереди {factory.actual.open_overdue_jobs}.</p>}
    </Panel><Panel title="Действия диспетчера">
      {(factory.actual.failed_machines ?? 0) > 0 ? <p>Уточните оценку ремонта у ответственного за оборудование и обновите её в цифровом двойнике.</p> :
        <p>Проверьте достижимость дедлайнов в диагностике и сравните фактическое исполнение после смены.</p>}
      <div className="toolbar"><Button asChild><a href="#diagnostics">Диагностика сроков</a></Button><Button asChild><a href="#impact">Расчёт окупаемости</a></Button></div>
    </Panel></div>
    {state.time === state.horizon ? <ComparisonTable state={state} /> : <Panel title="Выполнение плана"><ProductionProgress state={state} /></Panel>}
  </>;
  return <>
    <LiveControls live={live} />
    <FactoryKpis factory={factory} baseline={state.baseline} />
    <div className="overview-grid">
      <Panel title={pair(locale, 'Карта производства', 'Production map')} meta={<FactoryIcon size={17} />}><Suspense fallback={<div className="flow-host" aria-busy="true" />}><FactoryMap graph={state.topology} equipment={factory.equipment} onSelect={setMachine} /></Suspense></Panel>
      <Panel title={pair(locale, 'Оборудование', 'Equipment')} meta={<span className="muted mono">{factory.actual.running_machines} в работе · {factory.actual.failed_machines} отказов</span>}>
        <EquipmentList equipment={factory.equipment} select={item => setMachine(item.id)} />
      </Panel>
      {machine && <Panel className="wide" title={t("Выбранное устройство")} meta={<Button onClick={() => setMachine(undefined)}>{t("Закрыть")}</Button>}><EquipmentInfo machine={machine} live={live} /></Panel>}
      <Panel className="wide" title={pair(locale, 'Текущее расписание', 'Current schedule')} meta={<Status value={factory.plan.status} />}>
        <Gantt rows={factory.plan.schedule} machines={factory.equipment} horizon={state.horizon} time={state.time} blocked={factory.blocks} jobs={scenario?.jobs} factory={factory} compact />
      </Panel>
      <Panel title={t("Последнее решение")}><Explanation factory={factory} /></Panel>
      <Panel title={t("Критические события")} meta={<CircleAlert size={16} />}><EventLog factory={factory} /></Panel>
      <Panel title={t("Выполнение плана")}><ProductionProgress state={state} /></Panel>
      <Panel title={t("Отгрузки")}><div className="table-scroll"><table><thead><tr><th>{t("Отгрузка")}</th><th>{t("Партия")}</th><th>{t("Минута")}</th><th>{t("Готовность")}</th></tr></thead><tbody>
        {factory.events.filter(event => event.type === 'SHIPMENT_DEPARTED').map(event => <tr key={event.id}><td>{String(event.payload.shipment)}</td><td>{String(event.payload.job)}</td><td>{event.time}</td><td>{t(event.payload.completed ? 'Готово' : 'Ожидается')}</td></tr>)}
      </tbody></table></div></Panel>
    </div>
  </>;
}

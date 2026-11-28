import { usePositionTransition } from '../brand/usePositionTransition';
import { batchColor } from '../components/FactoryFloor';
import { useUi } from '../i18n';
import { useRef, useState } from 'react';
import { Button, Empty, num, Panel } from '../components/ui';
import type { Assignment, Factory, Job, Machine, Window } from '../types/model';

type Props = { rows: Assignment[]; machines: Machine[]; horizon: number; time?: number; blocked?: Record<string, Window[]>; jobs?: Job[]; factory?: Factory; compact?: boolean };
export function Gantt({ rows, machines, horizon, time, blocked = {}, jobs = [], factory, compact }: Props) {
  const t = useUi();
  const timeline = useRef<HTMLDivElement>(null);
  usePositionTransition(timeline);
  const [machine, setMachine] = useState('');
  const [product, setProduct] = useState('');
  const [zoom, setZoom] = useState(1);
  const [selectedKey, select] = useState<string>();
  const [deadlines, setDeadlines] = useState(false);
  const position = (minute: number) => (100 * minute / Math.max(1, horizon)) + '%';
  const labels = Array.from({ length: 7 }, (_, index) => Math.round(horizon * index / 6));
  const visible = machines.filter(item => !machine || item.id === machine);
  const done = new Set(factory?.completed.map(row => row.job + '/' + row.operation));
  const active = new Set(factory?.running.map(row => row.job + '/' + row.operation));
  const jobOf = (id: string) => jobs.find(job => job.id === id);
  const liveRows = new Map<string, Assignment>();
  const rowKey = (row: Assignment) => row.job + '/' + row.operation;
  for (const row of rows) {
    if (!factory || time === undefined || row.start >= time || done.has(rowKey(row)) || active.has(rowKey(row))) liveRows.set(rowKey(row), row);
  }
  if (factory) for (const row of [...factory.completed, ...factory.running]) liveRows.set(rowKey(row), row);
  const displayed = [...liveRows.values()].filter(row => !product || jobOf(row.job)?.product === product)
    .sort((a, b) => a.start - b.start || a.machine.localeCompare(b.machine));
  const selected = selectedKey ? liveRows.get(selectedKey) : undefined;
  const marks = [...new Set(jobs.filter(job => !product || job.product === product).map(job => job.deadline))].filter(deadline => deadline <= horizon);
  return <>
    {!compact && <div className="toolbar gantt-toolbar">
      <label>{t("Оборудование")}<select value={machine} onChange={event => setMachine(event.target.value)}><option value="">{t("Все устройства")}</option>{machines.map(item => <option key={item.id}>{item.id}</option>)}</select></label>
      <label>{t("Продукт")}<select value={product} onChange={event => setProduct(event.target.value)}><option value="">{t("Все продукты")}</option>{[...new Set(jobs.map(job => job.product))].map(item => <option key={item}>{item}</option>)}</select></label>
      <label>{t("Масштаб")} <input aria-label={t("Масштаб")} type="range" min="1" max="4" step=".5" value={zoom} onChange={event => setZoom(+event.target.value)} /></label>
      <label className="inline"><input type="checkbox" checked={deadlines} onChange={event => setDeadlines(event.target.checked)} /> {t("Дедлайны")}</label>
    </div>}
    {!liveRows.size && <Empty>{t("Нет допустимых операций для отображения")}</Empty>}
    <div className="gantt-scroll" ref={timeline}><div className={'gantt ' + (compact ? 'compact' : '')} style={{ minWidth: (compact ? 400 : 590) * zoom }}>
      <div className="gantt-row gantt-head"><div>{t("Ресурс")}</div><div className="track">{labels.map((label, index) => <span key={index} className="tick-label" style={{ left: position(label) }}>{label}′</span>)}</div></div>
      {visible.map(item => <div className="gantt-row" key={item.id}>
        <span title={item.name} className="resource-label">{item.id}</span>
        <div className="track" style={{ height: 31 + (item.capacity > 1 ? Math.min(5, item.capacity - 1) * 13 : 0) }}>
          {labels.map((label, index) => <i key={index} className="gridline" style={{ left: position(label) }} />)}
          {deadlines && marks.map(value => <i key={value} title={t('Дедлайн') + ' ' + value} className="deadline-line" style={{ left: position(value) }} />)}
          {[...((item as Partial<import('../types/model').Equipment>).history ?? []), ...(blocked[item.id] ?? [])].map((entry, index) =>
            <i key={index} title={t('Недоступно') + ' ' + entry.start + '–' + entry.end} className="blocked" style={{ left: position(entry.start), width: position(entry.end - entry.start) }} />)}
          {(() => {
            const ends: number[] = [];
            return displayed.filter(row => row.machine === item.id).map(row => {
              let lane = ends.findIndex(end => end <= row.start);
              if (lane === -1) lane = ends.length;
              ends[lane] = row.end;
              const key = row.job + '/' + row.operation;
              const job = jobOf(row.job);
              const overdue = job && row.end > job.deadline;
              return <button type="button" key={key} data-position-key={key} title={key + ' · ' + row.start + '–' + row.end}
                className={'gantt-block ' + (active.has(key) ? 'active' : done.has(key) ? 'done' : 'future') + (overdue ? ' late' : '')}
                onClick={() => select(key)} style={{ '--batch-color': batchColor(row.job), left: position(row.start), width: position(row.end - row.start), top: 5 + Math.min(lane, 5) * 13 } as React.CSSProperties}>{row.job.replace('J-', '')}</button>;
            });
          })()}
          {factory?.aborted.filter(row => row.assignment.machine === item.id && row.stop > row.assignment.start).map((row, index) => <i key={index} className="aborted" title={'Прервано · ' + row.assignment.job} style={{ left: position(row.assignment.start), width: position(row.stop - row.assignment.start) }} />)}
          {time !== undefined && <i className="clockline" style={{ left: position(time) }} />}
        </div>
      </div>)}
    </div></div>
    {selected && <Panel title={selected.job + ' / ' + selected.operation} meta={<Button onClick={() => select(undefined)}>{t("Закрыть")}</Button>}>
      <p>{jobOf(selected.job)?.name} · {selected.machine} · {selected.start}–{selected.end} мин · {selected.workers.join(', ') || t('Без выделенного персонала')}</p>
      {jobOf(selected.job) && <p>{t("Приоритет")} {jobOf(selected.job)?.priority} · Объём {num(jobOf(selected.job)?.quantity)} · Дедлайн {jobOf(selected.job)?.deadline} мин</p>}
    </Panel>}
  </>;
}

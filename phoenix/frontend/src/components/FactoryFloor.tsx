import { useId, useRef, useState, type PointerEvent } from 'react';
import { ArrowRight, CircleAlert, Layers3, Maximize2, Package, ZoomIn, ZoomOut } from 'lucide-react';
import illustrations from '../../../branding/factory-illustrations.svg?no-inline';
import { usePositionTransition } from '../brand/usePositionTransition';
import { useUi } from '../i18n';
import { Button, percent, Status } from './ui';
import type { Factory, Graph, Scenario } from '../types/model';

const stages: Record<string, string> = {
  warehouse: 'Склад сырья', preparation: 'Подготовка', mixing: 'Замешивание', forming: 'Формование',
  baking: 'Печи', cooling: 'Охлаждение', decorating: 'Декор', packing: 'Упаковка', shipping: 'Отгрузка', buffer: 'Буфер',
};
const order = Object.keys(stages);
const batchColors = ['--chart-phoenix', '--chart-alternate', '--chart-secondary', '--chart-baseline'] as const;

export function batchColor(id: string) {
  let sum = 0;
  for (const character of id) sum = sum * 31 + character.charCodeAt(0) | 0;
  return 'var(' + batchColors[Math.abs(sum) % batchColors.length] + ')';
}

const stationPositions: Record<string, readonly [number, number]> = {
  warehouse: [110, 144], preparation: [200, 100], mixing: [290, 55], forming: [199, 188],
  baking: [288, 143], cooling: [378, 99], decorating: [288, 230], packing: [377, 185], shipping: [467, 142],
};

function FloorScene({ factory, topology, selectMachine }: {
  factory: Factory; topology?: Graph; selectMachine: (id: string) => void;
}) {
  const t = useUi();
  const sceneId = useId();
  const stations = Object.entries(stationPositions);
  const byStage = new Map(stations.map(([stage]) => [stage, factory.equipment.filter(machine => machine.stage === stage)]));
  const outgoing = new Set(factory.explanation?.changes.filter(change => change.before && change.after && change.before.machine !== change.after.machine).map(change => change.after?.machine));
  const offline = (stage: string) => byStage.get(stage)?.some(machine => machine.status === 'FAILED');
  const stationMachine = (stage: string) => {
    const machines = byStage.get(stage) ?? [];
    return machines.find(machine => machine.status === 'FAILED') ?? machines[0];
  };
  return <figure className="floor-scene">
    <svg viewBox="0 22 620 315" role="group" aria-label={t('Изометрическая схема фабрики')}>
      <path className="scene-base" d="M45 182 303 51 582 188v22L321 343 45 206Z" />
      <path className="scene-deck" d="M45 182 303 51 582 188 321 323Z" />
      {topology?.edges.map(({ source, target }) => {
        const a = stationPositions[source], b = stationPositions[target];
        if (!a || !b) return null;
        const alternate = byStage.get(target)?.some(machine => outgoing.has(machine.id));
        return <path key={source + target} className={offline(source) || offline(target) ? 'scene-route halted' : alternate ? 'scene-route reassigned' : 'scene-route'}
          d={`M${a[0] + 28} ${a[1] + 40} L${b[0] + 28} ${b[1] + 40}`} />;
      })}
      {stations.map(([stage]) => {
        const machine = stationMachine(stage);
        if (!machine) return null;
        const queue = (byStage.get(stage) ?? []).reduce((total, item) => total + item.queue, 0);
        return <desc key={stage} id={sceneId + stage + '-status'}>{machine.id + (offline(stage) ? ' · Отказ' : '') + ' · Очередь ' + queue}</desc>;
      })}
      {stations.map(([stage, [x, y]]) => {
        const equipment = byStage.get(stage)!;
        const selected = stationMachine(stage);
        const active = equipment.some(machine => machine.running.length);
        const queue = equipment.reduce((total, machine) => total + machine.queue, 0);
        return <g key={stage} transform={`translate(${x} ${y})`} className={'scene-station' + (offline(stage) ? ' halted' : active ? ' active' : '')}>
          <path className="scene-pad" d="m-15 50 43-22 48 23-44 24Z" />
          <use href={illustrations + '#' + stage} x="3" y="-5" width="53" height="60" />
          {queue > 0 && <g transform="translate(56 42)" className="scene-queue" aria-hidden="true">
            <circle r="10" /><text y="3.5" textAnchor="middle">{queue}</text>
          </g>}
          {offline(stage) && <g transform="translate(50 6)" className="scene-alert" aria-hidden="true">
            <circle r="9" /><text y="4" textAnchor="middle">!</text>
          </g>}
          {selected ? <foreignObject x="-24" y="55" width="104" height="22">
            <button className="scene-select" aria-describedby={sceneId + stage + '-status'} onClick={() => selectMachine(selected.id)}>
              {t(stages[stage])}
            </button>
          </foreignObject> : <text className="scene-label" x="28" y="69" textAnchor="middle">{t(stages[stage])}</text>}
        </g>;
      })}
    </svg>
    <figcaption>{t('Схема участков. Выберите оборудование или партию ниже для просмотра деталей.')}</figcaption>
  </figure>;
}

export function FactoryFloor({ factory, time, scenario, topology, compact = false, selectMachine }: {
  factory: Factory; time: number; scenario?: Scenario; topology?: Graph; compact?: boolean; selectMachine: (id: string) => void;
}) {
  const t = useUi();
  const [zoom, setZoom] = useState(1);
  const [selected, select] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const placementKey = useRef<HTMLDivElement>(null);
  usePositionTransition(placementKey);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const label = useId();
  const groups = [...new Set(factory.equipment.map(machine => machine.stage))].sort((a, b) => {
    const rank = (stage: string) => order.includes(stage) ? order.indexOf(stage) : order.length;
    return rank(a) - rank(b);
  });
  const job = scenario?.jobs.find(row => row.id === selected);
  const jobState = factory.jobs?.find(row => row.job === selected);
  const queues = factory.floor?.machine_queues ?? {};
  const queue = Object.values(queues).flat().find(item => item.job === selected);
  const uses = factory.running.filter(row => row.job === selected);
  const failed = new Set(factory.equipment.filter(machine => machine.status === 'FAILED').map(machine => machine.id));
  const alternatives = new Set(Object.values(topology?.alternatives ?? {}).filter(choices => choices.some(id => failed.has(id))).flat());
  const reassigned = new Set(factory.explanation?.changes.filter(change => change.before && change.after && change.before.machine !== change.after.machine).map(change => change.after?.machine));
  const shipped = new Set(factory.events.filter(event => event.type === 'SHIPMENT_DEPARTED' && event.payload.completed).map(event => String(event.payload.job)));
  const token = (id: string, key: string, progress?: number) => (
    <button key={key} data-position-key={key} className={'batch-token ' + (selected === id ? 'selected' : '')}
      aria-pressed={selected === id} onClick={() => select(id)} title={id} style={{ '--batch-color': batchColor(id) } as React.CSSProperties}>
      <Package size={12} />{id}{progress !== undefined && <span>{percent(progress)}</span>}
    </button>
  );
  const glyph = (stage: string) => <svg className="bay-glyph" viewBox="0 0 64 72" aria-hidden="true"><use href={illustrations + '#' + (order.includes(stage) && stage !== 'buffer' ? stage : 'packing')} /></svg>;
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    event.currentTarget.scrollLeft = drag.current.left + drag.current.x - event.clientX;
    event.currentTarget.scrollTop = drag.current.top + drag.current.y - event.clientY;
  };

  return <div className={'floor' + (compact ? ' compact-floor' : '')} ref={root}>
    <div className="floor-toolbar">
      <span id={label}><Layers3 size={15} /> {t("Производственные участки")} · {time} мин</span>
      <div>
        <Button aria-label="Уменьшить фабрику" disabled={zoom <= .75} onClick={() => setZoom(x => x - .25)}><ZoomOut size={16} /></Button>
        <Button aria-label="Увеличить фабрику" disabled={zoom >= 2} onClick={() => setZoom(x => x + .25)}><ZoomIn size={16} /></Button>
        {!compact && document.fullscreenEnabled && <Button aria-label="Полный экран фабрики" onClick={() => {
          const action = document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen();
          void action?.catch(() => undefined);
        }}><Maximize2 size={16} /></Button>}
      </div>
    </div>
    {!compact && <FloorScene factory={factory} topology={topology} selectMachine={selectMachine} />}
    <div className="floor-viewport" ref={viewport} tabIndex={0} role="region" aria-labelledby={label}
      onPointerDown={event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('button')) return;
        drag.current = { x: event.clientX, y: event.clientY, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}>
      <div className="factory-bays" ref={placementKey} style={{ minWidth: (compact ? 410 : 570) * zoom }}>
        <section className="factory-bay"><header>{glyph('warehouse')}<strong>{stages.warehouse}</strong><ArrowRight size={14} /></header>
          {!compact && scenario?.materials.map(material => <small key={material.id}>{material.id} · начальный запас {material.quantity}</small>)}
        </section>
        {groups.map(stage => {
          const equipment = factory.equipment.filter(machine => machine.stage === stage);
          return <section className={'factory-bay' + (equipment.some(machine => failed.has(machine.id)) ? ' affected-bay' : '')} key={stage}>
            <header>{glyph(stage)}<strong>{t(stages[stage] ?? stage)}</strong><ArrowRight size={14} /></header>
            {equipment.map(machine => <div className={'floor-machine ' + machine.status.toLowerCase() + (reassigned.has(machine.id) ? ' reassigned' : '')} key={machine.id}>
              <button className="floor-machine-title" onClick={() => selectMachine(machine.id)} title={machine.name}>
                <code>{failed.has(machine.id) && <CircleAlert size={11} />}{machine.id}</code><Status value={machine.status} />
              </button>
              {alternatives.has(machine.id) && !failed.has(machine.id) && !compact && <small>Допустимая альтернатива</small>}
              <div className="floor-tokens">
                {machine.running.map((row, i) => token(row.job, row.job + row.operation, machine.progress[i]))}
                {(queues[machine.id] ?? []).map(row => token(row.job, row.job + row.operation))}
                {!compact && !machine.running.length && !(queues[machine.id] ?? []).length && <small>Очередь пуста</small>}
              </div>
            </div>)}
          </section>;
        })}
        {(!compact || !!factory.floor?.buffer.length) && <section className="factory-bay"><header>{glyph('buffer')}<strong>{stages.buffer}</strong></header>
          <div className="floor-tokens">{factory.floor?.buffer.map(row => token(row.job, row.job + row.operation))}</div>
          {!factory.floor?.buffer.length && <small>Готовых операций без назначения нет</small>}
        </section>}
        <section className="factory-bay"><header>{glyph('shipping')}<strong>{stages.shipping}</strong></header>
          <div className="floor-tokens">{[...shipped].map(id => token(id, id))}</div>
          {!shipped.size && <small>Отправленных партий пока нет</small>}
        </section>
      </div>
    </div>
    {selected && <aside className="floor-selection" aria-label="Выбранная партия"><strong>{selected} {job?.name}</strong>
      {jobState && <Status value={jobState.status} />}
      {job && <span>{job.quantity} шт. · дедлайн {job.deadline} мин · приоритет {job.priority}</span>}
      {uses.length > 0 && <span>{uses.map(row => row.machine + ' · осталось ' + Math.max(0, row.end - time) + ' мин').join(', ')}</span>}
      {queue && <span>{queue.operation} {queue.from.length ? ' · из ' + queue.from.join(', ') : ''}</span>}
      <Button onClick={() => select('')}>{t("Закрыть")}</Button>
    </aside>}
    <p className="muted floor-caption">Участки показаны по ходу производства. Назначения партий и очереди обновляются по событиям симуляции.</p>
  </div>;
}

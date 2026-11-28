import { useUi } from '../i18n';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Save, Upload } from 'lucide-react';
import { download, request } from '../api/client';
import { RouteGraph } from '../components/FactoryMap';
import { Button, Empty, ErrorBox, Panel } from '../components/ui';
import type { ExternalEvent, ExternalType, Job, Machine, Operation, Scenario, ScenarioRow, Worker } from '../types/model';

const events: ExternalType[] = ['MACHINE_FAILURE', 'REPAIR_ESTIMATE_UPDATED', 'MACHINE_REPAIRED', 'MACHINE_MAINTENANCE', 'WORKER_UNAVAILABLE', 'MATERIAL_UNAVAILABLE'];
const unique = (prefix: string) => prefix + '-' + crypto.randomUUID().slice(0, 8);

function csvLine(fields: string[]) {
  return fields.map(field => '"' + field.replaceAll('"', '""') + '"').join(',');
}
function parseCsv(source: string) {
  const rows: string[][] = [];
  let row: string[] = [], value = '', quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const current = source[i];
    if (current === '"') {
      if (quoted && source[i + 1] === '"') { value += '"'; i += 1; }
      else quoted = !quoted;
    } else if (!quoted && (current === ',' || current === '\n')) {
      row.push(value); value = '';
      if (current === '\n') { rows.push(row); row = []; }
    } else if (current !== '\r' || quoted) value += current;
  }
  if (quoted) throw new Error('CSV содержит незакрытое поле.');
  if (row.length || value) rows.push([...row, value]);
  return rows;
}
function exportScenarioCsv(scenario: Scenario) {
  const { machines, workers, materials, jobs, events, ...config } = scenario;
  const rows: string[][] = [
    ['scenario', '', 'factory', JSON.stringify({ ...config, units: { time: 'minute', quantity: 'unit', currency: 'UZS' } })],
    ...machines.map(machine => ['machine', '', machine.id, JSON.stringify(machine)]),
    ...workers.map(worker => ['worker', '', worker.id, JSON.stringify(worker)]),
    ...materials.map(material => ['material', '', material.id, JSON.stringify(material)]),
    ...jobs.flatMap(job => {
      const { operations, ...data } = job;
      return [['job', '', job.id, JSON.stringify(data)],
        ...operations.map(operation => ['operation', job.id, operation.id, JSON.stringify(operation)])];
    }),
    ...events.map((event, index) => ['event', '', String(index + 1), JSON.stringify(event)]),
  ];
  const href = URL.createObjectURL(new Blob(['entity,owner,id,payload\n' + rows.map(csvLine).join('\n')], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href, download: 'phoenix-factory.csv' }).click();
  URL.revokeObjectURL(href);
}

interface Quality { valid: boolean; errors: number; warnings: number; scenario: Scenario | null; issues: { severity: string; code: string; location: string; message: string }[] }
function saveCsv(jobs: Job[]) {
  const data = 'id,name,job_json\n' + jobs.map(job => csvLine([job.id, job.name, JSON.stringify(job)])).join('\n');
  const href = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href, download: 'phoenix-jobs.csv' }).click();
  URL.revokeObjectURL(href);
}
function NumberField({ name, value, set, min = 0 }: { name: string; value: number; set: (value: number) => void; min?: number }) {
  return <label>{name}<input type="number" min={min} value={value} onChange={event => set(+event.target.value)} /></label>;
}

function ObjectEditor<T>({ title, value, update }: { title: string; value: T; update: (value: T) => void }) {
  const t = useUi();
  const [edited, setEdited] = useState<string>();
  const [error, setError] = useState<unknown>();
  return <details className="editor"><summary>{title}</summary>
    <textarea spellCheck={false} rows={11} value={edited ?? JSON.stringify(value, null, 2)} onChange={event => setEdited(event.target.value)} />
    <Button onClick={() => {
      try {
        const parsed: unknown = JSON.parse(edited ?? JSON.stringify(value));
        if (Array.isArray(value) ? !Array.isArray(parsed) : parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid JSON structure');
        }
        update(parsed as T);
        setEdited(undefined);
        setError(undefined);
      }
      catch (problem) { setError(problem); }
    }}>{t("Применить JSON")}</Button><ErrorBox error={error} />
  </details>;
}

export function Builder({ mode, initial, row, onSave }: { mode: string; initial?: Scenario; row?: ScenarioRow; onSave: (row: ScenarioRow) => void }) {
  const t = useUi();
  if (!initial || !row) return <Empty>{t("Выберите сценарий для редактирования.")}</Empty>;
  return <Editor key={row.id + ':' + row.version} mode={mode} initial={initial} row={row} onSave={onSave} />;
}
function Editor({ mode, initial, row, onSave }: { mode: string; initial: Scenario; row: ScenarioRow; onSave: (row: ScenarioRow) => void }) {
  const t = useUi();
  const [draft, setDraft] = useState(initial);
  const [jobId, setJob] = useState(initial.jobs[0]?.id);
  const [error, setError] = useState<unknown>();
  const query = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: (copy: boolean) => request<{ id: string; version: number; scenario: Scenario }>('/scenarios', 'POST',
      { id: !copy && !row.preset ? row.id : undefined, scenario: draft }),
    onSuccess: async record => {
      await query.invalidateQueries({ queryKey: ['scenarios'] });
      onSave({ id: record.id, version: record.version, name: record.scenario.name, synthetic: record.scenario.synthetic, preset: false });
    },
  });
  const field = <K extends keyof Scenario>(key: K, value: Scenario[K]) => setDraft(old => ({ ...old, [key]: value }));
  const job = draft.jobs.find(item => item.id === jobId) ?? draft.jobs[0];
  const revise = (item: Job) => field('jobs', draft.jobs.map(current => current.id === job.id ? item : current));
  const changeOperation = (index: number, op: Operation) => revise({ ...job, operations: job.operations.map((item, i) => i === index ? op : item) });
  const addJob = () => {
    const id = unique('J');
    field('jobs', [...draft.jobs, { id, name: 'Новая партия', product: 'new', quantity: 12, priority: 1, release: 0,
      deadline: draft.horizon, unit_price: 0, unit_cost: 0, unit_margin: 0, late_fee_per_minute: 0,
      operations: [{ id: 'work', name: 'Операция', predecessors: [], modes: [{ machine: draft.machines[0]?.id, duration: 10, load: 1 }], interruption: 'transfer' }],
    }]);
    setJob(id);
  };
  const [quality, setQuality] = useState<Quality>();
  const readFile = async (selected?: File) => {
    if (!selected) return;
    try {
      const contents = await selected.text();
      const csv = selected.name.toLowerCase().endsWith('.csv');
      if (csv && parseCsv(contents)[0]?.includes('job_json')) {
        const [headers, ...rows] = parseCsv(contents);
        const index = headers.indexOf('job_json');
        const imported = rows.map(line => JSON.parse(line[index]) as Job);
        const merged = new Map(draft.jobs.map(item => [item.id, item]));
        imported.forEach(item => merged.set(item.id, item));
        const checked = await request<Scenario>('/scenarios/validate', 'POST', { ...draft, jobs: [...merged.values()] });
        field('jobs', checked.jobs);
        setQuality(undefined);
      } else {
        const report = await request<Quality>('/scenarios/import', 'POST', { format: csv ? 'csv' : 'json', source: contents });
        setQuality(report);
        if (report.valid && report.scenario) setDraft(report.scenario);
      }
      setError(undefined);
    } catch (problem) { setError(problem); }
    if (file.current) file.current.value = '';
  };
  const addEvent = () => field('events', [...draft.events, {
    time: Math.min(10, draft.horizon), type: 'MACHINE_FAILURE', resource: draft.machines[0]?.id, duration: 25, estimate: 20,
  }]);
  const eventFields = (item: ExternalEvent, index: number) => {
    const resourceList = item.type === 'WORKER_UNAVAILABLE' ? draft.workers : item.type === 'MATERIAL_UNAVAILABLE' ? draft.materials : draft.machines;
    const update = (changes: Partial<ExternalEvent>) => field('events', draft.events.map((value, i) => i === index ? { ...value, ...changes } : value));
    return <div className="toolbar editor-row" key={index}>
      <label>{t("Событие")}<select value={item.type} onChange={event => {
        const type = event.target.value as ExternalType;
        update({ type, resource: (type === 'WORKER_UNAVAILABLE' ? draft.workers : type === 'MATERIAL_UNAVAILABLE' ? draft.materials : draft.machines)[0]?.id ?? '' });
      }}>{events.map(type => <option key={type}>{type}</option>)}</select></label>
      <label>{t("Ресурс")}<select value={item.resource} onChange={event => update({ resource: event.target.value })}>
        {resourceList.map(value => <option key={value.id}>{value.id}</option>)}</select></label>
      <NumberField name={t("Минута")} value={item.time} set={value => update({ time: value })} />
      <NumberField name={t("Длительность")} value={item.duration ?? 0} set={value => update({ duration: value || undefined })} />
      <NumberField name={t("Оценка")} value={item.estimate ?? 0} set={value => update({ estimate: value || undefined })} />
      <Button onClick={() => field('events', draft.events.filter((_, i) => i !== index))}>{t("Удалить")}</Button>
    </div>;
  };

  return <>
    <div className="toolbar editor-actions">
      <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(false)}><Save size={16} /> {t(row.preset ? 'Сохранить как новый' : 'Сохранить версию')}</Button>
      {!row.preset && <Button onClick={() => save.mutate(true)}>{t("Сохранить копию")}</Button>}
      <Button onClick={() => download(draft, 'phoenix-scenario.json')}><Download size={16} /> JSON</Button>
      <Button onClick={() => exportScenarioCsv(draft)}><Download size={16} /> CSV фабрики</Button>
      <Button onClick={() => saveCsv(draft.jobs)}><Download size={16} /> {t("CSV партий")}</Button>
      <Button onClick={() => file.current?.click()}><Upload size={16} /> {t("Импорт")}</Button>
      <input type="file" accept=".json,.csv" hidden ref={file} onChange={event => void readFile(event.target.files?.[0])} />
    </div><ErrorBox error={error || save.error} />
    {quality && <Panel title="Качество импортируемых данных" meta={quality.errors + ' ошибок · ' + quality.warnings + ' замечаний'}>
      {quality.valid ? <p>Фабрика загружена в редактор. Сохраните нужную версию.</p> : <p>Исправьте ошибки в исходном файле и повторите импорт.</p>}
      {quality.issues.length > 0 && <div className="table-scroll"><table><thead><tr><th>Уровень</th><th>Поле</th><th>Проверка</th></tr></thead>
        <tbody>{quality.issues.map((item, index) => <tr key={index}><td>{item.severity}</td><td>{item.location}</td><td>{item.message}</td></tr>)}</tbody></table></div>}
    </Panel>}
    {mode !== 'products' && <Panel title={t("Конфигурация фабрики")}>
      <div className="toolbar">
        <label>{t("Название")}<input value={draft.name} onChange={event => field('name', event.target.value)} /></label>
        <NumberField name={t("Горизонт, мин")} min={1} value={draft.horizon} set={value => field('horizon', value)} />
        <NumberField name="Random seed" value={draft.seed} set={value => field('seed', value)} />
        <label className="inline"><input type="checkbox" checked={draft.synthetic} onChange={event => field('synthetic', event.target.checked)} /> {t("Синтетические данные")}</label>
      </div>
      <p className="muted">{draft.jobs.length} партий · {draft.machines.length} устройств · {draft.workers.length} сотрудников</p>
    </Panel>}
    {['scenarios', 'equipment'].includes(mode) && <><Panel title={t("Оборудование и доступность")} meta={<Button onClick={() => field('machines', [...draft.machines, {
      id: unique('M'), name: 'Новое устройство', stage: 'production', capacity: 1, kind: 'equipment', cost_per_minute: 0, idle_cost_per_minute: 0,
    }])}><Plus size={15} /> {t("Устройство")}</Button>}>
      {draft.machines.map((machine, index) => <ObjectEditor<Machine> key={machine.id} title={machine.id + ' · ' + machine.name} value={machine}
        update={value => field('machines', draft.machines.map((item, i) => index === i ? value : item))} />)}
    </Panel><Panel title={t("Внешние события")} meta={<Button onClick={addEvent}><Plus size={15} /> {t("Событие")}</Button>}>
      {draft.events.length ? draft.events.map(eventFields) : <Empty>{t("В этом сценарии нет запланированных отказов.")}</Empty>}
      <label className="inline"><input type="checkbox" checked={!!draft.random_failures} onChange={event => field('random_failures', event.target.checked ? {
        probability: .18, min_duration: 10, max_duration: 35, min_time: 1, max_time: Math.max(1, draft.horizon - 1),
      } : null)} /> {t("Добавить случайные отказы")}</label>
      {draft.random_failures && <ObjectEditor title={t("Вероятность и диапазоны отказов")} value={draft.random_failures}
        update={value => field('random_failures', value)} />}
    </Panel></>}
    {['scenarios', 'workforce'].includes(mode) && <Panel title={t("Сотрудники, смены и сырьё")} meta={<Button onClick={() => field('workers', [...draft.workers, {
      id: unique('W'), name: 'Новый сотрудник', skills: {}, cost_per_minute: 0, overtime_per_minute: 0,
    }])}><Plus size={15} /> {t("Сотрудник")}</Button>}>
      {draft.workers.map((worker, index) => <ObjectEditor<Worker> key={worker.id} title={worker.id + ' · ' + worker.name} value={worker}
        update={value => field('workers', draft.workers.map((item, i) => index === i ? value : item))} />)}
      <ObjectEditor title={t("Запасы сырья")} value={draft.materials} update={value => field('materials', value)} />
    </Panel>}
    {['scenarios', 'products'].includes(mode) && <Panel title={t("Продукты, партии и маршруты")} meta={<Button onClick={addJob}><Plus size={15} /> {t("Партия")}</Button>}>
      {job && <>
        <label>{t("Партия")}<select value={job.id} onChange={event => setJob(event.target.value)}>{draft.jobs.map(item => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
        <div className="toolbar editor-row">
          <label>{t("Продукт")}<input value={job.product} onChange={event => revise({ ...job, product: event.target.value })} /></label>
          <label>{t("Название")}<input value={job.name} onChange={event => revise({ ...job, name: event.target.value })} /></label>
          <NumberField name={t("Количество")} min={1} value={job.quantity} set={quantity => revise({ ...job, quantity })} />
          <NumberField name={t("Приоритет")} min={1} value={job.priority} set={priority => revise({ ...job, priority })} />
          <NumberField name={t("Поступление")} value={job.release} set={release => revise({ ...job, release })} />
          <NumberField name={t("Дедлайн")} value={job.deadline} set={deadline => revise({ ...job, deadline })} />
        </div>
        <div className="toolbar">
          <NumberField name={t("Цена, сум/шт.")} value={job.unit_price} set={unit_price => revise({ ...job, unit_price })} />
          <NumberField name={t("Себестоимость")} value={job.unit_cost} set={unit_cost => revise({ ...job, unit_cost })} />
          <NumberField name={t("Маржа")} value={job.unit_margin} set={unit_margin => revise({ ...job, unit_margin })} />
          <NumberField name={t("Штраф за минуту")} value={job.late_fee_per_minute} set={late_fee_per_minute => revise({ ...job, late_fee_per_minute })} />
          <Button disabled={draft.jobs.length <= 1} onClick={() => field('jobs', draft.jobs.filter(item => item.id !== job.id))}>{t("Удалить партию")}</Button>
        </div>
        <RouteGraph key={job.id} operations={job.operations} connect={({ source, target }) => {
          if (!source || !target || source === target) return;
          const from = new Map(job.operations.map(op => [op.id, op.predecessors]));
          const visited = new Set<string>();
          const reaches = (node: string): boolean => {
            if (node === target) return true;
            if (visited.has(node)) return false;
            visited.add(node);
            return (from.get(node) ?? []).some(reaches);
          };
          if (reaches(source)) { setError(new Error('Эта связь создаёт цикл.')); return; }
          setError(undefined);
          const i = job.operations.findIndex(item => item.id === target);
          const op = job.operations[i];
          if (!op.predecessors.includes(source)) changeOperation(i, { ...op, predecessors: [...op.predecessors, source] });
        }} />
        <Button onClick={() => revise({ ...job, operations: [...job.operations, { id: unique('op'), name: 'Новая операция',
          predecessors: [], modes: [{ machine: draft.machines[0]?.id, duration: 10, load: 1 }], interruption: 'transfer' }] })}><Plus size={15} /> {t("Операция")}</Button>
        {job.operations.map((op, index) => <ObjectEditor key={job.id + op.id} title={op.id + ' · ' + op.name} value={op}
          update={value => changeOperation(index, value)} />)}
        <ObjectEditor key={job.id} title={t("Партия и весь маршрут в JSON")} value={job} update={revise} />
      </>}
    </Panel>}
  </>;
}

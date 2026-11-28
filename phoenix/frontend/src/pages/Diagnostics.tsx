import { useQuery } from '@tanstack/react-query';
import { request } from '../api/client';
import { Empty, ErrorBox, num, Panel } from '../components/ui';
import type { ScenarioRow } from '../types/model';

interface Diagnostics {
  jobs: { job: string; deadline: number; critical_path_duration: number; earliest_completion: number | null;
    earliest_completion_lower_bound: number | null; deadline_slack: number | null; actual_completion: number | null;
    tardiness: number | null; status: string }[];
  overloads: { kind: string; resource: string; by: number; required: number; available: number; overload: number }[];
  joint: { status: string; on_time_lower: number | null; on_time_upper: number };
  without_worker_constraints?: Diagnostics['joint'];
}

export function DiagnosticsPanel({ row, simulationId }: { row?: ScenarioRow; simulationId?: string }) {
  const diagnostics = useQuery({
    queryKey: ['deadline-diagnostics', row?.id, row?.version, simulationId], enabled: !!row || !!simulationId,
    queryFn: () => request<Diagnostics>(simulationId ? '/simulations/' + simulationId + '/diagnostics' :
      '/scenarios/' + row?.id + '/diagnostics?version=' + row?.version),
  });
  const data = diagnostics.data;
  if (!row && !simulationId) return <Empty>Выберите фабрику для проверки дедлайнов.</Empty>;
  return <><ErrorBox error={diagnostics.error} />
    {diagnostics.isPending && <Panel title="Проверка дедлайнов"><p role="status">Рассчитываем критические пути и совместимость сроков…</p></Panel>}
    {data && <>
      <div className="two-up">
        <Panel title="Совместная достижимость сроков">
          <p>Вовремя без будущих простоев <strong>{num(data.joint.on_time_lower)}–{data.joint.on_time_upper} из {data.jobs.length}</strong> · {data.joint.status}</p>
          {data.without_worker_constraints && <p>Теоретически без ограничения персонала {num(data.without_worker_constraints.on_time_lower)}–{data.without_worker_constraints.on_time_upper} · аналитическое послабление.</p>}
        </Panel>
        <Panel title="Ограничения мощности">
          {data.overloads.length ? data.overloads.map(row => <p key={row.resource + row.kind}>
            <strong>{row.resource}</strong> · к {row.by}′ требуется {row.required}, доступно {row.available} ресурс-мин.
          </p>) : <p>Простая проверка загрузки не обнаружила превышений. Совместный план учитывает дополнительные ограничения.</p>}
        </Panel>
      </div>
      <Panel title="Критические пути партий"><div className="table-scroll"><table><thead><tr>
        {['Партия', 'Критический путь', 'Раннее завершение', 'Дедлайн', 'Запас', 'Факт', 'Опоздание', 'Проверка'].map(label => <th key={label}>{label}</th>)}
      </tr></thead><tbody>{data.jobs.map(job => <tr key={job.job}>
        <td>{job.job}</td><td>{job.critical_path_duration}</td>
        <td>{job.earliest_completion === null && job.earliest_completion_lower_bound !== null ? '≥ ' : ''}{num(job.earliest_completion ?? job.earliest_completion_lower_bound)}</td>
        <td>{job.deadline}</td><td className={(job.deadline_slack ?? 0) < 0 ? 'negative-value' : ''}>{num(job.deadline_slack)}</td>
        <td>{num(job.actual_completion)}</td><td>{num(job.tardiness)}</td><td>{({
          STRUCTURAL_LATE: 'Срок физически недостижим', ISOLATED_INFEASIBLE: 'Маршрут недоступен', CALENDAR_BLOCKED: 'Нет подходящего окна',
          INDIVIDUALLY_POSSIBLE: 'Нижняя граница', INDIVIDUALLY_FEASIBLE: 'Отдельно выполнима',
        } as Record<string, string>)[job.status] ?? job.status}</td>
      </tr>)}</tbody></table></div></Panel>
    </>}
  </>;
}

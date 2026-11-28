import { Background, Controls, MarkerType, Position, ReactFlow, type Connection, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useUi } from '../i18n';
import type { Equipment, Graph, Operation } from '../types/model';

const names: Record<string, string> = { warehouse: 'Склад', preparation: 'Подготовка', mixing: 'Замешивание', forming: 'Формирование',
  baking: 'Выпечка', cooling: 'Охлаждение', decorating: 'Декорирование', packing: 'Упаковка', shipping: 'Отгрузка' };
const stages = Object.keys(names);

export function FactoryMap({ graph, equipment, onSelect }: { graph: Graph; equipment: Equipment[]; onSelect: (machine: string) => void }) {
  const t = useUi();
  const ordinal = (id: string) => {
    const index = stages.indexOf(id);
    return index < 0 ? stages.length - .5 : index;
  };
  const ordered = [...graph.nodes].sort((a, b) => ordinal(a.id) - ordinal(b.id) || a.id.localeCompare(b.id));
  const nodes: Node[] = ordered.map((stage, index) => ({
    id: stage.id,
    position: { x: (Math.floor(index / 5) % 2 ? 4 - index % 5 : index % 5) * 185, y: Math.floor(index / 5) * 122 },
    sourcePosition: Math.floor(index / 5) % 2 ? Position.Left : Position.Right,
    targetPosition: Math.floor(index / 5) % 2 ? Position.Right : Position.Left,
    data: {
      label: <div className="stage-node"><strong>{t(names[stage.id] ?? stage.id)}</strong>
        {stage.machines.map(id => {
          const item = equipment.find(machine => machine.id === id);
          return <button key={id} onClick={() => onSelect(id)} className="node-machine">
            <i className={'dot ' + (item?.status.toLowerCase() ?? '')} />{id}
            {item?.running.length ? <small>{item.running.map(row => row.job).join(', ')}</small> : null}
            {!!item?.queue && <small title="Очередь">{item.queue}</small>}
          </button>;
        })}
      </div>,
    }, style: { background: 'var(--card)', color: 'var(--text)', borderColor: 'var(--line)', width: 167 },
  }));
  const failedStages = new Set(graph.nodes.filter(stage => stage.machines.some(id =>
    equipment.some(machine => machine.id === id && machine.status === 'FAILED'))).map(stage => stage.id));
  const edges: Edge[] = graph.edges.map(edge => {
    const blocked = failedStages.has(edge.source) || failedStages.has(edge.target);
    const color = blocked ? 'var(--danger)' : 'var(--chart-baseline)';
    return { ...edge, id: edge.source + ':' + edge.target,
      markerEnd: { type: MarkerType.ArrowClosed, color },
      style: { stroke: color, strokeWidth: blocked ? 2 : 1, strokeDasharray: blocked ? '5 3' : undefined } };
  });
  return <div className="flow-host"><ReactFlow nodes={nodes} edges={edges} fitView nodesDraggable={false} proOptions={{ hideAttribution: true }}><Background /><Controls showInteractive={false} /></ReactFlow></div>;
}

export function RouteGraph({ operations, connect }: { operations: Operation[]; connect: (link: Connection) => void }) {
  const nodes: Node[] = operations.map((op, index) => ({
    id: op.id, position: { x: (index % 5) * 174, y: Math.floor(index / 5) * 95 }, sourcePosition: Position.Right, targetPosition: Position.Left, data: { label: op.name || op.id },
    style: { background: 'var(--card)', color: 'var(--text)', borderColor: 'var(--line)' },
  }));
  const edges: Edge[] = operations.flatMap(op => op.predecessors.map(source => ({
    id: source + ':' + op.id, source, target: op.id, markerEnd: { type: MarkerType.ArrowClosed },
  })));
  return <div className="flow-host route"><ReactFlow key={nodes.length} nodes={nodes} edges={edges} onConnect={connect} fitView nodesDraggable={false}><Background /><Controls showInteractive={false} /></ReactFlow></div>;
}

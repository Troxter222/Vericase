import { useCallback, useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { request, url } from '../api/client';
import type { Algorithm, Simulation } from '../types/model';

export function useSimulation() {
  const [state, setState] = useState<Simulation>();
  const [online, setOnline] = useState(false);
  const update = useCallback((next: Simulation) => setState(old =>
    old?.id === next.id && old.revision > next.revision ? old : next), []);
  const creation = useMutation({
    mutationFn: ({ id, version, algorithm, adaptive, execution, phoenixAlgorithm }: { id: string; version: number; algorithm: Algorithm; adaptive: boolean; execution: 'idealized' | 'operational'; phoenixAlgorithm: 'cp_sat' | 'hybrid' }) =>
      request<Simulation>('/simulations', 'POST', {
        scenario_id: id, scenario_version: version, adaptive_baseline: adaptive,
        baseline: { algorithm, allow_drop: true, time_limit: 2, execution },
        phoenix: { algorithm: phoenixAlgorithm, allow_drop: true, time_limit: 2, execution },
      }),
    onSuccess: update,
  });
  const control = useMutation({
    mutationFn: ({ action, payload }: { action: string; payload?: unknown }) =>
      request<Simulation>('/simulations/' + state?.id + '/' + action, 'POST', payload),
    onSuccess: next => setState(old => old?.id === next.id && old.revision <= next.revision ? next : old),
  });
  const id = state?.id;
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    let retry = 0;
    let socket: WebSocket;
    const connect = () => {
      const endpoint = new URL(url('/ws/simulations/' + id), window.location.href);
      endpoint.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(endpoint);
      socket.onopen = () => setOnline(true);
      socket.onmessage = event => {
        if (!stopped) update(JSON.parse(event.data) as Simulation);
      };
      socket.onclose = () => {
        if (stopped) return;
        setOnline(false);
        request<Simulation>('/simulations/' + id + '/state').then(next => { if (!stopped) update(next); }).catch(() => undefined);
        retry = window.setTimeout(connect, 1400);
      };
    };
    connect();
    return () => { stopped = true; window.clearTimeout(retry); socket.close(); setOnline(false); };
  }, [id, update]);
  return { state, online, creation, control };
}

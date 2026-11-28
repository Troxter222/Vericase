export const algorithms = ['fifo', 'spt', 'edd', 'wspt', 'critical_ratio', 'greedy', 'cp_sat', 'hybrid', 'brute_force'] as const;
export type Algorithm = typeof algorithms[number];
export const objectives = ['tardiness', 'economic', 'weighted', 'makespan', 'on_time_volume', 'on_time_jobs', 'overtime', 'changeovers', 'stability'] as const;
export type Objective = typeof objectives[number];
export type Policy = 'resume' | 'restart' | 'transfer' | 'scrap';
export type Weights = Record<'delay' | 'cost' | 'waste' | 'unfulfilled' | 'stability' | 'makespan', number>;
export interface Config { algorithm: Algorithm; objective: Objective; time_limit: number; seed: number; threads: number; gap: number; horizon?: number; allow_drop: boolean; weights?: Weights }
export interface Assignment { job: string; operation: string; machine: string; start: number; end: number; workers: string[]; slots: string[] }
export type Metric = Record<string, number | null>;
export interface Result {
  status: string; algorithm: Algorithm; schedule: Assignment[]; dropped: string[];
  metrics: Metric; objective_value: number | null; best_bound: number | null; gap: number | null;
  profile?: { time_limit_s: number; build_ms: number; solver_ms: number; validation_ms: number;
    branches: number | null; conflicts: number | null; variables: number | null; constraints: number | null;
    solver_status: string | null; solver_objective: number | null; incumbent_source: string | null; timed_out: boolean };
  elapsed_ms: number; diagnostics: string[]; progress: { time_s: number; value: number; bound: number }[];
}
export interface Window { start: number; end: number }
export interface Machine {
  id: string; name: string; stage: string; kind: 'equipment' | 'manual'; capacity: number;
  windows?: Window[] | null; cost_per_minute: number; idle_cost_per_minute: number;
  setup?: Record<string, Record<string, number>>;
}
export interface Equipment extends Machine {
  status: string; progress: number[]; running: Assignment[]; queue: number; utilization: number;
  estimated_repair: number | null; history: Window[];
}
export interface Worker {
  id: string; name: string; skills: Record<string, number>; windows?: Window[] | null;
  regular_end?: number | null; cost_per_minute: number; overtime_per_minute: number;
}
export interface Crew extends Worker { active: boolean; utilization: number; idle_minutes: number; overtime_minutes: number }
export interface Mode { machine: string; duration: number; load: number }
export interface Operation {
  id: string; name: string; modes: Mode[]; predecessors: string[]; interruption: Policy;
  max_wait?: Record<string, number>; workers?: { skill: string; level: number; count: number }[];
  materials?: Record<string, number>; restart_cost?: number;
}
export interface Job {
  id: string; product: string; name: string; quantity: number; priority: number; release: number; deadline: number;
  unit_price: number; unit_cost: number; unit_margin: number; late_fee_per_minute: number;
  operations: Operation[]; shipment?: string; storage?: string;
}
export interface FactoryEvent { id: number; time: number; type: string; payload: Record<string, unknown> }
export type ExternalType = 'MACHINE_FAILURE' | 'REPAIR_ESTIMATE_UPDATED' | 'MACHINE_REPAIRED' | 'MACHINE_MAINTENANCE' | 'WORKER_UNAVAILABLE' | 'MATERIAL_UNAVAILABLE';
export interface ExternalEvent { time: number; type: ExternalType; resource: string; duration?: number; estimate?: number; policy?: Policy }
export interface RandomFailures { probability: number; min_duration: number; max_duration: number; min_time: number; max_time: number; estimate?: number }
export interface Scenario {
  name: string; horizon: number; synthetic: boolean; seed: number; jobs: Job[]; machines: Machine[]; workers: Worker[];
  materials: { id: string; quantity: number; available_at: number }[]; events: ExternalEvent[]; random_failures?: RandomFailures | null;
}
export interface ScenarioRow { id: string; name: string; version: number; synthetic: boolean; preset: boolean }
export interface Graph {
  nodes: { id: string; centrality: number; machines: string[] }[];
  edges: { source: string; target: string }[]; alternatives: Record<string, string[]>;
}
export interface Factory {
  plan: Result; initial_plan: Result; progress: { time: number; quantity: number }[]; actual: Metric; equipment: Equipment[]; workforce: Crew[]; completed: Assignment[]; running: Assignment[];
  aborted: { assignment: Assignment; stop: number; policy: Policy }[];
  floor?: { machine_queues: Record<string, { job: string; operation: string; quantity: number; from: string[] }[]>;
    buffer: { job: string; operation: string }[] };
  execution?: 'idealized' | 'operational';
  jobs: { job: string; status: string; quantity: number; completed_quantity: number; wasted_quantity: number; deadline: number; shipment: string }[];
  events: FactoryEvent[]; blocks: Record<string, Window[]>;
  explanation: {
    job_delta?: { job: string; deadline: number; before: number | null; after: number | null;
      tardiness_before: number | null; tardiness_after: number | null }[];
    changed_machines?: number; queue_delta?: Record<string, number>; new_dropped?: string[];
    reason: string; affected: string[]; previous_feasible_loss: number | null; previous_forecast_loss: number | null;
    new_loss: number | null; previous_metrics: Metric; new_metrics: Metric;
    changes: { job: string; operation: string; before: Assignment | null; after: Assignment | null }[];
  } | null;
}
export interface Simulation {
  id: string; revision: number; time: number; horizon: number; running: boolean; speed: number; synthetic: boolean;
  comparison?: { metrics: Record<string, { baseline: number; phoenix: number; improvement: number; relative_improvement: number | null }>;
    recovered_on_time_jobs: string[]; lost_on_time_jobs: string[]; net_extra_on_time_quantity: number };
  baseline: Factory; static_baseline: Factory; phoenix: Factory; topology: Graph;
}
export interface Task<T> { id: string; state: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed'; input: Record<string, unknown>; partial_runs?: unknown[]; result?: T; error?: string }
export interface Statistics { mean: number | null; median: number | null; std: number | null; min: number | null; max: number | null; ci95: number[] | null }
export interface BenchSummary {
  algorithm: Algorithm; adaptive: boolean; runs: number; metrics: Record<string, Statistics>;
  phoenix_win_rate?: number; equal_economic_rate?: number; paired_economic_delta?: Statistics;
}
export interface Benchmark { runs: ({ seed: number; algorithm: Algorithm; adaptive: boolean; status: string } & Record<string, string | number | boolean | null>)[]; summary: BenchSummary[]; synthetic: boolean; paired?: { adaptive: boolean; algorithm: string; metric: string; pairs: number; win: number; tie: number; loss: number; delta: Statistics }[] }
export interface Report { id: string; state: Simulation; configuration: { scenario: Scenario } }
export interface Assumptions { capex: number; monthly_opex: number; failures_per_month: number; realization: number; idle_minute_cost: number; calibrated_avoidable_loss?: number; repair_minutes: number; calibrated_effect_per_repair_minute: number; extra_maintenance_per_failure: number; margin_multiplier: number }
export interface Impact { scenario_delta: number; saved_loss: number; monthly_benefit: number; payback_months: number | null; annual_roi: number | null; roi_3_years: number | null; roi_5_years: number | null; break_even_events_per_month: number | null; cumulative_effect: { months: number; effect: number }[]; basis: string }
export type Economics = Record<'expected' | 'conservative' | 'optimistic', Impact> & {
  synthetic: boolean; sensitivity: (Impact & { factor: keyof Assumptions; multiplier: number })[];
};

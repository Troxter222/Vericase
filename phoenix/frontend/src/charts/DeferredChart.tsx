import { lazy, Suspense, type ComponentProps } from 'react';
import type { Chart } from './Chart';

const CanvasChart = lazy(() => import('./Chart').then(module => ({ default: module.Chart })));

export function DeferredChart(props: ComponentProps<typeof Chart>) {
  return <Suspense fallback={<div className="chart" aria-busy="true" aria-label={props.name} />}>
    <CanvasChart {...props} />
  </Suspense>;
}

'use client'

import dynamic from 'next/dynamic'

/**
 * Lazy chart kit — defers the recharts chunk (~130kB) until a chart actually
 * mounts, so it never blocks first paint / hydration on chart-heavy pages
 * (Overview, Analytics, Connections). recharts needs the DOM to measure, so
 * `ssr: false` is correct here; a skeleton holds the layout (no CLS).
 * Safe to import from Server Components: the `dynamic()` calls run in this
 * 'use client' module, not during server render.
 */

/** Placeholder well: the glowing Vision UI hairline over a faint glass fill. */
function ChartSkeleton({ height = 240 }: { height?: number }) {
  return (
    <div
      aria-hidden
      className="ring-gradient flex w-full items-center justify-center rounded-card bg-white/[0.03]"
      style={{ height }}
    >
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-border/50 border-t-brand" />
    </div>
  )
}

export const DonutChart = dynamic(() => import('./donut-chart').then((m) => m.DonutChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={160} />,
})
export const AreaTrend = dynamic(() => import('./area-trend').then((m) => m.AreaTrend), {
  ssr: false,
  loading: () => <ChartSkeleton height={240} />,
})
export const DualLineChart = dynamic(() => import('./dual-line-chart').then((m) => m.DualLineChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={240} />,
})
export const GradientBars = dynamic(() => import('./gradient-bars').then((m) => m.GradientBars), {
  ssr: false,
  loading: () => <ChartSkeleton height={240} />,
})
export const RadialGauge = dynamic(() => import('./radial-gauge').then((m) => m.RadialGauge), {
  ssr: false,
  loading: () => <ChartSkeleton height={168} />,
})
export const CostBarChart = dynamic(() => import('./cost-bar-chart').then((m) => m.CostBarChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={256} />,
})

export type { DonutSlice } from './donut-chart'
export type { TrendPoint } from './area-trend'
export type { BarPoint } from './gradient-bars'
export type { DualPoint } from './dual-line-chart'

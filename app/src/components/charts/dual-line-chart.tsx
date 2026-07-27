'use client'

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface DualPoint {
  label: string
  a: number
  b: number
}

/**
 * Two-series comparison line chart (e.g. this period vs last).
 *
 * «Vision UI» treatment: each series is stroked with one of the system's two
 * accent gradients — series `a` runs the info blue→cyan, series `b` the primary
 * violet→lavender — at 3px with round caps, over the dashed borderCol grid.
 */
const STROKE_A = 'dual-line-stroke-info'
const STROKE_B = 'dual-line-stroke-primary'

export function DualLineChart({
  data,
  aLabel,
  bLabel,
  height = 240,
}: {
  data: DualPoint[]
  aLabel: string
  bLabel: string
  height?: number
}) {
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={STROKE_A} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={CHART.brand} />
              <stop offset="100%" stopColor={CHART.brandLight} />
            </linearGradient>
            <linearGradient id={STROKE_B} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={CHART.violet} />
              <stop offset="100%" stopColor={CHART.sky} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="5 5" />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            cursor={{ stroke: CHART.grid, strokeWidth: 1 }}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
          />
          <Line
            type="monotone"
            name={aLabel}
            dataKey="a"
            stroke={`url(#${STROKE_A})`}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={false}
            activeDot={{ r: 5, strokeWidth: 0, fill: CHART.brandLight }}
          />
          <Line
            type="monotone"
            name={bLabel}
            dataKey="b"
            stroke={`url(#${STROKE_B})`}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={false}
            activeDot={{ r: 5, strokeWidth: 0, fill: CHART.sky }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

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
 * «Apple» treatment: series `a` is Action Blue, `b` the system-teal companion
 * from the shared palette — two flat 2px lines on a hairline grid, with 14px
 * muted axis labels and no glow filter.
 */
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
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 14, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            tick={{ fontSize: 14, fill: CHART.axis }}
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
            stroke={CHART.brand}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0, fill: CHART.brand }}
          />
          <Line
            type="monotone"
            name={bLabel}
            dataKey="b"
            stroke={CHART.violet}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0, fill: CHART.violet }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

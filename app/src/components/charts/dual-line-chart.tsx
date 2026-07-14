'use client'

import { useId } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface DualPoint {
  label: string
  a: number
  b: number
}

/**
 * Two-series comparison line chart (e.g. this period vs last) — the reference's
 * "year-over-year" chart. Series `a` is the blue line, `b` the teal companion,
 * both smooth and softly glowing.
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
  const gid = useId().replace(/:/g, '')
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <filter id={`lglow-${gid}`} x="-10%" y="-40%" width="120%" height="180%">
              <feGaussianBlur stdDeviation="2.6" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            tick={{ fontSize: 11, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={34}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
          />
          <Line
            type="monotone"
            name={aLabel}
            dataKey="a"
            stroke={CHART.brand}
            strokeWidth={2.75}
            filter={`url(#lglow-${gid})`}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: '#0A0C13' }}
          />
          <Line
            type="monotone"
            name={bLabel}
            dataKey="b"
            stroke={CHART.teal}
            strokeWidth={2.75}
            filter={`url(#lglow-${gid})`}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: '#0A0C13' }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

'use client'

import { useId } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface BarPoint {
  label: string
  value: number
}

/**
 * Slim, luminous bars with a vertical blue gradient (bright top → translucent
 * base) and a soft glow — matching the reference's "earning projections" bars.
 */
export function GradientBars({
  data,
  height = 240,
  valueSuffix = '',
}: {
  data: BarPoint[]
  height?: number
  valueSuffix?: string
}) {
  const gid = useId().replace(/:/g, '')
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 6, bottom: 0, left: 0 }} barCategoryGap="34%">
          <defs>
            <linearGradient id={`bar-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.brandLight} stopOpacity={1} />
              <stop offset="55%" stopColor={CHART.brand} stopOpacity={0.85} />
              <stop offset="100%" stopColor={CHART.brand} stopOpacity={0.25} />
            </linearGradient>
            <filter id={`barglow-${gid}`} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3.2" result="b" />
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
            minTickGap={10}
          />
          <YAxis
            tick={{ fontSize: 11, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={34}
          />
          <Tooltip
            cursor={{ fill: 'rgb(255 255 255 / 0.04)' }}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={(v: number) => [`${v}${valueSuffix}`, '']}
          />
          <Bar
            dataKey="value"
            fill={`url(#bar-${gid})`}
            radius={[5, 5, 3, 3]}
            maxBarSize={26}
            filter={`url(#barglow-${gid})`}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

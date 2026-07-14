'use client'

import { useId } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface TrendPoint {
  label: string
  value: number
}

/**
 * Smooth area trend with a blue→transparent gradient fill and a glowing line —
 * the reference's signature "income over time" chart. `useId` keeps each
 * instance's defs unique so multiple charts on one page don't collide.
 */
export function AreaTrend({
  data,
  color = CHART.brand,
  height = 240,
  showAxis = true,
  valueSuffix = '',
}: {
  data: TrendPoint[]
  color?: string
  height?: number
  showAxis?: boolean
  valueSuffix?: string
}) {
  const gid = useId().replace(/:/g, '')
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: showAxis ? 0 : 8 }}>
          <defs>
            <linearGradient id={`area-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.4} />
              <stop offset="55%" stopColor={color} stopOpacity={0.12} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
            <filter id={`glow-${gid}`} x="-10%" y="-40%" width="120%" height="180%">
              <feGaussianBlur stdDeviation="3" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          {showAxis && (
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: CHART.axis }}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
            />
          )}
          {showAxis && (
            <YAxis
              tick={{ fontSize: 11, fill: CHART.axis }}
              tickLine={false}
              axisLine={false}
              width={34}
            />
          )}
          <Tooltip
            cursor={{ stroke: color, strokeWidth: 1, strokeDasharray: '4 4' }}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={(v: number) => [`${v}${valueSuffix}`, '']}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2.75}
            fill={`url(#area-${gid})`}
            filter={`url(#glow-${gid})`}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: '#0A0C13', fill: color }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

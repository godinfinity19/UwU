'use client'

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface TrendPoint {
  label: string
  value: number
}

/**
 * Smooth area trend — the "activity over time" chart.
 *
 * «Vision UI» treatment: the area is gradient-led. A 3px round-capped stroke in
 * the series colour sits over a vertical fill that starts at 40% of that colour
 * and fades to nothing, on Vision UI's dashed borderCol grid with 12px muted
 * axis labels.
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
  // Deterministic id per colour: identical series share one identical def, so a
  // page with several trends never needs a random (hydration-unsafe) id.
  const fillId = `area-fill-${color.replace(/[^a-z0-9]/gi, '')}`

  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: showAxis ? 0 : 8 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.4} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="5 5" />
          {showAxis && (
            <XAxis
              dataKey="label"
              tick={{ fontSize: 12, fill: CHART.axis }}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
            />
          )}
          {showAxis && (
            <YAxis
              tick={{ fontSize: 12, fill: CHART.axis }}
              tickLine={false}
              axisLine={false}
              width={40}
            />
          )}
          <Tooltip
            cursor={{ stroke: CHART.grid, strokeWidth: 1 }}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={(v: number) => [`${v}${valueSuffix}`, '']}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={`url(#${fillId})`}
            fillOpacity={1}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 0, fill: color }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

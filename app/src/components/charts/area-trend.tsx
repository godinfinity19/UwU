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
 * «Apple» treatment: the chart chrome recedes. One 2px Action Blue line, a flat
 * fill at 12% of that line's colour (the spec allows no gradients), a hairline
 * horizontal grid and 14px muted axis labels. No glow, no drop shadow.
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
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: showAxis ? 0 : 8 }}>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          {showAxis && (
            <XAxis
              dataKey="label"
              tick={{ fontSize: 14, fill: CHART.axis }}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
            />
          )}
          {showAxis && (
            <YAxis
              tick={{ fontSize: 14, fill: CHART.axis }}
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
            strokeWidth={2}
            fill={color}
            fillOpacity={0.12}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0, fill: color }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

'use client'

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface BarPoint {
  label: string
  value: number
}

/**
 * Slim distribution bars. The name is historical — under «Apple» the bars are
 * FLAT Action Blue (the spec has no gradients and no glow), sitting on a
 * hairline grid with 14px muted axis labels.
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
  return (
    <div style={{ height }} className="w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 6, bottom: 0, left: 0 }} barCategoryGap="34%">
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 14, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            minTickGap={10}
          />
          <YAxis
            tick={{ fontSize: 14, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            cursor={{ fill: CHART.slate, fillOpacity: 0.08 }}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={(v: number) => [`${v}${valueSuffix}`, '']}
          />
          <Bar dataKey="value" fill={CHART.brand} radius={[5, 5, 0, 0]} maxBarSize={26} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

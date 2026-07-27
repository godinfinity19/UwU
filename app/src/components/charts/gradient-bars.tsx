'use client'

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface BarPoint {
  label: string
  value: number
}

/**
 * Slim distribution bars — genuinely gradient again under «Vision UI»: each
 * column is filled with the info gradient running cyan at the cap down to blue
 * that fades into the navy card, on the dashed borderCol grid with 12px muted
 * axis labels.
 */
const BAR_FILL = 'distribution-bar-fill'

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
          <defs>
            <linearGradient id={BAR_FILL} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.brandLight} stopOpacity={1} />
              <stop offset="100%" stopColor={CHART.brand} stopOpacity={0.35} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="5 5" />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            minTickGap={10}
          />
          <YAxis
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            cursor={{ fill: CHART.brand, fillOpacity: 0.08 }}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={(v: number) => [`${v}${valueSuffix}`, '']}
          />
          <Bar dataKey="value" fill={`url(#${BAR_FILL})`} radius={[8, 8, 8, 8]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

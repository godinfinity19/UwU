'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useCurrency } from '@/components/currency-provider'
import { USD_TO_EGP } from '@/lib/utils'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

interface Point {
  name: string
  low: number
  high: number
}

/**
 * Bar chart comparing cost scenarios (low vs high) — flat Action Blue and its
 * system-teal companion from the shared palette, on a hairline grid. No
 * gradients and no glow: colour alone separates the two series.
 */
export function CostBarChart({ data }: { data: Point[] }) {
  const { currency } = useCurrency()
  const rate = currency === 'EGP' ? USD_TO_EGP : 1
  const scaled = data.map((d) => ({ name: d.name, low: d.low * rate, high: d.high * rate }))

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={scaled} margin={{ top: 10, right: 8, bottom: 8, left: 8 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 14, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tick={{ fontSize: 14, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ fill: CHART.slate, fillOpacity: 0.08 }}
            formatter={(v: number) => [`${Math.round(v)} ${currency}`, '']}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
          />
          <Legend wrapperStyle={{ fontSize: 14, color: CHART.axis }} iconType="circle" />
          <Bar dataKey="low" name="الأدنى" fill={CHART.brand} radius={[5, 5, 0, 0]} maxBarSize={26} />
          <Bar dataKey="high" name="الأعلى" fill={CHART.violet} radius={[5, 5, 0, 0]} maxBarSize={26} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

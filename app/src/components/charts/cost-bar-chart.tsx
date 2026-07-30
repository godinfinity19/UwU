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
import { usePrefs } from '@/lib/prefs'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

interface Point {
  name: string
  low: number
  high: number
}

/**
 * Bar chart comparing cost scenarios (low vs high).
 *
 * «Vision UI» treatment: the two series carry the system's two accent gradients
 * — info cyan→blue for the low bound, lavender→violet for the high one — as
 * slim fully-rounded columns on the dashed borderCol grid.
 */
const FILL_LOW = 'cost-bar-fill-info'
const FILL_HIGH = 'cost-bar-fill-primary'

export function CostBarChart({ data }: { data: Point[] }) {
  // `usePrefs`, not the older CurrencyProvider: this was the last consumer of a
  // second, parallel currency context, and two sources for "which currency am I
  // looking at" is one too many. `fx` carries the same USD→EGP conversion.
  const { currency, fx } = usePrefs()
  const scaled = data.map((d) => ({ name: d.name, low: fx(d.low), high: fx(d.high) }))

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={scaled} margin={{ top: 10, right: 8, bottom: 8, left: 8 }} barCategoryGap="30%">
          <defs>
            <linearGradient id={FILL_LOW} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.brandLight} />
              <stop offset="100%" stopColor={CHART.brand} />
            </linearGradient>
            <linearGradient id={FILL_HIGH} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.sky} />
              <stop offset="100%" stopColor={CHART.violet} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="5 5" />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ fill: CHART.brand, fillOpacity: 0.08 }}
            formatter={(v: number) => [`${Math.round(v)} ${currency}`, '']}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: CHART.axis }} iconType="circle" iconSize={9} />
          <Bar
            dataKey="low"
            name="الأدنى"
            fill={`url(#${FILL_LOW})`}
            radius={[8, 8, 8, 8]}
            maxBarSize={20}
          />
          <Bar
            dataKey="high"
            name="الأعلى"
            fill={`url(#${FILL_HIGH})`}
            radius={[8, 8, 8, 8]}
            maxBarSize={20}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

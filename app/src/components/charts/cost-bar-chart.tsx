'use client'

import { useId } from 'react'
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

/** Bar chart comparing cost scenarios (low vs high) — glowing gradient bars. */
export function CostBarChart({ data }: { data: Point[] }) {
  const { currency } = useCurrency()
  const gid = useId().replace(/:/g, '')
  const rate = currency === 'EGP' ? USD_TO_EGP : 1
  const scaled = data.map((d) => ({ name: d.name, low: d.low * rate, high: d.high * rate }))

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={scaled} margin={{ top: 10, right: 8, bottom: 8, left: 8 }} barCategoryGap="30%">
          <defs>
            <linearGradient id={`low-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.brandLight} stopOpacity={1} />
              <stop offset="100%" stopColor={CHART.brand} stopOpacity={0.28} />
            </linearGradient>
            <linearGradient id={`high-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.violet} stopOpacity={1} />
              <stop offset="100%" stopColor={CHART.violet} stopOpacity={0.28} />
            </linearGradient>
            <filter id={`cbg-${gid}`} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 12, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: CHART.axis }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            cursor={{ fill: 'rgb(255 255 255 / 0.04)' }}
            formatter={(v: number) => [`${Math.round(v)} ${currency}`, '']}
            contentStyle={TOOLTIP_STYLE}
            itemStyle={TOOLTIP_ITEM_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: CHART.axis }} iconType="circle" />
          <Bar dataKey="low" name="الأدنى" fill={`url(#low-${gid})`} radius={[5, 5, 3, 3]} maxBarSize={26} filter={`url(#cbg-${gid})`} />
          <Bar dataKey="high" name="الأعلى" fill={`url(#high-${gid})`} radius={[5, 5, 3, 3]} maxBarSize={26} filter={`url(#cbg-${gid})`} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

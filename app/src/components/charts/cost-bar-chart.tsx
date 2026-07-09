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

interface Point {
  name: string
  low: number
  high: number
}

/** Mini bar chart comparing cost scenarios (low vs high) in the chosen currency. */
export function CostBarChart({ data }: { data: Point[] }) {
  const { currency } = useCurrency()
  const rate = currency === 'EGP' ? USD_TO_EGP : 1
  const scaled = data.map((d) => ({ name: d.name, low: d.low * rate, high: d.high * rate }))

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={scaled} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgb(226 232 240)" />
          <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'rgb(100 116 139)' }} />
          <YAxis tick={{ fontSize: 11, fill: 'rgb(100 116 139)' }} width={44} />
          <Tooltip
            formatter={(v: number) => `${Math.round(v)} ${currency}`}
            contentStyle={{ borderRadius: 12, border: '1px solid rgb(226 232 240)', fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="low" name="الأدنى" fill="rgb(99 102 241)" radius={[4, 4, 0, 0]} />
          <Bar dataKey="high" name="الأعلى" fill="rgb(199 210 254)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

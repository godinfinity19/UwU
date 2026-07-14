'use client'

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface DonutSlice {
  label: string
  value: number
  color: string
}

/**
 * Donut with a centered total + a legend of rows (colored dot · label · value),
 * matching the reference "breakdown" cards. Slices with value 0 are dropped so
 * the ring never renders an invisible wedge.
 */
export function DonutChart({
  data,
  centerValue,
  centerLabel,
}: {
  data: DonutSlice[]
  centerValue: string | number
  centerLabel: string
}) {
  const slices = data.filter((d) => d.value > 0)
  const total = slices.reduce((sum, d) => sum + d.value, 0)
  const empty = slices.length === 0

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={empty ? [{ label: '—', value: 1, color: 'rgb(32 37 50)' }] : slices}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={empty ? 0 : 4}
              cornerRadius={6}
              stroke="none"
              startAngle={90}
              endAngle={-270}
            >
              {(empty ? [{ color: 'rgb(39 42 54)' }] : slices).map((s, i) => (
                <Cell key={i} fill={s.color} />
              ))}
            </Pie>
            {!empty && (
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                itemStyle={TOOLTIP_ITEM_STYLE}
                labelStyle={TOOLTIP_LABEL_STYLE}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="tnum text-2xl font-bold leading-none text-fg">{centerValue}</span>
          <span className="mt-1 text-[11px] font-medium text-muted">{centerLabel}</span>
        </div>
      </div>

      <ul className="grid w-full flex-1 grid-cols-1 gap-2">
        {data.map((d) => {
          const pct = total > 0 ? Math.round((d.value / total) * 100) : 0
          return (
            <li key={d.label} className="flex items-center gap-2 text-sm">
              <span
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: d.color }}
              />
              <span className="text-muted">{d.label}</span>
              <span className="tnum ms-auto font-semibold text-fg">{d.value}</span>
              <span className="tnum w-9 text-end text-xs text-muted">{pct}%</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

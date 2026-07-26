'use client'

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { CHART, TOOLTIP_ITEM_STYLE, TOOLTIP_LABEL_STYLE, TOOLTIP_STYLE } from './theme'

export interface DonutSlice {
  label: string
  value: number
  color: string
}

/** Neutral ring drawn when there is nothing to break down (both themes). */
const EMPTY_SLICE = { label: '—', value: 1, color: CHART.slate }

/**
 * Donut with a centered total + a legend of rows (status dot · label · value).
 * Slices with value 0 are dropped so the ring never renders an invisible wedge.
 *
 * «Apple» treatment: the ring carries the colour, the type stays quiet — the
 * centred total runs on the display face at weight 600, the caption at 12px
 * muted, and the legend at 14px with a small status dot per row.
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
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={empty ? [EMPTY_SLICE] : slices}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={empty ? 0 : 4}
              cornerRadius={5}
              stroke="none"
              startAngle={90}
              endAngle={-270}
            >
              {(empty ? [EMPTY_SLICE] : slices).map((s, i) => (
                <Cell key={i} fill={s.color} fillOpacity={empty ? 0.25 : 1} />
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
          <span className="tnum font-display text-2xl font-semibold leading-none text-fg">
            {centerValue}
          </span>
          <span className="mt-1 text-xs text-muted">{centerLabel}</span>
        </div>
      </div>

      <ul className="grid w-full flex-1 grid-cols-1 gap-3">
        {data.map((d) => {
          const pct = total > 0 ? Math.round((d.value / total) * 100) : 0
          return (
            <li key={d.label} className="flex items-center gap-2.5 text-sm">
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: d.color }}
              />
              <span className="text-muted">{d.label}</span>
              <span className="tnum ms-auto font-semibold text-fg">{d.value}</span>
              <span className="tnum w-10 text-end text-muted">{pct}%</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

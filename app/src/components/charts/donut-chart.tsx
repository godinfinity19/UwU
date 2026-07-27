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

/** Deterministic gradient id per slice colour (no random, hydration-safe ids). */
const sliceGradientId = (color: string): string =>
  `donut-slice-${color.replace(/[^a-z0-9]/gi, '')}`

/**
 * Donut with a centered total + a legend of rows (status dot · label · value).
 * Slices with value 0 are dropped so the ring never renders an invisible wedge.
 *
 * «Vision UI» treatment: every wedge is a vertical gradient of its own status
 * colour (full → 45%), so the ring has depth on the navy card; the centred total
 * runs bold on the display face and each legend row is led by a glowing dot.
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
  const rendered: DonutSlice[] = empty ? [EMPTY_SLICE] : slices
  // One def per distinct colour — two slices sharing a status hue share the def.
  const gradientColors = Array.from(new Set(rendered.map((s) => s.color)))

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              {gradientColors.map((color) => (
                <linearGradient
                  key={color}
                  id={sliceGradientId(color)}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={color} stopOpacity={1} />
                  <stop offset="100%" stopColor={color} stopOpacity={0.45} />
                </linearGradient>
              ))}
            </defs>
            <Pie
              data={rendered}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={empty ? 0 : 4}
              cornerRadius={8}
              stroke="none"
              startAngle={90}
              endAngle={-270}
            >
              {rendered.map((s, i) => (
                <Cell
                  key={i}
                  fill={`url(#${sliceGradientId(s.color)})`}
                  fillOpacity={empty ? 0.25 : 1}
                />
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
          <span className="tnum font-display text-xl font-bold leading-none text-fg">
            {centerValue}
          </span>
          <span className="mt-1.5 text-xs text-muted">{centerLabel}</span>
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
                style={{ backgroundColor: d.color, boxShadow: `0 0 8px ${d.color}` }}
              />
              <span className="text-muted">{d.label}</span>
              <span className="tnum ms-auto font-bold text-fg">{d.value}</span>
              <span className="tnum w-10 text-end text-muted">{pct}%</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

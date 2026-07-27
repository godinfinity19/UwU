'use client'

import { PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer } from 'recharts'
import { CHART } from './theme'

/**
 * Circular progress gauge — an open arc (gap at the bottom) with a centered
 * percentage. `value` is 0–100.
 *
 * «Vision UI» treatment: the arc is filled with the info gradient (blue→cyan)
 * over a barely-there track, and the number sits bold on the display face.
 */
const ARC_FILL = 'radial-gauge-fill'

export function RadialGauge({
  value,
  label,
  size = 176,
  sublabel,
}: {
  value: number
  label: string
  size?: number
  sublabel?: string
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <RadialBarChart
          innerRadius="74%"
          outerRadius="100%"
          data={[{ value: clamped }]}
          startAngle={230}
          endAngle={-50}
        >
          <defs>
            <linearGradient id={ARC_FILL} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={CHART.brand} />
              <stop offset="100%" stopColor={CHART.brandLight} />
            </linearGradient>
          </defs>
          <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
          <RadialBar
            background={{ fill: CHART.slate, fillOpacity: 0.12 }}
            dataKey="value"
            cornerRadius={20}
            fill={`url(#${ARC_FILL})`}
          />
        </RadialBarChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="tnum font-display text-2xl font-bold leading-none text-fg">
          {clamped}%
        </span>
        <span className="mt-2 text-sm text-muted">{label}</span>
        {sublabel && <span className="mt-1 text-xs text-muted">{sublabel}</span>}
      </div>
    </div>
  )
}

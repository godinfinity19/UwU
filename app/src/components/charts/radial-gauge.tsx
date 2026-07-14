'use client'

import { useId } from 'react'
import { PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer } from 'recharts'
import { CHART } from './theme'

/**
 * Circular progress gauge — an open arc (gap at the bottom) with a blue gradient
 * fill on a dark track and a centered percentage, matching the reference's
 * "Earnings 58%" ring. `value` is 0–100.
 */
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
  const gid = useId().replace(/:/g, '')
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
            <linearGradient id={`gauge-${gid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={CHART.sky} />
              <stop offset="100%" stopColor={CHART.brand} />
            </linearGradient>
          </defs>
          <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
          <RadialBar
            background={{ fill: 'rgb(32 37 50)' }}
            dataKey="value"
            cornerRadius={20}
            fill={`url(#gauge-${gid})`}
          />
        </RadialBarChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="tnum text-[32px] font-bold leading-none text-fg">{clamped}%</span>
        <span className="mt-2 text-xs font-medium text-muted">{label}</span>
        {sublabel && <span className="mt-0.5 text-[11px] text-muted/80">{sublabel}</span>}
      </div>
    </div>
  )
}

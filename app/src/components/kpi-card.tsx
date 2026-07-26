'use client'

import Link from 'next/link'
import { ArrowDownRight, ArrowUpLeft, ArrowUpRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber } from '@/components/motion/primitives'
import { Sparkline } from '@/components/decor'
import { cn } from '@/lib/utils'

export interface KpiDelta {
  value: string // e.g. "12%"
  direction: 'up' | 'down'
  label?: string // e.g. "من الشهر الماضي"
}

/**
 * Clickable KPI tile → links to its detail page and counts up.
 * Apple treatment: a plain `.card` (white fill, hairline, no shadow, no hover
 * lift — the spec documents default + pressed only), a display-face number and
 * a quiet muted label. Optionally shows a percentage delta (status colour as
 * text + arrow only, never a filled badge) and a mini sparkline.
 * `icon` is a rendered element (ReactNode), not a component — a Server Component
 * cannot pass a function/component to this Client Component as a prop.
 */
export function KpiCard({
  label,
  value,
  count,
  hint,
  href,
  icon,
  tone = 'brand',
  delta,
  spark,
  sparkTone = 'brand',
}: {
  label: string
  value?: ReactNode
  count?: number
  hint?: string
  href: string
  icon: ReactNode
  tone?: 'brand' | 'success' | 'warning' | 'danger'
  delta?: KpiDelta
  spark?: number[]
  sparkTone?: 'brand' | 'success' | 'danger' | 'sky'
}) {
  // ONE accent: every icon tile is the same quiet Action Blue wash — no vivid
  // per-metric colors. (Meaning is carried by the delta + the number.)
  // `tone` is kept in the API for callers but no longer tints the chrome.
  void tone
  const toneBg = 'bg-brand-soft text-brand'

  // Sparklines are ink by default; green/red only when the trend itself is the
  // status being shown.
  const sparkColor = {
    brand: 'text-fg',
    success: 'text-success',
    danger: 'text-danger',
    sky: 'text-fg',
  }[sparkTone]

  return (
    <Link href={href} className="group block">
      <div className="card card-static p-6 transition-colors group-hover:border-brand/40">
        <div className="flex items-start justify-between gap-2">
          <span className={cn('flex h-10 w-10 items-center justify-center rounded-sm', toneBg)}>
            {icon}
          </span>
          {spark ? (
            <Sparkline points={spark} className={cn('h-8 w-20', sparkColor)} />
          ) : (
            <ArrowUpLeft className="h-4 w-4 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
          )}
        </div>

        <p className="tnum font-display mt-4 text-2xl font-semibold text-fg">
          {count !== undefined ? <AnimatedNumber value={count} /> : value}
        </p>
        <p className="mt-1 text-sm text-muted">{label}</p>

        {delta && (
          <p className="mt-3 flex items-center gap-1.5 text-sm">
            <span
              className={cn(
                'inline-flex items-center gap-0.5 font-semibold',
                delta.direction === 'up' ? 'text-success' : 'text-danger',
              )}
            >
              {delta.direction === 'up' ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              <span className="tnum">{delta.value}</span>
            </span>
            {delta.label && <span className="text-muted">{delta.label}</span>}
          </p>
        )}

        {hint && !delta && <p className="mt-3 text-sm text-muted">{hint}</p>}
      </div>
    </Link>
  )
}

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
 * Vision UI treatment — this is the system's most recognisable block: a `.card`
 * (gradient + blur + the glowing radial hairline) carrying a muted 14px label
 * above a white bold number, with the icon in a rounded info-gradient well on
 * the inline end. Hover belongs to this system, so the tile lifts and its edge
 * picks up the accent. Optionally shows a percentage delta (success/danger text
 * + arrow) and a mini sparkline across the bottom.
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
  // Vision UI puts every mini-statistic glyph in the same info-gradient well;
  // the meaning is carried by the number and the delta, not by a per-metric hue.
  // `tone` stays in the API for callers but no longer tints the chrome.
  void tone

  // The sparkline is stroke + fill, never text, so the vivid accent tokens are
  // safe here — they only have to read against the dark card gradient.
  const sparkColor = {
    brand: 'text-brand-dark',
    success: 'text-success-fill',
    danger: 'text-danger-fill',
    sky: 'text-brand-sky',
  }[sparkTone]

  return (
    <Link href={href} className="group block h-full">
      <div className="card hover-lift h-full p-[22px] group-hover:border-brand/40">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {/* Wraps rather than truncates: Arabic KPI labels are phrases, and
                `truncate` was ellipsizing them in the narrowed column. */}
            <p className="line-clamp-2 text-sm text-muted">{label}</p>
            <p className="tnum font-display mt-1.5 text-xl font-bold text-fg">
              {count !== undefined ? <AnimatedNumber value={count} /> : value}
            </p>
          </div>
          <span className="bg-gradient-info flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white">
            {icon}
          </span>
        </div>

        {spark && <Sparkline points={spark} className={cn('mt-4 h-9 w-full', sparkColor)} />}

        <div className="mt-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            {delta ? (
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 font-bold',
                    delta.direction === 'up' ? 'text-success' : 'text-danger',
                  )}
                >
                  {delta.direction === 'up' ? (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  )}
                  <span className="ltr tnum">{delta.value}</span>
                </span>
                {delta.label && <span className="text-muted">{delta.label}</span>}
              </p>
            ) : (
              hint && <p className="text-sm text-muted">{hint}</p>
            )}
          </div>
          {/* The "open" affordance, revealed on hover — the icon well now owns
              the corner the arrow used to sit in. */}
          <ArrowUpLeft className="h-4 w-4 shrink-0 text-brand-dark opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      </div>
    </Link>
  )
}

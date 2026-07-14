'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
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
 * Clickable KPI tile → links to its detail page, lifts on hover, counts up.
 * Optionally shows a percentage delta (green up / red down) and a mini
 * sparkline, matching the reference's stat cards.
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
  // Apple-neutral: every icon tile is the same graphite glass chip — no vivid
  // per-metric colors. (Meaning is carried by the delta pill + the number.)
  // `tone` is kept in the API for callers but no longer tints the chrome.
  void tone
  const toneBg = 'bg-brand-soft text-fg'

  // Sparklines: silver by default; green/red only when the trend itself is the
  // status being shown.
  const sparkColor = {
    brand: 'text-fg',
    success: 'text-success',
    danger: 'text-danger',
    sky: 'text-fg',
  }[sparkTone]

  return (
    <Link href={href} className="block">
      <motion.div
        className="group card card-static p-5"
        whileHover={{
          y: -4,
          borderColor: 'rgb(255 255 255 / 0.22)',
          boxShadow: '0 2px 8px rgb(0 0 0 / 0.4), 0 22px 48px -16px rgb(0 0 0 / 0.6)',
        }}
        whileTap={{ scale: 0.99 }}
        transition={{ type: 'spring', stiffness: 380, damping: 26 }}
      >
        <div className="flex items-start justify-between gap-2">
          <motion.span
            className={cn('flex h-10 w-10 items-center justify-center rounded-xl', toneBg)}
            whileHover={{ rotate: -8, scale: 1.08 }}
            transition={{ type: 'spring', stiffness: 400, damping: 15 }}
          >
            {icon}
          </motion.span>
          {spark ? (
            <Sparkline points={spark} className={cn('h-8 w-20', sparkColor)} />
          ) : (
            <ArrowUpLeft className="h-4 w-4 text-muted opacity-0 transition group-hover:opacity-100" />
          )}
        </div>

        <p className="tnum mt-4 text-2xl font-bold text-fg">
          {count !== undefined ? <AnimatedNumber value={count} /> : value}
        </p>
        <p className="mt-1 text-sm text-muted">{label}</p>

        {delta && (
          <p className="mt-2 flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold',
                delta.direction === 'up'
                  ? 'bg-success/10 text-success'
                  : 'bg-danger/10 text-danger',
              )}
            >
              {delta.direction === 'up' ? (
                <ArrowUpRight className="h-3 w-3" />
              ) : (
                <ArrowDownRight className="h-3 w-3" />
              )}
              <span className="tnum">{delta.value}</span>
            </span>
            {delta.label && <span className="text-muted">{delta.label}</span>}
          </p>
        )}

        {hint && !delta && <p className="mt-2 text-xs text-muted">{hint}</p>}
      </motion.div>
    </Link>
  )
}

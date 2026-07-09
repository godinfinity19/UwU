'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowUpLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

/**
 * Clickable KPI tile → links to its detail page, lifts on hover, counts up.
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
}: {
  label: string
  value?: ReactNode
  count?: number
  hint?: string
  href: string
  icon: ReactNode
  tone?: 'brand' | 'success' | 'warning' | 'danger'
}) {
  const toneBg = {
    brand: 'bg-brand-soft text-brand',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    danger: 'bg-danger/10 text-danger',
  }[tone]

  return (
    <Link href={href} className="block">
      <motion.div
        className="group card p-5"
        whileHover={{ y: -4, boxShadow: '0 12px 32px rgb(16 24 40 / 0.14)' }}
        whileTap={{ scale: 0.99 }}
        transition={{ type: 'spring', stiffness: 380, damping: 26 }}
      >
        <div className="flex items-start justify-between">
          <motion.span
            className={cn('flex h-10 w-10 items-center justify-center rounded-xl', toneBg)}
            whileHover={{ rotate: -8, scale: 1.08 }}
            transition={{ type: 'spring', stiffness: 400, damping: 15 }}
          >
            {icon}
          </motion.span>
          <ArrowUpLeft className="h-4 w-4 text-muted opacity-0 transition group-hover:opacity-100" />
        </div>
        <p className="mt-4 text-2xl font-bold text-fg">
          {count !== undefined ? <AnimatedNumber value={count} /> : value}
        </p>
        <p className="mt-1 text-sm text-muted">{label}</p>
        {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
      </motion.div>
    </Link>
  )
}

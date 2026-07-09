import Link from 'next/link'
import { ArrowUpLeft, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Clickable KPI tile → links to its detail page (Overview interactivity rule). */
export function KpiCard({
  label,
  value,
  hint,
  href,
  icon: Icon,
  tone = 'brand',
}: {
  label: string
  value: ReactNode
  hint?: string
  href: string
  icon: LucideIcon
  tone?: 'brand' | 'success' | 'warning' | 'danger'
}) {
  const toneBg = {
    brand: 'bg-brand-soft text-brand',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    danger: 'bg-danger/10 text-danger',
  }[tone]

  return (
    <Link
      href={href}
      className="group card p-5 transition hover:-translate-y-0.5 hover:shadow-pop"
    >
      <div className="flex items-start justify-between">
        <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', toneBg)}>
          <Icon className="h-5 w-5" />
        </span>
        <ArrowUpLeft className="h-4 w-4 text-muted opacity-0 transition group-hover:opacity-100" />
      </div>
      <p className="mt-4 text-2xl font-bold text-fg">{value}</p>
      <p className="mt-1 text-sm text-muted">{label}</p>
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </Link>
  )
}

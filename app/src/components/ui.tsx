import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Small presentational primitives shared across pages (server-safe). */

type CardVariant = 'default' | 'gradient'

const cardVariantClasses: Record<CardVariant, string> = {
  default: '',
  // Emphasis comes from a surface change, not chrome (spec: "when in doubt
  // about emphasis, alternate surface before adding chrome").
  gradient: 'bg-brand-soft',
}

export function Card({
  className,
  children,
  variant = 'default',
}: {
  className?: string
  children: ReactNode
  variant?: CardVariant
}) {
  return <div className={cn('card', cardVariantClasses[variant], className)}>{children}</div>
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  // Spec §Layout: 24px card padding.
  return <div className={cn('p-6', className)}>{children}</div>
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl font-semibold text-fg">{title}</h1>
        {description && <p className="mt-2 text-base text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  // No accent bar: the spec carries hierarchy with type and whitespace only.
  return <h2 className="mb-4 font-display text-lg font-semibold text-fg">{children}</h2>
}

type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'muted'

// Status reads as a small colored dot beside quiet text — the vivid `*-fill`
// tones are safe here because they are never the text colour.
const toneDotClasses: Record<Tone, string> = {
  brand: 'bg-brand',
  success: 'bg-success-fill',
  warning: 'bg-warning-fill',
  danger: 'bg-danger-fill',
  muted: 'bg-muted',
}

export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-card px-3 py-1 text-sm text-fg">
      <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', toneDotClasses[tone])} />
      {children}
    </span>
  )
}

/** Default EmptyState illustration: clapperboard + play (inline SVG, CSP-safe). */
function EmptyIllustration() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-6 w-6"
    >
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 9h18" />
      <path d="m7 5 2 4" />
      <path d="m12 5 2 4" />
      <path d="m17 5 2 4" />
      <path d="M10.5 12.75l3.5 2-3.5 2z" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}) {
  // Museum-grade air: no halo, no gradient, no shadow — just a quiet dashed
  // hairline and a lot of whitespace around a single Action Blue mark.
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-border bg-card px-6 py-20 text-center">
      <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand">
        {icon ?? <EmptyIllustration />}
      </span>
      <h3 className="font-display text-lg font-semibold text-fg">{title}</h3>
      {description && <p className="mt-2 max-w-sm text-base text-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

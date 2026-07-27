import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Small presentational primitives shared across pages (server-safe). */

type CardVariant = 'default' | 'gradient'

const cardVariantClasses: Record<CardVariant, string> = {
  default: '',
  // Highlighted card: Vision UI's violet primary gradient behind white text.
  gradient: 'bg-gradient-brand text-white',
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
  // Vision UI's Card sets padding: 22px.
  return <div className={cn('p-[22px]', className)}>{children}</div>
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
        {/* h3 — 30px / 500, the dashboard page title in Vision UI. */}
        <h1 className="font-display text-2xl font-medium text-fg">{title}</h1>
        {description && <p className="mt-2 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  // h5 — 20px / 500, with the info gradient as a small leading rule.
  return (
    <h2 className="mb-4 flex items-center gap-2.5 font-display text-lg font-medium text-fg">
      <span aria-hidden className="bg-gradient-info h-4 w-1 shrink-0 rounded-pill" />
      {children}
    </h2>
  )
}

type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'muted'

// Status reads as a small glowing dot beside quiet text — the vivid `*-fill`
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
    <span className="inline-flex items-center gap-1.5 rounded-pill border border-border/60 bg-white/5 px-3 py-1 text-sm text-fg">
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
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
      <span className="bg-gradient-info mb-5 flex h-14 w-14 items-center justify-center rounded-card text-white shadow-glow">
        {icon ?? <EmptyIllustration />}
      </span>
      <h3 className="font-display text-lg font-medium text-fg">{title}</h3>
      {description && <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

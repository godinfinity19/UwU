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
        {/* `text-page` is the incoming scale's own dashboard-title step. The old
            `text-2xl` still resolves through the bridge, but it resolves to a
            LEGACY value — naming the canonical step means this heading tracks the
            type system instead of a compatibility alias. */}
        <h1 className="font-display text-page font-semibold text-fg">{title}</h1>
        {description && <p className="mt-2 text-card text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  // `text-sub` is the canonical section step. The leading rule keeps its brand
  // gradient — it carries no text, so the gradient's contrast is not in play.
  return (
    <h2 className="mb-4 flex items-center gap-2.5 font-display text-sub font-semibold text-fg">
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
    /* `bg-white/5` was a subtle LIFT on the old navy card. On warm paper it is
       nothing at all — a 5%-white wash over white — so the badge lost its body
       and read as floating text between two hairlines. `bg-ink-50` is the
       incoming system's quiet fill and gives it back. */
    <span className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-ink-50 px-3 py-1 text-card text-fg">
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
      <h3 className="font-display text-sub font-semibold text-fg">{title}</h3>
      {description && <p className="mt-2 max-w-sm text-card leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

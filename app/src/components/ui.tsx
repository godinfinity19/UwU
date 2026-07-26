import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Small presentational primitives shared across pages (server-safe). */

type CardVariant = 'default' | 'gradient'

const cardVariantClasses: Record<CardVariant, string> = {
  default: '',
  // Flat violet-tinted surface for highlighted cards (no gradients — Raw Studio).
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
  return <div className={cn('p-5', className)}>{children}</div>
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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-fg">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-fg">
      {/* Gradient accent bar ties section headings to the brand system. */}
      <span aria-hidden className="gradient-brand h-4 w-1 shrink-0 rounded-full" />
      {children}
    </h2>
  )
}

type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'muted'

// Flat sticker badges (Raw Studio): loud fill + 2px ink border. Text color is
// fixed per fill for contrast (dark on yellow/green/amber, white on violet/red).
const toneClasses: Record<Tone, string> = {
  brand: 'bg-brand text-white',
  success: 'bg-success text-black',
  warning: 'bg-warning text-black',
  danger: 'bg-danger text-white',
  muted: 'bg-card2 text-fg',
}

export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border-2 border-ink px-2.5 py-0.5 text-xs font-bold',
        toneClasses[tone],
      )}
    >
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
    <div className="relative flex flex-col items-center justify-center overflow-hidden rounded-card border border-dashed border-border card px-6 py-16 text-center">
      {/* Faint brand halo keeps the empty space from feeling flat. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top,rgb(var(--brand)/0.08),transparent_70%)]"
      />
      <span className="gradient-brand relative mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-glow">
        {icon ?? <EmptyIllustration />}
      </span>
      <h3 className="relative text-base font-semibold text-fg">{title}</h3>
      {description && (
        <p className="relative mt-1 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      )}
      {action && <div className="relative mt-4">{action}</div>}
    </div>
  )
}

import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Landing-page CTA links — one visual system for every call to action.
 *
 * «Apple» (ADR-033): a tile carries at most two CTAs and both are pills — the
 * Action Blue `.btn-pop` and its outlined companion `.btn-ghost`. There is no
 * second accent, no gradient and no shadow; the press state is scale(0.95),
 * which both component classes already own.
 *
 * The four names are historical. `GradientCta`/`GhostCta` are the pair used on
 * light and parchment tiles; `LightCta`/`GlassCta` are the same pair rebalanced
 * for a dark tile, where Action Blue sinks into the near-black surface.
 * Server-safe (plain <Link>), styled purely with tokens.
 */

// Spec §button-primary: pill, body type (17px), 11px 22px padding — rounded to
// the 8pt grid so the touch target clears 44px.
const CTA_BASE = 'inline-flex items-center justify-center gap-2 px-6 py-3 text-base'

/** Primary CTA — the Action Blue pill. One per tile. */
export function GradientCta({
  href,
  children,
  className,
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <Link href={href} className={cn(CTA_BASE, 'btn-pop', className)}>
      {children}
    </Link>
  )
}

/** Secondary CTA — the outlined Action Blue pill that pairs with GradientCta. */
export function GhostCta({
  href,
  children,
  className,
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <Link href={href} className={cn(CTA_BASE, 'btn-ghost', className)}>
      {children}
    </Link>
  )
}

/** Primary CTA on a dark tile — a white pill with near-black label. */
export function LightCta({
  href,
  children,
  className,
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <Link
      href={href}
      className={cn(
        CTA_BASE,
        'rounded-pill bg-white text-tile transition-transform active:scale-95',
        className,
      )}
    >
      {children}
    </Link>
  )
}

/** Secondary CTA on a dark tile — outlined in white. */
export function GlassCta({
  href,
  children,
  className,
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <Link
      href={href}
      className={cn(
        CTA_BASE,
        'rounded-pill border border-white/40 text-white transition-colors hover:bg-white/10 active:scale-95',
        className,
      )}
    >
      {children}
    </Link>
  )
}

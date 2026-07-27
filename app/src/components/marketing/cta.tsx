import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Landing-page CTA links — one visual system for every call to action.
 *
 * «Vision UI» (ADR-035): the system runs an accent PAIR, so a tile carries the
 * violet primary (`.btn-pop`) and, next to it, either the outlined `.btn-ghost`
 * or the info blue→cyan `.btn-info`. Gradients and hover glow are part of the
 * language here — the button classes own the radius (12), the 700 weight, the
 * brightness-and-glow hover and the scale(0.98) press.
 *
 * The four names are historical. `GradientCta`/`GhostCta` are the default pair;
 * `LightCta`/`GlassCta` are the same pair rebalanced for a surface that already
 * carries a violet gradient (a cover panel), where the violet CTA would vanish
 * into its own background.
 * Server-safe (plain <Link>), styled purely with tokens.
 */

// Vision UI's `button` type is 14px/700; these page-level CTAs step up to body
// size, with padding rounded to the 8pt grid so the touch target clears 44px.
const CTA_BASE = 'inline-flex items-center justify-center gap-2 px-6 py-3 text-base'

/** Primary CTA — the violet gradient. One per tile. */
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

/** Secondary CTA — the outlined action on glass that pairs with GradientCta. */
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

/** Primary CTA over a violet surface — the other half of the pair, info blue→cyan. */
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
    <Link href={href} className={cn(CTA_BASE, 'btn-info', className)}>
      {children}
    </Link>
  )
}

/** Secondary CTA over a coloured surface — a quiet white-hairline glass pill. */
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
        'rounded-button border border-white/30 bg-white/5 font-bold text-white transition-colors hover:bg-white/10 active:scale-95',
        className,
      )}
    >
      {children}
    </Link>
  )
}

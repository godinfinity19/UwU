import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Landing-page CTA links — one visual system for every call to action.
 * Server-safe (plain <Link>), styled purely with tokens.
 */

const CTA_BASE =
  'inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold ' +
  'transition-all duration-300 active:scale-[0.98]'

/** Primary gradient CTA with brand glow — for light surfaces. */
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
    <Link
      href={href}
      className={cn(CTA_BASE, 'gradient-brand text-white shadow-glow hover:brightness-110', className)}
    >
      {children}
    </Link>
  )
}

/** Quiet secondary CTA — for light surfaces. */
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
    <Link
      href={href}
      className={cn(
        CTA_BASE,
        'border border-border input-glass font-semibold text-fg hover:border-brand/40 hover:text-brand',
        className,
      )}
    >
      {children}
    </Link>
  )
}

/** Solid white CTA — the primary action on gradient surfaces. */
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
      className={cn(CTA_BASE, 'bg-white text-brand shadow-pop hover:bg-white/90', className)}
    >
      {children}
    </Link>
  )
}

/** Glass CTA — the secondary action on gradient surfaces. */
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
      className={cn(CTA_BASE, 'glass rounded-xl font-semibold text-white hover:bg-white/20', className)}
    >
      {children}
    </Link>
  )
}

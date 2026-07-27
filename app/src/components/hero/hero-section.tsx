/**
 * Dashboard hero — the «Vision UI» card scaled up (ADR-035): the diagonal
 * gradient surface with backdrop blur, radius 20 and the radial hairline that
 * glows brightest mid-edge. It pairs a headline + live stats + the violet/ghost
 * CTA pair with the WebGL content orb, which is this surface's "product
 * photography" and carries its own presence.
 *
 * Server component: it ships zero client JS of its own; the only interactive
 * island is `HeroOrbLazy` (WebGL, self-gated and post-LCP).
 *
 * RTL-first: spacing/alignment use logical utilities only (ps/pe/ms/me/start/end);
 * the CTA arrow points `start`-ward (left in this Arabic UI) as the forward cue.
 */

import Link from 'next/link'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { HeroOrbLazy } from './hero-orb-lazy'

export type HeroStat = {
  label: string
  value: string
}

export type HeroSectionProps = {
  title: string
  subtitle: string
  stats: HeroStat[]
  ctaHref: string
  ctaLabel: string
  secondaryHref?: string
  secondaryLabel?: string
  /** Small pill above the title. Defaults to an Arabic label for this ERP. */
  eyebrow?: string
  className?: string
}

export function HeroSection({
  title,
  subtitle,
  stats,
  ctaHref,
  ctaLabel,
  secondaryHref,
  secondaryLabel,
  eyebrow = 'مصنع المحتوى الذكي',
  className,
}: HeroSectionProps): JSX.Element {
  const hasSecondary = Boolean(secondaryHref && secondaryLabel)

  return (
    <section className={cn('card overflow-hidden p-6 sm:p-9 lg:p-12', className)}>
      <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
        {/* ── Copy column ─────────────────────────────────────────────── */}
        <div className="text-center lg:text-start">
          <span className="inline-flex items-center gap-2 rounded-pill border border-brand/40 bg-brand-soft px-4 py-1.5 text-xs font-bold text-brand-dark">
            <Sparkles className="h-3.5 w-3.5" />
            {eyebrow}
          </span>

          <h1 className="font-display mt-6 text-3xl font-semibold leading-tight text-fg sm:text-4xl">
            {title}
          </h1>

          <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-muted lg:mx-0">
            {subtitle}
          </p>

          {stats.length > 0 && (
            <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
              {/* Nested wells use the flat sidenav-button tile, not a second
                  card: a gradient inside a gradient reads as noise. */}
              {stats.map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-border/50 bg-card2/70 px-4 py-3 text-center"
                >
                  <div className="tnum text-xl font-semibold text-fg">
                    <span className="ltr">{stat.value}</span>
                  </div>
                  <div className="mt-1 text-sm text-muted">{stat.label}</div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            <Link
              href={ctaHref}
              className="btn-pop inline-flex items-center gap-2 px-6 py-3 text-base"
            >
              {ctaLabel}
              <ArrowLeft className="h-4 w-4" />
            </Link>

            {hasSecondary && (
              <Link
                href={secondaryHref as string}
                className="btn-ghost inline-flex items-center gap-2 px-6 py-3 text-base"
              >
                {secondaryLabel}
              </Link>
            )}
          </div>
        </div>

        {/* ── Orb column ──────────────────────────────────────────────── */}
        <div className="relative mx-auto w-full max-w-[20rem] sm:max-w-sm">
          <HeroOrbLazy />
        </div>
      </div>
    </section>
  )
}

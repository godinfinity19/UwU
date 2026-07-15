/**
 * Dashboard hero — a dark, glass-and-glow surface pairing a headline + stats +
 * CTAs with the WebGL content orb. Server component: it ships zero client JS of
 * its own; the only interactive islands are `HeroOrbLazy` (WebGL, self-gated)
 * and `Tilt` (mouse-follow, reduced-motion aware).
 *
 * RTL-first: spacing/alignment use logical utilities only (ps/pe/ms/me/start/end);
 * the CTA arrow points `start`-ward (left in this Arabic UI) as the forward cue.
 */

import Link from 'next/link'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { GlowBackdrop, GridMesh } from '@/components/decor'
import { Tilt } from '@/components/motion/primitives'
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
    <section
      className={cn(
        'relative isolate overflow-hidden rounded-[1.75rem] border border-white/10',
        // Translucent glass stage so the ocean gradient behind it shows through;
        // a soft dark tint keeps the white hero text readable over the backdrop.
        'bg-[rgb(8_8_10/0.34)] backdrop-blur-2xl',
        'p-6 shadow-glow sm:p-9 lg:p-12',
        className,
      )}
    >
      {/* Ambient depth: soft light bloom + a faint blueprint grid. */}
      <GlowBackdrop tone="light" />
      <GridMesh className="text-white/[0.05]" />

      <div className="relative z-10 grid items-center gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
        {/* ── Copy column ─────────────────────────────────────────────── */}
        <div className="text-center lg:text-start">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/10 px-3.5 py-1.5 text-xs font-bold text-brand">
            <Sparkles className="h-3.5 w-3.5" />
            {eyebrow}
          </span>

          <h1 className="mt-5 text-3xl font-extrabold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-5xl">
            {title}
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/70 sm:text-base lg:mx-0">
            {subtitle}
          </p>

          {stats.length > 0 && (
            <div className="mt-7 flex flex-wrap justify-center gap-3 lg:justify-start">
              {stats.map((stat) => (
                <div key={stat.label} className="glass px-4 py-3 text-center lg:text-start">
                  <div className="text-lg font-extrabold text-white sm:text-xl">{stat.value}</div>
                  <div className="mt-0.5 text-xs font-medium text-white/70">{stat.label}</div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            <Link
              href={ctaHref}
              className="gradient-brand inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold text-white shadow-glow transition hover:brightness-110"
            >
              {ctaLabel}
              <ArrowLeft className="h-4 w-4" />
            </Link>

            {hasSecondary && (
              <Link
                href={secondaryHref as string}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:border-brand/40 hover:bg-white/10"
              >
                {secondaryLabel}
              </Link>
            )}
          </div>
        </div>

        {/* ── Orb column ──────────────────────────────────────────────── */}
        <div className="relative mx-auto w-full max-w-[20rem] sm:max-w-sm">
          <Tilt max={8} className="[transform-style:preserve-3d]">
            <HeroOrbLazy />
          </Tilt>
        </div>
      </div>
    </section>
  )
}

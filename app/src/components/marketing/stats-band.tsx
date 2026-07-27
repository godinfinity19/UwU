'use client'

import { Clapperboard, Eye, Share2, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber, RevealOnScroll } from '@/components/motion/primitives'
import { Sparkline } from '@/components/decor'

// Decorative sparkline shapes only — marketing texture, not real data series.
const SPARKS = {
  followers: [4, 7, 6, 10, 9, 13, 12, 16],
  views: [3, 5, 8, 7, 11, 10, 14, 18],
  clips: [6, 5, 9, 8, 12, 10, 13, 15],
  platforms: [4, 6, 5, 8, 7, 10, 9, 12],
} as const

function StatTile({
  icon,
  value,
  label,
  spark,
}: {
  icon: ReactNode
  value: ReactNode
  label: string
  spark: readonly number[]
}) {
  return (
    <div className="card hover-lift p-6 text-center">
      <span className="bg-gradient-info mx-auto flex h-11 w-11 items-center justify-center rounded-lg text-white">
        {icon}
      </span>
      {/* Latin/numeric run stays LTR on the inline value itself. */}
      <p className="tnum mt-4 text-3xl font-semibold leading-none text-fg sm:text-4xl">
        <span className="ltr">{value}</span>
      </p>
      <p className="mt-3 text-sm text-muted">{label}</p>
      <Sparkline points={[...spark]} className="mx-auto mt-4 h-7 w-16 text-brand-dark/60" />
    </div>
  )
}

/**
 * Social-proof band — four «Vision UI» mini-statistic cards on the navy canvas:
 * gradient surface, glowing hairline, an info-gradient icon well and a cyan
 * sparkline. The tiles carry the section, so the band itself needs no fill.
 */
export function StatsBand() {
  return (
    <section className="px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <RevealOnScroll>
          <h2 className="font-display text-center text-3xl font-semibold text-fg sm:text-4xl">
            المصنع بالأرقام
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-center text-lg leading-relaxed text-muted">
            نتائج حقيقية من حسابات تُدار بمصنع الريلز يوميًا.
          </p>
          <div className="mt-16 grid grid-cols-2 gap-6 lg:grid-cols-4">
            <StatTile
              icon={<Users className="h-5 w-5" />}
              value={<AnimatedNumber value={595} format={(n) => `${Math.round(n)}K+`} />}
              label="متابع تتم إدارتهم"
              spark={SPARKS.followers}
            />
            <StatTile
              icon={<Eye className="h-5 w-5" />}
              value={<AnimatedNumber value={55} format={(n) => `${Math.round(n)}M+`} />}
              label="مشاهدة عبر المنصات"
              spark={SPARKS.views}
            />
            <StatTile
              icon={<Clapperboard className="h-5 w-5" />}
              value={<AnimatedNumber value={9} />}
              label="مقاطع من كل فيديو"
              spark={SPARKS.clips}
            />
            <StatTile
              icon={<Share2 className="h-5 w-5" />}
              value={<AnimatedNumber value={3} />}
              label="منصات نشر مدعومة"
              spark={SPARKS.platforms}
            />
          </div>
        </RevealOnScroll>
      </div>
    </section>
  )
}

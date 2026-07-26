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
    <div className="text-center">
      <span className="mx-auto flex h-6 w-6 items-center justify-center text-white/55">{icon}</span>
      <p className="ltr tnum mt-4 text-3xl font-semibold leading-none sm:text-4xl">{value}</p>
      <p className="mt-3 text-sm text-white/70">{label}</p>
      <Sparkline points={[...spark]} className="mx-auto mt-4 h-7 w-16 text-white/35" />
    </div>
  )
}

/**
 * Social-proof band — the dark tile in the landing rhythm. The numbers sit
 * directly on the near-black canvas: no cards, no frames, no glass. `.tile-dark`
 * is safe here because the band contains no links to recolour.
 */
export function StatsBand() {
  return (
    <section className="tile-dark px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <RevealOnScroll>
          <h2 className="font-display text-center text-3xl font-semibold sm:text-4xl">
            المصنع بالأرقام
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-center text-xl leading-relaxed text-white/70">
            نتائج حقيقية من حسابات تُدار بمصنع الريلز يوميًا.
          </p>
          <div className="mt-16 grid grid-cols-2 gap-10 lg:grid-cols-4">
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

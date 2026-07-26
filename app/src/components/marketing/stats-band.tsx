'use client'

import { Clapperboard, Eye, Share2, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber, RevealOnScroll } from '@/components/motion/primitives'
import { GlowBackdrop, GridMesh, Sparkline } from '@/components/decor'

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
    <div className="glass p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-inset ring-white/25">
          {icon}
        </span>
        <Sparkline points={[...spark]} className="h-7 w-16 text-white/70" />
      </div>
      <p className="ltr mt-3 text-start text-3xl font-extrabold leading-none">{value}</p>
      <p className="mt-2 text-xs font-medium text-white/75">{label}</p>
    </div>
  )
}

/** Social-proof band: animated counters on a gradient surface with glass tiles. */
export function StatsBand() {
  return (
    <section className="py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <RevealOnScroll>
          <div className="gradient-brand relative overflow-hidden rounded-2xl p-6 text-white shadow-glow sm:p-10">
            <GlowBackdrop tone="light" />
            <GridMesh />
            <div className="relative z-10">
              <h2 className="text-center text-2xl font-extrabold tracking-tight sm:text-3xl">
                المصنع بالأرقام
              </h2>
              <p className="mx-auto mt-2 max-w-md text-center text-sm leading-relaxed text-white/80">
                نتائج حقيقية من حسابات تُدار بمصنع الريلز يوميًا.
              </p>
              <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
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
            </div>
          </div>
        </RevealOnScroll>
      </div>
    </section>
  )
}

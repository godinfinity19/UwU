'use client'

import { useRef } from 'react'
import { motion, useScroll, useTransform } from 'framer-motion'
import { ArrowLeft, CheckCircle2, Sparkles } from 'lucide-react'
import { ReelsMosaic } from '@/components/decor'
import { EASE } from './ease'
import { GhostCta, GradientCta } from './cta'

const HEADLINE_TRUST_POINTS = ['إعداد في دقائق', 'بدون بطاقة ائتمان', 'إلغاء في أي وقت'] as const

/**
 * Landing hero — the opening «Apple» tile (ADR-033): a full-bleed parchment band
 * holding one centered stack — eyebrow → display headline → 28px tagline → two
 * pill CTAs → the product visual. The visual is the only element in the tile
 * that carries elevation (`.shadow-product`, the system's single shadow); the
 * band itself has no border, no rule and no rounded wrapper — the next tile's
 * colour change is the divider.
 */
export function Hero({ isAuthed }: { isAuthed: boolean }) {
  const sectionRef = useRef<HTMLElement>(null)
  // Subtle parallax: the visual drifts up slightly as the hero scrolls away.
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end start'],
  })
  const visualY = useTransform(scrollYProgress, [0, 1], [0, -48])

  return (
    <section
      ref={sectionRef}
      className="tile-parchment overflow-hidden px-4 pb-20 pt-32 sm:px-6 sm:pt-36"
    >
      <div className="mx-auto max-w-3xl text-center">
        <motion.span
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
          className="inline-flex items-center gap-2 rounded-pill border border-border bg-brand-soft px-4 py-1.5 text-xs font-semibold text-brand"
        >
          <Sparkles className="h-3.5 w-3.5" />
          من فيديو طويل إلى ريلز — تلقائيًا بالكامل
        </motion.span>

        <motion.h1
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.08 }}
          className="font-display mt-6 text-4xl font-semibold leading-tight sm:text-5xl"
        >
          حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.16 }}
          className="mx-auto mt-6 max-w-2xl text-xl leading-relaxed text-muted-strong sm:text-2xl"
        >
          الذكاء الاصطناعي يختار أفضل اللحظات، يقصّها 9:16 بجودة 1080 مع صوت نقي، وينشرها
          على يوتيوب وفيسبوك وإنستجرام — تلقائيًا.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.24 }}
          className="mt-8 flex flex-wrap items-center justify-center gap-3"
        >
          {isAuthed ? (
            <>
              <GradientCta href="/overview">
                دخول للوحة التحكم
                <ArrowLeft className="h-4 w-4" />
              </GradientCta>
              <GhostCta href="#features">استكشف المميزات</GhostCta>
            </>
          ) : (
            <>
              <GradientCta href="/login?mode=signup">
                ابدأ مجانًا
                <ArrowLeft className="h-4 w-4" />
              </GradientCta>
              <GhostCta href="/login">تسجيل الدخول</GhostCta>
            </>
          )}
        </motion.div>

        <motion.ul
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.36 }}
          className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted"
        >
          {HEADLINE_TRUST_POINTS.map((point) => (
            <li key={point} className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-success" />
              {point}
            </li>
          ))}
        </motion.ul>
      </div>

      {/* ── Product visual ───────────────────────────────────────────────
          The reel frames rest directly on the parchment — no stage, no frame,
          no mesh behind them. Each frame carries `.shadow-product` itself (see
          ReelsMosaic), which is the only elevation in the whole system. */}
      <motion.div
        style={{ y: visualY }}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}
        className="mx-auto mt-20 max-w-xl"
      >
        <ReelsMosaic className="flex" />
        <p className="mx-auto mt-10 w-fit rounded-pill border border-border bg-card px-4 py-1.5 text-xs font-semibold text-fg">
          ✓ 9 مقاطع جاهزة من فيديو واحد
        </p>
      </motion.div>
    </section>
  )
}

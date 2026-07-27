'use client'

import { useRef } from 'react'
import { motion, useScroll, useTransform } from 'framer-motion'
import { ArrowLeft, CheckCircle2, Sparkles } from 'lucide-react'
import { ReelsMosaic } from '@/components/decor'
import { EASE } from './ease'
import { GhostCta, GradientCta } from './cta'

const HEADLINE_TRUST_POINTS = ['إعداد في دقائق', 'بدون بطاقة ائتمان', 'إلغاء في أي وقت'] as const

/**
 * Landing hero — the opening «Vision UI» section (ADR-035). It sits directly on
 * the navy cover gradient the body paints, with two soft accent glows (info blue
 * and primary violet) blurred behind the stack: that colour bloom is the depth
 * cue in this system, in place of a section fill. The centered column runs
 * eyebrow → gradient headline → tagline → violet + outlined CTAs → the product
 * visual, which carries the system's `.shadow-product`.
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
    <section ref={sectionRef} className="relative overflow-hidden px-4 pb-20 pt-32 sm:px-6 sm:pt-36">
      {/* Accent bloom — the pair, blurred far enough to stay atmosphere. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-24 start-1/4 h-72 w-72 rounded-full bg-brand/20 blur-[130px]"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute bottom-10 end-1/4 h-72 w-72 rounded-full bg-brand-violet/20 blur-[130px]"
      />

      <div className="relative mx-auto max-w-3xl text-center">
        <motion.span
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
          className="inline-flex items-center gap-2 rounded-pill border border-brand/40 bg-brand-soft px-4 py-1.5 text-xs font-bold text-brand-dark"
        >
          <Sparkles className="h-3.5 w-3.5" />
          من فيديو طويل إلى ريلز — تلقائيًا بالكامل
        </motion.span>

        {/*
          Vision UI fades its display headings out along the type. The system's
          own `--gradient-text` runs at 97.89deg, i.e. it fades the RIGHT edge —
          which in this RTL page is where every Arabic line STARTS, so it would
          dim the first words below AA. The sheen is rebuilt vertically from the
          same `--fg` token instead: direction-neutral, legible in both themes.
        */}
        <motion.h1
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.08 }}
          className="font-display mt-6 bg-gradient-to-b from-fg to-fg/70 bg-clip-text text-4xl font-semibold leading-tight text-transparent sm:text-5xl"
        >
          حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.16 }}
          className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted sm:text-xl"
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
          The reel frames float on the navy canvas, each carrying
          `.shadow-product` itself (see ReelsMosaic) — the treatment Vision UI
          reserves for imagery. The caption under them is a glass pill. */}
      <motion.div
        style={{ y: visualY }}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}
        className="relative mx-auto mt-20 max-w-xl"
      >
        <ReelsMosaic className="flex" />
        <p className="ring-gradient mx-auto mt-10 w-fit rounded-pill bg-card2/70 px-4 py-2 text-xs font-bold text-fg backdrop-blur">
          ✓ 9 مقاطع جاهزة من فيديو واحد
        </p>
      </motion.div>
    </section>
  )
}

'use client'

import { useRef } from 'react'
import { motion, useScroll, useTransform } from 'framer-motion'
import { ArrowLeft, CheckCircle2, Sparkles } from 'lucide-react'
import { GlowBackdrop, GridMesh, ReelsMosaic } from '@/components/decor'
import { EASE } from './ease'
import { GhostCta, GradientCta } from './cta'

const HEADLINE_TRUST_POINTS = ['إعداد في دقائق', 'بدون بطاقة ائتمان', 'إلغاء في أي وقت'] as const

/** Landing hero: headline + CTAs + a gradient "stage" carrying the reels visual. */
export function Hero({ isAuthed }: { isAuthed: boolean }) {
  const sectionRef = useRef<HTMLElement>(null)
  // Subtle parallax: the visual drifts up slightly as the hero scrolls away.
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end start'],
  })
  const visualY = useTransform(scrollYProgress, [0, 1], [0, -48])

  return (
    <section ref={sectionRef} className="relative overflow-hidden pb-20 pt-32 sm:pt-36">
      <GlowBackdrop tone="brand" />

      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1.1fr_0.9fr]">
        {/* ── Copy column ─────────────────────────────────────────────── */}
        <div className="text-center lg:text-start">
          <motion.span
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: EASE }}
            className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand-soft px-3.5 py-1.5 text-xs font-bold text-brand"
          >
            <Sparkles className="h-3.5 w-3.5" />
            من فيديو طويل إلى ريلز — تلقائيًا بالكامل
          </motion.span>

          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE, delay: 0.08 }}
            className="mt-5 text-4xl font-extrabold leading-[1.15] tracking-tight sm:text-5xl"
          >
            حوّل فيديو واحد طويل إلى{' '}
            <span className="text-gradient-brand">ريلز يومية</span> جاهزة للنشر
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE, delay: 0.16 }}
            className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg lg:mx-0"
          >
            الذكاء الاصطناعي يختار أفضل اللحظات، يقصّها 9:16 بجودة 1080 مع صوت نقي، وينشرها
            على يوتيوب وفيسبوك وإنستجرام — تلقائيًا.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE, delay: 0.24 }}
            className="mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start"
          >
            {isAuthed ? (
              <>
                <GradientCta href="/overview" className="px-7 py-3 text-base">
                  دخول للوحة التحكم
                  <ArrowLeft className="h-4 w-4" />
                </GradientCta>
                <GhostCta href="#features" className="px-7 py-3 text-base">
                  استكشف المميزات
                </GhostCta>
              </>
            ) : (
              <>
                <GradientCta href="/login?mode=signup" className="px-7 py-3 text-base">
                  ابدأ مجانًا
                  <ArrowLeft className="h-4 w-4" />
                </GradientCta>
                <GhostCta href="/login" className="px-7 py-3 text-base">
                  تسجيل الدخول
                </GhostCta>
              </>
            )}
          </motion.div>

          <motion.ul
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, ease: EASE, delay: 0.36 }}
            className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-muted lg:justify-start"
          >
            {HEADLINE_TRUST_POINTS.map((point) => (
              <li key={point} className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                {point}
              </li>
            ))}
          </motion.ul>
        </div>

        {/* ── Visual column: gradient stage + floating reels ─────────── */}
        <motion.div
          style={{ y: visualY }}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}
        >
          <div className="gradient-brand relative overflow-hidden rounded-3xl p-6 pb-10 pt-12 shadow-glow sm:p-8 sm:pb-12 sm:pt-14">
            <GlowBackdrop tone="light" />
            <GridMesh />
            <ReelsMosaic className="relative z-10 flex" />
            <p className="glass relative z-10 mx-auto mt-8 w-fit rounded-full px-4 py-1.5 text-xs font-bold text-white">
              ✓ 9 مقاطع جاهزة من فيديو واحد
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  )
}

'use client'

import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'framer-motion'
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

// One shared easing/timing so the whole app feels like a single motion system.
// Mirrors --ease-out-quint in globals.css.
const EASE = [0.22, 1, 0.36, 1] as const
const SPRING = { type: 'spring' as const, stiffness: 340, damping: 26 }

// The card's hover elevation, as an animatable (interpolable) shadow string so
// framer can tween it. Mirrors --shadow-card-hover.
const HOVER_SHADOW = '0 2px 8px rgb(0 0 0 / 0.4), 0 22px 48px -16px rgb(0 0 0 / 0.6)'

/** Fade + slide-up on mount. */
export function FadeIn({
  children,
  className,
  delay = 0,
  y = 12,
}: {
  children: ReactNode
  className?: string
  delay?: number
  y?: number
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

/** Container that staggers the entrance of its <StaggerItem> children. */
export function Stagger({
  children,
  className,
  gap = 0.07,
  delay = 0,
}: {
  children: ReactNode
  className?: string
  gap?: number
  delay?: number
}) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={{ show: { transition: { staggerChildren: gap, delayChildren: delay } } }}
    >
      {children}
    </motion.div>
  )
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 16 },
        show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } },
      }}
    >
      {children}
    </motion.div>
  )
}

/** Fade + slide-up the first time the element scrolls into view. */
export function RevealOnScroll({
  children,
  className,
  delay = 0,
  y = 22,
}: {
  children: ReactNode
  className?: string
  delay?: number
  y?: number
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-70px' }}
      transition={{ duration: 0.6, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

/**
 * Scroll-reveal container that staggers its <StaggerItem> children the first
 * time it enters the viewport. Pairs with StaggerItem (same variants).
 */
export function RevealStagger({
  children,
  className,
  gap = 0.08,
}: {
  children: ReactNode
  className?: string
  gap?: number
}) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: '-70px' }}
      variants={{ show: { transition: { staggerChildren: gap } } }}
    >
      {children}
    </motion.div>
  )
}

/**
 * A card that lifts on hover with a brand-tinted shadow — the unified hover
 * language. Opts out of the CSS `.card:hover` (via `card-static`) so framer
 * owns the transform and the two don't fight.
 */
export function MotionCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <motion.div
      className={cn('card card-static', className)}
      whileHover={{ y: -4, borderColor: 'rgb(255 255 255 / 0.22)', boxShadow: HOVER_SHADOW }}
      whileTap={{ scale: 0.99 }}
      transition={SPRING}
    >
      {children}
    </motion.div>
  )
}

/**
 * Mouse-follow 3D tilt for premium, physical-feeling hover on a hero/feature
 * surface. Respects reduced-motion (renders a plain div then). Give it a
 * `perspective` wrapper by keeping it isolated; children get `preserve-3d`.
 */
export function Tilt({
  children,
  className,
  max = 8,
  scale = 1.015,
}: {
  children: ReactNode
  className?: string
  max?: number
  scale?: number
}) {
  const reduce = useReducedMotion()
  const px = useMotionValue(0.5)
  const py = useMotionValue(0.5)
  const spring = { stiffness: 150, damping: 18, mass: 0.4 }
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), spring)
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), spring)

  if (reduce) return <div className={className}>{children}</div>

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    px.set((e.clientX - r.left) / r.width)
    py.set((e.clientY - r.top) / r.height)
  }
  function onLeave() {
    px.set(0.5)
    py.set(0.5)
  }

  return (
    <motion.div
      className={className}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      whileHover={{ scale }}
      style={{ rotateX, rotateY, transformStyle: 'preserve-3d', transformPerspective: 900 }}
      transition={SPRING}
    >
      {children}
    </motion.div>
  )
}

/** Counts up to `value` when it scrolls into view. */
export function AnimatedNumber({
  value,
  className,
  format = (n) => Math.round(n).toLocaleString('en-US'),
}: {
  value: number
  className?: string
  format?: (n: number) => string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: '-40px' })
  const reduce = useReducedMotion()
  const count = useMotionValue(0)
  const text = useTransform(count, (latest) => format(latest))

  useEffect(() => {
    if (!inView) return
    if (reduce) {
      count.set(value)
      return
    }
    const controls = animate(count, value, { duration: 1.1, ease: EASE })
    return () => controls.stop()
  }, [inView, value, count, reduce])

  return (
    <motion.span ref={ref} className={className}>
      {text}
    </motion.span>
  )
}

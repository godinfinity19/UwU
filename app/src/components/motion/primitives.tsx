'use client'

import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'framer-motion'
import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

// One shared easing/timing so the whole app feels like a single motion system.
// Mirrors --ease-out-quint in globals.css.
//
// Vision UI treats motion as part of the language: entrances fade and rise, and
// hover genuinely responds — a small lift, a scale, an accent edge. The lift is
// the same 2px rise `.hover-lift` performs in CSS, so a component styled either
// way moves identically. `prefers-reduced-motion` still flattens everything.
const EASE = [0.22, 1, 0.36, 1] as const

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
 * A `.card` that answers the pointer: the full Vision UI card (gradient, blur,
 * glowing radial hairline) which rises 2px and picks up the info-blue edge on
 * hover. Kept as a component so every call site shares one interaction.
 */
export function MotionCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={cn('card hover-lift hover:border-brand/40', className)}>{children}</div>
}

/**
 * Formerly a mouse-follow 3D tilt. Vision UI's hover language is a lift and a
 * small scale rather than perspective, so this raises and grows its children
 * instead — and holds still under `prefers-reduced-motion`. `max` described the
 * old tilt angle; it stays in the signature so call sites are untouched.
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
  void max
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      whileHover={reduce ? undefined : { scale, y: -4 }}
      transition={{ duration: 0.25, ease: EASE }}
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

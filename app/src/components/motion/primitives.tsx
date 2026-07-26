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
// The «Apple» spec documents default and pressed states only — never hover — so
// everything here is an ENTRANCE animation (opacity + position). Hover lifts,
// tilts and scale-ups were removed; pointer feedback is colour or opacity, and
// buttons press with `active:scale-95` from the CSS button classes.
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
 * A `.card` wrapper. It used to lift and cast a tinted shadow on hover; the spec
 * allows neither movement nor a card shadow, so the hover choreography is gone
 * and the card now reads as a flat, hairlined surface. Kept as a component so
 * every existing call site keeps working — and so a future documented
 * interaction has one place to live.
 */
export function MotionCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={cn('card card-static', className)}>{children}</div>
}

/**
 * Formerly a mouse-follow 3D tilt. Hover movement is not part of the design
 * language, so this renders its children on a plain surface. The props stay in
 * the signature so call sites are untouched.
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
  void scale
  return <div className={className}>{children}</div>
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

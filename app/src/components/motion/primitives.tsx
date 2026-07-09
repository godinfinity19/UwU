'use client'

import { animate, motion, useInView, useMotionValue, useTransform } from 'framer-motion'
import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

// Shared easing/timing so motion feels like one system.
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
}: {
  children: ReactNode
  className?: string
  gap?: number
}) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={{ show: { transition: { staggerChildren: gap } } }}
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
        hidden: { opacity: 0, y: 14 },
        show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
      }}
    >
      {children}
    </motion.div>
  )
}

/** A card that lifts and brightens its shadow on hover/tap. */
export function MotionCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <motion.div
      className={cn('card', className)}
      whileHover={{ y: -4, boxShadow: '0 12px 32px rgb(16 24 40 / 0.14)' }}
      whileTap={{ scale: 0.99 }}
      transition={{ type: 'spring', stiffness: 380, damping: 26 }}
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
  const count = useMotionValue(0)
  const text = useTransform(count, (latest) => format(latest))

  useEffect(() => {
    if (!inView) return
    const controls = animate(count, value, { duration: 1, ease: EASE })
    return () => controls.stop()
  }, [inView, value, count])

  return <motion.span ref={ref} className={className}>{text}</motion.span>
}

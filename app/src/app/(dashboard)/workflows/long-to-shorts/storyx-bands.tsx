'use client'

import { AnimatePresence, motion } from 'framer-motion'
import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'
import { EASE } from '@/lib/motion'
import { useReduce } from '@/components/motion/reduce'

/**
 * ── The two bands' StoryX parts (ADR-141) ───────────────────────────────────
 *
 * What a band's tab changes beside its controls: its words, which rise into place as the old ones leave, and in
 * StoryX the bars a story's top shows, filling one after another. Neither holds glass, so the words may fade
 * (ADR-089 is about a fading parent of a pane); under reduced motion nothing moves.
 */

/** A band's words for the tab that is open: the new ones rise eight pixels into place as the old ones leave. */
export function ModeSwap({ mode, children }: { mode: string; children: ReactNode }) {
  const reduce = useReduce()
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={mode}
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 1 } : { opacity: 0, y: -6 }}
        transition={{ duration: reduce ? 0 : 0.22, ease: EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

const BARS = 8
const SECONDS_A_BAR = 0.9

/**
 * Eight bars as the top of a story shows them, filling from the start side one after another and emptying
 * together, as a person taps through: what StoryX makes, at a glance. Decorative: the band's words say it.
 * Under reduced motion the first three stand filled.
 */
export function StoryBars({ className }: { className?: string }) {
  const reduce = useReduce()
  return (
    <div aria-hidden className={cn('flex w-full max-w-[320px] gap-1', className)}>
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} className="relative h-1 flex-1 overflow-hidden rounded-full bg-ink-150">
          <motion.span
            className="absolute inset-0 origin-left rounded-full bg-brand-mark rtl:origin-right"
            initial={{ scaleX: reduce ? (i < 3 ? 1 : 0) : 0 }}
            animate={reduce ? undefined : { scaleX: [0, 0, 1, 1] }}
            transition={
              reduce
                ? undefined
                : {
                    duration: BARS * SECONDS_A_BAR,
                    times: [0, i / BARS, (i + 1) / BARS, 1],
                    ease: 'linear',
                    repeat: Infinity,
                  }
            }
          />
        </span>
      ))}
    </div>
  )
}

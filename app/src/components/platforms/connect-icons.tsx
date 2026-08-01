'use client'

import { motion, useReducedMotion } from 'framer-motion'

/**
 * The two doors, drawn rather than borrowed.
 *
 * A lucide `key` and a lucide `sparkles` would have been one import, and both
 * would have read as UI furniture at 15px in a toolbar. These are 44px objects
 * that carry the whole meaning of a choice, so they are drawn at that size and
 * they move: the key TURNS, which is the thing a key does and the thing manual
 * setup feels like; the sparks BREATHE out of phase, which is what "it happens
 * for you" looks like when it is not a spinner.
 *
 * Both animate on the parent's hover via `whileHover` on the card, and both are
 * dead still under `prefers-reduced-motion` — the shape alone still says which
 * door is which, which is the test any decorative motion has to pass.
 */

export function MechanicalKeyIcon({ className }: { className?: string }) {
  const reduce = useReducedMotion()
  return (
    <motion.svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      variants={reduce ? undefined : { rest: { rotate: 0 }, hover: { rotate: -18 } }}
      transition={{ type: 'spring', stiffness: 240, damping: 14 }}
      style={{ originX: '31%', originY: '50%' }}
    >
      {/* the bow, and the hole you actually hook a finger through */}
      <circle cx="15" cy="24" r="8" />
      <circle cx="15" cy="24" r="2.6" />
      {/* the shank */}
      <path d="M23 24h18" />
      {/* the wards — a key without teeth is a lollipop */}
      <path d="M41 24v-6" />
      <path d="M35.5 24v5.5" />
      <path d="M30 24v4" />
    </motion.svg>
  )
}

/** Where each spark sits, how big, and how far apart in time. */
const SPARKS = [
  { d: 'M24 9c0 6.6 5 12 11.2 12C29 21 24 26.4 24 33c0-6.6-5-12-11.2-12C19 21 24 15.6 24 9Z', delay: 0 },
  { d: 'M37.5 28c0 2.9 2.2 5.2 4.9 5.2-2.7 0-4.9 2.3-4.9 5.2 0-2.9-2.2-5.2-4.9-5.2 2.7 0 4.9-2.3 4.9-5.2Z', delay: 0.45 },
  { d: 'M11 9c0 2.3 1.7 4.1 3.8 4.1-2.1 0-3.8 1.8-3.8 4.1 0-2.3-1.7-4.1-3.8-4.1C9.3 13.1 11 11.3 11 9Z', delay: 0.9 },
]

export function SparkleIcon({ className }: { className?: string }) {
  const reduce = useReducedMotion()
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      aria-hidden
    >
      {SPARKS.map((spark) =>
        reduce ? (
          <path key={spark.d} d={spark.d} />
        ) : (
          <motion.path
            key={spark.d}
            d={spark.d}
            initial={{ opacity: 0.55, scale: 0.86 }}
            animate={{ opacity: [0.55, 1, 0.55], scale: [0.86, 1, 0.86] }}
            transition={{
              duration: 2.4,
              delay: spark.delay,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            style={{ originX: '50%', originY: '50%' }}
          />
        ),
      )}
    </svg>
  )
}

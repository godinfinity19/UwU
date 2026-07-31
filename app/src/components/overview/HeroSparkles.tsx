'use client';

import { motion, type Transition } from 'framer-motion';

import { HERO_SPARK_LEAD } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The hero's sparkle field.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Sparks fly in from beyond the hero's edges and come to rest at fixed points
 * inside it, a beat after the data itself has landed — so the effect reads as a
 * consequence of the workspace arriving rather than as decoration that happened
 * to share a timeline with it.
 *
 * ## Being invisible outside the hero is done by clipping, not by fading
 *
 * The field's own wrapper is `absolute inset-0 overflow-hidden`, so a spark at
 * `x: -420` is genuinely outside the painted area and is not drawn at all — it
 * does not exist on screen until it crosses the edge. No second mask, no opacity
 * ramp tied to a coordinate, nothing to keep in sync with a layout that changes.
 * (`Hero.tsx` is `overflow-hidden` too, so the clip is doubled; this wrapper is
 * the one that actually guarantees it, and removing it is what would let sparks
 * fly across the page.)
 *
 * ## Fixed positions, not random ones
 *
 * `Math.random()` in a component that renders on the server and again on the
 * client produces two different fields, which React resolves by keeping the
 * server's — so the "random" arrangement is frozen at build time anyway, and the
 * hydration mismatch is real. The table below is authored: the two bright sparks
 * sit low on the END side where the sketch put them, the rest thin out toward
 * the copy so nothing bright ever lands behind a sentence.
 *
 * ## What it refuses to do
 *
 * - **Never intercepts a pointer.** `pointer-events-none` on every layer, and it
 *   paints below the hero's content, so no spark can steal a click from a link.
 * - **Never announced.** `aria-hidden` — it carries no information.
 * - **Does not move under `prefers-reduced-motion`.** The field fades up in
 *   place: no flight, no twinkle. A fade is the substitute WCAG names for
 *   movement, so the hero still gains its texture without anything travelling.
 */

type Spark = {
  /** physical percentages — the field is symmetric, so it does not flip with `dir` */
  left: number;
  top: number;
  size: number;
  /** what it settles at; the whole field lives under 0.85 so nothing competes with the copy */
  opacity: number;
  /** the vector it arrives along, in px, always pointing back out past an edge */
  from: [number, number];
  delay: number;
  /** only a few keep breathing — a field where everything pulses reads as noise */
  twinkle?: boolean;
};

const SPARKS: Spark[] = [
  /* the two the sketch drew, low on the END side */
  { left: 4, top: 71, size: 27, opacity: 0.85, from: [-440, 90], delay: 0, twinkle: true },
  { left: 9.5, top: 88, size: 13, opacity: 0.6, from: [-380, 120], delay: 0.09, twinkle: true },

  /* the END column, thinning upward */
  { left: 2, top: 31, size: 9, opacity: 0.34, from: [-360, -40], delay: 0.16 },
  { left: 15, top: 15, size: 7, opacity: 0.3, from: [-300, -220], delay: 0.23 },
  { left: 25, top: 63, size: 11, opacity: 0.45, from: [-420, 180], delay: 0.05, twinkle: true },

  /* the channel between the card and the copy */
  { left: 33, top: 23, size: 8, opacity: 0.3, from: [0, -300], delay: 0.3 },
  { left: 37, top: 83, size: 14, opacity: 0.5, from: [0, 300], delay: 0.12, twinkle: true },
  { left: 30, top: 45, size: 6, opacity: 0.25, from: [-260, 0], delay: 0.37 },

  /* over the copy — small and faint, and behind it in paint order */
  { left: 46, top: 11, size: 9, opacity: 0.26, from: [0, -280], delay: 0.2 },
  { left: 53, top: 92, size: 7, opacity: 0.22, from: [0, 280], delay: 0.42 },
  { left: 64, top: 6, size: 6, opacity: 0.2, from: [0, -300], delay: 0.27 },
  { left: 79, top: 90, size: 8, opacity: 0.24, from: [180, 300], delay: 0.34, twinkle: true },
  { left: 92, top: 21, size: 6, opacity: 0.18, from: [340, -160], delay: 0.46 },
];

/** hard enough not to wobble — thirteen springy objects at once reads as jelly */
const ARRIVE: Transition = { type: 'spring', stiffness: 240, damping: 21, mass: 0.7 };

/**
 * A four-point star with concave sides — the sparkle glyph, drawn rather than
 * borrowed from the icon set, because every icon there is a 1.5px stroke and a
 * spark has to be a solid mark at 6px.
 */
function Star({ size, className }: { size: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" className={className}>
      <path d="M12 0c0 6.63 5.37 12 12 12-6.63 0-12 5.37-12 12 0-6.63-5.37-12-12-12 6.63 0 12-5.37 12-12Z" />
    </svg>
  );
}

export function HeroSparkles() {
  const reduce = useReduce();

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {SPARKS.map((s) => (
        <motion.span
          key={`${s.left}-${s.top}`}
          className="absolute block text-white"
          style={{ left: `${s.left}%`, top: `${s.top}%`, marginLeft: -s.size / 2, marginTop: -s.size / 2 }}
          initial={
            reduce
              ? { opacity: 0, x: 0, y: 0, scale: 1, rotate: 0 }
              : { opacity: 0, x: s.from[0], y: s.from[1], scale: 0.2, rotate: -120 }
          }
          animate={{ opacity: s.opacity, x: 0, y: 0, scale: 1, rotate: 0 }}
          transition={
            reduce
              ? { duration: 0.42, delay: HERO_SPARK_LEAD + s.delay }
              : { ...ARRIVE, delay: HERO_SPARK_LEAD + s.delay }
          }
        >
          {/* The breath is on an inner element so it never fights the arrival
              transform on the outer one — two animations writing the same
              property is how one of them silently wins. */}
          <motion.span
            className="block"
            animate={s.twinkle && !reduce ? { opacity: [1, 0.45, 1], scale: [1, 0.86, 1] } : undefined}
            transition={
              s.twinkle && !reduce
                ? { duration: 3.6 + s.delay * 4, repeat: Infinity, ease: 'easeInOut', delay: 1.4 }
                : undefined
            }
          >
            <Star size={s.size} />
          </motion.span>
        </motion.span>
      ))}
    </div>
  );
}

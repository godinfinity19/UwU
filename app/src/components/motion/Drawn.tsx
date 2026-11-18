'use client';

import { motion } from 'framer-motion';

import { DUR, EASE } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * ── A mark drawn in front of the person, stroke after stroke (ADR-122) ───────
 *
 * A check, a cross and a bang, each drawn along its own line as it arrives, so a result is seen happening and not
 * swapped in: a finished step of a window, an account that took a clip, one that refused it. The line is drawn by
 * `pathLength`, which is not movement, so it still draws under less motion, only at once. Decorative: the words
 * beside a mark say what it means.
 */

const PATHS = {
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  cross: ['M7 7l10 10', 'M17 7 7 17'],
  bang: ['M12 6.5v7', 'M12 17.25v.25'],
} as const;

export type DrawnMark = keyof typeof PATHS;

export function Drawn({ mark, size = 14, strokeWidth = 2.75, delay = 0 }: { mark: DrawnMark; size?: number; strokeWidth?: number; delay?: number }) {
  const reduce = useReduce();
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {PATHS[mark].map((d, index) => (
        <motion.path
          key={d}
          d={d}
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={reduce ? { duration: 0 } : { duration: DUR.swap, ease: EASE, delay: delay + index * 0.12 }}
        />
      ))}
    </svg>
  );
}

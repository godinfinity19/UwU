'use client';

import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';

import { DUR, EASE, REVEAL } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';

/**
 * ── How the publish window moves (the owner's order of 2026-11-17) ──────────
 *
 * Every part fades through `--reveal` and is marked `data-reveal` (ADR-089: nothing that fades may hold glass, and
 * the stylesheet hands the fade to what may carry it), and travels a few pixels; under less motion it only fades.
 * Every state names its travel as well as its fade: `useReduce()` is false on the render that mounts (`motion.ts`).
 */

/** A part of a panel arriving: up a few pixels, one after another. */
export function Rise({ index, children }: { index: number; children: ReactNode }) {
  const reduce = useReduce();
  return (
    <motion.div
      data-reveal
      initial={{ [REVEAL]: 0, y: reduce ? 0 : 10 }}
      animate={{ [REVEAL]: 1, y: 0 }}
      transition={{ duration: DUR.enter, ease: EASE, delay: index * 0.05 }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Views that take the same place (a step, a platform's options): the new one slides in from the side it comes from
 * while the old one slides out, together, so a change costs one beat. The old one is lifted out of the flow while it
 * leaves (`popLayout`): the element around a `Swap` is its positioned box.
 */
export function Swap({ id, direction, children }: { id: string; direction: 1 | -1; children: ReactNode }) {
  const reduce = useReduce();
  const { dir } = usePrefs();
  const distance = reduce ? 0 : 28 * direction * (dir === 'rtl' ? -1 : 1);
  return (
    <AnimatePresence mode="popLayout" initial={false} custom={distance}>
      <motion.div
        key={id}
        data-reveal
        custom={distance}
        variants={{
          enter: (travel: number) => ({ [REVEAL]: 0, x: travel }),
          center: { [REVEAL]: 1, x: 0 },
          leave: (travel: number) => ({ [REVEAL]: 0, x: -travel }),
        }}
        initial="enter"
        animate="center"
        exit="leave"
        transition={{ duration: DUR.swap, ease: EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

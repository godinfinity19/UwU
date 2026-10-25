'use client';

import { motion, useMotionValueEvent, useScroll, useSpring } from 'framer-motion';
import { useState } from 'react';

import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';

/**
 * A 2px reading indicator across the top of the viewport, driven directly by
 * scroll position. It is the one piece of chrome that is *only* motion — which
 * is why it is 2px tall and brand-coloured rather than animated in any other way.
 *
 * The transform origin has to follow the reading direction. `origin-left` is a
 * geometric instruction, not a logical one, so in Arabic the bar would fill from
 * the wrong edge and read as *un*filling — the one bug a progress indicator
 * cannot survive.
 */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const reduce = useReduce();
  const { dir } = usePrefs();
  const smooth = useSpring(scrollYProgress, { stiffness: 220, damping: 40, restDelta: 0.0008 });
  // A page shorter than the viewport reports progress 1 before anyone scrolled;
  // the bar shows only once there is something to measure.
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollYProgress, 'change', (v) => setScrolled(v > 0 && v < 1));

  return (
    <motion.div
      aria-hidden
      className="no-print pointer-events-none fixed inset-x-0 top-0 z-50 h-hair bg-brand-mark"
      style={{
        opacity: scrolled ? 1 : 0,
        scaleX: reduce ? scrollYProgress : smooth,
        transformOrigin: dir === 'rtl' ? 'right center' : 'left center',
      }}
    />
  );
}

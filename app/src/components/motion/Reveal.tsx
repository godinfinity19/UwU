'use client';

import { motion, useInView, type Variants } from 'framer-motion';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import {
  DUR,
  EASE,
  revealChild,
  revealChildFlat,
  revealParent,
  revealRow,
  revealRowFlat,
  VIEWPORT,
} from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * Scroll-linked entrance. One implementation, used everywhere, so the rhythm of
 * the page is a single decision instead of eleven.
 *
 *  · a row of cards is a <RevealGroup>; each card is a <RevealItem>
 *  · children stagger 50ms in DOM order
 *  · `once` — content never re-animates on the way back up, because re-entry
 *    animation reads as a glitch, not as polish
 *  · prefers-reduced-motion keeps the stagger and drops the travel — see the note
 *    on the `*Flat` variants in `lib/motion.ts`. It used to render a plain `<div>`,
 *    which meant the entrance did not exist at all for anyone with the OS toggle
 *    on, and the toggle is on by default on plenty of machines.
 */

/**
 * Drives one entrance — and refuses to be the reason content is invisible.
 *
 * A scroll entrance is the only thing in this product that makes content start
 * out hidden, and the hiding is server-rendered: `opacity: 0` is in the HTML
 * before any JavaScript exists. That makes the reveal a *dependency of the page
 * being readable at all*, and it fails in the worst possible way — silently. A
 * hydration error, a bundle that never arrives, an IntersectionObserver that
 * never reports, and the page is blank with no error in any console.
 *
 * So the observer stays — it is the right tool — but it is no longer the only
 * trigger. Two fallbacks sit behind it, deliberately sharing no machinery with
 * the thing they back up:
 *
 *  1. a watchdog: 900ms after mount, anything actually on screen is shown,
 *     whatever the observer did or did not report;
 *  2. a scroll listener, armed only *after* that grace period so a healthy
 *     observer always wins the race, measuring with `getBoundingClientRect`.
 *
 * A third net lives outside React entirely, for the case where none of this
 * code ever runs — see `rv-off` in globals.css and the inline script in the
 * root layout that arms it.
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const io = useInView(ref, VIEWPORT);
  const [fallback, setFallback] = useState(false);

  /**
   * React is demonstrably alive, so the no-JS net is not needed. Note it is
   * only *cancelled*, never undone: if it already fired, this load keeps its
   * content visible and loses the entrance. Re-hiding what the user can
   * already read, to animate it back in, is worse than no animation.
   */
  useEffect(() => {
    const w = window as typeof window & { __rv?: number };
    if (w.__rv !== undefined) {
      window.clearTimeout(w.__rv);
      w.__rv = undefined;
    }
  }, []);

  useEffect(() => {
    if (io || fallback) return;

    let raf = 0;

    const onScreen = () => {
      const el = ref.current;
      if (!el) return false;
      const r = el.getBoundingClientRect();
      // the 0.92 mirrors VIEWPORT's -8% bottom margin
      return r.top < window.innerHeight * 0.92 && r.bottom > 0;
    };
    const check = () => {
      if (onScreen()) setFallback(true);
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(check);
    };

    const arm = window.setTimeout(() => {
      check();
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
    }, 900);

    return () => {
      window.clearTimeout(arm);
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [io, fallback]);

  return { ref, shown: io || fallback };
}

/**
 * `stagger` overrides the 50ms default. A head whose title is revealed word by word
 * wants a tighter step than a row of three cards does — the words are one sentence
 * assembling, the cards are three separate arrivals.
 *
 * No reduced-motion branch here on purpose: this element's `hidden` variant is `{}`
 * and it hides nothing itself, so it is the same component either way. The children
 * are where the travel lives, and they decide.
 */
export function RevealGroup({
  children,
  className,
  stagger,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
}) {
  const { ref, shown } = useReveal<HTMLDivElement>();

  const parent = useMemo<Variants>(
    () =>
      stagger === undefined
        ? revealParent
        : { hidden: {}, shown: { transition: { staggerChildren: stagger, delayChildren: 0.02 } } },
    [stagger],
  );

  return (
    <motion.div
      ref={ref}
      className={className}
      variants={parent}
      initial="hidden"
      animate={shown ? 'shown' : 'hidden'}
    >
      {children}
    </motion.div>
  );
}

/**
 * `data-reveal` is the handle the CSS failsafe grabs. It marks *every* element
 * that starts at `opacity: 0`, and nothing else — the group above is not
 * marked, because its hidden variant is empty and it hides nothing itself.
 */
export function RevealItem({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const reduce = useReduce();
  /* the component type is the same on both branches, so `reduce` flipping one commit
     after mount swaps the variants in place instead of remounting the subtree */
  return (
    <motion.div
      data-reveal
      variants={reduce ? revealChildFlat : revealChild}
      className={className}
      style={style}
    >
      {children}
    </motion.div>
  );
}

/** rows inside a card — shorter travel, they are already on screen */
export function RevealRow({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReduce();
  return (
    <motion.div data-reveal variants={reduce ? revealRowFlat : revealRow} className={className}>
      {children}
    </motion.div>
  );
}

/** a standalone block with no group parent */
export function RevealBlock({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReduce();
  const { ref, shown } = useReveal<HTMLDivElement>();

  return (
    <motion.div
      ref={ref}
      data-reveal
      className={cn(className)}
      /* `initial` is written on the render that mounts, where `useReduce()` is still
         false — so the resting target has to name `y` explicitly to unpin the 12px */
      initial={{ opacity: 0, y: 12 }}
      animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: reduce ? 0 : 12 }}
      transition={{ duration: reduce ? 0.34 : DUR.enter, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

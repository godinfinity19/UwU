'use client';

import { animate, useInView } from 'framer-motion';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { DUR, EASE } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/** layout effect on the client, no-op on the server — avoids the SSR warning */
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * A KPI that counts up when it scrolls into view.
 *
 * Three constraints that keep this from being a gimmick:
 *  · SSR renders the FINAL value, so the number is right before hydration and
 *    correct with JS disabled. The reset to 0 happens in a layout effect, i.e.
 *    before the browser paints — no flash of the finished number.
 *  · it runs once per mount, and only for values ≥ 2 (animating 0 → 1 is theatre)
 *  · aria-label always carries the final value, so assistive tech never reads a
 *    rolling number
 */
export function CountUp({
  value,
  format = (n) => String(Math.round(n)),
  /* borrowed from the table, not chosen here: the old bespoke 900ms made the
     KPI the slowest thing on a page whose published motion spec tops out at
     620ms, so the row never settled together. */
  duration = DUR.ring,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReduce();
  const willAnimate = !reduce && value >= 2;

  const [shown, setShown] = useState<number>(value);
  const armed = useRef(false);
  const done = useRef(false);

  useIsoLayoutEffect(() => {
    if (!willAnimate || armed.current) return;
    armed.current = true;
    setShown(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!willAnimate || done.current || !inView) return;
    done.current = true;
    const controls = animate(0, value, {
      duration,
      ease: EASE,
      onUpdate: setShown,
      onComplete: () => setShown(value),
    });
    return () => controls.stop();
  }, [inView, value, duration, willAnimate]);

  /**
   * Safety net, and now a load-bearing one: `useReduce()` resolves to true only
   * *after* mount, by design — which is after the layout effect above has
   * already zeroed the display. At that point `willAnimate` turns false and the
   * animation effect never runs, leaving the KPI stuck on 0. Whenever animation
   * is off, the final value is the only correct display.
   */
  useEffect(() => {
    if (!willAnimate) setShown(value);
  }, [willAnimate, value]);

  /* value changed underneath us (tab switch) — snap, never re-count */
  useEffect(() => {
    if (done.current) setShown(value);
  }, [value]);

  return (
    <span ref={ref} className={className} aria-label={format(value)}>
      <span aria-hidden>{format(shown)}</span>
    </span>
  );
}

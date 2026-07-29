'use client';

import { motion, useInView } from 'framer-motion';
import { useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { compact, group } from '@/lib/format';
import { EASE, STAGGER } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * Seven days, one measure, one colour.
 *
 * Deliberately NOT recolouring the best day: colour follows the entity, never
 * its rank. Emphasis is carried by a direct label on the peak and by the hover
 * readout — both of which also survive greyscale printing and colour-blindness.
 *
 * Bars grow from the baseline when the card scrolls into view, and re-animate
 * whenever the platform tab changes (§13: 420ms height transition).
 */
export function DayBars({
  values,
  labels,
  longLabels,
  caption = 'منشورات لكل يوم',
  seriesColor = '#D9542B',
  seriesKey,
  height = 132,
  emptyHint,
}: {
  values: number[];
  /**
   * Axis labels, supplied by the caller.
   *
   * They are a prop rather than a constant because these seven bars are the
   * last seven *days*, not Sunday-to-Saturday — and hard-coding weekday
   * initials would silently mislabel every bar whenever today is not a Sunday.
   */
  labels: string[];
  longLabels?: string[];
  caption?: string;
  seriesColor?: string;
  /** changing this key replays the growth — that is the tab switch */
  seriesKey: string;
  height?: number;
  emptyHint?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const inView = useInView(wrap, { once: true, amount: 0.35 });
  const reduce = useReduce();
  const [hover, setHover] = useState<number | null>(null);

  const max = Math.max(...values);
  const peak = values.reduce((best, v, i) => (v > (values[best] as number) ? i : best), 0);
  const allZero = max === 0;

  return (
    <figure ref={wrap} className="m-0">
      <div className="relative flex items-end gap-hair" style={{ height }}>
        {/* baseline — recessive, but present, so bars are anchored to something */}
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-ink-150" />

        {values.map((v, i) => {
          const ratio = allZero ? 0 : v / max;
          const isPeak = i === peak && !allZero;
          const isHover = hover === i;
          return (
            <button
              key={`${seriesKey}-${i}`}
              type="button"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${(longLabels ?? labels)[i] ?? ''}: ${group(v)}`}
              className="group relative flex h-full flex-1 cursor-default flex-col justify-end rounded-t-lg outline-offset-0"
            >
              {/* hit target wash — bigger than the mark, as it should be */}
              <span
                aria-hidden
                className={cn(
                  'absolute inset-x-0 bottom-0 top-0 rounded-t-lg transition-colors duration-150 ease-brand',
                  isHover ? 'bg-ink-100/70' : 'bg-transparent',
                )}
              />
              <motion.span
                aria-hidden
                className="relative mx-auto w-full max-w-[34px] rounded-t-xs"
                style={{ backgroundColor: seriesColor, opacity: isHover ? 1 : 0.92 }}
                initial={reduce ? { height: `${Math.max(ratio * 100, allZero ? 0 : 3)}%` } : { height: '0%' }}
                animate={
                  inView || reduce
                    ? { height: `${Math.max(ratio * 100, allZero ? 0 : 3)}%` }
                    : undefined
                }
                transition={{ duration: 0.42, ease: EASE, delay: reduce ? 0 : i * STAGGER }}
              />
              {/* direct label on the peak only */}
              {isPeak && hover === null ? (
                <motion.span
                  className="pointer-events-none absolute inset-x-0 font-mono text-mono-sm tabular-nums text-ink-500"
                  style={{ bottom: `calc(${Math.max(ratio * 100, 3)}% + 5px)` }}
                  initial={reduce ? { opacity: 1 } : { opacity: 0 }}
                  animate={inView || reduce ? { opacity: 1 } : undefined}
                  transition={{ duration: 0.24, ease: EASE, delay: 0.45 }}
                >
                  {compact(v)}
                </motion.span>
              ) : null}
              {isHover ? (
                <span
                  className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-sm bg-ink-900 px-2 py-1 font-mono text-mono-sm tabular-nums text-white shadow-hair"
                  style={{ bottom: `calc(${Math.max(ratio * 100, 3)}% + 6px)` }}
                >
                  {group(v)}
                </span>
              ) : null}
            </button>
          );
        })}

        {allZero && emptyHint ? (
          <span className="absolute inset-0 grid place-items-center">
            <span className="rounded-full border border-dashed border-ink-200 bg-paper px-3 py-1 font-mono text-mono-sm uppercase tracking-caps text-ink-500">
              {emptyHint}
            </span>
          </span>
        ) : null}
      </div>

      <div className="mt-2 flex gap-hair">
        {labels.map((d, i) => (
          <span
            key={`${d}-${i}`}
            className={cn(
              'flex-1 text-center font-mono text-mono transition-colors duration-150 ease-brand',
              hover === i ? 'text-ink-900' : 'text-ink-500',
            )}
          >
            {d}
          </span>
        ))}
      </div>

      {/* the table view — always present, only visible to assistive tech */}
      <figcaption className="sr-only">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {(longLabels ?? labels).map((d, i) => (
                <th key={`${d}-${i}`} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {values.map((v, i) => (
                <td key={i}>{group(v)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}

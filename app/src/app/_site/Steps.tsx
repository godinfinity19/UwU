'use client';

import { Fragment } from 'react';

import { STEPS } from './content';
import { cn } from '@/lib/cn';

/**
 * Three steps, zig-zagging, joined by two dashed curves.
 *
 * Geometry off the sketch, and this is the section the previous pass got most
 * wrong:
 *
 *  · the boxes are **square** — 12% of the shell, ~168px, 1 : 1 — and they hold
 *    **one word** and a green dot. Nothing else. No number, no icon, no paragraph;
 *  · the explanation sits **outside** the box, on the side away from the centre;
 *  · the zig-zag is real: step 2 sits closer to the inline start than steps 1 and
 *    3, so the three read as one path rather than as three columns.
 *
 * **Every cell carries an explicit `row-start`, and that is load-bearing.** With
 * auto-placement, step 2's text at columns 1–3 comes after its box at 4–6, so the
 * grid cursor has already passed it and CSS drops it to the next row — then step 3
 * lands beside step 2 instead of under it. The whole zig-zag collapses, silently,
 * and only at `lg`. Naming the row removes the ambiguity entirely.
 *
 * The two cells of each step are siblings inside a `Fragment`, not a wrapper div:
 * a wrapper would become the grid item and the box and its text would stop being
 * placeable. That is also why the reveal lives on the section in `Landing` rather
 * than on each step — a `motion.div` here would be the same wrapper.
 */

/* [ box cell, text cell ] — logical columns, so column 1 is the reading start */
const LANES: { box: string; text: string }[] = [
  { box: 'lg:col-start-7 lg:col-span-3 lg:row-start-1', text: 'lg:col-start-10 lg:col-span-3 lg:row-start-1' },
  { box: 'lg:col-start-4 lg:col-span-3 lg:row-start-2', text: 'lg:col-start-1 lg:col-span-3 lg:row-start-2' },
  { box: 'lg:col-start-7 lg:col-span-3 lg:row-start-3', text: 'lg:col-start-10 lg:col-span-3 lg:row-start-3' },
];

export function Steps() {
  return (
    <div className="relative mt-8">
      <Connectors />

      <div className="relative grid gap-x-6 gap-y-6 lg:grid-cols-12 lg:gap-y-3">
        {STEPS.map((step, i) => {
          const lane = LANES[i] ?? LANES[0];
          return (
            <Fragment key={step.title}>
              <div className={cn('flex flex-col items-start gap-2', lane?.box)}>
                {/* the sketch labels the first box «البداية» with an arrow into it */}
                {i === 0 ? <span className="eyebrow ps-1">البداية</span> : null}

                <div className="relative grid h-[168px] w-[168px] shrink-0 place-items-center rounded-canvas border border-ink-200 bg-white shadow-hair">
                  {/* the green dot, in the corner on the end side — the same
                      live-stage marker the product uses everywhere else */}
                  <span aria-hidden className="absolute end-4 top-4 h-[8px] w-[8px] rounded-full bg-success-lift" />
                  <span className="text-hero font-bold tracking-tight">{step.title}</span>
                </div>
              </div>

              <p className={cn('self-center text-body leading-relaxed text-ink-600', lane?.text)}>{step.body}</p>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The two dashed curves.
 *
 * One SVG behind the whole block in a percentage viewBox with
 * `preserveAspectRatio="none"`, so the curves stretch with the columns and keep
 * landing on the boxes at every width. Two absolutely positioned arrows between
 * siblings would need three breakpoints of hand-tuned `top` values that go wrong
 * the first time the copy changes length.
 *
 * `rtl:scale-x-[-1]` because a bezier is geometry, not a logical property, and
 * there is no CSS that mirrors one for you.
 */
function Connectors() {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden
      className="pointer-events-none absolute inset-0 hidden h-full w-full text-ink-300 rtl:scale-x-[-1] lg:block"
    >
      <path
        d="M46,30 C34,35 30,41 27,47"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray="4 5"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d="M31,63 C36,70 40,75 46,80"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray="4 5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

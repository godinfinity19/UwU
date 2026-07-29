'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';

import { FEATURES, TEAM_FEED } from './content';
import { AssistantGate, CaptionSwap, ClipStrip } from './FeatureDemos';
import { cn } from '@/lib/cn';
import { DUR, EASE } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';
import { Avatar } from '@/components/ui/Avatar';
import { Spotlight } from '@/components/motion/Spotlight';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * The features, on the sketch's bento.
 *
 * Geometry off the drawing:
 *
 *  · a **77% band**, not the full shell;
 *  · rows split **7 / 5**, not 6 / 6 — the start-side card is measurably wider,
 *    and it is that inequality that keeps a 2×2 from looking like a spreadsheet;
 *  · cards are **≈3 : 1** — 180px tall against ~560px wide. Wide and short. The
 *    previous pass had them at 236px and they read as four panels;
 *  · the icon badge sits **on the title's row, at the start**, which is where the
 *    "cut Logo" and "Sparkle Logo" callouts point.
 *
 * Exactly one of the four is ink, and it is the start-side card of row 1. That is
 * the product's own rule for a row of cards — one accent surface, never two side
 * by side — and here it lands on the clip card, the feature the product is named
 * after.
 *
 * The watermarks are CSS, declared beside `--hatch` in globals.css: `cut` is a
 * cutting mat, `grid` a plotting grid. A decorative texture that costs a network
 * request is a texture that shows up in the waterfall.
 */
/**
 * Each card now **demonstrates** rather than describes, and the demo is chosen by
 * `f.demo` in `content.ts` so the mapping is data, not a chain of `f.title ===`.
 *
 * They live *beside* the copy on the end side — the same slot the sketch drew the team
 * list in — because a demo under the paragraph makes a 3:1 card into a 3:2 one and the
 * row stops being the bento the drawing asked for. The cards grew 188 → 208px to hold
 * them, which is the whole concession made to this.
 */
const DEMOS = {
  clip: ClipStrip,
  caption: CaptionSwap,
  gate: AssistantGate,
  feed: TeamFeed,
} as const;

export function Features() {
  return (
    <div className="mx-auto mt-10 w-full max-w-[1080px]">
      <div className="grid gap-4 lg:grid-cols-12">
        {FEATURES.map((f) => {
          const Demo = f.demo ? DEMOS[f.demo] : null;
          return (
          <div key={f.title} className={f.span === 7 ? 'lg:col-span-7' : 'lg:col-span-5'}>
            {/* the spotlight wraps the card rather than living inside it: `Card` is the
                product's own component and it is shared with the dashboard, so the
                light has to be applied from outside. `rounded-card` on the wrapper is
                what makes the `border-radius: inherit` in `.spotlight::after` clip the
                highlight to the card's own corners. */}
            <Spotlight tone={f.ink ? 'ink' : 'paper'} className="h-full rounded-card">
            <Card tone={f.ink ? 'ink' : 'paper'} className="relative min-h-[208px] overflow-hidden">
              {f.pattern ? (
                <span
                  aria-hidden
                  className={cn(
                    'pointer-events-none absolute inset-0',
                    f.pattern === 'cut' ? 'pat-cut' : 'pat-grid',
                  )}
                />
              ) : null}

              <div className="relative flex flex-1 gap-4">
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        'grid h-[36px] w-[36px] shrink-0 place-items-center rounded-in border',
                        f.ink
                          ? 'border-white/20 bg-white/10 text-brand-lift'
                          : 'border-ink-150 bg-brand-50 text-brand-600',
                      )}
                    >
                      <Icon name={f.icon} size={17} />
                    </span>

                    <div className="min-w-0">
                      <p className={cn('eyebrow', f.ink && 'text-white/55')}>{f.eyebrow}</p>
                      <h3
                        className={cn(
                          'mt-1 text-sub font-bold leading-snug tracking-tight',
                          f.ink && 'text-white',
                        )}
                      >
                        {f.title}
                      </h3>
                    </div>
                  </div>

                  <p
                    className={cn(
                      'mt-3 max-w-[48ch] text-body leading-relaxed',
                      f.ink ? 'text-white/70' : 'text-ink-600',
                    )}
                  >
                    {f.body}
                  </p>
                </div>

                {/* the demo sits *beside* the copy on the end side, which is where the
                    sketch drew the team list — not under the paragraph */}
                {Demo ? (
                  <div
                    className={cn(
                      'hidden shrink-0 flex-col justify-center sm:flex',
                      /* the wide cards get a wide demo; the narrow ones get the 150px
                         column the sketch drew. A 260px strip in a 5-column card
                         leaves the sentence beside it two words per line. */
                      f.span === 7 ? 'w-[248px]' : 'w-[168px]',
                    )}
                  >
                    <Demo />
                  </div>
                ) : null}
              </div>
            </Card>
            </Spotlight>
          </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The team card's live list — the sketch's "fading effect list".
 *
 * One row is current at a time; the others drop to 40%. The status chip exists
 * only on the current row, so the card is never three chips of noise, and it swaps
 * through `AnimatePresence` so the word changes rather than blinks.
 *
 * Names are placeholders in the same way the frame's numbers are demo data: the
 * shape is real, the people are not.
 */
function TeamFeed() {
  const reduce = useReduce();
  const [i, setI] = useState(0);

  /**
   * The interval runs **unconditionally**, and this was the third instance of the same
   * bug in this codebase.
   *
   * `if (reduce) return` looks like it honours the preference and does not: `useReduce()`
   * is false on the render that mounts and flips one commit later, so the sequence is
   * install → flip → cleanup clears it → the effect returns before re-installing.
   * `setI` is called from nowhere else, so `i` was pinned at 0 for the life of the
   * page — one row lit forever, two of the three statuses unreachable, and the card
   * reading as broken rather than as respecting a setting.
   *
   * Which row is current is *information*. What the preference is about is the travel,
   * and that is collapsed below, per property.
   */
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setI((n) => (n + 1) % TEAM_FEED.length);
    }, 1900);
    return () => window.clearInterval(id);
  }, []);

  return (
    <ul className="flex w-full shrink-0 flex-col justify-center gap-2">
      {TEAM_FEED.map((row, n) => {
        const on = n === i;
        return (
          <motion.li
            key={row.name}
            /* an opacity step is a cross-fade, not a movement, so it stays under the
               preference — `undefined` here would have handed framer nothing to drive
               and left whatever the last value was pinned */
            initial={false}
            animate={{ opacity: on ? 1 : 0.4 }}
            transition={{ duration: reduce ? DUR.fast : DUR.swap, ease: EASE }}
            className="flex items-center gap-2 rounded-in border border-ink-150 bg-white px-2 py-[6px]"
          >
            <Avatar name={row.name} size={20} />
            <span className="min-w-0 flex-1 truncate text-xs text-ink-900">{row.name}</span>

            <AnimatePresence mode="wait" initial={false}>
              {on ? (
                <motion.span
                  key={row.status}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: DUR.num, ease: EASE }}
                  className="shrink-0"
                >
                  <span aria-hidden className="block h-[6px] w-[6px] rounded-full bg-info-lift" />
                  <span className="sr-only">{row.status}</span>
                </motion.span>
              ) : null}
            </AnimatePresence>
          </motion.li>
        );
      })}

      {/* the status word, once, under the list — three chips in a 150px column is
          three truncated words, and `StatusPill` is the product's own control for
          saying it properly */}
      <li className="mt-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={TEAM_FEED[i % TEAM_FEED.length]?.status}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: DUR.num, ease: EASE }}
            className="block"
          >
            <StatusPill tone="info" icon="spinner">
              {TEAM_FEED[i % TEAM_FEED.length]?.status}
            </StatusPill>
          </motion.span>
        </AnimatePresence>
      </li>
    </ul>
  );
}

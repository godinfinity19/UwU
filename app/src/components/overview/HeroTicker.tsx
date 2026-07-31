'use client';

import { motion, useAnimationFrame, useMotionValue } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { deriveHeadlines, type Headline } from '@/lib/studio/headlines';
import { useStudio } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The hero's news line — the workspace, arriving one sentence at a time.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * A rolling single line: sentences enter from nothing at one edge, cross, and
 * leave into nothing at the other. Both ends are erased by a mask, so no line is
 * ever cut by a hard border — it fades in and fades out of existence, which is
 * what makes a ticker read as a stream rather than as a box with text sliding
 * inside it.
 *
 * ## It travels rightward, and that is not arbitrary
 *
 * A Latin ticker scrolls leftward: the first word appears at the right edge and
 * moves left, so the sentence assembles in the reading direction. Arabic reads
 * the other way, so the mirror is the correct one — the first word appears at
 * the LEFT and travels right.
 *
 * ⚠️ **`start-0` is `right: 0` here.** `start`/`end` are LOGICAL: in an RTL
 * document `inset-inline-start` resolves to `right` and `inset-inline-end` to
 * `left`. So the track is pinned by its `start` edge, which puts copy 0 flush
 * with the container's right edge and queues the rest off-screen to the left —
 * exactly where they must be for a rightward sweep. `x` is a PHYSICAL transform
 * and is unaffected by `dir`, so increasing it always moves right. Getting these
 * two facts the wrong way round produces a ticker that opens a growing gap
 * instead of looping, which is why they are written down.
 *
 * ## Why the motion is hand-driven and not a `repeat: Infinity` tween
 *
 * Three things a declarative loop could not give at once:
 *
 *  1. **A genuine pause.** The lines are links. A moving link is a target you
 *     cannot hit, so pointer-enter and focus stop the line dead. A keyframe tween
 *     restarted from zero every time state changed, which is a visible jump.
 *  2. **Constant speed regardless of content.** Duration is derived from the
 *     measured width of ONE copy, so five headlines and fifteen travel at the
 *     same px/sec. A fixed duration makes a long ticker sprint.
 *  3. **A seamless wrap.** `x` wraps by exactly one copy's width, so the moment
 *     of repetition is arithmetically invisible instead of nearly invisible.
 *
 * ## What it refuses to do
 *
 * - **No invented lines.** `deriveHeadlines` emits a sentence only when the data
 *   behind it exists, and this renders whatever it gets. A ticker padded to a
 *   fixed length has to make something up.
 * - **It does not move at all under `prefers-reduced-motion`.** Auto-scrolling
 *   text is the single most common WCAG 2.2.2 failure; the reduced path shows the
 *   most important line, still, as a plain sentence. The first line is the plan's
 *   next step, so standing still costs the reader nothing.
 */

/** px per second — slow enough to read a full Arabic sentence as it crosses */
const SPEED = 42;

/**
 * The erased ends. Symmetric, so it means the same thing in both directions —
 * and generous enough (9%) that a glyph has genuinely dissolved before it
 * reaches the edge rather than being clipped by a soft border.
 */
const MASK = 'linear-gradient(to right, transparent 0%, #000 9%, #000 91%, transparent 100%)';

export function HeroTicker({ className }: { className?: string }) {
  const { view } = useStudio();
  const t = useT();
  const reduce = useReduce();

  const items = useMemo(() => deriveHeadlines(view), [view]);

  const [paused, setPaused] = useState(false);
  /** the width of ONE copy — the wrap distance, and the speed's denominator */
  const [copyWidth, setCopyWidth] = useState(0);
  /** how many copies it takes to cover the visible width plus one spare */
  const [copies, setCopies] = useState(2);

  const frameRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);

  /**
   * Measured, not estimated, and re-measured on resize.
   *
   * The web font swaps in after first paint and Arabic metrics shift noticeably
   * when it does — a width captured before that is wrong by enough to make the
   * wrap visible. A `ResizeObserver` on the copy catches the swap, the container
   * resize and a headline changing value, all through one path.
   */
  useEffect(() => {
    const copy = copyRef.current;
    const frame = frameRef.current;
    if (!copy || !frame) return;

    const measure = () => {
      const w = copy.offsetWidth;
      if (w === 0) return;
      setCopyWidth(w);
      /* One copy is normally far wider than the ticker, so this stays at 2. It
         exists for the workspace whose lines are short enough that a single copy
         would leave a gap chasing it across the frame. */
      setCopies(Math.max(2, Math.ceil(frame.offsetWidth / w) + 1));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(copy);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [items]);

  useAnimationFrame((_, delta) => {
    if (paused || reduce || copyWidth === 0) return;
    /* A tab restored after minutes away reports one enormous delta; capping it
       keeps the line from teleporting on the frame the page comes back. */
    const step = (SPEED * Math.min(delta, 64)) / 1000;
    const next = x.get() + step;
    x.set(next >= copyWidth ? next - copyWidth : next);
  });

  if (items.length === 0) return null;

  const first = items[0] as Headline;

  if (reduce) {
    return (
      <div className={cn('flex h-[30px] items-center', className)}>
        <TickerLine item={first} label={t(first.textKey, first.params)} tabbable />
      </div>
    );
  }

  return (
    <div
      ref={frameRef}
      className={cn('relative h-[30px] overflow-hidden', className)}
      style={{ WebkitMaskImage: MASK, maskImage: MASK }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {/* `start-0` — which is `right: 0` in RTL, see the note in the header. The
          copies queue up off-screen to the left and arrive from there. `w-max`
          keeps the row on one line whatever it holds. */}
      <motion.div className="absolute inset-y-0 start-0 flex w-max items-center" style={{ x }}>
        {Array.from({ length: copies }, (_, copy) => (
          <div
            key={copy}
            ref={copy === 0 ? copyRef : undefined}
            className="flex items-center"
            /* Only the first copy is content. The rest exist to fill the frame
               while it travels, so they are hidden from assistive tech and taken
               out of the tab order — otherwise the same sentence is announced
               two or three times and tabbing walks through all of them. */
            aria-hidden={copy > 0}
          >
            {items.map((h) => (
              <TickerLine key={h.id} item={h} label={t(h.textKey, h.params)} tabbable={copy === 0} />
            ))}
          </div>
        ))}
      </motion.div>
    </div>
  );
}

/**
 * One sentence, and the dot that separates it from the next.
 *
 * The separator sits outside the link so the hover wash covers the sentence and
 * not the punctuation between two of them.
 */
function TickerLine({
  item,
  label,
  tabbable,
}: {
  item: Headline;
  label: string;
  tabbable: boolean;
}) {
  return (
    <span className="flex shrink-0 items-center">
      <Link
        href={item.href}
        tabIndex={tabbable ? undefined : -1}
        className="group/hl flex items-center gap-2 rounded-full px-3 py-1 transition-colors duration-240 ease-brand hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
      >
        <Icon name={item.icon} size={12} className="shrink-0 text-brand-lift/85" />
        <span className="whitespace-nowrap text-body text-white/70 transition-colors duration-240 ease-brand group-hover/hl:text-white">
          {label}
        </span>
      </Link>
      <span aria-hidden className="mx-1 h-[3px] w-[3px] shrink-0 rounded-full bg-white/25" />
    </span>
  );
}

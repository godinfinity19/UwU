'use client';

import { motion } from 'framer-motion';
import { useState } from 'react';

import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import { T, VIEWPORT } from '@/lib/motion';
import type { Clip, SourceVideo } from '@/lib/types';
import { useReduce } from '@/components/motion/reduce';

/**
 * Where the clips came from.
 *
 * A source page that lists its clips answers "what did this produce". It does
 * not answer the question people actually ask, which is "*which part* of the
 * hour did this come from" — and that question matters, because the answer is
 * how you tell whether the model is mining one good stretch three times or
 * genuinely reading the whole recording.
 *
 * So the relationship is drawn on the timeline itself: the full duration as a
 * rail, each clip as a lit segment on it, and a connector down to its card. The
 * ratio of lit to unlit is the honest picture of coverage.
 *
 * Built from positioned boxes with **logical inset** rather than SVG, so the
 * whole diagram mirrors under RTL for free. An SVG would need every path
 * recomputed, and would quietly stay left-to-right the day someone forgot.
 */
export function SourceMap({
  source,
  clips,
  activeId,
  onHover,
}: {
  source: SourceVideo;
  clips: Clip[];
  activeId?: string | null;
  onHover?: (id: string | null) => void;
}) {
  const reduce = useReduce();
  const [local, setLocal] = useState<string | null>(null);
  const active = activeId ?? local;

  const total = source.durationSec;
  const covered = clips.reduce((a, c) => a + (c.endSec - c.startSec), 0);
  const coveragePct = total === 0 ? 0 : (covered / total) * 100;

  const set = (id: string | null) => {
    setLocal(id);
    onHover?.(id);
  };

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="eyebrow">Source map</span>
        <span className="text-xs text-ink-500">
          <span className="ltr-num font-mono tabular-nums">{duration(covered)}</span> of{' '}
          <span className="ltr-num font-mono tabular-nums">{duration(total)}</span> —{' '}
          {coveragePct.toFixed(1)}% of recording turned into clips
        </span>
      </figcaption>

      {/* the rail */}
      <div className="relative h-[34px] w-full overflow-hidden rounded-md border border-ink-150 bg-ink-50">
        <span aria-hidden className="hatch absolute inset-0 opacity-40" />

        {clips.map((clip, i) => {
          const startPct = (clip.startSec / total) * 100;
          const widthPct = ((clip.endSec - clip.startSec) / total) * 100;
          const on = active === clip.id;
          return (
            <motion.button
              key={clip.id}
              type="button"
              initial={reduce ? false : { scaleY: 0.3, opacity: 0 }}
              whileInView={{ scaleY: 1, opacity: 1 }}
              viewport={VIEWPORT}
              transition={{ ...T.enter, delay: i * 0.06 }}
              onMouseEnter={() => set(clip.id)}
              onMouseLeave={() => set(null)}
              onFocus={() => set(clip.id)}
              onBlur={() => set(null)}
              aria-label={`Clip ${i + 1} — from ${duration(clip.startSec)} to ${duration(clip.endSec)}`}
              style={{ insetInlineStart: `${startPct}%`, width: `${Math.max(1.2, widthPct)}%` }}
              className={cn(
                'absolute inset-y-0 origin-bottom rounded-[3px] border transition-colors duration-150 ease-brand',
                on ? 'border-brand-600 bg-brand-500' : 'border-brand-300 bg-brand-200 hover:bg-brand-300',
              )}
            />
          );
        })}

        {/* ruler — quarters only; a tick every minute would be noise */}
        {[0.25, 0.5, 0.75].map((f) => (
          <span
            key={f}
            aria-hidden
            style={{ insetInlineStart: `${f * 100}%` }}
            className="absolute inset-y-0 w-px bg-ink-200"
          />
        ))}
      </div>

      {/*
        `.ltr-num` sets `direction: ltr`, so it must go on the digits — never on
        the flex container. On the container it also flips the flex main axis,
        which pins `0:00` to the physical left in both locales while the rail
        above positions clips with `insetInlineStart` — i.e. t=0 at the physical
        *right* under RTL. The axis would then be mirrored relative to the
        diagram it labels, which inverts the one question this component answers.
      */}
      <div className="flex justify-between font-mono text-mono-sm text-ink-400 tabular-nums">
        <span className="ltr-num">0:00</span>
        <span className="ltr-num">{duration(Math.round(total / 2))}</span>
        <span className="ltr-num">{duration(total)}</span>
      </div>

      {/* connectors: one per clip, dropping from its position on the rail */}
      <div className="relative h-5" aria-hidden>
        {clips.map((clip) => {
          const midPct = ((clip.startSec + (clip.endSec - clip.startSec) / 2) / total) * 100;
          const on = active === clip.id;
          return (
            <span
              key={clip.id}
              style={{ insetInlineStart: `${midPct}%` }}
              className={cn(
                'absolute top-0 h-full w-px transition-colors duration-150 ease-brand',
                on ? 'bg-brand-500' : 'bg-ink-200',
              )}
            />
          );
        })}
      </div>
    </figure>
  );
}

'use client';

import { motion } from 'framer-motion';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * The workflow's picture, drawn from what it does: one wide video, three moments marked on its timeline, and
 * the three vertical clips they become, each with its two lines of written words. Decorative: the page's
 * title and lede say the same in words.
 *
 * It plays once when the page opens (the moments light up, then each clip rises into place) and stays still
 * after; under reduced motion it is drawn as it ends. In Arabic the whole picture is mirrored, so the video
 * still leads to its clips in the reading direction, and the play mark is turned back to face its own way.
 */

const MOMENTS = [
  { x: 20, width: 18 },
  { x: 58, width: 22 },
  { x: 100, width: 16 },
] as const;

const CLIPS = [
  { x: 168, y: 30 },
  { x: 214, y: 52 },
  { x: 260, y: 38 },
] as const;

const CLIP_WIDTH = 38;
const CLIP_HEIGHT = 68;
/** When the first clip starts to rise, after the moments have lit. */
const CLIPS_START = 0.5;
const STAGGER = 0.12;

export function LongToShortsArt({ className }: { className?: string }) {
  const reduce = useReduce();
  const rise = (i: number) =>
    reduce
      ? { initial: false as const }
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { ...T.enter, delay: CLIPS_START + i * STAGGER },
        };
  const light = (i: number) =>
    reduce
      ? { initial: false as const }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          transition: { ...T.swap, delay: STAGGER + i * STAGGER },
        };

  return (
    <svg viewBox="0 0 306 150" aria-hidden className={cn('rtl:-scale-x-100', className)} fill="none">
      {/* the long video */}
      <rect x="6" y="34" width="124" height="70" rx="12" className="fill-white/70 stroke-ink-200" strokeWidth="1.5" />
      <path d="M61 57v24l20-12z" className="origin-center fill-ink-300 [transform-box:fill-box] rtl:-scale-x-100" />
      {/* its timeline, and the moments chosen on it */}
      <rect x="6" y="116" width="124" height="6" rx="3" className="fill-ink-150" />
      {MOMENTS.map((moment, i) => (
        <motion.rect key={moment.x} x={moment.x} y="116" width={moment.width} height="6" rx="3" className="fill-brand-500" {...light(i)} />
      ))}
      {/* each moment leads to its clip */}
      {CLIPS.map((clip, i) => {
        const moment = MOMENTS[i] ?? MOMENTS[0];
        const from = moment.x + moment.width / 2;
        const to = clip.y + CLIP_HEIGHT / 2;
        return (
          <motion.path
            key={clip.x}
            d={`M${from} 114 C ${from} ${to}, ${clip.x - 26} ${to}, ${clip.x - 4} ${to}`}
            className="stroke-ink-300"
            strokeWidth="1.25"
            strokeDasharray="2 4"
            strokeLinecap="round"
            {...light(i)}
          />
        );
      })}
      {/* the clips: a speaker in frame, and two lines of written words under them */}
      {CLIPS.map((clip, i) => (
        <motion.g key={clip.x} {...rise(i)}>
          <rect x={clip.x} y={clip.y} width={CLIP_WIDTH} height={CLIP_HEIGHT} rx="9" className="fill-white stroke-ink-200" strokeWidth="1.5" />
          <circle cx={clip.x + CLIP_WIDTH / 2} cy={clip.y + 22} r="7" className="fill-ink-150" />
          <rect x={clip.x + 7} y={clip.y + 44} width={CLIP_WIDTH - 14} height="4" rx="2" className="fill-brand-500" />
          <rect x={clip.x + 11} y={clip.y + 52} width={CLIP_WIDTH - 22} height="4" rx="2" className="fill-ink-300" />
        </motion.g>
      ))}
    </svg>
  );
}

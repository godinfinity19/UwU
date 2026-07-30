'use client';

import Link from 'next/link';

import { cn } from '@/lib/cn';
import { useStudio } from '@/lib/studio/provider';
import { Icon } from '@/components/ui/Icon';

/**
 * The hero's clip deck — the newest work the factory produced, as a stack of real
 * posters that fans out under the pointer.
 *
 * ## Why a deck and not the rotating ring this replaced
 *
 * The first version was a true 3D ring. Geometrically correct, and wrong in
 * practice: with `backface-visibility: hidden` and a handful of clips, exactly one
 * face was ever readable and the rest were edge-on or behind — so it read as a
 * single lonely card that happened to drift. A deck says the same thing better:
 * at rest you see there are several, and one gesture shows you all of them.
 *
 * ## The interaction
 *
 * At rest the cards are stacked with a small offset and tilt, the newest on top.
 * Hovering the deck fans them into a row, flattens the tilt and lifts the one
 * under the pointer. The whole thing is CSS transforms + `group-hover`, so there
 * is no JS in the interaction at all and it cannot desync from the pointer.
 *
 * Depth is real: the stack sits under `perspective`, and the resting tilt is a
 * `rotateY`, so the cards turn rather than merely sliding.
 *
 * ## What it refuses to do
 *
 * - **No placeholders.** Only clips with a real signed poster; if none qualify it
 *   returns null. A deck of grey rectangles is decoration pretending to be data.
 * - **Fans toward the hero's empty middle**, never off the edge — the transforms
 *   are physical (a transform ignores `dir`), so the direction is explicit.
 * - **Holds still under `prefers-reduced-motion`**, fanning without the float.
 * - **Hidden below `lg`**, where the hero's words are the content.
 */

const FACE_W = 96;
const FACE_H = 150; // 9:16
/** how far apart the cards sit once fanned — face width plus a hair of air */
const FAN_GAP = FACE_W + 12;
const MAX_CARDS = 3;

export function ClipRibbon() {
  const { view } = useStudio();

  const clips = [...view.clips.all]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((c) => Boolean(c.thumbnailUrl))
    .slice(0, MAX_CARDS);

  if (clips.length === 0) return null;

  return (
    /* `.clip-deck` rather than Tailwind's `group-hover`: each card needs its OWN
       fanned transform, and a group variant can only apply one shared value. The
       rule in globals.css switches between two custom properties the cards set
       inline — and it keys on `:focus-within` too, so tabbing opens the deck. */
    <div
      className="clip-deck pointer-events-none absolute inset-y-0 end-7 hidden items-center lg:flex"
      style={{ perspective: '1100px', perspectiveOrigin: '60% 50%' }}
    >
      <div
        className="clip-deck-float relative"
        style={{ width: FACE_W, height: FACE_H, transformStyle: 'preserve-3d' }}
      >
        {/* Painted back-to-front: the last in the array is the deepest card, so it
            is rendered first and the newest ends up on top without z-index. */}
        {[...clips].reverse().map((clip, reversedIndex) => {
          const depth = clips.length - 1 - reversedIndex; // 0 = top of the deck

          /* At rest: pushed back and tilted, each one deeper than the last.
             Fanned: flat, level, and spread into a row toward the hero's middle
             (positive X — transforms are physical and ignore `dir`). */
          const rest = `translateX(${depth * 9}px) translateY(${depth * 7}px) translateZ(${-depth * 34}px) rotateY(-16deg) scale(${1 - depth * 0.02})`;
          const fanned = `translateX(${depth * FAN_GAP}px) translateY(0px) translateZ(0px) rotateY(0deg) scale(1)`;

          return (
            <Link
              key={clip.id}
              href={`/studio/${clip.sourceId}`}
              aria-label={clip.caption || 'مقطع'}
              className={cn(
                'clip-deck-card pointer-events-auto absolute inset-0 overflow-hidden rounded-xl border border-white/15 bg-ink-900',
                'shadow-[0_14px_38px_rgb(0_0_0_/_0.5)]',
                'hover:border-white/50 hover:shadow-[0_18px_46px_rgb(0_0_0_/_0.6)]',
              )}
              style={{
                transformOrigin: 'center center',
                // Both positions travel as custom properties; globals.css picks one.
                ['--rest' as string]: rest,
                ['--fan' as string]: fanned,
                // Deeper cards start their move a beat later, so the deck opens as
                // a cascade rather than three things jumping at once.
                transitionDelay: `${depth * 45}ms`,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- reason: a
                  short-lived signed URL for a private object; next/image caches by
                  path and would bake in a signature that expires within the hour,
                  then serve a broken image from cache. */}
              <img
                src={clip.thumbnailUrl as string}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
              <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-1/2" />

              <span className="absolute bottom-[7px] end-[7px] flex items-center gap-[3px] rounded-full bg-ink-900/55 px-[6px] py-[2px] font-mono text-mono-sm text-white/90 backdrop-blur-[2px]">
                <Icon name="trending-up" size={10} />
                {clip.viralityScore}
              </span>

              {/* Only the top card announces what the deck is; repeating it on
                  every card would be three labels for one idea. */}
              {depth === 0 && clips.length > 1 ? (
                <span className="clip-deck-count absolute start-[7px] top-[7px] rounded-full bg-white/15 px-[7px] py-[2px] font-mono text-mono-xs text-white/90 backdrop-blur-[2px]">
                  {clips.length}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

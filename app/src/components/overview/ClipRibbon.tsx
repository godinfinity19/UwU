'use client';

import { motion, type Transition, type Variants } from 'framer-motion';
import Link from 'next/link';
import { useState } from 'react';

import { useStudio } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * The hero's clip deck — the newest work the factory produced, as a stack of real
 * posters that fans into a row under the pointer.
 *
 * ## Why this is Framer Motion and not CSS any more
 *
 * The first implementation drove the fan from `.clip-deck:hover` in `globals.css`.
 * It never opened. The container carried `pointer-events: none` so that the hero's
 * text stayed selectable underneath it, and only the cards re-enabled pointer
 * events — which leaves the *gaps between the fanned cards* dead. The moment the
 * deck began to open, the pointer fell into one of those gaps, `:hover` dropped,
 * the deck closed, the pointer was over a card again… A CSS hover on a container
 * that is not itself a hit target cannot express "the deck is open".
 *
 * Motion state now lives in React, which fixes the cause rather than the symptom:
 * the hit box is a real element that **grows with the fan**, so once you are on
 * the deck you stay on it, and closing is a genuine pointer-leave.
 *
 * ## The choreography
 *
 * Deliberate rather than decorative, in four parts:
 *
 *  1. **Depth is real.** The stack sits under `perspective` and the resting pose is
 *     a `rotateY`, so the cards *turn* toward you as they open instead of sliding.
 *  2. **It opens outward-in.** Fanning, the deepest card leaves first (it has the
 *     furthest to travel); closing, the order reverses so the deck collapses back
 *     onto its top card. Same stagger, read in opposite directions.
 *  3. **It lands as a fan, not a grid** — a few degrees of rotation and a shallow
 *     arc in `y`, so the row keeps the character of a hand of cards.
 *  4. **The card under the pointer lifts** out of the row, which is what makes it
 *     obvious that each one is a separate link.
 *
 * ## What it refuses to do
 *
 * - **No placeholders.** Only clips with a real signed poster; if none qualify it
 *   returns null. A deck of grey rectangles is decoration pretending to be data.
 * - **Fans toward the hero's empty middle**, never off the edge — transforms are
 *   physical and ignore `dir`, so the direction is explicit and RTL-proof.
 * - **Holds still under `prefers-reduced-motion`**: no float, no 3D turn, and the
 *   fan becomes a short fade-and-slide rather than a spring.
 * - **Hidden below `lg`**, where the hero's words are the content.
 */

const FACE_W = 94;
const FACE_H = 148; // 9:16
/** how far apart the cards sit once fanned — a hair of overlap keeps it a *fan* */
const FAN_GAP = 68;
const MAX_CARDS = 3;

/** the fanned row's full extent, which is also the open hit box */
const FAN_W = FACE_W + FAN_GAP * (MAX_CARDS - 1);

/**
 * Springs, not eases. A deck is a physical object and the whole point of the
 * gesture is that it feels like one — but damped hard enough that three cards
 * moving at once never reads as wobble.
 */
const SPRING: Transition = { type: 'spring', stiffness: 320, damping: 30, mass: 0.85 };
const SPRING_SOFT: Transition = { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 };

/**
 * `custom` carries the card's depth (0 = top of the deck) so one variant object
 * can pose every card. Returning the transition from inside the variant is what
 * lets the stagger run in opposite directions for open and close.
 */
const deckCard: Variants = {
  rest: (d: number) => ({
    x: d * 9,
    y: d * 7,
    z: -d * 34,
    rotateY: -14,
    rotate: 0,
    scale: 1 - d * 0.03,
    opacity: 1,
    // closing: the top card settles first and the deepest last, so the deck
    // visibly collapses back onto itself
    transition: { ...SPRING, delay: d * 0.045 },
  }),
  fan: (d: number) => ({
    x: d * FAN_GAP,
    // a shallow arc — the middle card sits a few pixels proud of its neighbours
    y: -6 + Math.abs(d - (MAX_CARDS - 1) / 2) * 5,
    z: 0,
    rotateY: 0,
    rotate: -3 + d * 3,
    scale: 1,
    opacity: 1,
    // opening: the deepest card leaves first, because it has the furthest to go
    transition: { ...SPRING, delay: (MAX_CARDS - 1 - d) * 0.055 },
  }),
};

/** the reduced-motion pose: same two states, no travel, no turn, no spring */
const deckCardFlat: Variants = {
  rest: (d: number) => ({
    x: d * 9,
    y: d * 7,
    z: 0,
    rotateY: 0,
    rotate: 0,
    scale: 1,
    opacity: 1 - d * 0.15,
    transition: { duration: 0.18 },
  }),
  fan: (d: number) => ({
    x: d * FAN_GAP,
    y: 0,
    z: 0,
    rotateY: 0,
    rotate: 0,
    scale: 1,
    opacity: 1,
    transition: { duration: 0.18 },
  }),
};

export function ClipRibbon() {
  const { view } = useStudio();
  const reduce = useReduce();
  const [open, setOpen] = useState(false);

  const clips = [...view.clips.all]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((c) => Boolean(c.thumbnailUrl))
    .slice(0, MAX_CARDS);

  if (clips.length === 0) return null;

  const variants = reduce ? deckCardFlat : deckCard;

  return (
    <div
      className="pointer-events-none absolute inset-y-0 end-7 hidden items-center lg:flex"
      style={{ perspective: '1100px', perspectiveOrigin: '65% 50%' }}
    >
      {/*
        THE HIT BOX, and the reason the old version could not work.

        It is a real pointer target that grows to the fanned width, so the gaps
        between the opened cards belong to the deck. Hover is React state, not a
        CSS pseudo-class on a `pointer-events: none` ancestor.

        `onFocusCapture`/`onBlurCapture` rather than the bubbling pair: focus and
        blur do not bubble, and the cards — not this box — are what receives focus.
      */}
      <motion.div
        className="pointer-events-auto relative"
        style={{ height: FACE_H, transformStyle: 'preserve-3d' }}
        animate={{ width: open ? FAN_W : FACE_W }}
        transition={SPRING_SOFT}
        initial={false}
        onHoverStart={() => setOpen(true)}
        onHoverEnd={() => setOpen(false)}
        onFocusCapture={() => setOpen(true)}
        onBlurCapture={() => setOpen(false)}
      >
        {/* A slow breath at rest, so the deck reads as alive before it is touched.
            It is on this wrapper and never on the cards — the cards' own transform
            is already carrying the fan, and animating one property from two places
            is how one of them silently wins. */}
        <motion.div
          className="absolute inset-y-0 start-0"
          style={{ width: FACE_W, transformStyle: 'preserve-3d' }}
          animate={open || reduce ? { y: 0 } : { y: [0, -7, 0] }}
          transition={
            open || reduce
              ? { duration: 0.35, ease: [0.2, 0.8, 0.25, 1] }
              : { duration: 7, repeat: Infinity, ease: 'easeInOut' }
          }
        >
          {/* Painted back-to-front: the deepest card is rendered first, so the
              newest ends up on top without anyone managing a z-index. */}
          {[...clips].reverse().map((clip, reversedIndex) => {
            const depth = clips.length - 1 - reversedIndex; // 0 = top of the deck

            /* The clip's own source page. A clip with no source is a real state —
               a row whose parent was cleaned up — so it falls back to the library
               rather than routing to `/studio/null`. */
            const href = clip.sourceId ? `/studio/${clip.sourceId}` : '/content';

            return (
              <motion.div
                key={clip.id}
                className="absolute inset-0"
                style={{ width: FACE_W, height: FACE_H, transformStyle: 'preserve-3d' }}
                custom={depth}
                variants={variants}
                initial="rest"
                animate={open ? 'fan' : 'rest'}
                whileHover={reduce ? undefined : { y: -16, scale: 1.06, transition: SPRING_SOFT }}
                whileTap={reduce ? undefined : { scale: 0.98, transition: { duration: 0.12 } }}
              >
                <Link
                  href={href}
                  aria-label={clip.caption || 'فتح صفحة المقطع'}
                  className="group/deck block h-full w-full overflow-hidden rounded-xl border border-white/15 bg-ink-900 shadow-[0_14px_38px_rgb(0_0_0_/_0.5)] transition-[border-color,box-shadow] duration-240 ease-brand hover:border-white/55 hover:shadow-[0_20px_50px_rgb(0_0_0_/_0.62)] focus-visible:border-white focus-visible:outline-none"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- reason: a
                      short-lived signed URL for a private object; next/image caches
                      by path and would bake in a signature that expires within the
                      hour, then serve a broken image from cache. */}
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

                  {/* The affordance only appears on the card you are pointing at,
                      because "open this one" is only true of one of them. */}
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 flex translate-y-2 items-center justify-center gap-1 pb-[26px] text-mono-sm text-white opacity-0 transition-[opacity,transform] duration-240 ease-brand group-hover/deck:translate-y-0 group-hover/deck:opacity-100">
                    <Icon name="chevron-left" size={10} className="ltr:rotate-180" />
                    فتح
                  </span>
                </Link>

                {/* Only the top card announces how many are under it, and it stops
                    once they are all visible — a count is the answer to "how many
                    are hidden", which is no longer a question once nothing is. */}
                {depth === 0 && clips.length > 1 ? (
                  <motion.span
                    aria-hidden
                    className="pointer-events-none absolute start-[7px] top-[7px] rounded-full bg-white/15 px-[7px] py-[2px] font-mono text-mono-xs text-white/90 backdrop-blur-[2px]"
                    animate={{ opacity: open ? 0 : 1, scale: open ? 0.85 : 1 }}
                    transition={{ duration: 0.2, ease: [0.2, 0.8, 0.25, 1] }}
                  >
                    {clips.length}
                  </motion.span>
                ) : null}
              </motion.div>
            );
          })}
        </motion.div>
      </motion.div>
    </div>
  );
}

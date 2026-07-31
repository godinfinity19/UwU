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
 * ## Three bugs are fixed here, and only the third was visible in the code
 *
 * **1. A CSS `:hover` on a `pointer-events: none` container.** The first version
 * drove the fan from `.clip-deck:hover`. The container disabled pointer events so
 * the hero's text stayed selectable, and only the cards re-enabled them — which
 * leaves the *gaps between fanned cards* dead. The deck opened, the pointer fell
 * into a gap, `:hover` dropped, the deck shut. Motion state moved into React.
 *
 * **2. THE ACTUAL CAUSE — the hero's content div was painting over the deck.**
 * `Hero.tsx` renders `<ClipRibbon />` and then a full-width `relative` div holding
 * the copy and the buttons. A positioned element later in the DOM paints above an
 * earlier one at the same z-index, and **padding still receives pointer events** —
 * so the very padding reservation that makes room for the deck was a
 * transparent sheet laid over it. The deck rendered, and nothing could touch it:
 * no hover, no click, exactly as reported. The container is `z-10` now.
 * *This is why a hover that "does nothing" is worth inspecting as a stacking
 * question before it is inspected as an animation one.*
 *
 * **3. The hit box moved while you were aiming at it.** It animated its own width
 * from one card to the full fan, so the target changed size under the pointer
 * mid-gesture. It is a fixed `FAN_W` now — the whole reserved column is the
 * target, which is both stable and generous, and there is nothing else in that
 * column to steal a click from.
 *
 * ## Why it is 2D
 *
 * The cards used to carry `rotateY` under a `perspective`. Two costs, both real:
 * a rotated card's `border-radius` rasterises against the 3D projection, so the
 * back cards read with *sharp corners* while only the front one looked rounded —
 * and 3D hit testing is the least predictable part of the platform, which is a bad
 * thing to have underneath a control that must be clickable. Depth is carried by
 * offset, rotation, scale and shadow instead. Every card is visibly the same
 * rounded object.
 *
 * ## What it refuses to do
 *
 * - **No placeholders.** Only clips with a real signed poster; if none qualify it
 *   returns null. A deck of grey rectangles is decoration pretending to be data.
 * - **Fans toward the hero's empty middle**, never off the edge — transforms are
 *   physical and ignore `dir`, so the direction is explicit and RTL-proof.
 * - **Holds still under `prefers-reduced-motion`**: no float, and the fan becomes
 *   a short slide rather than a spring.
 * - **Hidden below `lg`**, where the hero's words are the content.
 */

const FACE_W = 88;
const FACE_H = 139; // 9:16

/**
 * ⚠️ **`FAN_GAP` must exceed `FACE_W`, or the deck cannot finish opening.**
 *
 * It was 66 against a 96-wide face, which left every pair overlapping by 30px —
 * so the "open" state was still a stack with slivers showing, and no amount of
 * animation tuning could fix that because the geometry forbade it. The gap is
 * now `FACE_W + 10`: the cards land side by side with a real 10px channel
 * between them, which is what makes the row read as three separate things you
 * can click rather than one object that shuffled.
 */
const FAN_GAP = FACE_W + 10;
const MAX_CARDS = 3;

/** the fanned row's full extent, which is also the (fixed) hit box */
const FAN_W = FACE_W + FAN_GAP * (MAX_CARDS - 1);

/**
 * Springs, not eases. A deck is a physical object and the whole point of the
 * gesture is that it feels like one — but damped hard enough that three cards
 * moving at once never reads as wobble.
 */
const SPRING: Transition = { type: 'spring', stiffness: 360, damping: 30, mass: 0.7 };
const SPRING_SOFT: Transition = { type: 'spring', stiffness: 460, damping: 34, mass: 0.6 };

/**
 * `custom` carries the card's depth (0 = top of the deck) so one variant object
 * can pose every card. Returning the transition from inside the variant is what
 * lets the stagger run in opposite directions for open and close.
 */
const deckCard: Variants = {
  rest: (d: number) => ({
    // The back cards peek out to the END side, so their rounded corners are the
    // part you can see. A stack whose hidden edges are the round ones looks like
    // a stack of sharp rectangles, which is what the previous pose produced.
    x: d * 13,
    y: d * 6,
    rotate: d * 4,
    scale: 1 - d * 0.04,
    opacity: 1,
    // closing: the top card settles first and the deepest last, so the deck
    // visibly collapses back onto itself
    transition: { ...SPRING, delay: d * 0.04 },
  }),
  fan: (d: number) => ({
    x: d * FAN_GAP,
    // Every card lands flat, level and unrotated. The previous pose kept a few
    // degrees of tilt and a shallow arc, which is a nice flourish on a fan that
    // overlaps — but once the cards are fully separated it just reads as three
    // posters that failed to line up.
    y: 0,
    rotate: 0,
    scale: 1,
    opacity: 1,
    // opening: the deepest card leaves first, because it has the furthest to go
    transition: { ...SPRING, delay: (MAX_CARDS - 1 - d) * 0.05 },
  }),
};

/** the reduced-motion pose: same two states, no arc, no rotation, no spring */
const deckCardFlat: Variants = {
  rest: (d: number) => ({
    x: d * 13,
    y: d * 6,
    rotate: 0,
    scale: 1,
    opacity: 1 - d * 0.15,
    transition: { duration: 0.18 },
  }),
  fan: (d: number) => ({
    x: d * FAN_GAP,
    y: 0,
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
      /* `z-10` is load-bearing — see note 2 in the header. Without it the hero's
         own content div paints over this and eats every pointer event, which is
         indistinguishable from "the animation is broken". */
      className="pointer-events-none absolute inset-y-0 end-7 z-10 hidden items-center lg:flex"
    >
      {/*
        THE HIT BOX. Fixed at the fanned width so the target never moves while you
        are aiming at it, and `pointer-events-auto` so the gaps between the opened
        cards belong to the deck rather than to the hero underneath.

        It is safe for it to be this generous: `Hero.tsx` reserves exactly this
        column in its end-padding, so there is nothing else inside it. That
        number is derived from `FAN_W` — see the note there.

        `onFocusCapture`/`onBlurCapture` rather than the bubbling pair: focus and
        blur do not bubble, and the cards — not this box — are what receives focus.
      */}
      <div
        className="pointer-events-auto relative"
        style={{ width: FAN_W, height: FACE_H }}
        onPointerEnter={() => setOpen(true)}
        onPointerLeave={() => setOpen(false)}
        onFocusCapture={() => setOpen(true)}
        onBlurCapture={() => setOpen(false)}
      >
        {/* A slow breath at rest, so the deck reads as alive before it is touched.
            It is on this wrapper and never on the cards — the cards' own transform
            is already carrying the fan, and animating one property from two places
            is how one of them silently wins. */}
        <motion.div
          className="absolute inset-y-0 start-0"
          style={{ width: FACE_W }}
          animate={open || reduce ? { y: 0, rotate: 0 } : { y: [0, -8, 0], rotate: [0, -0.9, 0] }}
          transition={
            open || reduce
              ? { duration: 0.4, ease: [0.2, 0.8, 0.25, 1] }
              : { duration: 8, repeat: Infinity, ease: 'easeInOut' }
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
                style={{ width: FACE_W, height: FACE_H }}
                custom={depth}
                variants={variants}
                initial="rest"
                animate={open ? 'fan' : 'rest'}
                whileHover={reduce ? undefined : { y: -18, scale: 1.07, transition: SPRING_SOFT }}
                whileTap={reduce ? undefined : { scale: 0.97, transition: { duration: 0.12 } }}
              >
                <Link
                  href={href}
                  aria-label={clip.caption || 'فتح صفحة المقطع'}
                  className="group/deck relative block h-full w-full overflow-hidden rounded-lg ring-1 ring-white/25 shadow-[0_14px_38px_rgb(0_0_0_/_0.55)] transition-[box-shadow] duration-240 ease-brand hover:shadow-[0_22px_54px_rgb(0_0_0_/_0.68)] hover:ring-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
      </div>
    </div>
  );
}

'use client';

import { motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { useState } from 'react';

import { Icon } from '@/components/ui/Icon';
import { EASE } from '@/lib/motion';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The assistant button — the overview header's one action.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ## What it replaced, and why that thing was wrong here
 *
 * A plate showing the workspace's subscription tier used to sit in this slot.
 * It looked like a button because **a header's action slot is where buttons
 * live** — put anything there and a reader will try to press it. But a plan is
 * STATE, not an action: pressing it can only ever navigate somewhere, which is
 * not what its appearance promised. The plan moved to the account plate at the
 * top of the rail, where it sits beside the identity it describes, and this slot
 * got something that genuinely IS an action.
 *
 * ## The animation is doing a job, not decorating
 *
 * Every part of it says the same thing — *this one is different from the other
 * controls on the page*:
 *
 *  · a slow conic sweep around the border, so the edge is alive without anything
 *    moving position (movement in a header competes with the page for attention)
 *  · **a sparkle FIELD that drifts across the fill** — a tiled pattern on a
 *    double-width layer translating in `x`, not a handful of dots blinking in
 *    place. Six fixed twinkles was the first attempt and it read as static: the
 *    sparks were pinned to the button, so nothing about the surface moved. A
 *    pattern that travels says "there is something alive behind this" and it says
 *    it with one transform, which is the cheapest thing a GPU can be asked to do.
 *  · a second twinkle layer drifting the other way at a different rate, so the
 *    field never visibly repeats even though each layer tiles
 *  · a shimmer that crosses the fill only on hover, so at rest the button is
 *    calm and the reward is for reaching toward it
 *  · a press that scales down, which is the only motion the whole product uses
 *    to acknowledge a pointer
 *
 * All of it stops dead under `prefers-reduced-motion`: no sweep, no sparks, no
 * shimmer. The gradient and the icon carry the identity on their own, so nothing
 * is lost except the movement somebody asked not to see.
 *
 * ## It goes somewhere real
 *
 * `/assistant` exists and says out loud that the model is not connected yet.
 * That is a real page with an honest state — not a dead button, and not a
 * pre-written success. When the assistant ships, this link does not change.
 */

/**
 * The sparkle field, as a tiled background rather than a list of elements.
 *
 * Each layer is one `background-image` of many radial gradients over a tile, and
 * the layer is drawn twice as wide as the button so it can translate a whole tile
 * width and land exactly where it started — a seamless loop with no snap. Two
 * layers at different tile sizes, opposite directions and different periods mean
 * the combined field has a period long enough never to read as a repeat.
 *
 * A background-image beats N `<span>`s here for a reason that is not just tidiness:
 * six absolutely-positioned motion elements are six animated nodes the compositor
 * tracks, and they were pinned to the button, so the *surface* never moved. One
 * layer translating in `x` is a single composited transform, and it is the thing
 * that actually makes the fill feel alive.
 */
const SPARK_FIELD_A =
  'radial-gradient(1.6px 1.6px at 12% 24%, rgb(255 255 255 / 0.95), transparent 60%),' +
  'radial-gradient(1.1px 1.1px at 34% 71%, rgb(255 255 255 / 0.75), transparent 60%),' +
  'radial-gradient(2px 2px at 57% 18%, rgb(255 214 190 / 0.95), transparent 60%),' +
  'radial-gradient(1.2px 1.2px at 78% 58%, rgb(255 255 255 / 0.8), transparent 60%),' +
  'radial-gradient(1.5px 1.5px at 92% 34%, rgb(255 255 255 / 0.85), transparent 60%)';

const SPARK_FIELD_B =
  'radial-gradient(1.3px 1.3px at 20% 62%, rgb(255 255 255 / 0.7), transparent 60%),' +
  'radial-gradient(1.8px 1.8px at 46% 30%, rgb(255 176 130 / 0.9), transparent 60%),' +
  'radial-gradient(1px 1px at 68% 80%, rgb(255 255 255 / 0.65), transparent 60%),' +
  'radial-gradient(1.4px 1.4px at 88% 14%, rgb(255 255 255 / 0.8), transparent 60%)';

export function AssistantButton() {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState(false);

  return (
    <Link
      href="/assistant"
      aria-label="Open AI assistant"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      /* `rounded-card` (16px), not `rounded-full`. A pill in a header's action
         slot is the shape of a chip — a label you read. This is the page's one
         action, and a rectangle with soft corners is what the rest of the
         product's buttons are; the radius is what tells you which of the two it
         is before you have read a word of it. */
      /* The persimmon half of this shadow is gone. `0 10px 28px -14px
         rgb(217 84 43 / 0.5)` was the last literal orange bloom left in the
         product — written inline, so no config change could ever reach it. A
         brand-hued halo under a brand-coloured button is the accent shouting
         its own name; the button is already the loudest object on the page. */
      className="group/ai relative inline-flex h-[46px] items-center gap-[10px] overflow-hidden rounded-card ps-[14px] pe-[18px] text-white shadow-lift"
      style={{
        backgroundImage:
          'linear-gradient(104deg, #0B0A0C 0%, #1A1518 34%, #3A2016 62%, #8A3418 84%, #B8421F 100%)',
      }}
    >
      {/* ── the conic sweep, painted as a ring through a mask ────────────────
          `padding-box`/`border-box` masking rather than a rotating element: the
          sweep turns without the BUTTON turning, so nothing in the header moves
          position while the eye is trying to read the page behind it. */}
      {!reduce ? (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-card"
          style={{
            padding: 1,
            background:
              'conic-gradient(from 0deg, transparent 0%, rgb(255 138 92 / 0.85) 12%, transparent 26%, transparent 100%)',
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            maskComposite: 'exclude',
          }}
          animate={{ rotate: 360 }}
          transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}
        />
      ) : (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-card ring-1 ring-inset ring-brand-lift/35"
        />
      )}

      {/* ── the sparkle field, drifting across the fill ──────────────────────
          Two tiled layers, each twice the button's width, translating by exactly
          one tile so the loop is seamless. Opposite directions and different
          periods so the combined field does not visibly repeat. */}
      {!reduce ? (
        <>
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-0 w-[200%]"
            style={{ backgroundImage: SPARK_FIELD_A, backgroundSize: '68px 46px' }}
            animate={{ x: [0, -68], opacity: [0.55, 0.95, 0.55] }}
            transition={{
              x: { duration: 9, repeat: Infinity, ease: 'linear' },
              opacity: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' },
            }}
          />
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-0 w-[200%]"
            style={{ backgroundImage: SPARK_FIELD_B, backgroundSize: '52px 46px' }}
            animate={{ x: [-52, 0], opacity: [0.9, 0.45, 0.9] }}
            transition={{
              x: { duration: 13, repeat: Infinity, ease: 'linear' },
              opacity: { duration: 4.6, repeat: Infinity, ease: 'easeInOut' },
            }}
          />
        </>
      ) : null}

      {/* ── the hover shimmer ───────────────────────────────────────────── */}
      {!reduce ? (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-1/3"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgb(255 255 255 / 0.22), transparent)',
          }}
          initial={false}
          animate={hover ? { x: ['-120%', '420%'] } : { x: '-120%' }}
          transition={hover ? { duration: 0.9, ease: EASE } : { duration: 0.2 }}
        />
      ) : null}

      {/* ── the mark ────────────────────────────────────────────────────── */}
      {/* `rounded-in`, echoing the button's own corner rather than fighting it —
          a circle inside a rounded rectangle reads as two unrelated shapes. */}
      <motion.span
        className="relative grid h-[28px] w-[28px] shrink-0 place-items-center rounded-in bg-white/[0.12]"
        animate={reduce ? {} : { scale: hover ? 1.08 : 1, rotate: hover ? 8 : 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 26 }}
      >
        <Icon name="sparkles" size={15} className="text-brand-lift" />
      </motion.span>

      <span className="relative flex min-w-0 flex-col leading-none">
        <span className="font-mono text-mono-xs uppercase tracking-caps text-white/45">Assistant</span>
        <span className="mt-[3px] truncate text-body font-semibold">Ask about your workspace</span>
      </span>

      <Icon
        name="chevron-left"
        size={12}
        className="relative shrink-0 text-white/40 transition-[color,transform] duration-240 ease-brand ltr:rotate-180 group-hover/ai:text-white/80"
      />
    </Link>
  );
}

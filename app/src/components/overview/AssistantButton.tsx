'use client';

import { motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { useState } from 'react';

import { Icon } from '@/components/ui/Icon';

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
 *  · six sparks on FIXED offsets with staggered delays — fixed, because a
 *    re-render must not reshuffle them, which reads as a glitch rather than as
 *    twinkle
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

/** fixed offsets and delays — a re-render must not reshuffle the sparks */
const SPARKS = [
  { x: 12, y: 26, s: 2.5, d: 0 },
  { x: 31, y: 68, s: 2, d: 620 },
  { x: 52, y: 22, s: 3, d: 1240 },
  { x: 70, y: 62, s: 2, d: 380 },
  { x: 86, y: 32, s: 2.5, d: 1720 },
  { x: 44, y: 78, s: 2, d: 980 },
] as const;

export function AssistantButton() {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState(false);

  return (
    <Link
      href="/assistant"
      aria-label="افتح المساعد الذكي"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="group/ai relative inline-flex h-[44px] items-center gap-[10px] overflow-hidden rounded-full ps-[14px] pe-[18px] text-white shadow-[0_2px_12px_rgb(24_23_26_/_0.28),0_10px_28px_-14px_rgb(217_84_43_/_0.5)]"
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
          className="pointer-events-none absolute inset-0 rounded-full"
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
          className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-brand-lift/35"
        />
      )}

      {/* ── the sparks ──────────────────────────────────────────────────── */}
      {!reduce
        ? SPARKS.map((s) => (
            <motion.span
              key={`${s.x}-${s.y}`}
              aria-hidden
              className="pointer-events-none absolute rounded-full bg-white"
              style={{
                insetInlineStart: `${s.x}%`,
                top: `${s.y}%`,
                width: s.s,
                height: s.s,
                boxShadow: '0 0 6px rgb(255 255 255 / 0.8)',
              }}
              animate={{ opacity: [0, 0.95, 0.2, 0], scale: [0.5, 1, 0.8, 0.5] }}
              transition={{
                duration: 2.6,
                repeat: Infinity,
                ease: 'easeInOut',
                delay: s.d / 1000,
              }}
            />
          ))
        : null}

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
          transition={hover ? { duration: 0.9, ease: [0.2, 0.8, 0.25, 1] } : { duration: 0.2 }}
        />
      ) : null}

      {/* ── the mark ────────────────────────────────────────────────────── */}
      <motion.span
        className="relative grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-white/[0.12]"
        animate={reduce ? {} : { scale: hover ? 1.08 : 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 26 }}
      >
        <Icon name="sparkles" size={14} className="text-brand-lift" />
      </motion.span>

      <span className="relative flex min-w-0 flex-col leading-none">
        <span className="font-mono text-mono-xs uppercase tracking-caps text-white/45">المساعد</span>
        <span className="mt-[3px] truncate text-body font-semibold">اسأل عن مساحتك</span>
      </span>

      <Icon
        name="chevron-left"
        size={12}
        className="relative shrink-0 text-white/40 transition-[color,transform] duration-240 ease-brand ltr:rotate-180 group-hover/ai:text-white/80"
      />
    </Link>
  );
}

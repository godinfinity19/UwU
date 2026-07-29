import type { Transition, Variants } from 'framer-motion';

/**
 * ONE curve for the whole product (ROADMAP §4): cubic-bezier(.2,.8,.25,1).
 * Anything that moves borrows a duration from this table — there are no
 * bespoke timings anywhere else in the codebase.
 */
export const EASE = [0.2, 0.8, 0.25, 1] as const;

export const DUR = {
  fast: 0.15, // hover, press
  num: 0.18, // a number replacing another number in place
  med: 0.24, // layout / colour transition
  swap: 0.3, // state exchange (hero panels, tab bodies)
  enter: 0.42, // first paint of a block
  ring: 0.62, // the goal ring, and a KPI counting up to its value
} as const;

export const STAGGER = 0.05; // 50ms

export const T = {
  fast: { duration: DUR.fast, ease: EASE },
  med: { duration: DUR.med, ease: EASE },
  swap: { duration: DUR.swap, ease: EASE },
  enter: { duration: DUR.enter, ease: EASE },
  ring: { duration: DUR.ring, ease: EASE },
} satisfies Record<string, Transition>;

/** spring reserved for direct manipulation only (drag-free here, so: none) */
export const SPRING: Transition = { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 };

/* ── scroll reveal ─────────────────────────────────────────────────────── */

export const revealParent: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: STAGGER, delayChildren: 0.02 } },
};

export const revealChild: Variants = {
  hidden: { opacity: 0, y: 12 },
  shown: { opacity: 1, y: 0, transition: T.enter },
};

/** used for rows inside a card — shorter travel, the card already moved */
export const revealRow: Variants = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0, transition: T.med },
};

/** a section head's title, one word at a time — longer travel than a card row */
export const revealWord: Variants = {
  hidden: { opacity: 0, y: 16 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } },
};

/* ── the same three, with the travel taken out ─────────────────────────────
 *
 * `prefers-reduced-motion` asks for *movement* to be removed. It does not ask for
 * a cross-fade to be removed, and the WCAG guidance names a fade as the accepted
 * substitute for a movement — so a reveal under the preference should still be a
 * reveal, staggered and legible, just with nothing travelling. What it must never
 * be is nothing at all: the reduced path used to render a plain `<div>`, which
 * meant the entrance simply did not exist for anyone with the OS toggle on.
 *
 * Every state names **`y` as well as `opacity`**, and that is load-bearing.
 * `useReduce()` returns false on the render that mounts and flips one commit
 * later, so framer's `initial` is *always* the travelling variant — it has already
 * written `y: 12` inline. A flat `shown` that omits `y` leaves it pinned there
 * forever.
 */
export const revealChildFlat: Variants = {
  hidden: { opacity: 0, y: 0 },
  shown: { opacity: 1, y: 0, transition: { duration: DUR.enter, ease: EASE } },
};

export const revealRowFlat: Variants = {
  hidden: { opacity: 0, y: 0 },
  shown: { opacity: 1, y: 0, transition: T.med },
};

export const revealWordFlat: Variants = {
  hidden: { opacity: 0, y: 0 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.34, ease: EASE } },
};

/* ── state exchange (hero panels, tab bodies) ──────────────────────────── */

export const swapVariants: Variants = {
  enter: { opacity: 0, y: 8 },
  center: { opacity: 1, y: 0, transition: T.swap },
  exit: { opacity: 0, y: -6, transition: { duration: DUR.fast, ease: EASE } },
};

/** cross-fade only — for numbers swapping in place (§13: 180ms) */
export const numberSwap: Variants = {
  enter: { opacity: 0, y: 4 },
  center: { opacity: 1, y: 0, transition: { duration: DUR.num, ease: EASE } },
  exit: { opacity: 0, y: -4, transition: { duration: DUR.fast, ease: EASE } },
};

/**
 * Viewport config shared by every reveal, so thresholds never drift.
 *
 * `amount: 'some'` — any part visible — rather than a fraction, and this is a
 * correctness requirement, not a preference. A fractional threshold is a
 * proportion *of the observed element*: give it a block taller than the viewport
 * and the fraction can never be satisfied, so the entrance never fires and the
 * content sits at `opacity: 0` forever. It fails silently, only below the fold,
 * and only on shorter screens — which is the worst possible combination for
 * catching it.
 *
 * The negative bottom margin still does the real work: an element has to be a
 * little way into the viewport before it counts as arrived.
 */
export const VIEWPORT = { once: true, amount: 'some', margin: '0px 0px -8% 0px' } as const;

import type { Transition, Variants } from 'framer-motion';

/**
 * ONE curve for the whole product (ROADMAP §4, ADR-060): Apple's standard
 * `cubic-bezier(.32,.72,0,1)` — a fast start that settles without a bounce.
 * The same four numbers live in `globals.css` (`--ease`) and in the Tailwind
 * config (`ease-brand`). Anything that moves borrows a duration from the table
 * below — there are no bespoke timings anywhere else in the codebase.
 */
export const EASE = [0.32, 0.72, 0, 1] as const;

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

/* ── the hero's first paint ────────────────────────────────────────────────
 *
 * The rest of the product enters on scroll (`revealParent` + `VIEWPORT`), which
 * is exactly wrong for the hero: it is already on screen when the page arrives,
 * so an IntersectionObserver either fires on the first frame — an entrance with
 * no beat to it — or, on a short viewport, never fires at all. The hero animates
 * on MOUNT instead, and it is the one block in the app that does.
 *
 * Four surfaces share this clock so they read as one arrival rather than four
 * independent effects: the copy, the action row, the recent-video card and the
 * sparkles. Change a number here and all four move together, which is the only
 * reason the timings are in this file instead of in the components.
 */

/** the gap between two consecutive lines of the hero's copy */
export const HERO_BEAT = 0.07;
/** how long the hero waits before its first line moves */
export const HERO_LEAD = 0.06;
/** the action row + ticker follow the copy rather than racing it */
export const HERO_ROW_LEAD = 0.34;
/**
 * When the sparkles fire — after the data has landed, not with it.
 *
 * `HERO_LEAD + 3 beats + DUR.enter ≈ 0.69`, so this lands as the last line is
 * still settling: the effect reads as a consequence of the data arriving, which
 * is what was asked for, rather than as decoration that happened to share a
 * timeline with it.
 */
export const HERO_SPARK_LEAD = 0.55;

/**
 * `custom` carries the delay, so one parent variant serves both the copy block
 * and the action row below it. Children never read `custom` — `heroChild` is an
 * object, not a function — so passing it down is harmless.
 */
export const heroParent: Variants = {
  hidden: {},
  shown: (delay: number = HERO_LEAD) => ({
    transition: { staggerChildren: HERO_BEAT, delayChildren: delay },
  }),
  /* leaving reverses, so the block visibly collapses from the bottom up rather
     than dissolving all at once */
  out: { transition: { staggerChildren: 0.03, staggerDirection: -1 } },
};

export const heroChild: Variants = {
  hidden: { opacity: 0, y: 14 },
  shown: { opacity: 1, y: 0, transition: { duration: DUR.enter, ease: EASE } },
  out: { opacity: 0, y: -8, transition: { duration: DUR.fast, ease: EASE } },
};

/** same three states with the travel removed — see the note above `revealChildFlat` */
export const heroChildFlat: Variants = {
  hidden: { opacity: 0, y: 0 },
  shown: { opacity: 1, y: 0, transition: { duration: DUR.enter, ease: EASE } },
  out: { opacity: 0, y: 0, transition: { duration: DUR.fast, ease: EASE } },
};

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
  med: 0.24, // layout / colour transition
  swap: 0.3, // state exchange (hero panels, tab bodies)
  enter: 0.42, // first paint of a block
  ring: 0.62, // the goal ring, and a KPI counting up to its value
} as const;

const STAGGER = 0.05; // 50ms

export const T = {
  med: { duration: DUR.med, ease: EASE },
  swap: { duration: DUR.swap, ease: EASE },
  enter: { duration: DUR.enter, ease: EASE },
} satisfies Record<string, Transition>;

/* ── what answers a touch (ADR-122) ─────────────────────────────────────────
 *
 * The curve above carries everything that arrives, leaves or changes colour.
 * A spring carries the three things that answer the person: a part taking a
 * new place because of what they did (a face sliding along a row as another
 * joins it), a mark arriving on a result (a check, a badge, a count), and a
 * control changing shape (the publish button becoming its ring). A spring has
 * no duration: it starts from the speed the part already has, so a second
 * touch before the first has settled never jumps. `settle` and `morph` do not
 * visibly overshoot; `pop` overshoots by about a seventh, on small marks only.
 * Under reduced motion `MotionConfig` (the dashboard shell) drops the travel
 * of every one of them.
 */
/**
 * A spring with a reference's stiffness and damping, mass 1: the model DesignBookmark's `motion.js` steps
 * (`a = −k(x − t) − c·v`) and framer-motion runs, so the reference's numbers move a part the same way here (ADR-124).
 * Each part of the motion kit writes its springs with this beside the reference they come from.
 */
export function springOf(stiffness: number, damping: number): { readonly type: 'spring'; readonly stiffness: number; readonly damping: number; readonly mass: 1 } {
  return { type: 'spring', stiffness, damping, mass: 1 };
}

export const SPRING = {
  /** a part taking its new place or size */
  settle: { type: 'spring', stiffness: 280, damping: 27, mass: 1 },
  /** a small mark arriving: a check on a face, a status badge, a count */
  pop: { type: 'spring', stiffness: 520, damping: 24, mass: 1 },
  /** a control changing into another shape */
  morph: { type: 'spring', stiffness: 300, damping: 26, mass: 1 },
} satisfies Record<string, Transition>;

/* ── what a reveal fades (ADR-089) ──────────────────────────────────────────
 *
 * A reveal never animates `opacity`. An element whose opacity is below 1, or
 * has an animation on opacity at all, is a backdrop root: every pane of glass
 * inside it blurs only what is painted inside that element, never the sky, so
 * the pane shows a flat, paler colour while the reveal plays and snaps to its
 * real one when it ends (ISSUES §3, `BUG-17`). A reveal animates this custom
 * property instead, and `globals.css` ("reveals fade their parts") turns it
 * into the opacity of what may carry it: the whole element when nothing in it
 * blurs, otherwise each pane of glass (its own opacity is safe) and each part
 * beside it with no glass inside. An element that animates this variable is
 * marked `data-reveal`, which is what the stylesheet reads.
 */
export const REVEAL = '--reveal';

/* ── scroll reveal ─────────────────────────────────────────────────────── */

export const revealParent: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: STAGGER, delayChildren: 0.02 } },
};

export const revealChild: Variants = {
  hidden: { [REVEAL]: 0, y: 12 },
  shown: { [REVEAL]: 1, y: 0, transition: T.enter },
};

/* ── the same, with the travel taken out ───────────────────────────────────
 *
 * `prefers-reduced-motion` asks for *movement* to be removed. It does not ask for
 * a cross-fade to be removed, and the WCAG guidance names a fade as the accepted
 * substitute for a movement — so a reveal under the preference should still be a
 * reveal, staggered and legible, just with nothing travelling. What it must never
 * be is nothing at all: the reduced path used to render a plain `<div>`, which
 * meant the entrance simply did not exist for anyone with the OS toggle on.
 *
 * Every state names **`y` as well as the fade**, and that is load-bearing.
 * `useReduce()` returns false on the render that mounts and flips one commit
 * later, so framer's `initial` is *always* the travelling variant — it has already
 * written `y: 12` inline. A flat `shown` that omits `y` leaves it pinned there
 * forever.
 */
export const revealChildFlat: Variants = {
  hidden: { [REVEAL]: 0, y: 0 },
  shown: { [REVEAL]: 1, y: 0, transition: { duration: DUR.enter, ease: EASE } },
};

/**
 * Viewport config shared by every reveal, so thresholds never drift.
 *
 * `amount: 'some'` — any part visible — rather than a fraction, and this is a
 * correctness requirement, not a preference. A fractional threshold is a
 * proportion *of the observed element*: give it a block taller than the viewport
 * and the fraction can never be satisfied, so the entrance never fires and the
 * content stays faded out forever. It fails silently, only below the fold,
 * and only on shorter screens — which is the worst possible combination for
 * catching it.
 *
 * The negative bottom margin still does the real work: an element has to be a
 * little way into the viewport before it counts as arrived.
 */
export const VIEWPORT = { once: true, amount: 'some', margin: '0px 0px -8% 0px' } as const;

/* ── the public site's stage (ADR-088) ──────────────────────────────────────
 *
 * The dashboard keeps the quiet reveal above: content arrives once, 12px, and
 * stays. The public site is a stage. On a desktop every object enters as it
 * comes into view and leaves as it goes, on a clock the reader can see: it
 * rises in over most of a second, one after another, and falls away in a third
 * of one, faster than it came, so a block clears before the next one settles.
 * Direction is part of it: scrolling down, objects leave upwards and arrive
 * from below; scrolling up, the other way round.
 *
 * `before` is below the stage (and where everything starts, server-rendered),
 * `in` is on it, `after` is above it. Phones, touch screens and the
 * reduced-motion setting get the entrance once and no exit
 * (`components/motion/Reveal.tsx`).
 */
export type StagePhase = 'before' | 'in' | 'after';

/** What an observer reports about an object, as far as the stage needs it. */
export type StageSighting = {
  readonly isIntersecting: boolean;
  readonly boundingClientRect: { readonly bottom: number };
  readonly rootBounds: { readonly top: number } | null;
};

/**
 * Where an object is from what its observer saw: on the stage, or above it or
 * below it. Without exits (a phone, a touch screen, reduced motion) an object
 * keeps where it is until it comes on stage, and stays there.
 */
export function stagePhaseOf(sighting: StageSighting, exits: boolean, current: StagePhase): StagePhase {
  if (sighting.isIntersecting) return 'in';
  if (!exits) return current;
  return sighting.boundingClientRect.bottom <= (sighting.rootBounds?.top ?? 0) ? 'after' : 'before';
}

/**
 * Where an object is after one delivery of its observer's sightings, oldest first. A page busy with its own
 * entrances can deliver an arrival and the departure after it together; where nothing leaves (a phone, a touch
 * screen, reduced motion) the arrival is what counts, because an object that was on stage at any moment has
 * arrived and stays. Taking only the latest sighting left a whole group faded out until the reader scrolled
 * back to it. Where objects leave, the latest sighting is where the object is now.
 */
export function stagePhaseAfter(sightings: readonly StageSighting[], exits: boolean, current: StagePhase): StagePhase {
  const latest = sightings[sightings.length - 1];
  if (!latest) return current;
  if (!exits && sightings.some((sighting) => sighting.isIntersecting)) return 'in';
  return stagePhaseOf(latest, exits, current);
}

/** An exit accelerates away: the mirror of `EASE`, which decelerates into place. */
export const EASE_EXIT = [0.55, 0, 0.9, 0.42] as const;

export const STAGE = {
  /** how long one object takes to arrive */
  enter: 0.72,
  /** how long one object takes to leave — under half its entrance */
  exit: 0.32,
  /** between two objects arriving */
  beat: 0.075,
  /** between two objects leaving */
  exitBeat: 0.03,
  /** where an object rises from, below its place */
  rise: 44,
  /** where an object sinks to, above its place, when it leaves upwards */
  lift: 28,
} as const;

const STAGE_IN: Transition = { duration: STAGE.enter, ease: EASE };
const STAGE_OUT: Transition = { duration: STAGE.exit, ease: EASE_EXIT };

/** A group spaces its objects' entrances and lets them leave almost together, the last to arrive first to go. */
export const stageGroup: Variants = {
  before: { transition: { staggerChildren: STAGE.exitBeat, staggerDirection: -1 } },
  in: { transition: { staggerChildren: STAGE.beat, delayChildren: 0.04 } },
  after: { transition: { staggerChildren: STAGE.exitBeat } },
};

/**
 * Every state names `y` as well as the fade, for the reason `revealChildFlat`
 * gives: a state that leaves `y` out would keep whatever the last one wrote.
 */
export const stageItem: Variants = {
  before: { [REVEAL]: 0, y: STAGE.rise, transition: STAGE_OUT },
  in: { [REVEAL]: 1, y: 0, transition: STAGE_IN },
  after: { [REVEAL]: 0, y: -STAGE.lift, transition: STAGE_OUT },
};

/**
 * The stage with nothing travelling: the reduced-motion entrance (it never
 * exits). `y` lands at once: the server wrote the travelling `before` before
 * the preference was known, and the object is still invisible when it jumps.
 */
function flatEntrance(delay = 0): Transition {
  return { [REVEAL]: { duration: DUR.enter, ease: EASE, delay }, y: { duration: 0 } };
}

export const stageItemFlat: Variants = {
  before: { [REVEAL]: 0, y: 0, transition: STAGE_OUT },
  in: { [REVEAL]: 1, y: 0, transition: flatEntrance() },
  after: { [REVEAL]: 0, y: 0, transition: STAGE_OUT },
};

/** One object's own entrance, `delay` seconds after its stage cue; it leaves without waiting. */
export function stageItemAfter(delay: number, flat = false): Variants {
  if (flat) return { ...stageItemFlat, in: { [REVEAL]: 1, y: 0, transition: flatEntrance(delay) } };
  return { ...stageItem, in: { [REVEAL]: 1, y: 0, transition: { ...STAGE_IN, delay } } };
}

/* ── the hero's first paint ────────────────────────────────────────────────
 *
 * The rest of the product enters on scroll (`revealParent` + `VIEWPORT`), which
 * is exactly wrong for the hero: it is already on screen when the page arrives,
 * so an IntersectionObserver either fires on the first frame — an entrance with
 * no beat to it — or, on a short viewport, never fires at all. The hero animates
 * on MOUNT instead, and it is the one block in the app that does.
 *
 * The public site's hero (`_site/SiteHero.tsx`) reads this clock in three places
 * so they arrive as one event rather than three effects: the copy and its action
 * row, the console pane beside them, and the two notes riding the pane's edges.
 * Change a number here and all three move together, which is the only reason
 * the timings are in this file instead of in the component.
 */

/** the gap between two consecutive lines of the hero's copy */
const HERO_BEAT = 0.07;
/** how long the hero waits before its first line moves */
export const HERO_LEAD = 0.06;
/**
 * When the console's notes arrive — after the pane has landed, not with it.
 *
 * `HERO_LEAD + 3 beats + DUR.enter ≈ 0.69`, so this lands as the last line of
 * copy is still settling: the notes read as a consequence of the pane arriving
 * rather than as decoration that happened to share a timeline with it.
 */
export const HERO_SPARK_LEAD = 0.55;

/**
 * `custom` carries the delay; children never read it — `heroChild` is an object,
 * not a function — so passing it down is harmless.
 */
export const heroParent: Variants = {
  hidden: {},
  shown: (delay: number = HERO_LEAD) => ({
    transition: { staggerChildren: HERO_BEAT, delayChildren: delay },
  }),
  /** scrolled past, on the public site's stage (ADR-088): the lines leave almost together */
  gone: { transition: { staggerChildren: STAGE.exitBeat } },
};

/** Its elements are marked `data-reveal` like any reveal: the hero's action row is glass. */
export const heroChild: Variants = {
  hidden: { [REVEAL]: 0, y: 14 },
  shown: { [REVEAL]: 1, y: 0, transition: { duration: DUR.enter, ease: EASE } },
  gone: { [REVEAL]: 0, y: -STAGE.lift, transition: STAGE_OUT },
};

/** The hero's three states from the stage's phase: a first block can only leave upwards and come back down. */
export function heroStateOf(phase: StagePhase): 'hidden' | 'shown' | 'gone' {
  if (phase === 'in') return 'shown';
  return phase === 'after' ? 'gone' : 'hidden';
}

/** the same two states with the travel removed — see the note above `revealChildFlat` */
export const heroChildFlat: Variants = {
  hidden: { [REVEAL]: 0, y: 0 },
  shown: { [REVEAL]: 1, y: 0, transition: { duration: DUR.enter, ease: EASE } },
  gone: { [REVEAL]: 0, y: 0, transition: STAGE_OUT },
};

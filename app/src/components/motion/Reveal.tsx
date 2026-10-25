'use client';

import { motion, useInView, type Variants } from 'framer-motion';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import {
  DUR,
  EASE,
  REVEAL,
  revealChild,
  revealChildFlat,
  revealParent,
  stageGroup,
  stageItem,
  stageItemAfter,
  stageItemFlat,
  stagePhaseOf,
  VIEWPORT,
  type StagePhase,
} from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * Scroll-linked entrance. One implementation, used everywhere, so the rhythm of
 * the page is a single decision instead of eleven, in two modes:
 *
 *  · **quiet** (the default, the dashboard): content arrives once, 12px, 50ms
 *    apart, and stays. A data screen does not perform.
 *  · **stage** (the public site, `<RevealStage>` in its layout, ADR-088): on a
 *    desktop every object enters as it comes into view and leaves as it goes,
 *    on a clock the reader can see, from the direction the page is moving
 *    (`lib/motion.ts`, "the public site's stage"). Phones, touch screens and
 *    reduced motion get the entrance once, as in quiet mode.
 *
 *  · a row of cards is a <RevealGroup>; each card is a <RevealItem>
 *  · prefers-reduced-motion keeps the entrance and drops the travel, see the
 *    note on the `*Flat` variants in `lib/motion.ts`.
 */
type RevealMode = 'quiet' | 'stage';

const RevealModeContext = createContext<RevealMode>('quiet');

/** Puts everything under it on the stage (ADR-088). The public site's layout wraps its pages in it. */
export function RevealStage({ children }: { children: ReactNode }) {
  return <RevealModeContext.Provider value="stage">{children}</RevealModeContext.Provider>;
}

/** Where objects leave as well as arrive: a desktop with a pointer, motion allowed, the same screens whose blocks move with the scroll. */
const STAGE_MEDIA = '(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)'; // ds-allow-hardcode: the section-transition query in globals.css, which this must match
/**
 * An object is on stage a little inside the window: under the top 6% (where the
 * bar is) and above the bottom 2%. The bottom margin is smaller than a landing
 * block's own padding, so a block that fits the window has all of it on stage;
 * at 10% the last line of a full block stayed hidden (ISSUES `ME-47`).
 */
const STAGE_MARGIN = '-6% 0px -2% 0px';
/** How long an entrance waits for its observer before the nets below take over. */
const WATCHDOG_MS = 900;

/**
 * React is demonstrably alive, so the no-JS net (`rv-off`, armed by an inline
 * script in the root layout) is not needed. It is only *cancelled*, never
 * undone: if it already fired, this load keeps its content visible and loses
 * the entrance. Re-hiding what the user can already read, to animate it back
 * in, is worse than no animation.
 */
function useCancelNoJsNet(): void {
  useEffect(() => {
    const w = window as typeof window & { __rv?: number };
    if (w.__rv !== undefined) {
      window.clearTimeout(w.__rv);
      w.__rv = undefined;
    }
  }, []);
}

/**
 * The nets behind an observer, sharing no machinery with it: 900ms after mount,
 * anything actually on screen is shown, whatever the observer did or did not
 * report; after that, a scroll listener measures with `getBoundingClientRect`.
 * Armed only while `waiting`, so a healthy observer always wins the race.
 */
function useRevealNets(ref: RefObject<HTMLElement | null>, waiting: boolean, show: () => void): void {
  useEffect(() => {
    if (!waiting) return undefined;
    let raf = 0;
    const onScreen = () => {
      const el = ref.current;
      if (!el) return false;
      const r = el.getBoundingClientRect();
      // the 0.92 mirrors the -8% bottom margin of the quiet reveal
      return r.top < window.innerHeight * 0.92 && r.bottom > 0;
    };
    const check = () => {
      if (onScreen()) show();
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(check);
    };
    const arm = window.setTimeout(() => {
      check();
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
    }, WATCHDOG_MS);
    return () => {
      window.clearTimeout(arm);
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [ref, waiting, show]);
}

/**
 * Drives one quiet entrance, and refuses to be the reason content is invisible.
 *
 * A scroll entrance is the only thing in this product that makes content start
 * out hidden, and the hiding is server-rendered: `--reveal: 0` is in the HTML
 * before any JavaScript exists. That makes the reveal a *dependency of the page
 * being readable at all*, and it fails in the worst possible way, silently. A
 * hydration error, a bundle that never arrives, an IntersectionObserver that
 * never reports, and the page is blank with no error in any console. So the
 * observer is never the only trigger (`useRevealNets`), and a third net lives
 * outside React entirely (`rv-off` in globals.css).
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const io = useInView(ref, VIEWPORT);
  const [fallback, setFallback] = useState(false);
  const show = useMemo(() => () => setFallback(true), []);

  useCancelNoJsNet();
  useRevealNets(ref, !io && !fallback, show);

  return { ref, shown: io || fallback };
}

/**
 * Where an object is relative to the stage: below it (`before`), on it (`in`)
 * or above it (`after`), measured by its own observer, so a long page works
 * the same as the landing's one-screen blocks. Off the stage's screens (see
 * `STAGE_MEDIA`) an object that arrived stays: there are no exits there.
 *
 * `initial` is `in` for a block that is on screen when the page arrives (the
 * hero, a page's intro): it plays on mount, and only leaves once scrolled past.
 */
export function useStagePhase<T extends HTMLElement>(initial: StagePhase = 'before') {
  const ref = useRef<T | null>(null);
  const [phase, setPhase] = useState<StagePhase>(initial);
  const [heard, setHeard] = useState(false);
  const show = useMemo(() => () => setPhase('in'), []);

  useCancelNoJsNet();

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const exits = window.matchMedia(STAGE_MEDIA).matches;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        setHeard(true);
        setPhase((current) => stagePhaseOf(entry, exits, current));
        // an object that has arrived where nothing leaves needs no more watching
        if (entry.isIntersecting && !exits) observer.disconnect();
      },
      { rootMargin: STAGE_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useRevealNets(ref, !heard && phase !== 'in', show);

  return { ref, phase };
}

/**
 * `stagger` overrides the default step. A head whose title is revealed word by
 * word wants a tighter step than a row of three cards does, the words are one
 * sentence assembling, the cards are three separate arrivals.
 *
 * The group itself hides nothing (its states carry only timing); its children
 * are where the travel lives, and they decide.
 */
export function RevealGroup({
  children,
  className,
  stagger,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
}) {
  const mode = useContext(RevealModeContext);
  return mode === 'stage' ? (
    <StageGroup className={className} stagger={stagger}>
      {children}
    </StageGroup>
  ) : (
    <QuietGroup className={className} stagger={stagger}>
      {children}
    </QuietGroup>
  );
}

function QuietGroup({ children, className, stagger }: { children: ReactNode; className?: string; stagger?: number }) {
  const { ref, shown } = useReveal<HTMLDivElement>();

  const parent = useMemo<Variants>(
    () =>
      stagger === undefined
        ? revealParent
        : { hidden: {}, shown: { transition: { staggerChildren: stagger, delayChildren: 0.02 } } },
    [stagger],
  );

  return (
    <motion.div ref={ref} className={className} variants={parent} initial="hidden" animate={shown ? 'shown' : 'hidden'}>
      {children}
    </motion.div>
  );
}

function StageGroup({ children, className, stagger }: { children: ReactNode; className?: string; stagger?: number }) {
  const { ref, phase } = useStagePhase<HTMLDivElement>();

  const parent = useMemo<Variants>(
    () => (stagger === undefined ? stageGroup : { ...stageGroup, in: { transition: { staggerChildren: stagger, delayChildren: 0.04 } } }),
    [stagger],
  );

  return (
    <motion.div ref={ref} className={className} variants={parent} initial="before" animate={phase}>
      {children}
    </motion.div>
  );
}

/**
 * `data-reveal` marks *every* element that starts faded out, and nothing else
 * (the group above is not marked, because it hides nothing itself). Two rules
 * read it: the CSS failsafe, and the one that turns the element's `--reveal`
 * into the opacity of its parts, so a pane of glass inside it never sits under
 * an element whose opacity animates (`lib/motion.ts` `REVEAL`, ADR-089).
 */
export function RevealItem({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const mode = useContext(RevealModeContext);
  const reduce = useReduce();
  /* the component type is the same on every branch, so `reduce` flipping one commit
     after mount swaps the variants in place instead of remounting the subtree */
  const variants = mode === 'stage' ? (reduce ? stageItemFlat : stageItem) : reduce ? revealChildFlat : revealChild;
  return (
    <motion.div data-reveal variants={variants} className={className} style={style}>
      {children}
    </motion.div>
  );
}

/** a standalone block with no group parent; `delay` holds its entrance back after its cue */
export function RevealBlock({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const mode = useContext(RevealModeContext);
  return mode === 'stage' ? (
    <StageBlock className={className} delay={delay}>
      {children}
    </StageBlock>
  ) : (
    <QuietBlock className={className} delay={delay}>
      {children}
    </QuietBlock>
  );
}

function QuietBlock({ children, className, delay }: { children: ReactNode; className?: string; delay: number }) {
  const reduce = useReduce();
  const { ref, shown } = useReveal<HTMLDivElement>();

  return (
    <motion.div
      ref={ref}
      data-reveal
      className={cn(className)}
      /* `initial` is written on the render that mounts, where `useReduce()` is still
         false, so the resting target has to name `y` explicitly to unpin the 12px */
      initial={{ [REVEAL]: 0, y: 12 }}
      animate={shown ? { [REVEAL]: 1, y: 0 } : { [REVEAL]: 0, y: reduce ? 0 : 12 }}
      transition={{ duration: reduce ? 0.34 : DUR.enter, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

function StageBlock({ children, className, delay }: { children: ReactNode; className?: string; delay: number }) {
  const reduce = useReduce();
  const { ref, phase } = useStagePhase<HTMLDivElement>();
  const variants = useMemo(() => stageItemAfter(delay, reduce), [delay, reduce]);

  return (
    <motion.div ref={ref} data-reveal className={cn(className)} variants={variants} initial="before" animate={phase}>
      {children}
    </motion.div>
  );
}

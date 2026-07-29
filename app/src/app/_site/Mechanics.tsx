'use client';

import { AnimatePresence, motion, useAnimationFrame, type Variants } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

import { MECHANICS, PLATFORM_MARKS, SOURCE_COPY, type PlatformMark } from './content';
import { PlatformGlyph, PlatformTile } from './PlatformMarks';
import { cn } from '@/lib/cn';
import { DUR, EASE, T } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * §1 — five floating sources, roped to one provider that becomes each of them.
 *
 * ── the layout, measured off the drawing ────────────────────────────────────
 * The sketch is 714px wide; the card occupies x 403…655 and the boxes x 35…245, so
 * the band is 87% of the shell and the card is 41% of the band — 5 of 12 columns,
 * with the remaining 7 holding the ropes *and* the boxes together.
 *
 * The boxes are **not a column**. TikTok sits at y 327 and Snapchat at y 337: they
 * are a pair, side by side at the bottom, while YouTube, Facebook and Instagram
 * step down the outside. It is a scatter, and the previous version's neat stack of
 * five was reading the drawing as a list when it is a constellation.
 *
 * Each box's position is `{ inset, y }` — how far in from the band's **outer** edge
 * it sits, and where its centre falls — both as fractions, both taken off the
 * sketch. Measuring the inset from the outer edge rather than from the card is what
 * keeps the widest box from overflowing: the deepest is 35% in, plus 27% of width,
 * which still leaves a third of the band clear.
 *
 * ── the ropes follow the boxes ──────────────────────────────────────────────
 * The boxes drift, so the ropes cannot be static paths. One `requestAnimationFrame`
 * loop owns the whole thing: it computes each box's offset from a sum of two sines,
 * writes that offset to the box's `transform`, and writes the *same* offset into the
 * bezier's endpoint. One writer, so the rope cannot lag the box it is tied to — and
 * no React render per frame, no `getBoundingClientRect` per frame.
 *
 * The drift is deliberately not `Math.random()`. It has to be a pure function of
 * time for the box and the rope to agree, and two sines at incommensurate periods
 * never repeat visibly anyway.
 *
 * ── one direction decision, in one place ────────────────────────────────────
 * Everything below is **logical**: x = 0 is the card's edge and x = W is the outer
 * edge, whichever physical side those land on. `rtl:scale-x-[-1]` on the svg makes
 * drawn space and logical space the same thing in Arabic, and the boxes are placed
 * with `insetInlineEnd`, which mirrors on its own. The single conversion is `sign`,
 * where a logical drift becomes a physical `translate`.
 */

/**
 * 3s a platform, and the walk **turns round at each end** instead of wrapping.
 *
 * 0→1→2→3→4→3→2→1→0→1… Wrapping from the last back to the first is a jump dressed as
 * a step: the content travels one way for four swaps and the fifth contradicts it,
 * and the dot row leaps the whole width at once. Reversing means every swap is a
 * single move to a neighbour, so the direction of travel is always readable — which
 * is the entire reason for animating the swap rather than just fading it.
 */
const CYCLE = 3000;
/* the gradient cross-fade — weather, not a swap. It has to finish well inside the
   dwell, so 3s of dwell gets 0.9s rather than the 1.1s a 4.5s cycle could carry. */
const FADE = 0.9;
/* the sweep, the ring flash and the tile's landing all finish inside this, so the
   whole swap is one gesture and the card is still for two-thirds of every cycle */
const BEAT = 0.95;

/**
 * The boxes at their new size — and the whole scatter had to be re-solved for it,
 * not just the two numbers.
 *
 * 168 × 44 → 204 × 54 eats 36px of horizontal clearance and 10px of vertical. The
 * tightest pair was TikTok/Snapchat at 26.9px, so at the old insets they would have
 * overlapped by 9px at a 1024px viewport. Every inset and every `y` below moved, and
 * the band grew 440 → 500 to pay for the extra height. The arithmetic is in the
 * probe, across 1024–1600px, with the drift and the rotation included.
 */
const BOX_W = 204;
const BOX_H = 54;
const CARD_H = 500;
/**
 * The band's design width — 7 of 12 columns plus 6 gaps at the 1080px cap.
 *
 * It exists to **seed** the measured size, and that is not a convenience. Seeded at
 * `w: 0` the server rendered `viewBox="0 0 1 440"` with `preserveAspectRatio="none"`,
 * which scales x by ~563× : all five ropes collapsed onto x = 0 and the r=4 knot became
 * an ellipse 2250px wide, painting as two ink-200 hairlines straight across the band.
 * That is in the SSR HTML, it paints before hydration, and it is **permanent** if the
 * bundle never runs — the `rv-off` failsafe only reaches `[data-reveal]` nodes.
 *
 * `HeroCluster` seeds its own box with the design size and says in a comment that the
 * seed is what the server renders. Same rule, same file pair, and I skipped it here.
 */
const BAND_W = 623;

/**
 * The swap, with the travel taken out — for reduced motion.
 *
 * A `transition` prop cannot do this job: `swapVariants.center` carries its own
 * `transition: T.swap`, and a variant-level transition beats the prop. So the reduced
 * path needs its own variant set, and every state has to name **`y` as well as
 * `opacity`** — `initial="enter"` always runs, so any key `center` omits stays pinned
 * at whatever `enter` wrote. A cross-fade is the accepted substitute for a movement;
 * a freeze is not.
 */
const swapFlat: Variants = {
  enter: { opacity: 0, y: 0 },
  center: { opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE } },
  exit: { opacity: 0, y: 0, transition: { duration: DUR.fast, ease: EASE } },
};

/**
 * The swap, travelling **the way the cycle is walking**.
 *
 * `custom` carries the step's sign, so on the way down the constellation the copy
 * rises into place and on the way back up it drops in. That is what turns the
 * ping-pong from "the card changed again" into "the card is walking back".
 *
 * Both function variants have to be reachable from `AnimatePresence`'s own `custom`
 * as well as the child's: the child owning `enter`/`center` is the incoming one, and
 * the element resolving `exit` has already been removed from the tree.
 */
/**
 * The default and the `|| 1` are the fix for the swap sticking, and they are not
 * defensive noise — they close a hang.
 *
 * These are **function** variants, resolved with whatever `custom` reaches them. The
 * element that resolves `exit` has already been removed from the tree and is being
 * rendered by `AnimatePresence` from a clone, so if `custom` fails to reach the clone
 * for any reason, `t` is `undefined` and the target becomes `y: NaN`. framer cannot
 * complete an animation to `NaN`, `onExitComplete` never fires, and `mode="wait"`
 * holds the incoming child **forever** — the card freezes on one platform and the
 * only thing still moving is the gradient. Intermittent, because it depends on
 * whether the clone got the prop.
 *
 * A total function cannot do that: `= 1` covers `undefined`, `|| 1` covers `0` and
 * `NaN`, and the worst case is a swap that travels the wrong way rather than a
 * section that stops.
 */
const swapDir: Variants = {
  enter: (t = 1) => ({ opacity: 0, y: 16 * (t || 1) }),
  center: { opacity: 1, y: 0, transition: T.swap },
  exit: (t = 1) => ({
    opacity: 0,
    y: -12 * (t || 1),
    transition: { duration: DUR.fast, ease: EASE },
  }),
};

/** where the walk is, and which way it is going — one atomic state, so the motion
    can never read a direction that disagrees with the index it is animating */
type Step = { i: number; d: 1 | -1 };

/**
 * The constellation, as data. `y` is the box's centre as a share of the band's
 * height; `inset` is its distance from the band's outer edge as a share of the
 * band's width. Order is the drawing's, top to bottom — and it is also the cycle's
 * order, which is why this array and not `PLATFORM_MARKS` drives both.
 */
const SOURCES: { key: PlatformMark['key']; inset: number; y: number }[] = [
  { key: 'youtube', inset: 0.155, y: 0.09 },
  { key: 'facebook', inset: 0.225, y: 0.3 },
  { key: 'instagram', inset: 0.0, y: 0.525 },
  { key: 'tiktok', inset: 0.054, y: 0.825 },
  /**
   * Snapchat's inset is the drawing's 0.353 pushed all the way out to 0.49, and the
   * reason is a collision the sketch cannot show.
   *
   * TikTok and Snapchat are the bottom pair — they overlap **36px vertically** by
   * design, so nothing but horizontal distance keeps them apart. At the narrowest band
   * this layout ever gets (1024px viewport → 562.67px band) the drawing's 0.353 put
   * Snapchat's outer edge 0.24px from TikTok's inner edge; both boxes are opaque, so
   * with drift in opposite directions one simply painted over the other's mark and
   * label for half of every cycle.
   *
   * 0.42 fixed that at 168px wide. At 204px it is 9px of overlap again, hence 0.49 —
   * which still leaves 83px between Snapchat's inner edge and the card at the tightest
   * width, so it reads as the innermost box rather than as one shoved out of place.
   */
  { key: 'snapchat', inset: 0.49, y: 0.862 },
];

/**
 * The float: three sines per box — drift, rise, and a **slow roll**.
 *
 * The roll is what changes the character. Two translations alone read as sliding, at
 * any amplitude; a degree of rotation on a long period is what makes a rectangle read
 * as *floating*. It is ±1° or so, which is small enough that the label stays crisp
 * and large enough to see at the corners.
 *
 * The periods are long — 8.7s to 15.1s, against 5.2–8.4s before — because the ask was
 * calm. Bigger travel on a slower clock is a float; the same travel on a fast clock is
 * a jitter.
 *
 * **The three periods inside a row have to be well separated**, and the first draft of
 * this table got that wrong twice: TikTok had `py 12.4 / pr 12.6` and Facebook had
 * `px 10.8 / pr 11.4`. Two sines 1.6% apart do not look independent — they beat with a
 * period of minutes, so for long stretches the box's rise and its roll move as one and
 * the float collapses toward a single oscillation. Every within-row pair is now at
 * least 9.8% apart in ratio and none is near 2:1 or 3:1, so no box's path ever closes
 * into a line or a lissajous the eye can learn.
 *
 * Deliberately not `Math.random()`: the box's transform and the rope's endpoint are
 * computed from these numbers *independently* every frame, so the two only agree if
 * the drift is a pure function of time.
 */
const DRIFT = [
  { ax: 10, ay: 11, px: 9.4, py: 11.7, rot: 1.0, pr: 14.3, ox: 0.0, oy: 1.1, or: 0.5 },
  { ax: 12, ay: 9, px: 10.8, py: 8.9, rot: 1.2, pr: 13.1, ox: 2.2, oy: 0.4, or: 2.9 },
  { ax: 9, ay: 12, px: 11.9, py: 10.3, rot: 0.9, pr: 15.1, ox: 4.1, oy: 2.7, or: 1.7 },
  /* the bottom pair still drifts less than the other three — they are the only two
     boxes that share a row, so their clearance is bought with amplitude */
  { ax: 7, ay: 10, px: 8.7, py: 12.4, rot: 1.1, pr: 10.1, ox: 1.4, oy: 5.0, or: 4.3 },
  { ax: 8, ay: 9, px: 12.3, py: 9.6, rot: 1.0, pr: 11.2, ox: 3.3, oy: 3.6, or: 3.1 },
];

/** one step of the ping-pong: turn round at either end rather than wrapping */
const nextStep = ({ i, d }: Step): Step => {
  const last = SOURCES.length - 1;
  const turned: 1 | -1 = i + d > last ? -1 : i + d < 0 ? 1 : d;
  return { i: i + turned, d: turned };
};

const markOf = (key: PlatformMark['key']) => PLATFORM_MARKS.find((m) => m.key === key);

/** a mark's hue at an alpha, for a wash framer can actually interpolate */
const tint = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/**
 * The hue pulled toward ink-900, and it exists because of Snapchat.
 *
 * Anything hue-coloured that has to be *seen* on a near-white surface hits a wall on
 * `#FFE73A`: it is 1.24 : 1 against the box's own wash, which is not a colour choice,
 * it is a property of the yellow. Brand yellow simply cannot carry a 3 : 1 graphic on
 * white, and the honest options are to darken it or to stop using it for the job.
 *
 * `deepen(hue, 0.45)` darkens it, and the point of doing it by *blend* rather than by
 * authoring five more hex values is that one rule governs all five: the rail lands
 * between 3.4 : 1 (Snapchat, the worst hue there is) and 7.9 : 1 (TikTok), so the
 * indicator carries the same weight on every platform while still reading as that
 * platform's colour. Verified in the probe, computed, not eyeballed.
 */
const deepen = (hex: string, t: number) => {
  const n = parseInt(hex.slice(1), 16);
  const toward = (c: number, to: number) => Math.round(c + (to - c) * t);
  return `rgb(${toward((n >> 16) & 255, 24)},${toward((n >> 8) & 255, 23)},${toward(n & 255, 26)})`;
};

/**
 * The platform's hue grading into black — the drawing's "red grade into black,
 * turn's into blue…".
 *
 * Derived from the two hues each mark already carries rather than authored five
 * times, so it cannot drift from the tiles in the hero. Instagram's pair happens to
 * be pink → violet, which is its real gradient; Snapchat's is yellow → gold, which
 * is why its card reads yellow exactly as asked.
 */
const gradientOf = (m: PlatformMark) =>
  `linear-gradient(152deg, ${m.color} 0%, ${m.deep} 46%, #0E0D10 100%)`;

export function Mechanics() {
  const reduce = useReduce();
  const { dir } = usePrefs();
  const [step, setStep] = useState<Step>({ i: 0, d: 1 });
  const { i, d: travel } = step;
  const root = useRef<HTMLDivElement>(null);
  /* the single logical→physical conversion for the whole section: a step "forward"
     is toward the outer edge, which is left in Arabic and right in English, and both
     `translate` and framer's `x` are always physical */
  const sign = dir === 'rtl' ? -1 : 1;

  /**
   * The cycle runs **unconditionally**, and that is the fix for the bug that made
   * this whole section look broken.
   *
   * It used to be `if (reduce) return;`. `useReduce()` is false on the render that
   * mounts and flips one commit later, so the sequence was: install the interval →
   * `reduce` becomes true → cleanup clears it → the effect returns before
   * re-installing. `setI` is called from nowhere else, so `i` was pinned at 0 for the
   * life of the page: the card was stuck on the first platform, four of the five
   * `SOURCE_COPY` lines were unreachable at every viewport, and one rope and one box
   * stayed lit forever while the other four stayed grey.
   *
   * And it was never necessary. **Changing which platform is shown is information,
   * not motion.** What the preference is about is the travel, and that is collapsed
   * where it actually lives — the cross-fade duration, the swap variants, the dot's
   * width tween, the boxes' drift. `globals.css` already clamps every CSS transition
   * to 0.001ms under reduce, so half of it was de-animated regardless.
   *
   * No dependency array entries: the pause is measured inside the tick rather than
   * tracked in state, so nothing here needs to re-install the timer and reset
   * everyone's three seconds.
   */
  useEffect(() => {
    const id = window.setInterval(() => {
      const el = root.current;
      if (!el) return;
      /**
       * The pause is **measured at the tick**, not tracked by events, and that is the
       * second half of the freeze fix.
       *
       * It used to be one `paused` boolean written by four handlers, and one boolean
       * cannot hold two independent facts. Clicking a dot focuses the button, so
       * `onFocusCapture` set the flag — then the pointer leaving the section called
       * `onPointerLeave`, which cleared it while focus was still inside. Worse the
       * other way round: click a dot, then scroll away without moving the mouse out,
       * and `blur` never fires and `pointerleave` never fires. The flag stays true and
       * **the cycle is dead until you click something else.** That is the "sometimes
       * it hangs".
       *
       * Asking the DOM cannot desync, because there is no state to desync. And a
       * hidden tab is skipped: `requestAnimationFrame` stops there while
       * `setInterval` keeps firing, so advancing would queue swaps whose motion never
       * runs and whose rope geometry is never rewritten.
       */
      if (document.visibilityState === 'hidden') return;
      if (el.matches(':hover')) return;
      if (el.contains(document.activeElement)) return;
      setStep(nextStep);
    }, CYCLE);
    return () => window.clearInterval(id);
  }, []);

  /* a dot press also sets the direction it implies, so the next automatic step
     continues the visitor's move instead of contradicting it. Pressing the dot that
     is already lit returns the same object, so React bails out of the render rather
     than interrupting an exit that is mid-flight for no visible gain. */
  const pick = (n: number) =>
    setStep((s) => (n === s.i ? s : { i: n, d: n < s.i ? -1 : 1 }));

  const activeKey = SOURCES[i]?.key;
  const active = activeKey ? markOf(activeKey) : undefined;
  if (!active || !activeKey) return null;

  return (
    /* Pointer or keyboard inside this element holds the cycle — read at the tick, see
       the effect above. WCAG 2.2.2 asks for a way to pause anything that auto-updates
       for more than five seconds, and this runs forever; the dots below are the other
       half of that answer. */
    <div ref={root} className="mx-auto mt-6 w-full max-w-[1080px]">
      {/* `items-center`: the card is landscape now and much shorter than the band, so
          it floats at the band's mid-height — which is exactly where the ropes
          converge, because the knot is at `size.h / 2`. */}
      <div className="grid items-center gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <ProviderCard
            active={active}
            index={i}
            travel={travel}
            sign={sign}
            reduce={!!reduce}
            onPick={pick}
          />
        </div>

        {/* the constellation — `lg` only. Five absolutely-placed boxes on a 375px
            screen is not a scatter, it is a pile, so below `lg` the same boxes
            render as a plain list and the ropes are simply absent. */}
        <div className="hidden lg:col-span-7 lg:block">
          <Constellation index={i} activeKey={activeKey} sign={sign} reduce={!!reduce} />
        </div>

        <ul className="flex flex-col gap-2 lg:hidden">
          {SOURCES.map((s) => {
            const mark = markOf(s.key);
            return mark ? (
              <li key={s.key}>
                <SourceBox mark={mark} on={s.key === activeKey} reduce={!!reduce} />
              </li>
            ) : null;
          })}
        </ul>
      </div>
    </div>
  );
}

/**
 * The provider card.
 *
 * **All five gradients are mounted at once and only their opacity moves.** A CSS
 * gradient cannot be interpolated — framer can tween a `backgroundColor` but not a
 * `linear-gradient` — so the alternative to stacking them was repainting, which
 * reads as a flicker. Five spans and one opacity tween each is both cheaper and the
 * only version that actually cross-fades.
 *
 * The scrim over them is a contrast requirement, not styling. Snapchat's hue is
 * `#FFE73A`: white type on it is 1.1 : 1. The scrim runs 30% ink at the top — where
 * nothing but colour lives — to 90% at the bottom, so every glyph and every word
 * below it sits on a surface dark enough to carry white, on all five states, without
 * the colour being throttled where it is doing its job.
 */
function ProviderCard({
  active,
  index,
  travel,
  sign,
  reduce,
  onPick,
}: {
  active: PlatformMark;
  index: number;
  travel: 1 | -1;
  sign: 1 | -1;
  reduce: boolean;
  onPick: (n: number) => void;
}) {
  const swap = reduce ? swapFlat : swapDir;
  /* the sweep crosses the card in the direction the walk is going. Its span is
     -100%…300% of its own width — one third of the card, so that is off one edge to
     off the other — and `sign` turns that logical span into a physical one. */
  const lo = `${-100 * sign}%`;
  const hi = `${300 * sign}%`;
  return (
    <div className="on-ink relative flex flex-col justify-between gap-5 overflow-hidden rounded-canvas border border-ink-900 bg-ink-900 p-6 text-start shadow-lift lg:min-h-[248px]">
      {SOURCES.map((s, n) => {
        const mark = markOf(s.key);
        return mark ? (
          <motion.span
            key={s.key}
            aria-hidden
            className="absolute inset-0"
            style={{ background: gradientOf(mark) }}
            initial={false}
            animate={{ opacity: n === index ? 1 : 0 }}
            /* a 1.1s cross-fade is weather; under reduced motion it collapses to the
               product's fast step so the colour still *changes* without drifting */
            transition={{ duration: reduce ? DUR.fast : FADE, ease: EASE }}
          />
        ) : null;
      })}

      {/*
        The scrim, and it is a contrast requirement rather than styling.

        It is much stronger than the portrait version's 0.30 top stop, because the card
        is now **landscape and start-aligned**: the text no longer sits in the middle
        of the card with an empty coloured band above it — it runs across the whole
        height, including the region nearest the gradient's bright end. Snapchat's hue
        is `#FFE73A`, on which white type is 1.1 : 1, so at 0.30 the eyebrow computed
        to 3.79 : 1 in exactly this layout. 0.62 → 0.88 carries full white everywhere on
        all five states, and the tile keeps the hue at full strength so the colour is
        still stated at 100% somewhere on the card.
      */}
      <span
        aria-hidden
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(180deg, rgba(14,13,16,0.62) 0%, rgba(14,13,16,0.88) 100%)',
        }}
      />
      <span aria-hidden className="hatch-lt absolute inset-0 opacity-[0.06]" />

      {/*
        The swap's movement, and the mechanism is the **key**.

        A keyframe array in `animate` will not replay on a stable element: framer
        compares the value it is given against the value it already has, and the array
        is the same array every render. Changing the key remounts the span, and a
        remount runs `initial` → `animate` again. That is the whole trick, and it is
        why both of these are keyed by the index rather than by the platform.

        Two of them, deliberately:
         · a ring in the incoming platform's own hue, which flashes and fades. Opacity
           only, so it is identical under reduced motion — this is the one thing that
           makes the swap unmissable for a visitor whose OS suppresses travel.
         · a light sweeping the length of the card, in the direction of the walk. This
           is travel, so it is the half that the preference removes.
      */}
      <motion.span
        key={`ring-${index}`}
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-canvas border-2"
        style={{ borderColor: active.color }}
        initial={{ opacity: 0.9 }}
        animate={{ opacity: 0 }}
        transition={{ duration: reduce ? 0.55 : 0.72, ease: EASE }}
      />

      {reduce ? null : (
        <motion.span
          key={`sweep-${index}`}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 start-0 w-1/3"
          style={{
            background:
              'linear-gradient(100deg, transparent 0%, rgba(255,255,255,0.20) 50%, transparent 100%)',
          }}
          initial={{ x: travel > 0 ? lo : hi, opacity: 0 }}
          animate={{ x: travel > 0 ? hi : lo, opacity: [0, 1, 1, 0] }}
          transition={{
            duration: BEAT,
            ease: EASE,
            opacity: { duration: BEAT, times: [0, 0.14, 0.78, 1], ease: EASE },
          }}
        />
      )}

      <p className="relative eyebrow text-white/75">{MECHANICS.cardKicker}</p>

      {/* the swapping half: mark, name and what that platform gets */}
      <AnimatePresence mode="wait" initial={false} custom={travel}>
        <motion.div
          key={active.key}
          custom={travel}
          variants={swap}
          initial="enter"
          animate="center"
          exit="exit"
          className="relative"
        >
          <p className="flex items-center gap-3">
            {/* the tile, not the bare glyph — your image has the plate, and on a scrim
                this strong it is also the only element carrying the brand hue at full
                saturation. `PlatformGlyph` stays exported; §1 no longer needs it but a
                white silhouette is the right call on a *lightly* scrimmed surface. */}
            {/* the tile lands rather than appearing — it is inside the presence
                child, so it remounts on every swap and this replays for free. It
                tilts *with* the walk, so on the way back it tilts the other way. */}
            <motion.span
              className="block shrink-0"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.68, rotate: -10 * travel }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, rotate: 0 }}
              transition={{
                duration: reduce ? DUR.fast : 0.54,
                ease: EASE,
                delay: reduce ? 0 : 0.05,
              }}
            >
              <PlatformTile mark={active} size={52} />
            </motion.span>
            {/* `text-kpi` carries `line-height: 1`, which is right for a Latin numeral
                and wrong for 36px Arabic — ج ع ي all sit well below the baseline and
                the card is `overflow-hidden`. 1.2 gives them the room. */}
            <span className="text-kpi font-bold leading-[1.2] tracking-tight text-white">
              {active.label}
            </span>
          </p>
          {/*
            The copy's height is **reserved**, and that is not a cosmetic choice.

            These five lines are 80–89 characters, which at 46ch is two lines for some
            platforms and three for others. The card is `min-h`, not `h`, so it would
            grow and shrink by a line on every swap — and because the grid row is
            `items-center`, it grows about its own centre, so the whole card would
            twitch vertically twice per cycle while the ropes stayed put. Three lines'
            worth of space costs 24px of slack on the shortest platform and buys a card
            that does not move.
          */}
          <p className="mt-3 min-h-[74px] max-w-[46ch] text-sub leading-relaxed text-white">
            {SOURCE_COPY[active.key]}
          </p>
        </motion.div>
      </AnimatePresence>

      <div className="relative flex items-center justify-between gap-4">
        {/*
          Five real buttons, not decorative spans.
          Two reasons, and neither is polish. WCAG 2.2.2 wants a way to pause or step
          anything that auto-updates past five seconds, and this runs forever. And a
          visitor on reduced motion gets no drift and no travel — the dots are how they
          reach the other four platforms at their own pace. The cycle also pauses while
          the pointer or focus is inside the section, so pressing one is not a race.

          Inactive alpha is 0.42, not 0.28: these carry meaning ("five of them, you are
          on the second"), so they are bound by the 3 : 1 graphics floor, and 0.28
          computed to 2.5 : 1. The active one *widens* as well as brightening, so it is
          never identified by colour alone.
        */}
        <span className="flex items-center gap-[5px]">
          {SOURCES.map((s, n) => {
            const mark = markOf(s.key);
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => onPick(n)}
                aria-label={mark?.label ?? s.key}
                aria-pressed={n === index}
                className="grid h-[24px] place-items-center px-1 outline-offset-2"
              >
                <motion.span
                  aria-hidden
                  className="block h-[3px] rounded-full"
                  initial={false}
                  animate={{
                    width: n === index ? 20 : 6,
                    backgroundColor: n === index ? '#FFFFFF' : 'rgba(255,255,255,0.42)',
                  }}
                  transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
                />
              </button>
            );
          })}
        </span>

        <p className="flex shrink-0 items-center gap-2 font-mono text-mono-lg text-white/75">
          <Icon name="film" size={13} />
          {MECHANICS.cardFoot}
        </p>
      </div>
    </div>
  );
}

/**
 * The five boxes and the five ropes, in one measured box.
 *
 * The band's real size is read once with a `ResizeObserver` and the svg's `viewBox`
 * is set to it, so **one unit is one pixel** in both axes. That is what lets a drift
 * measured in pixels be written into a path without a scale factor — and it is why
 * `preserveAspectRatio="none"` is safe here rather than a stretch.
 */
function Constellation({
  index,
  activeKey,
  sign,
  reduce,
}: {
  index: number;
  activeKey: PlatformMark['key'];
  sign: 1 | -1;
  reduce: boolean;
}) {
  const band = useRef<HTMLDivElement>(null);
  const boxes = useRef<(HTMLDivElement | null)[]>([]);
  const ropes = useRef<(SVGPathElement | null)[]>([]);
  /* the pulse is one element that gets remounted per swap, so one ref — and the ref
     callback re-fires on the remount, which keeps the frame loop pointed at the live
     node without the loop needing to know a swap happened */
  const pulse = useRef<SVGPathElement | null>(null);
  const activeMark = markOf(activeKey);
  /* seeded with the **design** size, never 0 — see the note on `BAND_W`. A zero width
     made the server emit `viewBox="0 0 1 440"` under `preserveAspectRatio="none"`,
     which is a 563× horizontal stretch: every rope collapsed onto x=0 and the knot
     became a 2250px-wide ellipse painting as two hairlines across the band. */
  const [size, setSize] = useState({ w: BAND_W, h: CARD_H });

  useEffect(() => {
    const el = band.current;
    if (!el) return;
    /**
     * A zero read is discarded, and this is the same bug as the SSR seed wearing a
     * different hat.
     *
     * The band lives inside `hidden lg:block`, so below `lg` it is `display: none` and
     * `clientWidth` is **0** — and a `ResizeObserver` reports that. Accepting it puts
     * the whole constellation into the degenerate state the seed exists to prevent:
     * `restOf` returns x = -BOX_W, every rope collapses, and the viewBox becomes a
     * 1px-wide stretch. It self-heals on the way back up only because the observer
     * fires again, which means the geometry is wrong for at least one paint every time
     * someone crosses the breakpoint — resizing a window, rotating a tablet, opening
     * devtools. A hidden element has no layout to report; keeping the last real one is
     * strictly better than believing it.
     */
    const read = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      setSize({ w, h });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** where rope n ends when nothing is drifting: the box's card-facing edge */
  const restOf = (n: number) => {
    const s = SOURCES[n];
    if (!s) return { x: 0, y: 0 };
    return { x: size.w - s.inset * size.w - BOX_W, y: s.y * size.h };
  };

  /**
   * The rope's endpoint is the box's card-facing edge midpoint, which sits at offset
   * (−BOX_W/2, 0) from the box's centre. The box now **rolls** about that centre, which
   * carries the attachment point to (−BOX_W/2·cos θ, −BOX_W/2·sin θ) — up to 2px away
   * at these amplitudes. Two pixels is exactly enough to see a rope detach from a box
   * it is supposed to be tied to, so the roll is compensated here rather than ignored.
   *
   * `rot` is logical, like every other coordinate in this component. The physical sign
   * is applied once, on the transform.
   */
  const pathFor = (n: number, dx: number, dy: number, rot: number) => {
    const { x, y } = restOf(n);
    const rad = (rot * Math.PI) / 180;
    const ex = x + dx + (BOX_W / 2) * (1 - Math.cos(rad));
    const ey = y + dy - (BOX_W / 2) * Math.sin(rad);
    const mid = size.h / 2;
    /* leaves the card horizontally and arrives at the box horizontally, so the rope
       reads as tied to both rather than aimed at them */
    return `M0,${mid} C${(ex * 0.42).toFixed(1)},${mid} ${(ex * 0.66).toFixed(1)},${ey.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
  };

  useAnimationFrame((t) => {
    /* the drift is the one thing here the preference really is about: five objects in
       continuous motion. It stays suppressed under reduce — and with the seed above,
       the resting geometry it leaves behind is correct rather than degenerate. */
    if (reduce) return;
    const sec = t / 1000;

    for (let n = 0; n < SOURCES.length; n += 1) {
      const d = DRIFT[n];
      if (!d) continue;
      const dx = d.ax * Math.sin((sec / d.px) * Math.PI * 2 + d.ox);
      const dy = d.ay * Math.sin((sec / d.py) * Math.PI * 2 + d.oy);
      const rot = d.rot * Math.sin((sec / d.pr) * Math.PI * 2 + d.or);

      const box = boxes.current[n];
      if (box)
        box.style.transform = `translate(${(sign * dx).toFixed(2)}px, ${dy.toFixed(2)}px) rotate(${(sign * rot).toFixed(2)}deg)`;

      const d2 = pathFor(n, dx, dy, rot);
      ropes.current[n]?.setAttribute('d', d2);
      /* the pulse rides the *same* string, computed once — giving it its own copy of
         the sines is how a highlight ends up half a pixel off the rope it is on */
      if (n === index) pulse.current?.setAttribute('d', d2);
    }
  });

  return (
    <div ref={band} className="relative" style={{ minHeight: CARD_H }}>
      {/*
        `rtl:scale-x-[-1]` rather than a `dir` branch in the path data. The paths are
        written for LTR — they leave the card at x = 0 — and a bezier is geometry, so
        mirroring the drawing is both correct and one line. It is also why every
        coordinate above can stay logical.
      */}
      {/* `overflow-visible`: the UA stylesheet applies `svg:not(:root){overflow:hidden}`
          and Tailwind's preflight does not touch it, so the knot at `cx = 0` was drawn
          as a half-disc with a half ring — and the five rope stems lost their round
          linecaps at the same edge. */}
      <svg
        viewBox={`0 0 ${Math.max(1, size.w)} ${Math.max(1, size.h)}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full overflow-visible rtl:scale-x-[-1]"
        aria-hidden
      >
        {SOURCES.map((s, n) => {
          const mark = markOf(s.key);
          const on = s.key === activeKey;
          if (!mark) return null;
          return (
            <motion.path
              key={s.key}
              ref={(el) => {
                ropes.current[n] = el;
              }}
              /* a stable base `d`: React only patches an attribute whose prop value
                 changed, so passing the resting path means the frame loop's own
                 `setAttribute` is never stomped on by a re-render — which happens
                 every 4.5s when the active platform changes. */
              d={pathFor(n, 0, 0, 0)}
              fill="none"
              stroke={on ? mark.color : '#DCDAD5'}
              strokeWidth={1}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              initial={false}
              animate={{ strokeOpacity: on ? 1 : 0.45, strokeWidth: on ? 2 : 1 }}
              transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
            />
          );
        })}

        {/*
          The signal on the live rope: a short dash walking from the box down to the
          knot, restarted by `key` on every swap. This is the movement that says the
          card became YouTube *because YouTube is feeding it* — a colour change alone
          leaves the rope a decoration.

          framer's `pathLength`/`pathSpacing`/`pathOffset` rather than hand-written
          dash values: it emits `pathLength="1"` on the element, so the dash is
          expressed as a fraction of the path and stays correct on a path the frame
          loop is rewriting sixty times a second. `pathOffset` 1 → 0 walks the dash
          from past the far end back to the start, and the start is the knot.

          `repeat: 1` — two passes at 1.25s plus the gap is almost exactly the 3s
          dwell, so it reads as continuous while actually being tied to the swap.
        */}
        {reduce || !activeMark ? null : (
          <motion.path
            key={activeKey}
            ref={(el) => {
              pulse.current = el;
            }}
            d={pathFor(index, 0, 0, 0)}
            fill="none"
            stroke={activeMark.color}
            strokeWidth={2.5}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            /* all three live in the targets rather than as static props: `pathSpacing`
               and `pathOffset` are framer's own, not SVG attributes, so they are only
               typed inside `initial`/`animate`. The two that do not change are simply
               named in both. */
            initial={{ pathLength: 0.14, pathSpacing: 0.86, pathOffset: 1, opacity: 0 }}
            animate={{
              pathLength: 0.14,
              pathSpacing: 0.86,
              pathOffset: 0,
              opacity: [0, 1, 1, 0],
            }}
            transition={{
              duration: 1.25,
              ease: 'linear',
              repeat: 1,
              repeatDelay: 0.25,
              opacity: {
                duration: 1.25,
                times: [0, 0.1, 0.78, 1],
                ease: EASE,
                repeat: 1,
                repeatDelay: 0.25,
              },
            }}
          />
        )}

        {/* the knot: every rope ends here, so the eye is told this is one junction
            rather than five lines that happen to meet */}
        <circle cx={0} cy={size.h / 2} r={4} fill="#FBFAF7" stroke="#DCDAD5" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </svg>

      {SOURCES.map((s, n) => {
        const mark = markOf(s.key);
        if (!mark) return null;
        return (
          <div
            key={s.key}
            ref={(el) => {
              boxes.current[n] = el;
            }}
            className="absolute"
            style={{
              width: BOX_W,
              insetInlineEnd: `${s.inset * 100}%`,
              top: `calc(${s.y * 100}% - ${BOX_H / 2}px)`,
            }}
          >
            <SourceBox mark={mark} on={s.key === activeKey} reduce={reduce} />
          </div>
        );
      })}
    </div>
  );
}

/** one source, single-sourced between the scatter and the small-screen list */
function SourceBox({ mark, on, reduce }: { mark: PlatformMark; on: boolean; reduce: boolean }) {
  return (
    /**
     * The active state, and the coloured glow is **gone**.
     *
     * A hue-tinted drop shadow is the wrong instrument for this. It is soft-edged, so
     * it says "something is happening here" without saying what; its strength depends
     * entirely on the hue, so five platforms got five different amounts of emphasis;
     * and it broke outright on Snapchat, whose `#FFE73A` is 1.25 : 1 on white and
     * therefore casts a glow nobody can see.
     *
     * What replaced it is the product's own state language, which is a triplet —
     * `wash` behind, `line` on the edge, `ink` on the text. So: a 5.5% wash of the
     * platform's hue behind the box, the hue on its border, and a **3px rail on the
     * card-facing edge** — the edge the rope actually arrives at, so the box states
     * where it is tied instead of glowing about it. The lift underneath stays purely
     * neutral, which is what makes all five read at the same weight.
     *
     * Every one of those is a *colour* change, so the whole active state survives
     * reduced motion. Only the 3px rise is motion, and only the rise is suppressed.
     *
     * Both shadow strings match shape — two shadows, same token count. framer
     * interpolates a complex value by matching numbers positionally, so a one-shadow
     * resting state against a two-shadow active one snaps instead of tweening.
     */
    <motion.div
      initial={false}
      animate={{
        borderColor: on ? mark.color : 'rgb(231,229,224)',
        backgroundColor: on ? tint(mark.color, 0.055) : '#FFFFFF',
        boxShadow: on
          ? '0 1px 2px rgba(24,23,26,0.05), 0 12px 28px -14px rgba(24,23,26,0.26)'
          : '0 1px 2px rgba(24,23,26,0.03), 0 6px 18px -14px rgba(24,23,26,0.10)',
        /**
         * A lift, not a scale. `scale: 1.045` was the first version and it is wrong
         * twice over: it holds a tile and 13.5px type on a composited layer at a
         * non-integer factor for three seconds, which Chrome renders soft, and it grows
         * Instagram — whose inset is 0, so it is already flush with the band's outer
         * edge — a further 4.6px outward on top of its 9px of drift.
         *
         * 3px of travel says the same thing, blurs nothing, and moves no edge.
         */
        y: reduce ? 0 : on ? -3 : 0,
      }}
      transition={{
        duration: DUR.swap,
        ease: EASE,
        y: { duration: reduce ? 0 : 0.44, ease: EASE },
      }}
      style={{ height: BOX_H }}
      className="relative flex items-center gap-3 overflow-hidden rounded-in border px-4"
    >
      {/* the rail, on the edge the rope lands on. `overflow-hidden` above is what
          clips it to the corner radius — without it, a square 3px bar pokes out of a
          10px rounded corner. `deepen` rather than the raw hue: this is a 3px graphic
          carrying state, so it is bound by the 3:1 floor, which brand yellow cannot
          meet on a near-white box. See the note on `deepen`. */}
      <motion.span
        aria-hidden
        className="absolute inset-y-0 start-0 w-[3px]"
        initial={false}
        animate={{ backgroundColor: deepen(mark.color, 0.45), opacity: on ? 1 : 0 }}
        transition={{ duration: DUR.swap, ease: EASE }}
      />
      <PlatformTile mark={mark} size={26} />
      {/* `ease-brand` is explicit on both transitions: Tailwind's `transition-colors`
          and `transition-opacity` ship their own `cubic-bezier(.4,0,.2,1)`, and
          `transitionTimingFunction` is only *extended* in the config — so leaving it
          off puts a second motion curve on a page that is supposed to have one. */}
      <span
        className={cn(
          'relative truncate text-card font-medium transition-colors duration-300 ease-brand',
          on ? 'text-ink-900' : 'text-ink-500',
        )}
      >
        {mark.label}
      </span>
      {/* `deepen` here too, and for the same reason plus a sharper one: at the raw hue
          the *lit* Snapchat tick was 1.24:1 while the unlit one is a 25%-opacity ink
          glyph at ~1.5:1 — so turning it on made it harder to see, not easier. The
          state cue has to be monotonic. */}
      <Icon
        name="check"
        size={15}
        className={cn(
          'relative ms-auto shrink-0 transition-opacity duration-300 ease-brand',
          on ? 'opacity-100' : 'opacity-25',
        )}
        style={{ color: on ? deepen(mark.color, 0.45) : undefined }}
      />
    </motion.div>
  );
}

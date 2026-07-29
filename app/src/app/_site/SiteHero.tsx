'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import { useEffect, useState } from 'react';

import { HEADLINE_ROTATE, HERO, type Rotator as RotatorItem } from './content';
import { FramePreview } from './FramePreview';
import { GlassSlider } from './GlassSlider';
import { HERO_MARK, HERO_MARK_W, HeroCluster } from './PlatformMarks';
import { cn } from '@/lib/cn';
import { DUR, EASE, swapVariants } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * The hero — the section drawing, measured.
 *
 * ── how the numbers were taken ──────────────────────────────────────────────
 * The drawing is 714px wide and its header capsule spans 651 of that, inset ~4.4%
 * either side. So **the capsule is the shell**, and every width below is a
 * percentage of it — which maps to `max-w-shell` minus its own padding: 1392px at
 * the cap. Vertical gaps are the same measurement at the same 2.14× scale.
 *
 *   element    of the shell    ratio          here
 *   ─────────  ──────────────  ─────────────  ─────────────────
 *   cluster           39.6%    1.69 : 1       560 × 332
 *   capsule           71.1%    11.6 : 1       980 ×  84
 *   slider row        59.4%    (arrows in)    830
 *   frame             79.6%    1.62 : 1       1100 × 679
 *
 *   gap  cluster → capsule   66px      gap  capsule → slider   34px
 *   gap  slider  → frame     30px
 *
 * Every gap is `clamp()`ed rather than fixed: the drawing is one width and the
 * page is every width, so the proportion is what has to survive, not the pixel.
 *
 * ── what is here that the drawing has no box for ────────────────────────────
 *  · **`<Promise/>`** — the rotating platform word. The drawing has no headline
 *    at all, but you asked for that line by name and for the colour to change with
 *    the platform, so it stays. It is set at `site-lede`, not `site-hero`: at 78px
 *    it becomes the headline the sketch deliberately left out and the mark stops
 *    being the centrepiece. At 20px it is a caption under a logo, which is what it
 *    is. It fits inside the cluster → capsule gap, so it costs the layout nothing.
 *  · **the micro line** under the slider — one 11px line carrying "no card
 *    required". It is the page's only trust claim and it sits in the 30px the
 *    drawing already leaves above the frame.
 *
 * ── and what was taken out ──────────────────────────────────────────────────
 *  · **the nine converging arcs** behind the mark. They were mine, not yours, and
 *    the dashboard has no such thing anywhere — its surfaces are textured with
 *    hatch and grid, never with drawn rays. What is left is the dot field (the
 *    site's echo of `--hatch`) and the two persimmon pools the auth panel uses.
 *  · **the five-circle row** under the frame — see the note in `PlatformMarks`.
 */
export function SiteHero() {
  return (
    <section id="top" className="relative isolate overflow-hidden">
      <Backdrop />

      <div className="relative mx-auto max-w-shell px-4 lg:px-6">
        <CropMarks />
        <RevealBlock className="pt-[clamp(24px,5vw,72px)] text-center">
          <HeroCluster>
            <HeroWordmark />
          </HeroCluster>

          <Promise />
          <Capsule />
        </RevealBlock>

        {/* 59.4% of the shell against the capsule's 71.1% — the slider is
            measurably narrower, and it is that step inward that keeps the two from
            reading as one stacked block. */}
        <RevealBlock delay={0.1} className="mt-[clamp(20px,2.4vw,34px)] text-center">
          <div className="mx-auto w-full max-w-[830px]">
            <GlassSlider />
            {/* `ink-600`, not `ink-500`, and the aurora is why. `ink-500` is 4.62 : 1
                on bare paper — it clears the floor by 0.12. Lay any wash under it and
                it stops clearing: at `--aurora: 1.7` the cool pool's core takes this
                line to 3.5 : 1. `ink-600` is 7.0 : 1 on paper and 4.6 : 1 at the
                pool's strongest point, so the dial cannot make it fail. */}
            <p className="mt-4 text-xs text-ink-600">{HERO.micro}</p>
          </div>
        </RevealBlock>

        {/* 79.6% at 1.62 : 1, all four corners closed. The widest thing in the
            section, which is the drawing's own hierarchy: the product is the
            biggest claim on the page. */}
        {/* the bottom padding was `clamp(48px,7vw,104px)`. Halved, because it stacked
            with §1's own top padding into a band of nothing under the frame. */}
        <RevealBlock delay={0.18} className="mt-[clamp(20px,2.2vw,30px)] pb-[clamp(32px,4vw,60px)]">
          <div className="mx-auto w-full max-w-[1100px]">
            <FramePreview />
          </div>
        </RevealBlock>
      </div>
    </section>
  );
}

/**
 * The centrepiece — `UwU Logo With Character Text`.
 *
 * The file lives at `public/brand/wordmark.png`, and it is deliberately **not**
 * `logo.png`. `logo.png` is what `Logomark` renders in the header, the sidebar, the
 * auth pages and the favicon — square slots at 24–40px. The same file cannot be both
 * a 1.5 : 1 illustrated badge and a 30px square mark without one of the two jobs
 * losing. Two files, two jobs; the square one is untouched.
 *
 * `fill` + `object-contain` in a slot sized from `PlatformMarks`, and not
 * `width`/`height`, so the file's own ratio decides how it sits: the artwork is never
 * stretched, and swapping it for a differently-shaped one later needs no code change.
 * Both dimensions come in as constants rather than as arbitrary Tailwind values —
 * they are derived from the cluster box, and writing 356 and 237 again here would be
 * two more places to forget.
 *
 * `maxWidth` is what handles a phone: `object-contain` inside a box that has gone
 * narrower than it is tall is still correct, which is the whole point of `contain`.
 */
function HeroWordmark() {
  return (
    <span className="relative block" style={{ height: HERO_MARK, width: HERO_MARK_W, maxWidth: '80vw' }}>
      <Image
        src="/brand/wordmark.png"
        alt="UwUMat9"
        fill
        /*
          A fixed `356px`, not a `vw` expression — and this is a payload decision, not
          a tidiness one. The slot is `width: 356; maxWidth: 80vw`, so it is *never*
          wider than 356 at any viewport; there is nothing for a `vw` term to describe.
          And the moment `sizes` contains a viewport unit, Next stops offering its
          small `imageSizes` candidates and starts at 640 — which on this artwork is
          57 KB where 384 is 24. Above the fold, on a first visit, on a phone.
        */
        sizes="356px"
        priority
        draggable={false}
        className="select-none object-contain"
      />
    </span>
  );
}

/**
 * The headline and the sentence under it.
 *
 * The drawing has neither. It is here because you asked for the rotating platform
 * word by name, and once a heading exists it has to carry its own weight — a logo
 * plus six alternating platform names does not tell a first-time reader what the
 * product *does*.
 *
 * Three things make it read as designed rather than as a caption:
 *
 *  · **`site-title`**, a token, not a hand-written `clamp()`. 23 → 42px: big enough
 *    to be the page's sentence, small enough that the mark above it stays the
 *    centrepiece the sketch made it.
 *  · **the swash.** Each platform word gets a rounded bar under it in its own
 *    colour, drawn left-to-right in reading order every time the word changes. It is
 *    what turns a recoloured noun into a deliberate mark — and it carries the brand
 *    colour at full strength without touching the text's contrast, which a tinted
 *    background behind the word would have destroyed.
 *  · **one sentence, not two.** `text-balance` on both, so neither ever leaves a
 *    single orphaned word on its last line.
 */
function Promise() {
  return (
    <div className="mx-auto mt-2 max-w-[52ch]">
      <h1 className="text-balance text-site-title font-bold text-ink-900">
        <span className="bidi-isolate">{HERO.title}</span> <Rotator />
        {/*
          The accessible name is the whole list, said once. A heading whose text
          swaps every 2.4 seconds either re-announces itself forever or — with
          `aria-hidden` and nothing else — has no name at all.
        */}
        <span className="sr-only">{HEADLINE_ROTATE.map((r) => r.label).join('، ')}</span>
      </h1>

      <p className="mx-auto mt-4 max-w-[48ch] text-balance text-site-lede leading-relaxed text-ink-600">
        {HERO.description}
      </p>
    </div>
  );
}

/** the swash's paint — a solid hue, the same gradient, or nothing at all */
function swashOf(item: RotatorItem): string | null {
  if ('chip' in item) return null; // the chip already is the treatment; a bar under it is noise
  if ('gradient' in item) return item.gradient;
  return item.color;
}

/**
 * The rotating half of the headline.
 *
 * **The slot never changes width.** Every label is rendered once, invisibly,
 * stacked in a single CSS-grid cell — so the cell is as wide as the longest word
 * and as tall as the tallest, and the animated word is laid over it. Without this
 * the headline reflows five times a cycle and drags the capsule up and down with
 * it. `visibility: hidden` also keeps the ghosts out of the accessibility tree,
 * which is what makes the `sr-only` list above the only thing a reader finds.
 *
 * The swap borrows `swapVariants` — the product's own state-exchange animation,
 * the same one the dashboard hero uses to trade its three panels. There is no
 * bespoke timing here.
 */
function Rotator() {
  const reduce = useReduce();
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % HEADLINE_ROTATE.length), 2400);
    return () => window.clearInterval(id);
  }, [reduce]);

  const item = HEADLINE_ROTATE[i % HEADLINE_ROTATE.length];
  if (!item) return null;

  /* one padding string, shared by the ghosts and the visible word — the moment
     they differ, the cell stops measuring the box the word actually occupies and
     the headline starts twitching. The vertical part exists for Snapchat's chip:
     without it the yellow box crops the Arabic descenders. */
  const pad = 'px-[0.14em] py-[0.04em]';
  const swash = swashOf(item);
  const style =
    'chip' in item
      ? { backgroundColor: item.chip.bg, color: item.chip.fg }
      : 'gradient' in item
        ? {
            backgroundImage: item.gradient,
            WebkitBackgroundClip: 'text' as const,
            backgroundClip: 'text' as const,
            color: 'transparent',
          }
        : { color: item.color };

  /* `align-baseline`, not `align-bottom`: an inline-grid synthesises its baseline
     from the first grid item, which is a ghost set in the same face at the same
     size — so the rotating word sits on the headline's own baseline rather than
     being hung off the bottom of its line box. */
  return (
    <span aria-hidden className="relative inline-grid align-baseline">
      {HEADLINE_ROTATE.map((r) => (
        <span key={r.label} className={cn('invisible col-start-1 row-start-1 whitespace-nowrap', pad)}>
          {r.label}
        </span>
      ))}

      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={item.label}
          variants={swapVariants}
          initial="enter"
          animate="center"
          exit="exit"
          className={cn('relative col-start-1 row-start-1 flex items-center justify-center whitespace-nowrap')}
        >
          <span style={style} className={cn(pad, 'chip' in item && 'rounded-[0.14em]')}>
            {item.label}
          </span>

          {/* `origin-left rtl:origin-right`: a `scaleX` grows from one physical edge,
              so the swash has to start at whichever edge the word starts at or it
              draws itself backwards in one of the two directions. */}
          {swash ? (
            <motion.span
              aria-hidden
              className="absolute inset-x-0 bottom-[-0.02em] block h-[0.08em] origin-left rounded-full rtl:origin-right"
              style={{ background: swash }}
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ duration: DUR.swap, ease: EASE, delay: 0.06 }}
            />
          ) : null}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * The background — a dot field and the aurora, all `aria-hidden`.
 *
 * **Three temperatures across one screen**: cool at the top of the reading side,
 * clean paper through the middle where the type and the field live, warm at the
 * bottom of the far side, and the horizon lighting the frame from underneath. The
 * page gains a second colour without a single section stopping being white.
 *
 * The cool pole is the palette's own `info` blue and the warm one is `brand` — no
 * hue enters the system here. Alpha is the only thing that moves, and it moves off
 * one variable: `--aurora` in globals.css, 1 for a whisper and 1.7 for the same
 * composition made visible.
 *
 * The two pools are **spans anchored to logical corners**, not stops in one
 * gradient. `start`/`end` mirror with the reading direction; `at 12% 18%` does not.
 * One gradient would have described a different composition in each language.
 *
 * Everything stays under 20% alpha. On ink a 28% glow reads as depth; on `paper`
 * the same value is a stain and the type sitting on it loses contrast.
 */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      {/*
        The dot field, and it is `opacity-100` now rather than `opacity-70`.

        At 70 the dots computed to **3.9% ink on cream at a 26px pitch**, which is
        below the point where a repeating field reads as a surface at all — it was
        shipping and doing nothing, which is the same failure the section grain had
        with `--hatch-lt`. At 100 they are the declared 5.5%. The difference between
        3.9 and 5.5 here is the difference between paper and void.
      */}
      <span className="site-dots mask-fade-b absolute inset-0" />

      <span className="site-aurora-cool absolute start-0 top-0 h-[66%] w-[72%]" />
      <span className="site-aurora-warm absolute bottom-0 end-0 h-[56%] w-[70%]" />

      {/* the stage: pool then vignette, in that order. The pool has to be *under*
          the vignette or the vignette's corners would darken the light instead of
          the paper. Both are contrast-positive at the centre — see the note in
          globals.css for why they are here instead of a stronger aurora. */}
      <span className="hero-pool absolute inset-0" />
      <span className="hero-vignette absolute inset-0" />

      {/* the grain, reusing the section class rather than a hero-only value. One
          `--hatch` at one strength across the whole site is the point: a second
          grain tuned by eye for this surface is a second thing to keep in sync. */}
      <span className="sec-grain absolute inset-0" />

      <span className="site-horizon absolute inset-x-0 bottom-0 h-[54%]" />
    </div>
  );
}

/**
 * The registration marks — four corner Ls on the hero's own content box.
 *
 * They are inside the padded shell, not on the section, so they mark **where the
 * composition is** rather than where the viewport ends. On a page of stacked rows the
 * hero is the one thing that is composed, and marking its frame says so.
 *
 * `lg` only, and 14px. Below `lg` the padded box is nearly the viewport and a corner
 * mark 16px from the screen edge reads as a rendering artefact rather than a decision.
 *
 * Border sides are physical (`border-t`, `border-l`) and that is correct here: the set
 * of four is mirror-symmetric, so the composition is identical in both directions and
 * a logical variant would produce the same picture with more code.
 */
function CropMarks() {
  const CORNERS = [
    'top-0 start-0 border-l-2 border-t-2 rtl:border-l-0 rtl:border-r-2',
    'top-0 end-0 border-r-2 border-t-2 rtl:border-l-2 rtl:border-r-0',
    'bottom-0 start-0 border-b-2 border-l-2 rtl:border-l-0 rtl:border-r-2',
    'bottom-0 end-0 border-b-2 border-r-2 rtl:border-l-2 rtl:border-r-0',
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block">
      {CORNERS.map((where) => (
        <span key={where} className={cn('hero-mark absolute h-[14px] w-[14px]', where)} />
      ))}
    </div>
  );
}

/**
 * The field: one bar holding the input and its button.
 *
 * **A rounded rectangle, not a pill, and shorter than it was.** `rounded-card` —
 * 16px, the radius every card in the dashboard wears — on a 60px bar, where it was
 * `rounded-full` on 84. The width is untouched at 71% of the shell, so the bar is
 * now 16 : 1 rather than the drawing's 11.6 : 1; that is your call over the sketch's
 * and it is also what makes it read as a *field* rather than as a search capsule.
 * The button follows the same radius, because a pill inside a rounded rectangle is
 * two radii arguing at 8px of separation.
 *
 * The sheen is the "life" without the noise: one wide, very faint persimmon band
 * that crosses the bar in five seconds and then waits two and a half. It travels in
 * the reading direction — a highlight is a physical thing, so `dir` flips it — and
 * it is a `transform`, not a background-position, so it costs the compositor one
 * layer and the main thread nothing.
 *
 * A real `<form>` with a real `action`, so it submits and navigates with the bundle
 * blocked — the field is the page's primary conversion and it must not depend on
 * hydration.
 *
 * The check is deliberately loose: "does this look like a URL". The strict rule —
 * YouTube host, five minutes minimum, horizontal frame — lives in the product,
 * where the link is actually fetched. Restating it here would be a second copy of
 * a rule that is going to change, and the visitor would be refused by the landing
 * page for a condition the product checks better.
 *
 * `focus-within` carries the product's exact field focus treatment (persimmon
 * border + 20% ring), so this control belongs to the same family as every input
 * inside the app despite being a different shape.
 */
function Capsule() {
  const [value, setValue] = useState('');
  const reduce = useReduce();
  const { dir } = usePrefs();
  const bad = value.trim().length > 3 && !/^https?:\/\/\S+\.\S+/i.test(value.trim());
  /* The band is half the bar wide and has to leave from off one edge and exit past
     the other, so the travel is measured in *its own* width: -110% puts it fully
     clear of the start, 220% fully clear of the end. `x` is physical, so in Arabic
     the same journey runs the other way round. */
  const sweep = dir === 'rtl' ? ['110%', '-220%'] : ['-110%', '220%'];

  return (
    <form action="/signup" method="get" className="mx-auto mt-8 w-full max-w-[980px]">
      <div
        className={cn(
          'relative flex h-[54px] items-center gap-3 overflow-hidden rounded-card border bg-white pe-2 ps-4 transition-[border-color,box-shadow] duration-150 ease-brand sm:h-[60px] sm:ps-6',
          bad
            ? 'border-critical-line'
            : 'border-ink-200 hover:border-ink-300 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20',
        )}
      >
        {/* `overflow-hidden` on the bar clips this band to the rounded corners. It
            does not clip the focus ring — `overflow` clips descendants, and a ring is
            a box-shadow on the bar itself. */}
        {reduce ? null : (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-0 w-1/2"
            style={{
              background:
                'linear-gradient(100deg, transparent 0%, rgba(217,84,43,0.09) 46%, rgba(255,138,92,0.07) 58%, transparent 100%)',
            }}
            animate={{ x: sweep }}
            transition={{ duration: 5.2, ease: EASE, repeat: Infinity, repeatDelay: 2.4 }}
          />
        )}

        <input
          name="v"
          type="url"
          inputMode="url"
          dir="ltr"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={HERO.placeholder}
          aria-label={HERO.placeholder}
          aria-invalid={bad || undefined}
          /* `text-center`, which is the drawing's: the placeholder sits in the
             middle of the space the button leaves, not against the pill's edge.
             `dir="ltr"` is still needed so a pasted URL is not rearranged by the
             bidi algorithm — centring alone does not stop that. */
          className="relative min-w-0 flex-1 border-0 bg-transparent text-center text-body text-ink-900 outline-none placeholder:text-ink-500 sm:text-lead"
        />
        {/*
          73% of the bar's height — 44 of 60 — where the product's `md` is 38.

          `!h-[…]` and `!rounded-xl`, not plain classes. Tailwind emits one utility
          group **alphabetically** and every rule here has the same specificity, so an
          override wins or loses on where its name happens to sort — `.rounded-full`
          landing before `.rounded-in` is exactly how the slider's arrows came out
          square while passing tsc, lint and the build. The important modifier is the
          only version of this that is not a coin flip.

          `px-6` needs no such help, but not for the reason it looks like: `.px-5` and
          `.px-6` are single digits, so alphabetical and numerical order agree. `px-10`
          against `px-5` would sort the wrong way.
        */}
        <Button
          type="submit"
          variant="solid"
          className="relative shrink-0 !h-[40px] !rounded-xl px-6 sm:!h-[44px]"
        >
          {HERO.cta}
        </Button>
      </div>

      {bad ? (
        <p role="alert" className="mt-2 flex items-center justify-center gap-[6px] text-xs text-critical-ink">
          <Icon name="alert" size={12} />
          {HERO.invalid}
        </p>
      ) : null}
    </form>
  );
}

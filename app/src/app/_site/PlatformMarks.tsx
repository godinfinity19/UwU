'use client';

import { motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { PLATFORM_MARKS, type PlatformMark } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';

/**
 * The five platform marks, as tiles.
 *
 * **They are drawn, not imported.** No official logo files ship here: the glyphs
 * below are simplified marks on the product's own 24-grid, in the same weight as
 * every other icon. That is partly consistency — a real Instagram SVG next to
 * hand-drawn UI icons is exactly the mix that makes a considered interface look
 * assembled — and partly that dropping five trademarked SVGs into a repo is a
 * decision with a legal side, not just a visual one. Replace them with licensed
 * renders when the brand assets are cleared; the containers do not change.
 *
 * The "3D" is three flat things stacked: a two-stop gradient (a light source), a
 * white inset line on the top edge (a bevel), and a shadow tinted with the brand
 * hue rather than grey (a coloured object bounces coloured light). No images.
 */

const GLYPHS: Record<PlatformMark['key'], ReactNode> = {
  youtube: <path d="M9.6 7.7v8.6l7.4-4.3z" fill="currentColor" />,
  facebook: (
    <path
      d="M13.9 20.5v-6.9h2.4l.4-2.9h-2.8V8.9c0-.8.2-1.4 1.4-1.4h1.5V4.9c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v1.9H8.2v2.9h2.4v6.9z"
      fill="currentColor"
    />
  ),
  instagram: (
    <>
      <rect x="4.4" y="4.4" width="15.2" height="15.2" rx="4.6" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="12" cy="12" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="16.6" cy="7.4" r="1.15" fill="currentColor" />
    </>
  ),
  tiktok: (
    <path
      d="M14.1 4.2h2.5c.2 1.9 1.3 3.2 3.2 3.4v2.5c-1.2 0-2.3-.3-3.2-1v5.3a5 5 0 1 1-5-5c.3 0 .5 0 .8.1v2.6a2.5 2.5 0 1 0 1.7 2.3z"
      fill="currentColor"
    />
  ),
  snapchat: (
    <path
      d="M12 4.3c2.3 0 3.6 1.7 3.6 3.9 0 .8-.1 1.6-.1 1.9.3.2.9.1 1.4-.1.5-.2 1 .5.4.9-.5.4-1.5.6-1.5 1.1 0 .8 2.1 2.6 3.2 2.9.5.1.4.7-.1.9-.7.3-1.6.2-1.8.6-.2.4-.1 1-.7 1-.5 0-1.3-.4-2.2-.4-1 0-1.4 1-2.2 1s-1.2-1-2.2-1c-.9 0-1.7.4-2.2.4-.6 0-.5-.6-.7-1-.2-.4-1.1-.3-1.8-.6-.5-.2-.6-.8-.1-.9 1.1-.3 3.2-2.1 3.2-2.9 0-.5-1-.7-1.5-1.1-.6-.4-.1-1.1.4-.9.5.2 1.1.3 1.4.1 0-.3-.1-1.1-.1-1.9 0-2.2 1.3-3.9 3.6-3.9z"
      fill="currentColor"
    />
  ),
};

/**
 * The glyph on its own — no plate, no gradient, no bevel.
 *
 * §1's provider card *is* the platform colour, so a coloured tile on it would be a
 * colour on a colour. The mark reads there as a white silhouette instead, which is
 * also how every one of these five brands presents itself on its own hue.
 *
 * `currentColor`, so the caller owns it with a text class and nothing here has to
 * know which surface it landed on.
 */
export function PlatformGlyph({ mark, size }: { mark: PlatformMark; size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden focusable="false" className="shrink-0">
      {GLYPHS[mark.key]}
    </svg>
  );
}

/**
 * The tile.
 *
 * `spin` rotates the plate and counter-rotates the glyph, because the wireframe's
 * cluster is five **diamonds** — squares stood on a corner — and a glyph turned
 * 45° with its plate is a glyph nobody can read.
 */
export function PlatformTile({
  mark,
  size,
  spin = 0,
  className,
}: {
  mark: PlatformMark;
  size: number;
  spin?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn('grid place-items-center', className)}
      style={{
        width: size,
        height: size,
        rotate: `${spin}deg`,
        borderRadius: size * 0.26,
        background: `linear-gradient(152deg, ${mark.color} 0%, ${mark.deep} 100%)`,
        boxShadow: `inset 0 1.5px 0 rgba(255,255,255,.45), 0 ${size * 0.14}px ${size * 0.34}px -${size * 0.12}px ${mark.color}66`,
        color: mark.ink ? '#18171A' : '#FFFFFF',
      }}
    >
      <span style={{ rotate: `${-spin}deg` }} className="grid place-items-center">
        <svg viewBox="0 0 24 24" width={size * 0.5} height={size * 0.5} aria-hidden focusable="false">
          {GLYPHS[mark.key]}
        </svg>
      </span>
    </span>
  );
}

/**
 * The hero cluster — the wireframe's centrepiece, and the page's one set-piece.
 *
 * Positions are the sketch's own, converted: each diamond's **centre** was
 * measured as a percentage of the cluster box, then flipped to a distance from
 * the *inline start* so the ring mirrors with the reading direction. Centring is
 * done with a negative `marginInline`/`marginTop` rather than a `translate(-50%)`
 * — a transform is physical, so it would push the tile the wrong way in Arabic
 * and quietly undo the mirroring the inset just bought. It also leaves `x`/`y`
 * free, which is what the flight below animates.
 *
 * The ring is not symmetric: three tiles on one side, two on the other, at two
 * sizes. That asymmetry is the whole reason it reads as objects floating rather
 * than as a decorative border.
 *
 * ── two gears, not a loop ───────────────────────────────────────────────────
 * The emergence happens **once**. Each tile starts inside the mark at a fifth of
 * its size, and 450ms after the mark lands it travels out to its slot, staggered
 * 110ms behind the one before it. Then it stops — and the *float* takes over and
 * never ends: ±5px across, 9px up, on a period between 6.2 and 9 seconds so the
 * five never fall into step and read as a pulse.
 *
 * It used to be a single looping keyframe set that ran the whole way out and back
 * every eight seconds. An entrance that repeats is not an entrance; it is a fidget,
 * and it also meant the icons spent a fifth of every cycle not existing.
 *
 * The handover needs no crossfade because `float`'s first keyframe is the flight's
 * last one: the tile is already at (0, 0) when the drift picks it up.
 *
 * The travel is computed, not authored: `dx`/`dy` are the exact offsets that put a
 * tile on the box's centre, so "inside the mark" is wherever the mark actually is
 * at that viewport rather than a guess baked into a keyframe. The box is measured
 * with a `ResizeObserver`, which is why this is worth doing properly — at 640px
 * wide the box is not 560 and hard-coded offsets would launch every tile from a
 * point next to the logo instead of from inside it.
 *
 * `dx` needs the reading direction. `insetInlineStart` resolves to `right` in
 * Arabic and `left` in English, so a tile at 62% is physically 12% *left* of centre
 * in one and 12% right of it in the other, while `x` is always physical. One sign
 * flip, in one place.
 *
 * The mark's own entrance also runs once — it lands with an overshoot rather than
 * fading up — and the glow behind it flares on the flight's exact duration, so the
 * burst is lit from inside the logo rather than merely happening near it. After that
 * the glow drops to a slow breathe and the mark holds still: the tiles float, the
 * anchor does not, which is what keeps the composition from swimming.
 */
/* ── the ring, measured off the drawing ─────────────────────────────────────
   The sketch's cluster occupies x 234→492 and y 104→257 of the image, so its box
   is 258 × 153 = **1.69 : 1**, and 39.6% of the header capsule's width. Every
   number below is that box, normalised:

     · `start` is each diamond's centre as a distance from the box's *inline*
       start — i.e. measured from the right edge, because the drawing is a
       right-to-left page. Flipped that way, the ring mirrors with the reading
       direction instead of being pinned to one.
     · `top` is the centre as a share of the box height.
     · sizes are the square's **side**, not the drawn diamond's width: a square
       stood on its corner measures side × √2 across, so the sketch's 62px-wide
       diamonds are 44px tiles. Three of them are 28.8% of the box height and
       two — TikTok and Snapchat — are 24.7%.

   Facebook is the one the sketch draws as a *square*, barely tipped, not a
   diamond. It keeps a 10° spin for that reason, and its `top` is the one value
   nudged off the measurement (13% rather than 15%): at 45° a tile's bounding box
   grows by √2 and Facebook's would have crossed 11px into the mark. The drawing
   has the two just kissing, and 13% is where they kiss. */
/**
 * The box, and why it is not the drawing's 1.69 : 1.
 *
 * The sketch's box is 258 × 153 and its centrepiece is the word "UwU" — a flat
 * **2.2 : 1 wordmark**. The real artwork is not that: `UwU Logo With Character Text`
 * is 1536 × 1024 with the character sitting above and behind the letters, so the
 * mark it has to hold is **1.5 : 1**. A near-square badge dropped into a 2.2 : 1 slot
 * has exactly two outcomes, and both are bad — either it shrinks until it stops being
 * the centrepiece, or it grows and swallows the tiles above and below it.
 *
 * So the box is taller: 560 × 380, which is 1.47 : 1. The five `top` values are
 * percentages, so the ring opens vertically with it and the badge fits between the
 * tiles with a graze at the top and the bottom — which is what the drawing has
 * anyway, where Facebook kisses "UwU" and TikTok sits just under it.
 *
 * Tile sizes stay measured against the drawing's own 332, not this 380. They are
 * shares of the *sketch's* box and re-deriving them from a box I changed for an
 * unrelated reason would silently inflate every one of them by 14%.
 */
const BOX_W = 560;
const BOX_H = 380;
const MARK_LG = 96; // 28.8% of the drawing's 332 — Facebook, YouTube, Instagram
const MARK_SM = 82; // 24.7% — TikTok and Snapchat

/**
 * The centrepiece's slot — the artwork's **canvas**, at 1.5 : 1 to match the file.
 *
 * 356 is not arbitrary and it is not the sketch's 54% either. The PNG is padded:
 * scanned for alpha, its opaque content runs x 238…1148 of 1536 and y 49…911 of
 * 1024, so the visible mark is only **59% × 84%** of the file and sits 15.5% in from
 * the left, 25% from the right. Rendering the canvas at 356 × 237 therefore puts the
 * *visible* badge at about 210 × 199 — which is the size that clears Instagram and
 * YouTube on the sides and grazes Facebook and TikTok top and bottom.
 *
 * If the artwork is ever replaced, re-measure those two insets and re-derive 356;
 * everything else here follows from it.
 */
export const HERO_MARK_W = 356;
export const HERO_MARK = 237;

const CLUSTER: { i: number; start: string; top: string; size: number; spin: number }[] = [
  { i: 0, start: '62%', top: '13%', size: MARK_LG, spin: 10 }, // facebook — the square
  { i: 1, start: '12.5%', top: '29%', size: MARK_LG, spin: 45 }, // youtube
  { i: 2, start: '87%', top: '46%', size: MARK_LG, spin: 45 }, // instagram
  { i: 3, start: '70.5%', top: '82%', size: MARK_SM, spin: 45 }, // tiktok
  { i: 4, start: '32%', top: '83%', size: MARK_SM, spin: 45 }, // snapchat
];

/* The set-piece's timing. The emergence happens **once**; the float never stops.
   `SETTLED` is when the last tile has finished arriving, which is when the whole
   cluster changes gear — it is derived rather than typed, so the two phases cannot
   overlap or leave a gap no matter what the other three numbers become. */
const OPEN = 0.45; // the mark lands first; nothing flies out before it exists
const FLY = 0.85; // one tile's trip from inside the mark to its slot
const STAGGER = 0.11;
const SETTLED = OPEN + (5 - 1) * STAGGER + FLY; // 1.74s

export function HeroCluster({ children }: { children: ReactNode }) {
  const reduce = useReduce();
  const { dir } = usePrefs();
  const box = useRef<HTMLDivElement>(null);

  /**
   * Two gears, and the handover is the whole point.
   *
   * `fly` runs once: each tile travels from inside the mark to its slot and stops.
   * `float` then takes over and never ends — a small, slow drift with no arrival and
   * no departure. Previously both were one looping keyframe set, so every tile
   * retracted into the logo and burst out again every eight seconds; an entrance that
   * repeats stops being an entrance and starts being a fidget.
   *
   * The handover is seamless because `float`'s first keyframe is `fly`'s last: the
   * tile is already at (0, 0) when the drift takes it over, so there is nothing to
   * snap. Under reduced motion the phase is set immediately and neither gear runs.
   */
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    if (reduce) {
      setFloating(true);
      return;
    }
    const id = window.setTimeout(() => setFloating(true), SETTLED * 1000);
    return () => window.clearTimeout(id);
  }, [reduce]);

  /* the box's real size, so a tile's launch point is the mark's real centre. The
     seed is the design size — it is also what the server renders, and it is right
     at every width from `sm` up, which is the only range the tiles exist in. */
  const [size, setSize] = useState({ w: BOX_W, h: BOX_H });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* `insetInlineStart` is `right` in Arabic and `left` in English; `x` is always
     physical. So the offset that lands a tile on the centre flips sign with the
     direction, and this is the only place that has to know. */
  const sign = dir === 'rtl' ? 1 : -1;

  return (
    /**
     * 40% of the padded shell (560 of 1392) — the drawing's width. The height is the
     * artwork's, not the drawing's; see the note on `BOX_H`.
     *
     * Below `sm` the diamonds are gone and the box collapses: five floating tiles on
     * a 375px screen is not a ring, it is a collision.
     */
    <div
      ref={box}
      className="relative mx-auto grid h-[240px] w-full max-w-[560px] place-items-center sm:h-[380px]"
    >
      {/**
       * The orbit rings, and they live **here** rather than in `Backdrop` for one
       * reason: this box is the only element that is already centred on the wordmark
       * and already scales with it. A ring drawn on the hero section would need the
       * cluster's position measured and re-measured; drawn here it is one class.
       *
       * The radii are not chosen — they are read off `CLUSTER` above. Distance from
       * centre for each slot, in the 560×380 design box:
       *
       *   facebook  (62.0%, 13%)  → 156px  ┐
       *   snapchat  (32.0%, 83%)  → 161px  ├ a tight trio, mean 161.3
       *   tiktok    (70.5%, 82%)  → 167px  ┘
       *   instagram (87.0%, 46%)  → 208px  ┐ a far pair, mean 216.3
       *   youtube   (12.5%, 29%)  → 225px  ┘
       *
       * So the two rings are those two means — 161.3 and 216.3 — and they pass
       * *through* the cluster rather than behind it: the inner one under the trio, the
       * outer under the pair. They read as the orbits the marks were placed on, which
       * is what they are. Worst offset 8.4px on a 96px diamond.
       *
       * `hidden sm:block`, matching the tiles: below `sm` the diamonds are gone and a
       * ring with nothing on it is a ring with nothing to explain.
       */}
      <span aria-hidden className="hero-rings absolute inset-0 hidden sm:block" />

      {CLUSTER.map((slot) => {
        const mark = PLATFORM_MARKS[slot.i];
        if (!mark) return null;

        const dx = sign * (parseFloat(slot.start) / 100 - 0.5) * size.w;
        const dy = (0.5 - parseFloat(slot.top) / 100) * size.h;

        return (
          <motion.span
            key={mark.key}
            aria-hidden
            className="pointer-events-none absolute hidden sm:block"
            style={{
              insetInlineStart: slot.start,
              top: slot.top,
              marginInlineStart: -slot.size / 2,
              marginTop: -slot.size / 2,
            }}
            /* `data-reveal` is not decoration here. This element is server-rendered at
               `opacity: 0`, and the project has exactly one net for that — see
               `html.rv-off [data-reveal]` in globals.css. Its keyframe resolves to
               `transform: none`, which for a tile is precisely the resting state: the
               centring is done with margins, not transforms, so with the transform
               dropped the tile sits on its slot at full size. */
            data-reveal
            /* `initial` is **not** branched on `reduce`, and that is deliberate.
               `useReduce()` defers by one commit — it is `false` on the render that
               mounts, always — so a reduce-dependent `initial` would resolve to this
               same object every single time. Branching it only made it read as though
               it did something. */
            initial={{ opacity: 0, scale: 0.2, x: dx, y: dy }}
            /* All three branches name **x, y, scale and opacity**. That is not style:
               `initial` has already written `opacity: 0` and a launch transform inline
               by the time any branch is chosen, and framer only drives what `animate`
               mentions. A branch that omits one of the four leaves it pinned at its
               launch value — which is how the whole set-piece ended up invisible with
               five tiles piled inside the mark at a fifth of their size. */
            animate={
              reduce
                ? /* Reduced motion gets no flight and no drift — that is a tile crossing
                     200px of screen, which is exactly what the preference is about. It
                     still gets to exist: in its slot, at full size, breathing on opacity
                     alone. The accepted substitution for a movement is a cross-fade, not
                     a freeze. */
                  { x: 0, y: 0, scale: 1, opacity: [0.78, 1, 0.78] }
                : floating
                  ? /* Forever. ±5px across and 9px up, on a period long enough per tile
                       that the five never line up into a pulse. */
                    { x: [0, 5, -5, 0], y: [0, -9, -3, 0], scale: 1, opacity: 1 }
                  : /* Once. Out of the mark and into the slot, and it stays there. */
                    { x: 0, y: 0, scale: 1, opacity: 1 }
            }
            transition={
              reduce
                ? { duration: 3.6, ease: EASE, repeat: Infinity, delay: slot.i * 0.4 }
                : floating
                  ? {
                      duration: 6.2 + slot.i * 0.7,
                      ease: EASE,
                      repeat: Infinity,
                      delay: slot.i * 0.25,
                    }
                  : { duration: FLY, ease: EASE, delay: OPEN + slot.i * STAGGER }
            }
          >
            <PlatformTile mark={mark} size={slot.size} spin={slot.spin} />
          </motion.span>
        );
      })}

      <div className="relative">
        {/* The glow is a sibling *before* the mark, not behind it with a negative
            `z-index`: the hero section is `isolate`, so a `-z-10` here would be
            competing with the backdrop inside the same stacking context. Paint
            order does the job with nothing to reason about. */}
        {/*
          `x: '-50%', y: '-50%'` inside framer's own values, **and** the Tailwind
          `-translate-*` classes, and both are needed.

          Framer writes a composed `transform` straight into the inline style. Tailwind
          builds its transform from `--tw-translate-*` custom properties on the same
          property — so the moment `scale` animates, framer's inline `transform` wins
          outright and the two `-translate-1/2` classes stop existing. The glow was
          landing half its own size down and to the side of the mark, which is the
          worst kind of bug: it looks like a design decision.

          The classes are what hold it in place before framer's first frame, and on the
          reduced branch — which still names the pair, because the branch that stops
          animating still has to say where the thing rests.

          It flares **once**, with the burst, and then settles into a slow breathe. The
          flare is what sells the tiles as having come out of the mark rather than
          merely appearing near it; keeping the flare on a loop afterwards would have
          been the logo pulsing at the visitor for as long as they stayed.
        */}
        <motion.span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 h-[320px] w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background:
              'radial-gradient(50% 50% at 50% 50%, rgba(217,84,43,0.20) 0%, rgba(255,138,92,0.10) 42%, transparent 72%)',
          }}
          animate={
            reduce
              ? { x: '-50%', y: '-50%', scale: 1, opacity: 0.68 }
              : floating
                ? { x: '-50%', y: '-50%', scale: [1, 1.05, 1], opacity: [0.6, 0.82, 0.6] }
                : { x: '-50%', y: '-50%', scale: [0.8, 1.14, 1], opacity: [0.28, 1, 0.6] }
          }
          transition={
            reduce
              ? { duration: 0 }
              : floating
                ? { duration: 7.4, ease: EASE, repeat: Infinity }
                : { duration: SETTLED, ease: EASE }
          }
        />

        {/**
         * The mark's arrival. **It lands, it does not fade in.**
         *
         * The previous version blurred from 16px while its opacity crossed a full
         * second, and the honest description of that is a slow fade with a soft edge —
         * which is what a logo looks like when the image was late, not when it was
         * revealed. Two changes, and the blur is gone entirely:
         *
         *  · **opacity is over in 220ms.** The mark is simply *there*, almost at once.
         *    Whatever the eye reads as the entrance after that is motion, not fade.
         *  · **the scale overshoots and settles** — 0.72 → 1.08 → 0.98 → 1. Four
         *    keyframes on the product's single curve, which is how you get the snap of
         *    a spring without introducing a second easing to the codebase. It peaks at
         *    55%, and the tiles start leaving the mark 20ms later, so the burst reads
         *    as the recoil of the landing.
         *
         * **This element is the one that must never be invisible**, and it was. It is
         * server-rendered at `opacity: 0`, so two things guarantee it comes back:
         *
         *  · the reduced branch is an explicit resting state, never `undefined`. Handing
         *    framer `undefined` after `initial` has already been applied does not reset
         *    anything; it just stops driving the element, and it stays exactly as
         *    invisible as it was rendered.
         *  · `data-reveal`, so the no-JS failsafe covers it.
         */}
        <motion.div
          data-reveal
          className="relative"
          initial={{ opacity: 0, scale: 0.72 }}
          animate={reduce ? { opacity: 1, scale: 1 } : { opacity: 1, scale: [0.72, 1.08, 0.98, 1] }}
          transition={
            reduce
              ? { duration: 0 }
              : {
                  duration: 0.94,
                  ease: EASE,
                  opacity: { duration: 0.22, ease: EASE },
                  scale: { duration: 0.94, times: [0, 0.55, 0.8, 1], ease: EASE },
                }
          }
        >
          {children}
        </motion.div>
      </div>
    </div>
  );
}

/* The five-circle row that used to sit under the frame is gone.
   This section's own drawing ends at the frame's bottom border — the crop is 12px
   below it, so a row underneath would have been drawn and was not — and the same
   five marks are already the ring above. Saying them twice inside one screen is
   the row admitting it has no job. `PlatformTile` stays exported: §1 uses it. */

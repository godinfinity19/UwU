'use client';

import { motion, useAnimationFrame, useInView, useMotionValue } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { SLIDES, type Slide } from './content';
import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * The slider row.
 *
 * ── the four corrections ─────────────────────────────────────────────────────
 *  1. **All four abreast.** 198px each in an 830px row: 4 × 198 + 3 × 12 = 828, so
 *     the set fits the row exactly and the strip that keeps arriving is what spills
 *     past the edges. Previously they were 204 in a 702px track — three and a stub,
 *     which is why the fourth was always half a card.
 *  2. **The edges fade, they do not cut.** `.mask-fade-x` — a mask, not `overflow`.
 *     A hard edge through the middle of a word says "this card is broken"; the same
 *     pixels faded say "the strip continues", which is the truth. The mask runs to
 *     transparent over the outer 9% either side.
 *  3. **The arrows sit *on* the fade.** They are siblings of the masked track, not
 *     children of it — a control inside a mask fades out with everything else. That
 *     puts each one over the region that is already dissolving, which is the only
 *     place on the row where a 38px button is not covering something readable.
 *  4. **The card whose turn it is grows, and every card answers the cursor.** Scale
 *     and shadow, not height: a `transform` costs no layout, so nothing below the
 *     row moves when a card comes forward. Hover does the same thing plus a 1px
 *     lift, and hovering also holds the strip still — so pointing at a card is how
 *     you read it.
 *
 * ── the drift ────────────────────────────────────────────────────────────────
 * It never stops. The slides are laid out twice and the offset wraps on the length
 * of one copy, so at the wrap the second copy is standing exactly where the first
 * started and there is nothing to reset.
 *
 * One writer owns the offset — a `requestAnimationFrame` loop. The arrows do not
 * touch it; they add to a `pending` accumulator the same loop eases off at 12% a
 * frame. Two things animating one value is how a carousel ends up stuttering the
 * moment you press an arrow mid-drift. `delta` is clamped to 48ms, because a
 * backgrounded tab hands the first frame after it wakes a delta of several seconds
 * — unclamped, that is a jump of half the track.
 *
 * **Under `prefers-reduced-motion` the drift does not run at all** — that is the
 * correct behaviour and it is also worth knowing about, because with the OS
 * animation switch off this row is stationary by design and the arrows are the only
 * way through it. They still work.
 */

const CARD_W = 198; // ×4 + 3 gaps = 828 of the row's 830
const CARD_H = 78;
const GAP = 12; // = gap-3
const PORT_PAD = 12; // headroom above and below, so a scaled card is not clipped
const ARROW = 38;
const SPEED = 22; // px per second — a drift, not a conveyor belt
const ACTIVE = 1.07; // "يكبر شوية" — enough to be seen, not enough to shove
const STEP = CARD_W + GAP;

export function GlassSlider() {
  const { dir } = usePrefs();
  const reduce = useReduce();

  const shell = useRef<HTMLDivElement>(null);
  const port = useRef<HTMLDivElement>(null);
  const inView = useInView(shell, { amount: 0.25 });
  const [held, setHeld] = useState(false);

  const n = SLIDES.length;
  const loop = n * STEP;

  /* the track's visible width, measured rather than assumed: the row is
     `max-w-[830px] w-full`, so on any narrower screen the arithmetic below would be
     reading a number the layout is not using. */
  const [portW, setPortW] = useState(0);
  useEffect(() => {
    const el = port.current;
    if (!el) return;
    setPortW(el.clientWidth);
    const ro = new ResizeObserver(() => setPortW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const offset = useRef(0);
  const pending = useRef(0);
  const x = useMotionValue(0);
  const sign = dir === 'rtl' ? 1 : -1;

  /**
   * Which slot is at the row's centre — the one that comes forward.
   *
   * Indexed across **both** copies (0 … 2n-1) and compared exactly, never modulo:
   * on a modulo match a card and its echo would grow together, and near the wrap
   * both are on screen. The ref is what the frame loop compares against, so the
   * state setter fires once per card — about every nine seconds — rather than sixty
   * times a second.
   */
  const focusRef = useRef(1);
  const [focus, setFocus] = useState(1);

  useAnimationFrame((_, delta) => {
    if (reduce) return;

    const dt = Math.min(delta, 48) / 1000;
    if (!held && inView) offset.current += SPEED * dt;

    const take = pending.current * 0.12;
    offset.current += take;
    pending.current -= take;

    offset.current = ((offset.current % loop) + loop) % loop;
    x.set(sign * offset.current);

    if (portW > 0) {
      const raw = Math.round((offset.current + portW / 2 - CARD_W / 2) / STEP);
      const next = ((raw % (n * 2)) + n * 2) % (n * 2);
      if (next !== focusRef.current) {
        focusRef.current = next;
        setFocus(next);
      }
    }
  });

  /* Both arrows are physical positions, so which one means "forward" flips with the
     direction. In Arabic reading advances leftward, so the *leftmost* arrow is
     «التالي» and it drives `offset` the same way the drift does. In English the
     leftmost one is «السابق». */
  const back = dir === 'rtl' ? ('chevron-right' as const) : ('chevron-left' as const);
  const fwd = dir === 'rtl' ? ('chevron-left' as const) : ('chevron-right' as const);

  return (
    <div
      ref={shell}
      className="relative"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      <div
        ref={port}
        style={{ height: CARD_H + PORT_PAD * 2 }}
        className="mask-fade-x overflow-hidden"
      >
        <motion.div className="flex h-full w-max items-center gap-3" style={{ x }}>
          {/* copy 1 is the real one; copy 2 exists only to cover the wrap, so it is
              hidden from assistive tech — otherwise every card is read twice */}
          {[0, 1].map((copy) =>
            SLIDES.map((slide, i) => (
              <SlideCard
                key={`${copy}-${i}`}
                slide={slide}
                active={copy * n + i === focus}
                echo={copy === 1}
              />
            )),
          )}
        </motion.div>
      </div>

      {/* `inset-y-0 flex items-center` instead of `top-1/2 -translate-y-1/2`: the
          arrow is centred by layout, so it cannot fight the row's own transforms and
          there is no fractional-pixel blur on the glyph. */}
      <Arrow
        side="start"
        name={back}
        label="السابق"
        onClick={() => {
          pending.current -= STEP;
        }}
      />
      <Arrow
        side="end"
        name={fwd}
        label="التالي"
        onClick={() => {
          pending.current += STEP;
        }}
      />
    </div>
  );
}

/** the product's own icon control, made round, laid over the faded edge */
function Arrow({
  side,
  name,
  label,
  onClick,
}: {
  side: 'start' | 'end';
  name: 'chevron-left' | 'chevron-right';
  label: string;
  onClick: () => void;
}) {
  return (
    <span
      className={cn(
        'pointer-events-none absolute inset-y-0 z-10 flex items-center',
        side === 'start' ? 'start-0' : 'end-0',
      )}
    >
      <IconButton
        name={name}
        label={label}
        size={ARROW}
        onClick={onClick}
        /*
          `!rounded-full`, and the important modifier is load-bearing rather than
          defensive. `IconButton` sets `rounded-in`, and Tailwind emits a utility
          group **alphabetically**, not in theme order: `.rounded-full` lands before
          `.rounded-in`, same specificity, so the later one — `rounded-in` — wins.
          Written plainly this renders a rounded square, and typechecks, lints and
          builds while doing it.

          `pointer-events-auto` because the wrapper turns them off: the wrapper spans
          the row's full height and would otherwise swallow hover on the cards behind
          the 38px button.
        */
        className="pointer-events-auto !rounded-full shadow-hair backdrop-blur-[6px]"
      />
    </span>
  );
}

const shellClass =
  'group/slide relative flex shrink-0 flex-col overflow-hidden rounded-shell transition-[transform,box-shadow,border-color] duration-420 ease-brand hover:z-10 hover:-translate-y-px hover:scale-[1.07] hover:shadow-lift';

/** the active card's own state — the same treatment the cursor produces */
const activeClass = 'z-10 scale-[1.07] shadow-lift';

function SlideCard({ slide, active, echo = false }: { slide: Slide; active: boolean; echo?: boolean }) {
  const hide = echo ? { 'aria-hidden': true } : {};
  const box = { width: CARD_W, height: CARD_H };
  const shell = cn(shellClass, active && activeClass);

  if (slide.kind === 'image') {
    return (
      <article {...hide} style={box} className={cn(shell, 'on-ink justify-end border border-white/70 shadow-card')}>
        {/* `fill` + `object-cover`: the card decides the crop, the file does not. Any
            photograph dropped at this path lands correctly whatever its aspect ratio
            — which is the whole reason it is not a floating cut-out. The slow zoom on
            hover is on the image, not the card, so the frame stays put. */}
        <Image
          src={slide.src}
          alt=""
          fill
          sizes="198px"
          draggable={false}
          aria-hidden
          className="select-none object-cover transition-transform duration-620 ease-brand group-hover/slide:scale-[1.08]"
        />
        {/* not decoration: white text on an unknown photograph is unreadable without
            it, and the photograph is going to be replaced */}
        <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-3/4" />
        <p className="relative px-3 pb-2 text-xs font-semibold leading-snug text-white">{slide.title}</p>
      </article>
    );
  }

  if (slide.kind === 'review') {
    return (
      <article {...hide} style={box} className={cn(shell, 'glass-lite justify-center gap-1 px-3 py-2')}>
        {/* Stars and attribution share one row and the quote takes the two lines
            under it. At 78px there is no third row — and of the two things that
            could have gone, an unattributed testimonial is worth less than a
            truncated one. */}
        <p className="flex items-center gap-2">
          <span className="flex shrink-0 items-center gap-[2px]" aria-label={`${slide.stars} من ٥`}>
            {Array.from({ length: 5 }, (_, i) => (
              <Star key={i} filled={i < slide.stars} />
            ))}
          </span>
          <span className="truncate font-mono text-mono-lg text-ink-500">
            {slide.name} · {slide.role}
          </span>
        </p>
        <p className="line-clamp-2 text-xs leading-snug text-ink-700">{slide.quote}</p>
      </article>
    );
  }

  return (
    <article {...hide} style={box} className={cn(shell, 'glass-lite justify-center gap-[3px] px-3 py-2')}>
      <h3 className="truncate text-card font-semibold tracking-tight">{slide.title}</h3>
      <p className="truncate text-xs text-ink-600">{slide.body}</p>
      <Link
        href={slide.href}
        tabIndex={echo ? -1 : undefined}
        className="inline-flex w-fit items-center gap-1 text-xs font-medium text-brand-600 transition-colors duration-150 ease-brand hover:text-brand-700"
      >
        {slide.cta}
        {/* rotated, not swapped: a chevron is a physical glyph and this one has to
            keep pointing along the reading direction. It nudges forward on hover,
            which in Arabic is towards the *start* — hence the second rotation's
            partner, `-translate-x`, is also mirrored. */}
        <Icon
          name="chevron-left"
          size={11}
          className="transition-transform duration-240 ease-brand ltr:rotate-180 group-hover/slide:-translate-x-[2px] ltr:group-hover/slide:translate-x-[2px]"
        />
      </Link>
    </article>
  );
}

/**
 * The only filled glyph outside the icon grid — a star has to be solid to read.
 *
 * Both colours come through `currentColor` off a Tailwind class rather than as hex
 * literals in the JSX. They were `#E5A83B` and `#B8B6BE`, which are `warning.lift`
 * and `ink.300` written out by hand: a colour typed into a component is a colour no
 * token change can ever reach, and these two would have been the only ones on the
 * page that did not move with the palette.
 */
function Star({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={11}
      height={11}
      aria-hidden
      focusable="false"
      className={filled ? 'text-warning-lift' : 'text-ink-300'}
    >
      <path
        d="M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.08 6.05L12 17.1l-5.43 2.9 1.08-6.05L3.2 9.65l6.1-.85z"
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </svg>
  );
}

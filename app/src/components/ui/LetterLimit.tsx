'use client';

import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useReduce } from '@/components/motion/reduce';

import { lettersToThrow, meterState, type MeterState } from './letter-limit';

/*
 * DesignBookmark's Letter Limit (`motion-src/letter-limit/limit.js`), its springs as written there: the ring fills on
 * the settle spring (280 22), the count pops on the pop spring (520 16) as the text changes and higher when a letter
 * is refused, and a refusal shakes the meter's head on a stiff, loose spring (700 12) kicked by 34. The reference
 * draws that shake at half a unit, under a pixel at our meter's size; it is drawn at two here, so it is seen.
 */
const spring = (stiffness: number, damping: number) => ({ type: 'spring', stiffness, damping, mass: 1 }) as const;
const FILL = spring(280, 22);
const POP = spring(520, 16);
const SHAKE = spring(700, 12);
const SHAKE_KICK = 34;
const SHAKE_DRAW = 2;
/** how far the count grows as the text changes, and as a letter is refused */
const POP_TYPED = 1.12;
const POP_REFUSED = 1.25;

const RING: Record<MeterState, string> = { calm: 'stroke-ink-700', near: 'stroke-warning-lift', full: 'stroke-critical-lift' };
const COUNT: Record<MeterState, string> = { calm: 'text-ink-600', near: 'text-warning-ink', full: 'text-critical-ink' };

/**
 * The meter beside a field with a limit: a ring that fills as the text grows and the letters left, orange near the
 * limit and red at it; it pops as the text changes and shakes its head at every refusal (`refusals` counts them).
 * A picture: the field names its count in words for a screen reader.
 */
export function LetterMeter({ length, max, refusals }: { length: number; max: number; refusals: number }) {
  const reduce = useReduce();
  const fill = useMotionValue(Math.min(1, length / max));
  const pop = useMotionValue(1);
  const shake = useMotionValue(0);
  const offset = useTransform(fill, (value) => 1 - Math.min(1, Math.max(0, value)));
  const shift = useTransform(shake, (value) => value * SHAKE_DRAW);
  const state = meterState(length, max);
  const seenLength = useRef(length);
  const seenRefusals = useRef(refusals);

  useEffect(() => {
    const target = Math.min(1, length / max);
    if (reduce) fill.jump(target);
    else animate(fill, target, FILL);
    if (length !== seenLength.current && !reduce) {
      pop.jump(Math.max(pop.get(), POP_TYPED));
      animate(pop, 1, POP);
    }
    seenLength.current = length;
  }, [length, max, reduce, fill, pop]);

  useEffect(() => {
    if (refusals === seenRefusals.current) return;
    seenRefusals.current = refusals;
    if (reduce) return;
    pop.jump(POP_REFUSED);
    animate(pop, 1, POP);
    animate(shake, 0, { ...SHAKE, velocity: shake.getVelocity() + SHAKE_KICK });
  }, [refusals, reduce, pop, shake]);

  return (
    <span aria-hidden className="flex items-center gap-1.5">
      <motion.svg viewBox="0 0 24 24" className="size-5 -rotate-90" style={{ x: shift }}>
        <circle cx="12" cy="12" r="10" fill="none" strokeWidth="2.6" className="stroke-ink-150" />
        <motion.circle
          cx="12"
          cy="12"
          r="10"
          fill="none"
          strokeWidth="2.6"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray="1 1"
          style={{ strokeDashoffset: offset }}
          className={cn('transition-[stroke] duration-200', RING[state])}
        />
      </motion.svg>
      <motion.span style={{ x: shift, scale: pop }} className={cn('font-mono text-mono-sm tabular-nums transition-colors duration-200', COUNT[state])}>
        {max - length}
      </motion.span>
    </span>
  );
}

type Thrown = { readonly id: number; readonly letter: string; readonly x: number; readonly y: number; readonly drift: number; readonly hop: number; readonly spin: number };

/** The styles a mirror copies from a field so a text laid out in it lands where the field lays it. */
const MIRRORED = [
  'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
  'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'direction',
] as const;

/**
 * Where the next letter would go in `field` if it held `text`: the end of that text, in the field's own box (its
 * line's middle). The mention list hangs under the same point (`MentionMenu`).
 */
export function endOf(field: HTMLInputElement | HTMLTextAreaElement, text: string): { x: number; y: number } {
  const style = getComputedStyle(field);
  const mirror = document.createElement('div');
  for (const key of MIRRORED) mirror.style[key] = style[key];
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = field instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre';
  mirror.style.overflowWrap = 'break-word';
  mirror.textContent = text;
  const mark = document.createElement('span');
  mark.textContent = '​';
  mirror.appendChild(mark);
  document.body.appendChild(mirror);
  const box = mirror.getBoundingClientRect();
  const at = mark.getBoundingClientRect();
  mirror.remove();
  const width = field.clientWidth;
  return { x: Math.min(Math.max(at.left - box.left, 8), width - 8), y: at.top - box.top - field.scrollTop + at.height / 2 };
}

/**
 * The letters a field refuses, thrown out of the end of its text: each hops, falls with a spin and fades as it
 * leaves (the reference piles them under its card; under a field in a form there is no floor to pile on). Gives the
 * layer to draw over the field and the call that throws; under reduced motion nothing is thrown.
 */
export function useLetterThrow(field: { readonly current: HTMLInputElement | HTMLTextAreaElement | null }): { layer: ReactNode; throwOut: (cut: string, kept: string) => void } {
  const reduce = useReduce();
  const [thrown, setThrown] = useState<Thrown[]>([]);
  const next = useRef(0);

  const throwOut = useCallback(
    (cut: string, kept: string) => {
      const el = field.current;
      if (!el || reduce) return;
      const start = endOf(el, kept);
      const letters = lettersToThrow(cut, 12).map((letter, index) => ({
        id: (next.current += 1),
        letter,
        x: start.x + index * 9,
        y: start.y,
        drift: -40 + ((index * 53) % 150),
        hop: 22 + ((index * 37) % 18),
        spin: ((index % 2 === 0 ? 1 : -1) * (120 + ((index * 71) % 240))),
      }));
      setThrown((held) => [...held, ...letters].slice(-24));
    },
    [field, reduce],
  );

  const layer = (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-visible">
      {thrown.map((item) => (
        <motion.span
          key={item.id}
          className="absolute -ms-1.5 -mt-3 text-body font-medium text-critical-ink"
          style={{ left: item.x, top: item.y }}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{ x: item.drift * 0.6, y: [0, -item.hop, 64], rotate: item.spin, opacity: [1, 1, 0] }}
          transition={{ duration: 0.75, times: [0, 0.32, 1], ease: ['easeOut', 'easeIn'] }}
          onAnimationComplete={() => setThrown((held) => held.filter((other) => other.id !== item.id))}
        >
          {item.letter}
        </motion.span>
      ))}
    </span>
  );

  return { layer, throwOut };
}

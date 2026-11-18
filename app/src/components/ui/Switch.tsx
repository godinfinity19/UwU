'use client';

import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useEffect, useRef, type CSSProperties, type InputHTMLAttributes } from 'react';

import { cn } from '@/lib/cn';
import { useReduce } from '@/components/motion/reduce';

type SwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'checked' | 'onChange'> & {
  readonly checked: boolean;
  readonly onCheckedChange: (next: boolean) => void;
  /** the track's colour when on: a platform's own ink in the publish window (ADR-117); the product's rose otherwise */
  readonly onColor?: string;
};

/*
 * DesignBookmark's Toggle Switch (`motion-src/toggle-switch/switch.js`), its springs as written there: the knob has a
 * position spring and a stretch spring, and every flip kicks the stretch, so the knob grows long toward where it is
 * going, lands with a small bounce and rounds back up while the track fills with the "on" colour.
 */
const POSITION = { type: 'spring', stiffness: 320, damping: 18, mass: 1 } as const;
const STRETCH = { type: 'spring', stiffness: 300, damping: 20, mass: 1 } as const;
/** how fast the stretch leaves rest at a flip, in knob-lengths a second (the reference's `w.v = 60`) */
const KICK = 60;

/* its geometry at our size: 46 × 28, the reference's proportions (52 × 32, knob 26), 24 high or more (WCAG 2.5.8) */
const TRACK_W = 46;
const TRACK_H = 28;
const INSET = 3;
const KNOB = TRACK_H - INSET * 2;
const TRAVEL = TRACK_W - KNOB - INSET * 2;
/** the most the knob grows while it travels (the reference's 10 on a 26 knob) */
const GROW = 8;

const unit = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * An on/off control: a native checkbox with the switch role, so it keeps its keyboard (Space), its label and its form
 * value; the track and the knob drawn over it are a picture of its state. Name it with a `<label>`, never with
 * `aria-label` while its words are on screen (WCAG 2.5.3). Under reduced motion the knob jumps; in high contrast the
 * native checkbox comes back (`.switch-input` in `globals.css`). In Arabic the track is mirrored, so "on" sits at the
 * end of the reading line in both languages.
 */
export function Switch({ checked, onCheckedChange, onColor, className, style, disabled, ...rest }: SwitchProps) {
  const reduce = useReduce();
  const position = useMotionValue(checked ? 1 : 0);
  const stretch = useMotionValue(0);
  // where the knob is going: on its way on, the edge in front leads and the back catches up as it lands
  const heading = useMotionValue(checked ? 1 : 0);
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const to = checked ? 1 : 0;
    heading.set(to);
    if (reduce) {
      position.jump(to);
      stretch.jump(0);
      return;
    }
    animate(position, to, POSITION);
    animate(stretch, 0, { ...STRETCH, velocity: KICK });
  }, [checked, reduce, position, stretch, heading]);

  const grow = useTransform(stretch, (value) => unit(value) * GROW);
  const width = useTransform(grow, (value) => KNOB + value);
  const x = useTransform([position, grow, heading], ([at = 0, extra = 0, to = 0]: number[]) => {
    const travel = at * TRAVEL;
    return to ? travel - extra * unit(at) : travel;
  });
  const fill = useTransform(position, (at) => `color-mix(in srgb, var(--switch-on) ${(unit(at) * 100).toFixed(1)}%, var(--ink-400))`);
  const tint = { '--switch-on': onColor ?? 'var(--brand-600)' } as CSSProperties;

  return (
    <span className={cn('relative inline-flex shrink-0', className)} style={{ ...style, width: TRACK_W, height: TRACK_H }}>
      <input
        {...rest}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onCheckedChange(event.target.checked)}
        className="switch-input peer absolute inset-0 z-[1] m-0 cursor-pointer appearance-none rounded-full opacity-0 disabled:cursor-not-allowed"
      />
      <motion.span
        aria-hidden
        className="switch-track pointer-events-none absolute inset-0 rounded-full peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-[3px] peer-focus-visible:outline-brand-600 peer-disabled:!bg-ink-200 rtl:-scale-x-100"
        style={{ ...tint, backgroundColor: fill }}
      >
        <motion.span className="absolute rounded-full bg-white shadow-hair" style={{ top: INSET, left: INSET, height: KNOB, width, x }} />
      </motion.span>
    </span>
  );
}

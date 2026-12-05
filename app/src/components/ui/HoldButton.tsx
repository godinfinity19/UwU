'use client';

import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';

import { cn } from '@/lib/cn';
import { springOf } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

/*
 * DesignBookmark's Hold Button (`motion-src/hold-button/hold.js`), its timing as written there: holding fills the
 * capsule from its start at a steady pace for 1.2 s (a progress bar, not a spring), the words under the fill turn to
 * the fill's ink exactly where it has reached; let go early and the fill springs back past nothing (260 14) while the
 * capsule shakes "no" (700 9); pressed, it gives a little (520 20). Filled, it hands over: the publish window's own
 * morph turns the button into the sending's mark (`SPRING.morph`, the reference's 320 20).
 */
const HOLD_MS = 1200;
const RELEASE = springOf(260, 14);
const SQUASH = springOf(520, 20);
const SHAKE = springOf(700, 9);
const SHAKE_KICK = 260;
const PRESSED = 0.96;
/** a key let go this soon before a click is the same press, not a second one */
const SAME_PRESS_MS = 400;

/**
 * The one action that cannot be taken back, behind a hold: the person keeps it pressed until it fills. A pointer or
 * Space or Enter holds it; a screen reader's single activation (a click no key or pointer started) is taken as the
 * deliberate act it is and confirms at once, so the hold never shuts anyone out. `describedBy` names the words that
 * say it is held. Under reduced motion the fill still grows, since it is the measure of the hold, and nothing shakes.
 */
export function HoldButton({
  label,
  icon,
  disabled = false,
  describedBy,
  onConfirm,
}: {
  label: string;
  icon: IconName;
  /** not ready to be held: said, never hidden */
  disabled?: boolean;
  describedBy?: string;
  onConfirm: () => void;
}) {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const progress = useMotionValue(0);
  const scale = useMotionValue(1);
  const shake = useMotionValue(0);
  const holding = useRef(false);
  const done = useRef(false);
  const lastKeyUp = useRef(0);
  const frame = useRef(0);
  const rtl = locale === 'ar';

  // the ink words show only where the fill has reached, from the start of the reading line
  const clip = useTransform(progress, (value) => {
    const left = `${((1 - Math.min(1, Math.max(0, value))) * 100).toFixed(2)}%`;
    return rtl ? `inset(0 0 0 ${left})` : `inset(0 ${left} 0 0)`;
  });
  const fill = useTransform(progress, (value) => Math.min(1, Math.max(0, value)));

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const confirm = (): void => {
    if (done.current) return;
    done.current = true;
    holding.current = false;
    progress.jump(1);
    onConfirm();
  };

  const start = (): void => {
    if (disabled || holding.current || done.current) return;
    holding.current = true;
    if (!reduce) animate(scale, PRESSED, SQUASH);
    let last = performance.now();
    const tick = (now: number): void => {
      if (!holding.current) return;
      const next = Math.min(1, progress.get() + (now - last) / HOLD_MS);
      last = now;
      progress.jump(next);
      if (next >= 1) {
        animate(scale, 1, SQUASH);
        confirm();
        return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const stop = (): void => {
    if (!holding.current) return;
    holding.current = false;
    cancelAnimationFrame(frame.current);
    animate(scale, 1, SQUASH);
    if (progress.get() < 1) {
      if (reduce) {
        progress.jump(0);
        return;
      }
      const reached = progress.get();
      animate(progress, 0, RELEASE);
      animate(shake, 0, { ...SHAKE, velocity: shake.getVelocity() + SHAKE_KICK * Math.min(1, reached * 2 + 0.3) });
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      start();
    }
  };
  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === ' ' || event.key === 'Enter') {
      lastKeyUp.current = performance.now();
      stop();
    }
  };
  // a click no pointer and no held key made (detail 0) is a screen reader's activation: it confirms
  const onClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (disabled || event.detail !== 0 || performance.now() - lastKeyUp.current < SAME_PRESS_MS) return;
    confirm();
  };

  return (
    <motion.button
      type="button"
      // what it is to the UI gate, which holds it down instead of clicking it (`scripts/ui-check.mjs`)
      data-hold=""
      aria-disabled={disabled || undefined}
      aria-describedby={describedBy}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onClick={onClick}
      onContextMenu={(event) => event.preventDefault()}
      style={{ scale, x: shake }}
      className={cn(
        // the brand's soft capsule (`Button` `tonal`, since no control is black, 2026-12-05); the fill is the one
        // accent, with ink words, so the words turn over exactly where it has reached, as the reference's do. Its
        // words keep one line: a row too narrow for them takes the room from the words beside it, never from its own
        'relative inline-flex h-[38px] shrink-0 touch-none select-none items-center overflow-hidden whitespace-nowrap rounded-full border border-brand-200 bg-brand-50 px-5 text-body font-semibold text-brand-700 shadow-card',
        disabled && 'cursor-not-allowed opacity-45',
      )}
    >
      <motion.span aria-hidden className="brand-fill absolute inset-0 origin-left rtl:origin-right" style={{ scaleX: fill }} />
      <span className="relative inline-flex items-center gap-2">
        <Icon name={icon} size={15} />
        {label}
      </span>
      {/* the same words in the fill's ink, shown only under the fill */}
      <motion.span aria-hidden className="absolute inset-0 inline-flex items-center justify-center gap-2 px-5 text-ink-900" style={{ clipPath: clip }}>
        <Icon name={icon} size={15} />
        {label}
      </motion.span>
    </motion.button>
  );
}

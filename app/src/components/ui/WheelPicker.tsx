'use client';

/**
 * ── A drum of values, like the time wheels on a phone (ADR-124) ──────────────
 *
 * Kokonut UI's Wheel Picker (`kokonutui.com/docs/inputs/wheel-picker`, MIT, by @dorianbaffier), rebuilt with what the
 * product already uses (framer-motion 11, our tokens, our reduced-motion reader) and its timing kept: a step lands on
 * a spring of 0.4 s with a 0.15 bounce, a flick coasts for 0.32 s of its speed and lands on a stiffness-140, damping-24
 * spring carrying that speed, a non-looping wheel can be pulled 1.2 rows past an end and springs back.
 *
 * Each column is a real 3D cylinder: rows sit round it with `rotateX() translateZ()` and the drum turns with one
 * transform. It is drawn twice, the bottom copy quiet and the top one in full ink, clipped to the selection band, so a
 * value darkens exactly as it crosses the band's edge. A column is a `spinbutton`: the arrows step it, Page Up and
 * Page Down step five, Home and End go to the ends.
 */

import { animate, motion, useMotionValue, useMotionValueEvent, useTransform, type AnimationPlaybackControls, type MotionValue } from 'framer-motion';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { cn } from '@/lib/cn';
import { useReduce } from '@/components/motion/reduce';

export type WheelOption = { readonly value: string; readonly label: string };

export type WheelColumn = {
  readonly id: string;
  /** the column's name for a screen reader: "Hour" */
  readonly label: string;
  readonly options: readonly WheelOption[];
  /** turns round from the last value to the first */
  readonly loop?: boolean;
  /** the column's width, as a class */
  readonly className?: string;
};

const ITEM_HEIGHT = 36;
/** each row sits this many degrees further round the drum */
const ITEM_ANGLE = 20;
/** the drum's radius that makes neighbouring rows touch exactly; rounded, so server and browser draw the same */
const RADIUS = Math.round((ITEM_HEIGHT / 2 / Math.tan((ITEM_ANGLE / 2) * (Math.PI / 180))) * 100) / 100;
/** rows past ±90° face away: a few either side of that are drawn, no more */
const WINDOW = Math.ceil(90 / ITEM_ANGLE);
const VIEW_HEIGHT = Math.round(RADIUS * 2) + ITEM_HEIGHT / 2;
const MAX_OVERSCROLL = 1.2;
const VELOCITY_WINDOW_MS = 80;
const TAP_SLOP = 4;
/** seconds of travel a flick is worth: release speed × COAST = rows coasted */
const COAST = 0.32;
const STEP_SPRING = { type: 'spring', duration: 0.4, bounce: 0.15, restDelta: 0.001 } as const;
const FLICK_SPRING = { type: 'spring', stiffness: 140, damping: 24, restDelta: 0.005 } as const;

const mod = (n: number, m: number): number => ((n % m) + m) % m;
const damp = (distance: number, max: number): number => max * (1 - Math.exp(-distance / max));

export function WheelPicker({
  columns,
  value,
  onValueChange,
  labelledBy,
  describedBy,
  className,
}: {
  readonly columns: readonly WheelColumn[];
  /** the selection, keyed by column id */
  readonly value: Readonly<Record<string, string>>;
  /** called once a wheel comes to rest on a new value */
  readonly onValueChange: (next: Record<string, string>) => void;
  /** the id of the words that name the whole picker */
  readonly labelledBy: string;
  /** the ids of the words that say more about it (its status, its hint) */
  readonly describedBy?: string;
  readonly className?: string;
}) {
  // a column settles from a callback made when its spin started; merge into the latest selection, not that render's
  const latest = useRef(value);
  latest.current = value;
  const select = (columnId: string, optionValue: string): void => {
    if (latest.current[columnId] === optionValue) return;
    const next = { ...latest.current, [columnId]: optionValue };
    latest.current = next;
    onValueChange(next);
  };

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      dir="ltr"
      className={cn('relative flex select-none justify-center rounded-in border border-ink-150 bg-white px-3', className)}
    >
      {/* the selection band, shared by every column, with a hairline tick at each end like a ruler's pointer */}
      <div aria-hidden className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 rounded-md bg-ink-100" style={{ height: ITEM_HEIGHT }} />
      <span aria-hidden className="pointer-events-none absolute start-0.5 top-1/2 h-px w-1 -translate-y-1/2 bg-ink-300" />
      <span aria-hidden className="pointer-events-none absolute end-0.5 top-1/2 h-px w-1 -translate-y-1/2 bg-ink-300" />
      {columns.map((column) => (
        <WheelColumnView key={column.id} column={column} selected={value[column.id]} onSelect={(optionValue) => select(column.id, optionValue)} />
      ))}
    </div>
  );
}

function WheelColumnView({ column, selected, onSelect }: { column: WheelColumn; selected: string | undefined; onSelect: (value: string) => void }) {
  const { options, loop = false } = column;
  const count = options.length;
  const selectedIndex = Math.max(
    options.findIndex((option) => option.value === selected),
    0,
  );
  const reduce = useReduce();

  // where the drum is, in rows: a looping wheel uses an unbounded index so it can spin forever
  const position = useMotionValue(selectedIndex);
  const [center, setCenter] = useState(selectedIndex);
  const animation = useRef<AnimationPlaybackControls | null>(null);
  const drag = useRef<{ id: number; startY: number; startPosition: number; moved: boolean; samples: { t: number; v: number }[] } | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);

  const drum = useTransform(position, (p) => `translateZ(${-RADIUS}px) rotateX(${p * ITEM_ANGLE}deg)`);
  const optionAt = (index: number): WheelOption => options[mod(index, count)] ?? { value: '', label: '' };

  useMotionValueEvent(position, 'change', (p) => {
    const rounded = Math.round(p);
    if (rounded !== center) setCenter(rounded);
  });

  // follow a selection that changes from outside, the short way round on a looping wheel
  useEffect(() => {
    if (drag.current || animation.current) return;
    const current = mod(Math.round(position.get()), count);
    if (current === selectedIndex) return;
    let delta = selectedIndex - current;
    if (loop && Math.abs(delta) > count / 2) delta -= Math.sign(delta) * count;
    position.jump(Math.round(position.get()) + delta);
  }, [selectedIndex, count, loop, position]);

  useEffect(() => () => animation.current?.stop(), []);

  const settle = (): void => {
    animation.current = null;
    onSelect(optionAt(Math.round(position.get())).value);
  };
  const clampIndex = (index: number): number => (loop ? index : Math.min(Math.max(index, 0), count - 1));

  const goTo = (target: number): void => {
    animation.current?.stop();
    animation.current = null;
    if (reduce) {
      position.jump(target);
      settle();
      return;
    }
    animation.current = animate(position, target, { ...STEP_SPRING, onComplete: settle });
  };

  // past the ends of a non-looping wheel the drum keeps following the finger, less and less
  const withOverscroll = (raw: number): number => {
    if (loop) return raw;
    if (raw < 0) return -damp(-raw, MAX_OVERSCROLL);
    if (raw > count - 1) return count - 1 + damp(raw - (count - 1), MAX_OVERSCROLL);
    return raw;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
    animation.current?.stop();
    animation.current = null;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, startY: event.clientY, startPosition: position.get(), moved: false, samples: [{ t: event.timeStamp, v: position.get() }] };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.abs(dy) < TAP_SLOP) return;
    current.moved = true;
    const raw = current.startPosition - dy / ITEM_HEIGHT;
    position.set(withOverscroll(raw));
    current.samples.push({ t: event.timeStamp, v: raw });
    while (current.samples.length > 2 && event.timeStamp - (current.samples[0]?.t ?? 0) > VELOCITY_WINDOW_MS) current.samples.shift();
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    if (!current.moved && event.type !== 'pointerup') {
      goTo(clampIndex(Math.round(position.get())));
      return;
    }
    if (!current.moved) {
      // a tap turns to the row under the finger; asin undoes the drum's foreshortening near the edges
      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = Math.max(-1, Math.min(1, (event.clientY - (rect.top + rect.height / 2)) / RADIUS));
      goTo(clampIndex(Math.round(position.get()) + Math.round((Math.asin(ratio) * 180) / Math.PI / ITEM_ANGLE)));
      return;
    }
    const first = current.samples[0];
    const last = current.samples.at(-1) ?? first;
    const elapsed = first && last ? (last.t - first.t) / 1000 : 0;
    // holding still before letting go is a placement, not a flick
    const paused = last ? event.timeStamp - last.t > VELOCITY_WINDOW_MS : true;
    const velocity = first && last && elapsed > 0 && !paused ? (last.v - first.v) / elapsed : 0;
    const p = position.get();
    if (reduce || (!loop && (p < 0 || p > count - 1)) || Math.abs(velocity) < 2) {
      goTo(clampIndex(Math.round(p)));
      return;
    }
    // a flick spins, slows and lands exactly on a row; past a non-looping end it overshoots a little and settles back
    animation.current?.stop();
    animation.current = animate(position, clampIndex(Math.round(p + velocity * COAST)), { ...FLICK_SPRING, velocity, onComplete: settle });
  };

  // keyboard steps are instant: they repeat quickly, and a spin per press would always be a step behind
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = Math.round(position.get());
    const moves: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 };
    let target: number;
    if (event.key === 'Home') target = index - mod(index, count);
    else if (event.key === 'End') target = index - mod(index, count) + count - 1;
    else if (event.key in moves) target = clampIndex(index + (moves[event.key] ?? 0));
    else return;
    event.preventDefault();
    animation.current?.stop();
    position.jump(target);
    settle();
  };

  // a mouse wheel or a trackpad turns the drum, which settles on the nearest row once the scrolling stops
  const wheel = useRef({ loop, count, goTo, clampIndex });
  wheel.current = { loop, count, goTo, clampIndex };
  useEffect(() => {
    const node = columnRef.current;
    if (!node) return;
    let timer: number | undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const held = wheel.current;
      animation.current?.stop();
      animation.current = null;
      const raw = position.get() + (event.deltaY / ITEM_HEIGHT) * 0.4;
      position.set(held.loop ? raw : Math.min(Math.max(raw, -0.4), held.count - 1 + 0.4));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => wheel.current.goTo(wheel.current.clampIndex(Math.round(position.get()))), 120);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', onWheel);
      window.clearTimeout(timer);
    };
  }, [position]);

  const rows: number[] = [];
  for (let i = center - WINDOW; i <= center + WINDOW; i += 1) if (loop || (i >= 0 && i < count)) rows.push(i);

  return (
    <div
      ref={columnRef}
      role="spinbutton"
      tabIndex={0}
      aria-label={column.label}
      aria-valuemin={0}
      aria-valuemax={count - 1}
      aria-valuenow={selectedIndex}
      aria-valuetext={options[selectedIndex]?.label}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
      className={cn(
        'relative cursor-grab touch-none rounded-md outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40',
        column.className ?? 'w-16',
      )}
      style={{ height: VIEW_HEIGHT }}
    >
      {/* the fade is on an inner layer so the focus ring stays crisp */}
      <div className="absolute inset-0" style={{ maskImage: 'linear-gradient(to bottom, transparent, #000 34%, #000 66%, transparent)' }}>
        <Drum drum={drum} optionAt={optionAt} rows={rows} rowClassName="text-ink-400" />
        <Drum drum={drum} optionAt={optionAt} rows={rows} rowClassName="font-medium text-ink-900" clip />
      </div>
    </div>
  );
}

function Drum({ drum, rows, optionAt, rowClassName, clip = false }: { drum: MotionValue<string>; rows: number[]; optionAt: (index: number) => WheelOption; rowClassName: string; clip?: boolean }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0"
      style={{ perspective: 1000, clipPath: clip ? `inset(calc(50% - ${ITEM_HEIGHT / 2}px) 0 calc(50% - ${ITEM_HEIGHT / 2}px) 0)` : undefined }}
    >
      <motion.div className="absolute inset-x-0 top-1/2" style={{ transform: drum, transformStyle: 'preserve-3d' }}>
        {rows.map((index) => (
          <div
            key={index}
            className={cn('absolute inset-x-0 flex items-center justify-center whitespace-nowrap text-sub tabular-nums [backface-visibility:hidden]', rowClassName)}
            style={{ top: -ITEM_HEIGHT / 2, height: ITEM_HEIGHT, transform: `rotateX(${-index * ITEM_ANGLE}deg) translateZ(${RADIUS}px)` }}
          >
            {optionAt(index).label}
          </div>
        ))}
      </motion.div>
    </div>
  );
}

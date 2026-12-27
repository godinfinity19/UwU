'use client';

import { animate, motion, useMotionValue, useTransform, type MotionValue } from 'framer-motion';
import { useEffect, useRef, type KeyboardEvent } from 'react';

import { cn } from '@/lib/cn';
import { springOf } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import { PHONE_WORDS, Rolling, Said, WayIcon, WAY_WORDS } from './source-field-faces';
import type { WayChooser } from './use-way-chooser';

/**
 * ── The field's chooser: its icon at the start, and the list that hangs from it ───
 *
 * A select-only combobox (the APG's): the button keeps the focus, the arrows move the list's highlight, Enter or Space
 * takes the way. A screen reader hears the chosen way only, never the faces that pass (`use-way-chooser.ts`).
 */

const DROP = springOf(300, 23);
const ROW_IN = springOf(300, 24);
const LEAD = springOf(620, 36);
const TRAIL = springOf(200, 20);
const TICK = springOf(260, 26);
const TURN = springOf(300, 18);
const ROW = 58;
const PAD = 6;

type Listed = { readonly chooser: WayChooser; readonly listId: string; readonly onPick: (way: DoorId) => void };

const optionId = (listId: string, index: number): string => `${listId}-option-${index}`;

export function WayButton({ chooser, listId, onPick }: Listed) {
  const t = useT();
  const reduce = useReduce();
  const { open, active, ways, shown, resting } = chooser;
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const way = ways[active];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (open) chooser.moveTo(active + (event.key === 'ArrowDown' ? 1 : -1));
      else chooser.show();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) chooser.show();
      else if (way) onPick(way);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      chooser.close();
    } else if (event.key === 'Tab') chooser.close();
  };
  return (
    <button
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={listId}
      aria-activedescendant={open ? optionId(listId, active) : undefined}
      aria-label={t('lts.field.choose')}
      onClick={() => (open ? chooser.close() : chooser.show())}
      onKeyDown={onKeyDown}
      className="group grid h-full w-16 shrink-0 place-items-center rounded-s-in outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
    >
      {/* the combobox's value: the chosen way only, never the faces that pass */}
      <span className="sr-only">
        <Said wide={t(WAY_WORDS[resting].name)} phone={resting === 'upload' ? t(PHONE_WORDS.name) : null} />
      </span>
      <span aria-hidden className="flex flex-col items-center gap-0.5 pt-1 transition-transform duration-150 ease-brand group-active:scale-[0.95]">
        <span className="grid h-6 w-10 place-items-center overflow-hidden">
          <Rolling id={shown} className="grid place-items-center">
            <WayIcon id={shown} />
          </Rolling>
        </span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={reduce ? { duration: 0 } : TURN} className="grid text-ink-500 group-hover:text-ink-800">
          <Icon name="chevron-down" size={11} strokeWidth={2.2} />
        </motion.span>
      </span>
    </button>
  );
}

export function WayList({ chooser, listId, onPick }: Listed) {
  const t = useT();
  const reduce = useReduce();
  const { open, active, ways } = chooser;
  const list = useRef<HTMLDivElement>(null);
  const { top, height } = useHighlight(active, open);

  // near the window's end the page follows, so the last way is never out of sight
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => list.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }), 120);
    return () => window.clearTimeout(timer);
  }, [open, reduce]);

  return (
    <motion.div
      initial={false}
      animate={{ height: open ? ways.length * ROW + PAD * 2 + 10 : 0, opacity: open ? 1 : 0 }}
      transition={reduce ? { duration: 0 } : { height: DROP, opacity: springOf(400, 34) }}
      onAnimationComplete={() => {
        if (!open) chooser.onClosed();
      }}
      className={cn('absolute inset-x-0 top-full z-30 overflow-hidden [@container(min-width:520px)]:max-w-md', !open && 'pointer-events-none')}
      aria-hidden={!open || undefined}
    >
      <div ref={list} className="relative mb-0.5 mt-2 rounded-in border border-ink-150 bg-white shadow-card" style={{ padding: PAD }}>
        <motion.div aria-hidden className="pointer-events-none absolute inset-x-1.5 rounded-md bg-ink-100" style={{ top, height }} />
        <ul id={listId} role="listbox" aria-label={t('lts.field.choose')} className="relative">
          {ways.map((id, index) => (
            <WayOption
              key={id}
              id={id}
              elementId={optionId(listId, index)}
              open={open}
              delay={0.05 + index * 0.045}
              chosen={chooser.choice === id}
              onPoint={() => index !== active && chooser.moveTo(index)}
              onPick={() => onPick(id)}
            />
          ))}
        </ul>
      </div>
    </motion.div>
  );
}

/** The highlight's two edges, the leading one faster, as SpringSelect moves them; it opens already in its place. */
function useHighlight(active: number, open: boolean): { top: MotionValue<number>; height: MotionValue<number> } {
  const reduce = useReduce();
  const top = useMotionValue(PAD);
  const bottom = useMotionValue(PAD + ROW);
  const was = useRef({ active, open });
  useEffect(() => {
    const from = was.current;
    was.current = { active, open };
    const next = PAD + active * ROW;
    if (reduce || !from.open) {
      top.jump(next);
      bottom.jump(next + ROW);
    } else if (from.active !== active) {
      const down = active > from.active;
      animate(top, next, down ? TRAIL : LEAD);
      animate(bottom, next + ROW, down ? LEAD : TRAIL);
    }
  }, [active, open, reduce, top, bottom]);
  return { top, height: useTransform([top, bottom], ([a = 0, b = 0]: number[]) => Math.max(ROW - 18, b - a)) };
}

function WayOption({
  id,
  elementId,
  open,
  delay,
  chosen,
  onPoint,
  onPick,
}: {
  id: DoorId;
  elementId: string;
  open: boolean;
  delay: number;
  chosen: boolean;
  onPoint: () => void;
  onPick: () => void;
}) {
  const t = useT();
  const reduce = useReduce();
  return (
    <motion.li
      id={elementId}
      data-way={id}
      role="option"
      aria-selected={chosen}
      initial={false}
      animate={open ? { opacity: 1, y: 0 } : { opacity: 0, y: -14 }}
      transition={reduce ? { duration: 0 } : { ...ROW_IN, delay: open ? delay : 0 }}
      onPointerDown={(event) => event.preventDefault()}
      onPointerMove={onPoint}
      onClick={onPick}
      className="relative flex cursor-pointer items-center gap-3 rounded-md px-3"
      style={{ height: ROW }}
    >
      <span className="grid w-9 shrink-0 place-items-center">
        <WayIcon id={id} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold text-ink-900">
          <Said wide={t(WAY_WORDS[id].name)} phone={id === 'upload' ? t(PHONE_WORDS.name) : null} />
        </span>
        <span className="line-clamp-2 text-xs leading-tight text-ink-600 [@container(min-width:520px)]:line-clamp-1">
          <Said wide={t(WAY_WORDS[id].body)} phone={id === 'upload' ? t(PHONE_WORDS.body) : null} />
        </span>
      </span>
      <DoorSoonBadge id={id} />
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className={cn('size-4 shrink-0 text-brand-600', !chosen && 'hidden [@container(min-width:520px)]:invisible [@container(min-width:520px)]:block')}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <motion.path d="M5 12.5 10 17 19 7.5" initial={false} animate={{ pathLength: chosen ? 1 : 0 }} transition={reduce ? { duration: 0 } : TICK} />
      </svg>
    </motion.li>
  );
}

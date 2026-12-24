'use client';

import { motion } from 'framer-motion';
import { useEffect, useRef } from 'react';

import { cn } from '@/lib/cn';
import { SPRING } from '@/lib/motion';
import { useSteadyId } from '@/lib/steady-id';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * ── One choice among a few, as cards (ADR-122) ───────────────────────────────
 *
 * Where a choice changes what the window does next (how a cover is chosen, when a clip goes out), each way is a card
 * with its icon, its name and one line saying what it does, so nothing has to be tried to be understood. Native
 * radios under the cards: the arrow keys, the focus and the group's name come from the platform. The chosen card is
 * ringed in ink and its icon becomes a check that arrives as it is chosen. Each card is a block of the window
 * (`.sheet-tile`), so its edge and corner are the stamp's.
 */

export type Choice<V extends string> = { readonly value: V; readonly icon: IconName; readonly title: string; readonly hint?: string };

export function ChoiceCards<V extends string>({
  legend,
  options,
  value,
  onChange,
  small = false,
}: {
  legend: string;
  options: readonly Choice<V>[];
  value: V;
  onChange: (next: V) => void;
  /** a choice inside another block: tighter, and its lines left out */
  small?: boolean;
}) {
  const name = useSteadyId();
  const reduce = useReduce();
  // nothing arrives as the cards first show: only a choice made afterwards does
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
  }, []);
  return (
    <fieldset className="min-w-0">
      <legend className="eyebrow mb-2">{legend}</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2">
        {options.map((option) => {
          const on = value === option.value;
          return (
            <label
              key={option.value}
              className={cn(
                'sheet-tile relative flex cursor-pointer items-start gap-2.5 transition-[box-shadow,background-color] duration-150 ease-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40',
                small ? 'p-2.5' : 'p-3',
                on ? 'shadow-[0_0_0_2px_var(--ink-900)]' : 'hover:bg-ink-50',
              )}
            >
              <input type="radio" name={name} value={option.value} checked={on} onChange={() => onChange(option.value)} className="sr-only" />
              <motion.span
                // the mark arrives again as the card is chosen or left
                key={on ? 'on' : 'off'}
                aria-hidden
                initial={reduce || !shown.current ? false : { scale: 0.7 }}
                animate={{ scale: 1 }}
                transition={SPRING.pop}
                className={cn('grid size-8 shrink-0 place-items-center rounded-md', on ? 'bg-brand-600 text-white' : 'bg-ink-50 text-ink-700')}
              >
                <Icon name={on ? 'check' : option.icon} size={15} strokeWidth={on ? 2.5 : 1.5} />
              </motion.span>
              <span className="min-w-0 self-center">
                <span className="block text-sm font-semibold text-ink-900">{option.title}</span>
                {option.hint && !small ? <span className="mt-0.5 block text-xs leading-snug text-ink-600">{option.hint}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

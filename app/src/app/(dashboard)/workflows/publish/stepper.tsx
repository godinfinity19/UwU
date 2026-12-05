'use client';

import { motion } from 'framer-motion';

import { cn } from '@/lib/cn';
import { SPRING } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { Drawn } from '@/components/motion/Drawn';
import { useReduce } from '@/components/motion/reduce';

/**
 * ── The publish window's steps, as YouTube's upload window has them (the owner's order of 2026-11-17) ──
 *
 * Details, then the cover, then when and what goes where. Each step is a button: any step can be opened at any time,
 * nothing is locked behind another. The row stays under the window's title while its body scrolls (`Modal`'s bar).
 * A step arrived at stands forward as it becomes the open one, a finished one has its check drawn in front of the
 * person, and the line to the next one fills as the window moves on (ADR-122).
 */

export const STEPS = ['details', 'cover', 'publish'] as const;
export type StepId = (typeof STEPS)[number];

/** A story's window has no cover step: a story takes no cover on either platform (StoryX). */
export const STORY_STEPS = ['details', 'publish'] as const satisfies readonly StepId[];

export function Stepper({
  current,
  done,
  onGo,
  steps = STEPS,
}: {
  current: StepId;
  done: ReadonlySet<StepId>;
  onGo: (step: StepId) => void;
  /** the window's own steps, in order; a clip's three unless told */
  steps?: readonly StepId[];
}) {
  const t = useT();
  const reduce = useReduce();
  const at = steps.indexOf(current);
  return (
    <nav aria-label={t('pub.steps')}>
      <ol className="flex items-center gap-2">
        {steps.map((id, index) => {
          const state = id === current ? 'current' : done.has(id) ? 'done' : 'ahead';
          return (
            <li key={id} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
              <button
                type="button"
                onClick={() => onGo(id)}
                aria-current={state === 'current' ? 'step' : undefined}
                className="group flex min-w-0 items-center gap-2 rounded-full py-1 pe-3 ps-1 transition-colors duration-150 ease-brand hover:bg-white"
              >
                <motion.span
                  // a step that changes how it stands arrives again: the open one forward, a finished one with its check
                  key={state}
                  aria-hidden
                  initial={reduce || state === 'ahead' ? false : { scale: 0.7 }}
                  animate={{ scale: 1 }}
                  transition={SPRING.pop}
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums',
                    state === 'ahead' ? 'bg-white text-ink-600 ring-1 ring-inset ring-ink-200' : 'bg-brand-600 text-white',
                  )}
                >
                  {state === 'done' ? <Drawn mark="check" size={13} strokeWidth={3} /> : index + 1}
                </motion.span>
                {/* on a phone only the open step is named; the others keep their number, and their name for readers */}
                <span className={cn('truncate text-sm', state === 'current' ? 'font-semibold text-ink-900' : 'sr-only font-medium text-ink-600 sm:not-sr-only')}>
                  {t(`pub.step.${id}`)}
                </span>
              </button>
              {index < steps.length - 1 ? (
                <span aria-hidden className="relative h-0.5 min-w-3 flex-1 overflow-hidden rounded-full bg-ink-150">
                  <motion.span
                    initial={false}
                    animate={{ scaleX: index < at ? 1 : 0 }}
                    transition={SPRING.settle}
                    className="absolute inset-0 origin-left rounded-full bg-brand-500 rtl:origin-right"
                  />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

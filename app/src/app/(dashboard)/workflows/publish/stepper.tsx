'use client';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';

/**
 * ── The publish window's steps, as YouTube's upload window has them (the owner's order of 2026-11-17) ──
 *
 * Details, then the cover, then when and what goes where. Each step is a button: any step can be opened at any time,
 * nothing is locked behind another. A finished step wears a check, and the line to the next one fills as the window
 * moves on.
 */

export const STEPS = ['details', 'cover', 'publish'] as const;
export type StepId = (typeof STEPS)[number];

export function Stepper({ current, done, onGo }: { current: StepId; done: ReadonlySet<StepId>; onGo: (step: StepId) => void }) {
  const t = useT();
  const at = STEPS.indexOf(current);
  return (
    <nav aria-label={t('pub.steps')}>
      <ol className="flex items-center gap-2">
        {STEPS.map((id, index) => {
          const state = id === current ? 'current' : done.has(id) ? 'done' : 'ahead';
          return (
            <li key={id} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
              <button
                type="button"
                onClick={() => onGo(id)}
                aria-current={state === 'current' ? 'step' : undefined}
                className="group flex min-w-0 items-center gap-2 rounded-full py-1 pe-2.5 ps-1 transition-colors duration-150 ease-brand hover:bg-white/70"
              >
                <span
                  aria-hidden
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums transition-[background-color,color,box-shadow] duration-300 ease-brand',
                    state === 'current' && 'bg-ink-900 text-white',
                    state === 'done' && 'bg-ink-900/10 text-ink-900',
                    state === 'ahead' && 'bg-white text-ink-600 ring-1 ring-ink-200',
                  )}
                >
                  {state === 'done' ? <Icon name="check" size={13} strokeWidth={2.5} /> : index + 1}
                </span>
                {/* on a phone only the open step is named; the others keep their number, and their name for readers */}
                <span
                  className={cn(
                    'truncate text-sm',
                    state === 'current' ? 'font-semibold text-ink-900' : 'sr-only font-medium text-ink-600 sm:not-sr-only',
                  )}
                >
                  {t(`pub.step.${id}`)}
                </span>
              </button>
              {index < STEPS.length - 1 ? (
                <span aria-hidden className="relative h-0.5 min-w-3 flex-1 overflow-hidden rounded-full bg-ink-150">
                  <span
                    className="absolute inset-0 origin-left rounded-full bg-ink-900 transition-transform duration-500 ease-brand rtl:origin-right"
                    style={{ transform: `scaleX(${index < at ? 1 : 0})` }}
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

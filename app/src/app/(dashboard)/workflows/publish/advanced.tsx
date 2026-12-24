'use client';

import { useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';

/**
 * ── The professional options, folded away (the owner's order of 2026-11-17) ──
 *
 * Closed, one line says what is inside; open, the options unfold with the row's height (a grid row from 0fr to 1fr,
 * the browser's own transition, no measuring). Folded options cannot be reached by Tab or a screen reader (`inert`),
 * so a folded window is as short to walk as it looks.
 */
export function Advanced({ hint, children }: { hint: string; children: ReactNode }) {
  const t = useT();
  const id = useSteadyId();
  const [open, setOpen] = useState(false);
  return (
    <div className="sheet-tile">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((now) => !now)}
        className="group flex w-full items-center gap-3 rounded-in px-3.5 py-3 text-start transition-colors duration-150 ease-brand hover:bg-ink-50"
      >
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-50 text-ink-700 ring-1 ring-ink-150">
          <Icon name="sliders" size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-ink-900">{t('pub.window.advanced')}</span>
          <span className="block truncate text-xs text-ink-600">{hint}</span>
        </span>
        <Icon name="chevron-down" size={16} className={cn('shrink-0 text-ink-600 transition-transform duration-300 ease-brand', open && 'rotate-180')} />
      </button>
      <div id={id} className="collapse-rows" data-open={open}>
        <div className="min-h-0 overflow-hidden" inert={!open}>
          <div className="flex flex-col gap-5 border-t border-ink-150 px-3.5 pb-5 pt-4">{children}</div>
        </div>
      </div>
    </div>
  );
}

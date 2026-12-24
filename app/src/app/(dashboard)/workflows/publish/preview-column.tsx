'use client';

import { useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';

/**
 * The publish windows' preview pane (ADR-122, laid out as a composer by ADR-149): handed to `Modal` as its `aside`, it
 * stands at the window's end beside every step on a wide window, the post as it will show; on a phone it folds away
 * under its own name above the step.
 */
export function PreviewColumn({ children }: { children: ReactNode }) {
  const t = useT();
  const id = useSteadyId();
  const [open, setOpen] = useState(false);
  return (
    <div className="md:sticky md:top-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((shown) => !shown)}
        className="sheet-tile flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm font-semibold text-ink-900 md:hidden"
      >
        <Icon name="eye" size={14} className="shrink-0" />
        <span className="min-w-0 flex-1">{t('pub.preview.title')}</span>
        <Icon name="chevron-down" size={15} className={cn('shrink-0 text-ink-600 transition-transform duration-300 ease-brand', open && 'rotate-180')} />
      </button>
      <div id={id} className="collapse-rows md:!grid-rows-[1fr]" data-open={open}>
        {/* shown on a wide window whatever the fold says, so only a phone's fold may hide it from the keyboard */}
        <div className={cn('min-h-0 overflow-hidden', !open && 'max-md:invisible')}>
          <p className="mb-3 hidden items-center gap-1.5 text-xs font-semibold text-ink-700 md:flex">
            <Icon name="eye" size={13} className="shrink-0 text-ink-500" />
            {t('pub.preview.title')}
          </p>
          <div className="mx-auto w-40 pt-3 md:w-full md:max-w-[14rem] md:pt-0">{children}</div>
        </div>
      </div>
    </div>
  );
}

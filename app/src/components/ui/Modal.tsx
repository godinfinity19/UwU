'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useId, useRef, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { useDialog } from '@/lib/useDialog';
import { useReduce } from '@/components/motion/reduce';
import { IconButton } from '@/components/ui/Button';
import { Portal } from '@/components/ui/Portal';

/**
 * One dialog implementation. Handles the four things every hand-rolled modal
 * forgets: Escape, backdrop click, focus containment, and restoring focus to
 * whatever opened it.
 *
 * All four come from `useDialog`, which is the point of that hook — this file
 * used to carry its own copy of the same effect, and the copy had drifted (a
 * different focusable selector, and `onClose` in the dependency list). Two
 * dialogs with two keyboard behaviours is exactly what the hook exists to
 * prevent, so the modal has to be a caller, not a second implementation.
 */
export function Modal({
  open,
  onClose,
  title,
  sub,
  children,
  footer,
  width = 560,
  tall = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  /** a long dialog: its body scrolls inside it, under a header that stays, as far as the window allows */
  tall?: boolean;
}) {
  const t = useT();
  const titleId = useId();
  const panel = useRef<HTMLDivElement | null>(null);
  const reduce = useReduce();

  useDialog(open, onClose, panel);

  /* Portalled: `fixed` resolves against the nearest transformed ancestor, and
     every card in this app sits inside a Framer Motion element — so an in-place
     dialog rendered *inside the card* and got clipped by its overflow. */
  return (
    <Portal>
      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto p-4 pt-10 sm:pt-20 no-print">
          <motion.button
            type="button"
            aria-label={t('action.close')}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={T.med}
            className="fixed inset-0 cursor-default bg-ink-900/40 backdrop-blur-[3px]"
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            style={{ width: '100%', maxWidth: width }}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.99 }}
            transition={T.swap}
            className={cn(
              'sheet relative z-10 overflow-hidden rounded-card',
              // the window's height less the wrapper's padding above and below it
              tall && 'flex max-h-[calc(100dvh-3.5rem)] flex-col sm:max-h-[calc(100dvh-6rem)]',
            )}
          >
            {/* A div, not <header>/<footer>: portalled to <body>, those would be a second banner and contentinfo landmark. */}
            <div className="flex shrink-0 items-start gap-4 border-b border-ink-900/[0.07] px-5 py-4">
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="text-sub font-semibold">
                  {title}
                </h2>
                {sub ? <p className="mt-1 text-body text-ink-600">{sub}</p> : null}
              </div>
              <IconButton name="close" label={t('action.close')} size={30} onClick={onClose} />
            </div>
            <div className={cn('px-5 py-5', tall && 'min-h-0 flex-1 overflow-y-auto')}>{children}</div>
            {footer ? (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-150 bg-white px-5 py-4">
                {footer}
              </div>
            ) : null}
          </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </Portal>
  );
}

/** labelled field wrapper used inside dialogs */
export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('block', className)}>
      <span className="eyebrow mb-2 block">{label}</span>
      {children}
      {hint ? <span className="mt-2 block text-xs text-ink-600">{hint}</span> : null}
    </label>
  );
}

const FIELD_SURFACE =
  'w-full rounded-in border border-ink-200 bg-white text-ink-900 placeholder:text-ink-500 transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20';

export const inputClass = `h-[38px] px-3 text-body ${FIELD_SURFACE}`;

/**
 * The tall field of a workflow page (the owner's frame-14 design): 56 high, its inline start left to the caller,
 * who puts a mark there (`ps-14`). `cn` joins and never resolves a conflict, so each size is named once.
 */
export const tallInputClass = `h-14 pe-4 text-sub ${FIELD_SURFACE}`;

/** The same field, as many lines as the text needs. */
export const textareaClass = `min-h-28 resize-y px-3 py-2 text-body ${FIELD_SURFACE}`;

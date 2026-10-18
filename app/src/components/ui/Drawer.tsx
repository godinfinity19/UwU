'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useId, useRef, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useDialog } from '@/lib/useDialog';
import { useReduce } from '@/components/motion/reduce';
import { IconButton } from '@/components/ui/Button';
import { Portal } from '@/components/ui/Portal';

/**
 * A side sheet, for work that belongs *beside* the list rather than on top of
 * it: a platform's connection detail, a clip's per-platform overrides, the
 * one-time developer credentials.
 *
 * Chosen over a modal wherever the user is likely to open several in a row.
 * A modal that keeps covering and uncovering the same list makes the list feel
 * far away; a sheet keeps it in view and keeps the sequence cheap.
 *
 * It enters from the **inline end** — the right in LTR, the left in RTL. The
 * geometry has to be told the direction explicitly because a transform is a
 * physical operation: `translateX(100%)` does not know which way "forward" is.
 */
export function Drawer({
  open,
  onClose,
  title,
  sub,
  children,
  footer,
  width = 460,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const reduce = useReduce();
  const { dir } = usePrefs();

  useDialog(open, onClose, panel);

  const offscreen = dir === 'rtl' ? -width : width;

  /* Portalled for the same reason as Modal: `fixed` resolves against the nearest
     transformed ancestor, and every Framer Motion element is one. */
  return (
    <Portal>
      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-[70] flex no-print">
          <motion.button
            type="button"
            aria-label="Close"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={T.med}
            className="absolute inset-0 cursor-default bg-ink-900/40 backdrop-blur-[3px]"
          />
          <motion.aside
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            style={{ width: '100%', maxWidth: width }}
            initial={reduce ? { opacity: 0 } : { x: offscreen }}
            animate={reduce ? { opacity: 1 } : { x: 0 }}
            exit={reduce ? { opacity: 0 } : { x: offscreen }}
            transition={T.swap}
            className="relative z-10 ms-auto flex h-full flex-col border-s border-ink-150 bg-paper shadow-pop"
          >
            <header className="flex items-start gap-4 border-b border-ink-150 bg-white px-5 py-4">
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="text-sub font-semibold">
                  {title}
                </h2>
                {sub ? <div className="mt-1 text-body text-ink-500">{sub}</div> : null}
              </div>
              <IconButton name="close" label="Close" size={30} onClick={onClose} />
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>

            {footer ? (
              <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-150 bg-white px-5 py-4">
                {footer}
              </footer>
            ) : null}
          </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>
    </Portal>
  );
}

/** a labelled block inside a drawer — the drawer equivalent of `Panel` */
export function DrawerSection({
  title,
  hint,
  children,
  className,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('rule-dotted pb-5 pt-1 last:border-b-0', className)}>
      <h3 className="eyebrow mb-1">{title}</h3>
      {hint ? <p className="mb-3 text-xs leading-relaxed text-ink-500">{hint}</p> : <div className="mb-3" />}
      {children}
    </section>
  );
}

'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { useLocale, useT } from '@/lib/prefs';
import { useDialog } from '@/lib/useDialog';
import { createWindowStack, placeOf, type WindowEntry, type WindowPlace } from '@/lib/window-stack';
import { playGenie, pointOf, type GenieRun } from '@/components/motion/genie';
import { useReduce } from '@/components/motion/reduce';
import { Button, IconButton } from '@/components/ui/Button';
import { FitHeight } from '@/components/ui/FitHeight';
import { Icon } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';

/** The page's one stack of open windows (ADR-149): a window opened from another takes its place, never stands on it. */
const WINDOWS = createWindowStack();
const NO_WINDOWS: readonly WindowEntry[] = [];

/**
 * Where this window stands among the open ones, kept in the stack while it is open. Its title and its close are read
 * when they are needed, so a window's way back always names the window as it reads now.
 */
function useWindowPlace(open: boolean, title: string, onClose: () => void): WindowPlace {
  const [key] = useState(() => ({}));
  const latest = useRef({ title, onClose });
  latest.current = { title, onClose };
  const entries = useSyncExternalStore(WINDOWS.subscribe, WINDOWS.entries, () => NO_WINDOWS);
  useEffect(() => {
    if (!open) return undefined;
    WINDOWS.push({ key, title: () => latest.current.title, close: () => latest.current.onClose() });
    return () => WINDOWS.remove(key);
  }, [open, key]);
  return placeOf(entries, key);
}

/**
 * The genie (`components/motion/genie.ts`): the window comes out of the button that opened it and goes back into it.
 * Taken as the dialog opens, before `useDialog` moves focus inside, so the button is still the focused element. A
 * close that a second run of the effect cancels never shows (React runs effects twice while developing).
 */
function useGenie(open: boolean, folds: boolean, panel: { readonly current: HTMLElement | null }): void {
  const opener = useRef<HTMLElement | null>(null);
  const openerBox = useRef<DOMRect | null>(null);
  const closing = useRef<GenieRun | null>(null);
  useLayoutEffect(() => {
    if (!open || !folds) return undefined;
    closing.current?.cancel();
    closing.current = null;
    const element = panel.current;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !element?.contains(active)) {
      opener.current = active;
      openerBox.current = active.getBoundingClientRect();
    }
    if (!element) return undefined;
    const opening = playGenie(element, pointOf(opener.current, openerBox.current), 'open');
    return () => {
      opening.cancel();
      // still in the document here, as it closes or as it leaves: its picture is taken now
      if (element.isConnected) closing.current = playGenie(element, pointOf(opener.current, openerBox.current), 'close');
    };
  }, [open, folds, panel]);
}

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
 *
 * Its parts wear the stamp (ADR-122): the sheet's corner is the window's, 20; the rule under its header and the one
 * over its footer are the one surface edge.
 */
export function Modal({
  open,
  onClose,
  title,
  sub,
  bar,
  children,
  footer,
  overlay,
  width = 560,
  tall = false,
  fit = false,
  genie = false,
  aside,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: string;
  /** a row that stays under the header while the body scrolls: a window's steps */
  bar?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** a state that takes the whole window (a request on its way and how it ended); what is under it cannot be reached */
  overlay?: ReactNode;
  width?: number;
  /** a long dialog: its body scrolls inside it, under a header that stays, as far as the window allows */
  tall?: boolean;
  /** the body is as tall as what it holds, and glides when that changes (`FitHeight`) */
  fit?: boolean;
  /** opens out of the button that opened it and closes back into it, as a Mac window does into the Dock */
  genie?: boolean;
  /** a composer's preview: a pane at the window's end, beside the body and as tall as it; first, above it, on a phone */
  aside?: ReactNode;
}) {
  const t = useT();
  const titleId = useId();
  const panel = useRef<HTMLDivElement | null>(null);
  const reduce = useReduce();
  const folds = genie && !reduce;
  const covered = overlay !== undefined && overlay !== null && overlay !== false;
  const { below, covered: waiting } = useWindowPlace(open, title, onClose);
  // the way a window moves aside for the next one and comes back, along the reading's direction
  const along = useLocale() === 'ar' ? -1 : 1;
  const closeAll = WINDOWS.closeAll;

  useDialog(open, onClose, panel);
  useGenie(open, folds, panel);

  /* A window opened from another takes its place (ADR-149): it slides in from the reading's end while the one under
     it steps aside and waits hidden; going back, the one under it returns as it was left. A genie window is drawn in
     and out by its picture, so the window itself only appears and goes. */
  const entered = folds ? false : reduce ? { opacity: 0 } : below ? { opacity: 0, x: 40 * along } : { opacity: 0, y: 16, scale: 0.985 };
  const shown = waiting
    ? { opacity: 0, x: reduce ? 0 : -40 * along, transitionEnd: { visibility: 'hidden' as const } }
    : { opacity: 1, x: 0, y: 0, scale: 1, visibility: 'visible' as const };
  const left = folds
    ? { opacity: 0, transition: { duration: 0 } }
    : reduce
      ? { opacity: 0 }
      : below
        ? { opacity: 0, x: 40 * along }
        : { opacity: 0, y: 10, scale: 0.99 };

  /* Portalled: `fixed` resolves against the nearest transformed ancestor, and
     every card in this app sits inside a Framer Motion element — so an in-place
     dialog rendered *inside the card* and got clipped by its overflow. */
  return (
    <Portal>
      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto p-4 pt-10 sm:pt-20 no-print">
          {/* one veil for the windows: the first one's; a window opened from it catches a click outside, unseen */}
          {below ? (
            <button type="button" aria-label={t('action.close')} tabIndex={-1} onClick={closeAll} className="fixed inset-0 cursor-default" />
          ) : (
            <motion.button
              type="button"
              aria-label={t('action.close')}
              onClick={closeAll}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={T.med}
              className="fixed inset-0 cursor-default bg-ink-900/40 backdrop-blur-[3px]"
            />
          )}
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            inert={waiting}
            style={{ width: '100%', maxWidth: width }}
            initial={entered}
            animate={shown}
            exit={left}
            transition={T.swap}
            className={cn(
              // clip, not hidden: a box that hides overflow can still be scrolled by focus, and a field placed outside
              // a tall dialog's scrolling body once scrolled the whole sheet out of sight; a clipped box never scrolls
              'sheet relative z-10 overflow-clip rounded-card',
              // the window's height less the wrapper's padding above and below it
              tall && 'flex max-h-[calc(100dvh-3.5rem)] flex-col sm:max-h-[calc(100dvh-6rem)]',
            )}
          >
            {/* A div, not <header>/<footer>: portalled to <body>, those would be a second banner and contentinfo landmark. */}
            <div inert={covered} className="flex shrink-0 items-start gap-4 border-b border-ink-150 px-5 py-4">
              {below ? (
                // the way back: Escape does the same, and the close beside the title closes every window
                <Button size="sm" variant="paper" onClick={onClose} className="shrink-0">
                  <Icon name="arrow-left" size={13} className="rtl:-scale-x-100" />
                  {t('action.back')}
                  <span className="sr-only">
                    {' — '}
                    <bdi>{below.title()}</bdi>
                  </span>
                </Button>
              ) : null}
              <div className={cn('min-w-0 flex-1', below && 'self-center')}>
                <h2 id={titleId} className="text-sub font-semibold">
                  {title}
                </h2>
                {sub ? <p className="mt-1 text-body text-ink-600">{sub}</p> : null}
              </div>
              <IconButton name="close" label={t('action.close')} size={30} onClick={below ? closeAll : onClose} />
            </div>
            {bar ? (
              <div inert={covered} className="shrink-0 border-b border-ink-150 px-5 py-3">
                {bar}
              </div>
            ) : null}
            {aside ? (
              // a composer's two panes: what is made, and at the window's end its preview, as tall as the window
              <div inert={covered} className={cn('flex flex-col md:flex-row-reverse', tall && 'min-h-0 flex-1')}>
                <div className="shrink-0 border-b border-ink-150 bg-canvas/70 px-5 py-4 md:w-72 md:overflow-y-auto md:border-b-0 md:border-s md:py-5">
                  {aside}
                </div>
                <div className={cn('min-w-0 flex-1 px-5 py-5', tall && 'min-h-0 overflow-y-auto')}>{fit ? <FitHeight>{children}</FitHeight> : children}</div>
              </div>
            ) : (
              <div inert={covered} className={cn('px-5 py-5', tall && 'min-h-0 flex-1 overflow-y-auto')}>
                {fit ? <FitHeight>{children}</FitHeight> : children}
              </div>
            )}
            {footer ? (
              <div inert={covered} className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-150 bg-white px-5 py-4">
                {footer}
              </div>
            ) : null}
            {covered ? <div className="absolute inset-0 z-20">{overlay}</div> : null}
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

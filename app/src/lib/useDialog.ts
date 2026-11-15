'use client';

import { useEffect, useRef, type RefObject } from 'react';

import { createDialogStack } from '@/lib/dialog-stack';

/** One stack for the page: a dialog opened over another answers the keys alone until it closes. */
const OPEN_DIALOGS = createDialogStack<RefObject<HTMLElement | null>>();

/**
 * The four things every hand-rolled dialog forgets: Escape, focus containment,
 * restoring focus to whatever opened it, and locking the page behind it.
 *
 * Extracted so the modal and the drawer cannot drift apart — two dialogs with
 * two different keyboard behaviours is worse than one imperfect one, because
 * the user cannot learn either.
 */
export function useDialog(
  open: boolean,
  onClose: () => void,
  panel: RefObject<HTMLElement | null>,
  options: { lockScroll?: boolean } = {},
) {
  const { lockScroll = true } = options;

  /**
   * `onClose` is read through a ref rather than listed as a dependency, and the
   * distinction is the whole correctness of this hook.
   *
   * Callers pass an inline arrow — `onClose={() => { setConfirming(false);
   * closeOverlay(); }}` — which is a new function identity on every render. As a
   * dependency that re-runs this effect on every keystroke inside the dialog:
   * cleanup returns focus to the element that opened it, then setup re-focuses
   * the *first* focusable in the panel, which is the header close button. The
   * field the user is typing in loses focus after one character, and the next
   * space or enter activates Close and throws the dialog away.
   *
   * A ref keeps the latest handler available to the listener without making the
   * listener's lifetime depend on the handler's identity — which is the actual
   * relationship: the effect cares about *whether the dialog is open*, nothing
   * else.
   */
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    if (lockScroll) document.body.style.overflow = 'hidden';
    OPEN_DIALOGS.open(panel);

    const focusables = () =>
      Array.from(
        panel.current?.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => el.offsetParent !== null);

    const raf = requestAnimationFrame(() => focusables()[0]?.focus());

    const onKey = (e: KeyboardEvent) => {
      // a dialog under another one leaves the keys to it
      if (!OPEN_DIALOGS.isTop(panel)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (list.length === 0) return;
      const first = list[0] as HTMLElement;
      const last = list[list.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      OPEN_DIALOGS.close(panel);
      if (lockScroll) document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
    // `panel` is a ref object and `lockScroll` never changes for a given
    // dialog; only `open` may legitimately restart this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

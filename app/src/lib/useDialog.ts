'use client';

import { useEffect, useRef, type RefObject } from 'react';

import { createDialogStack } from '@/lib/dialog-stack';
import { tabStops, wrapTo } from '@/lib/tab-stops';

/** One stack for the page: a dialog opened over another answers the keys alone until it closes. */
const OPEN_DIALOGS = createDialogStack<RefObject<HTMLElement | null>>();

/**
 * How many frames focus keeps trying the element that opened a dialog. Counted in frames, not time: the window under
 * another waits with `visibility: hidden`, and under reduced motion every element carries a 0.01 ms transition
 * (`globals.css`), so when it comes back `visibility` reaches the button one level of the tree a frame, on a slow
 * machine as on a fast one. Measured 2026-12-05, the button took focus on the sixth try; three, the limit before, gave
 * up and focus fell to the page (ISSUES `ME-200`).
 */
const GIVE_BACK_FRAMES = 60;

/**
 * Whether focus is tried again next frame: not on the opener yet, the opener still in the page, nobody put focus
 * somewhere else meanwhile, and the frames not used up.
 */
export function triesAgain({ frame, onOpener, connected, movedAway }: { frame: number; onOpener: boolean; connected: boolean; movedAway: boolean }): boolean {
  return !onOpener && connected && !movedAway && frame < GIVE_BACK_FRAMES;
}

/**
 * Focus goes back to what opened the dialog. A window opened from another (ADR-149) was opened by a button in the
 * window under it, which waits hidden and `inert` until the page has drawn it again after this one closed: focus is
 * then tried once a frame until that button takes it. It is never taken from where the person put it meanwhile:
 * focus still on what held it when the dialog closed, or fallen to the page, is the only focus moved.
 */
function giveBack(opener: HTMLElement | null, frame = 0, holder: Element | null = document.activeElement): void {
  if (!opener?.focus) return;
  const now = document.activeElement;
  const movedAway = now !== null && now !== document.body && now !== holder && now !== opener;
  if (!movedAway) opener.focus();
  if (!triesAgain({ frame, onOpener: document.activeElement === opener, connected: opener.isConnected, movedAway })) return;
  requestAnimationFrame(() => giveBack(opener, frame + 1, holder));
}

/** What may hold focus in a panel; which of them Tab stops on is decided where the panel is read. */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]';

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

    /**
     * The controls of the panel Tab really stops on, in order (`lib/tab-stops.ts`): shown, in the tab order (a row
     * of tabs keeps one stop and takes the rest out), not under a state that covers the window (`inert`), and a
     * group of radios once.
     */
    const stops = (): HTMLElement[] =>
      tabStops(
        Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
          .filter((el) => el.offsetParent !== null && el.tabIndex >= 0 && el.closest('[inert]') === null)
          .map((el) => ({ el, radio: el instanceof HTMLInputElement && el.type === 'radio' ? { name: el.name, checked: el.checked } : null })),
      ).map((candidate) => candidate.el);

    const raf = requestAnimationFrame(() => stops()[0]?.focus());

    const onKey = (e: KeyboardEvent) => {
      // a dialog under another one leaves the keys to it
      if (!OPEN_DIALOGS.isTop(panel)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = panel.current;
      const list = stops();
      if (!root || list.length === 0) return;
      const active = document.activeElement;
      // focus that is not in the panel at all has no stop on either side: it comes in at the end Tab is heading for
      const around =
        active !== null && root.contains(active)
          ? {
              before: list.filter((el) => (active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) !== 0).length,
              after: list.filter((el) => (active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).length,
            }
          : { before: 0, after: 0 };
      const to = wrapTo(around, e.shiftKey);
      if (to === null) return;
      e.preventDefault();
      (to === 'first' ? list[0] : list[list.length - 1])?.focus();
    };

    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      OPEN_DIALOGS.close(panel);
      if (lockScroll) document.body.style.overflow = previousOverflow;
      giveBack(opener);
    };
    // `panel` is a ref object and `lockScroll` never changes for a given
    // dialog; only `open` may legitimately restart this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

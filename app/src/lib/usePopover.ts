'use client';

import { useCallback, useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

/**
 * Popovers and menus — the small floating panels a button opens beside itself
 * (the account menu, the organization menu, the activity panel). Not modal:
 * the page stays reachable, so there is no focus trap and no scroll lock —
 * those belong to `useDialog`.
 *
 * What every one of them owes the keyboard (WAI-ARIA APG, menu button and
 * non-modal dialog):
 *   · focus moves into the panel as it appears — its first item;
 *   · Escape closes it and hands focus back to the button that opened it;
 *   · a click outside closes it and leaves focus where the click put it;
 *   · focus leaving it (Tab past its last item) closes it.
 * A menu adds the arrows (`useMenu`).
 *
 * These lived in each component, each with a different subset — the account
 * menu had none until `CL-71`, the organization menu and the activity panel
 * had Escape and outside click only (`W-29`).
 */

/** What can take focus inside a panel; a menu's own items are found by their roles. */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const MENU_ITEM = '[role="menuitem"]:not([disabled]),[role="menuitemradio"]:not([disabled]),[role="menuitemcheckbox"]:not([disabled])';

export type PopoverOptions = {
  readonly open: boolean;
  readonly onClose: () => void;
  /** the button that opens it — focus returns here, and a click on it is not "outside" */
  readonly trigger: RefObject<HTMLElement | null>;
  /** what takes focus first inside the panel (default: anything focusable) */
  readonly firstFocus?: string;
};

export type PopoverControls = {
  /** a callback ref for the panel: focuses its first item when the panel appears */
  readonly panelRef: (node: HTMLElement | null) => void;
  /** closes it and gives focus back to its button — for Escape, Tab and a choice made from the keyboard */
  readonly closeToTrigger: () => void;
  /**
   * for a panel portalled away from its button (`lib/anchor.ts`): Tab past its
   * last control, or Shift+Tab before its first, closes it and goes back to the
   * button — at the end of `<body>` the next stop would be the browser's own UI
   */
  readonly onPanelKey: (e: KeyboardEvent<HTMLElement>) => void;
};

/** A non-modal panel opened by a button: focus in on open, out to the button on Escape, closed on a click outside or focus leaving. */
export function usePopover({ open, onClose, trigger, firstFocus = FOCUSABLE }: PopoverOptions): PopoverControls {
  // Read through a ref: callers pass an inline arrow, and the listeners' life is
  // the panel being open, not the handler's identity (the same reasoning as `useDialog`).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const panel = useRef<HTMLElement | null>(null);

  const closeToTrigger = useCallback(() => {
    onCloseRef.current();
    trigger.current?.focus();
  }, [trigger]);

  const panelRef = useCallback(
    (node: HTMLElement | null) => {
      panel.current = node;
      node?.querySelector<HTMLElement>(firstFocus)?.focus();
    },
    [firstFocus],
  );

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (Boolean(panel.current?.contains(target)) || Boolean(trigger.current?.contains(target)));
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeToTrigger();
    };
    const onDown = (e: MouseEvent) => {
      if (!inside(e.target)) onCloseRef.current();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!inside(e.target)) onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open, trigger, closeToTrigger]);

  const onPanelKey = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Tab') return;
      const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(firstFocus));
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (edge === undefined || document.activeElement !== edge) return;
      e.preventDefault();
      closeToTrigger();
    },
    [closeToTrigger, firstFocus],
  );

  return { panelRef, closeToTrigger, onPanelKey };
}

/** Where a key moves focus in an open menu, from the item at `at` (-1: none) of `count` — wrapping at both ends. */
const MENU_MOVES = new Map<string, (at: number, count: number) => number>([
  ['ArrowDown', (at, count) => (at + 1 >= count ? 0 : at + 1)],
  ['ArrowUp', (at, count) => (at <= 0 ? count - 1 : at - 1)],
  ['Home', () => 0],
  ['End', (_, count) => count - 1],
]);

export type MenuControls = PopoverControls & {
  /** for the menu element: the arrows, Home and End move between items; Tab leaves the way it came */
  readonly onMenuKey: (e: KeyboardEvent<HTMLElement>) => void;
};

/** A menu button's menu: a popover whose first item takes focus, with the arrows between items. */
export function useMenu(options: Omit<PopoverOptions, 'firstFocus'>): MenuControls {
  const popover = usePopover({ ...options, firstFocus: MENU_ITEM });
  const { closeToTrigger } = popover;

  const onMenuKey = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Tab') {
        // The menu is not where Tab would go next — it may be portalled to the end of <body> — so it goes back to its button.
        e.preventDefault();
        closeToTrigger();
        return;
      }
      const move = MENU_MOVES.get(e.key);
      const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(MENU_ITEM));
      if (!move || items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[move(at, items.length)]?.focus();
    },
    [closeToTrigger],
  );

  return { ...popover, onMenuKey };
}
